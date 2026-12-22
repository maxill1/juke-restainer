import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { type Db, open } from "lowdb";
import * as mm from "music-metadata";
import type { AppConfig } from "../config-loader";

export type SearchField = "title" | "artist" | "album" | "file" | "all";

export interface CmdStatus {
	ok: boolean;
	message: string;
}

export interface AlbumArtEntry {
	album: string;
	file: string;
	url: string;
}

export interface SongEntry extends mm.ICommonMetadata {
	file: string;
	fileSize: number;
	url: string;
	title?: string;
	artist?: string;
	album?: string;
	albumArtUrl?: string;
}

interface DatabaseSchema {
	songs: SongEntry[];
	albumArt: AlbumArtEntry[];
}

const EMPTY_DB: DatabaseSchema = {
	songs: [],
	albumArt: [],
};

function chunkArray<T>(items: readonly T[], chunkSize: number): T[][] {
	if (chunkSize <= 0) {
		return [items.slice()];
	}
	const chunks: T[][] = [];
	for (let i = 0; i < items.length; i += chunkSize) {
		chunks.push(items.slice(i, i + chunkSize));
	}
	return chunks;
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sleepSync(ms: number): void {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		// Attesa sincrona mantenuta per compatibilità con il comportamento originale
	}
}

export class Library extends EventEmitter {
	private readonly verbose: boolean;
	private readonly appConfig: AppConfig;
	private db: Db<DatabaseSchema>;

	constructor(appConfig: AppConfig, verbose = false) {
		super();
		this.appConfig = appConfig;
		this.verbose = verbose;

		// checking root dir
		if (!fs.existsSync(appConfig.rootDir)) {
			throw `root directory "${appConfig.rootDir}" doesn't exists.`;
		}

		// reading db
		const dbPath = path.join(appConfig.configPath, "db.jsonl");
		this.db = open(dbPath, EMPTY_DB);

		this.on(
			"updateLibrary",
			(audioFiles: string[], index: number, chunkIndex: number) => {
				if (!audioFiles || index >= audioFiles.length) {
					const totalSongs = this.size();
					const totalFiles = audioFiles?.length ?? 0;
					this.emit(
						"done",
						`Found ${totalFiles} files and parsed correctly ${totalSongs} songs`,
						index,
						totalFiles,
					);
					return;
				}

				const file = audioFiles[index];
				this.checkFile(file, audioFiles, index, chunkIndex);
			},
		);
	}

	private log(text: string, data?: unknown): void {
		if (this.verbose) {
			console.log(text, data);
		} else {
			console.log(text);
		}
	}

	public checkFile(
		file: string,
		audioFiles: string[] = [],
		index = 0,
		chunkIndex = 0,
	): void {
		const ext = path.extname(file).replace(/^\./, "");
		if (!file || !this.appConfig.ext?.includes(ext)) {
			return;
		}

		const stats = fs.statSync(file);
		const fileSize = stats.size;
		const existingFile = this.file(file, true);

		if (existingFile.length > 0 && existingFile[0].fileSize === fileSize) {
			console.log(`${index} - skipping unchanged ${file}`);
			this.emit("updateLibrary", audioFiles, index + 1, chunkIndex);
			return;
		}

		const loggingString = `${index}/${chunkIndex}`;
		this.parseAndAdd(file, fileSize, loggingString).then(
			() => {
				this.emit("updateLibrary", audioFiles, index + 1, chunkIndex);
			},
			() => {
				this.emit("updateLibrary", audioFiles, index + 1, chunkIndex);
			},
		);
	}

	public async parseAndAdd(
		file: string,
		fileSize?: number,
		loggingString = "parseAndAdd",
	): Promise<string> {
		const resolvedSize = fileSize ?? fs.statSync(file).size;

		try {
			const metadata = await mm.parseFile(file);
			this.addToLibrary(metadata.common, file, resolvedSize, loggingString);
			return file;
		} catch (err: unknown) {
			const message = err instanceof Error ? err.message : String(err);
			this.removeFromLibrary(file, loggingString);
			console.error(`${loggingString} - caught exception ${message}`);
			throw err;
		}
	}

	public removeFromLibrary(file: string, loggingString = "remove"): void {
		this.log(`${loggingString} - removing data for ${file}`);
		this.db.update((draft) => {
			const i = draft.songs.findIndex((s) => s.file === file);
			if (i !== -1) {
				draft.songs.splice(i, 1);
				this.log(`${loggingString} - removed ${file}`);
			}
		});
	}

	private addToLibrary(
		data: mm.ICommonMetadata,
		file: string,
		fileSize: number,
		loggingString: string,
	): void {
		this.log(`${loggingString} - updating data for ${file}`, data);

		const entry: SongEntry = {
			...data,
			file,
			fileSize,
			url: file.replace(this.appConfig.rootDir, this.appConfig.webPath),
			picture: undefined,
		};

		try {
			const pictures = (data as { picture?: Array<{ data?: Buffer }> }).picture;
			if (data.album && pictures && pictures.length > 0 && pictures[0]?.data) {
				const parent = path.dirname(file);
				const coverFile = path.join(parent, `${data.album}.jpg`);
				const pictureUrl = coverFile.replace(
					this.appConfig.rootDir,
					this.appConfig.webPath,
				);
				const pictureData: AlbumArtEntry = {
					album: data.album,
					file: coverFile,
					url: pictureUrl,
				};

				const existingArtUIndex = this.db.data.albumArt?.findIndex(
					(a) => a.file === coverFile,
				);

				if (existingArtUIndex > -1) {
					this.db.update((draft) => {
						draft.albumArt[existingArtUIndex] = pictureData;
						this.log(
							`${loggingString} - updated cover for album ${data.album} to ${coverFile}`,
						);
					});
				} else {
					fs.writeFileSync(coverFile, pictures[0].data);
					this.log(
						`${loggingString} - saved cover for album ${data.album} to ${coverFile}`,
					);
					this.db.update((draft) => {
						draft.albumArt.push(pictureData);
					});
				}
			}
		} catch {
			console.error(`${loggingString} - album art not cached for ${file}`);
		}

		this.db.update((draft) => {
			const i = draft.songs.findIndex((s) => s.file === file);
			if (i !== -1) {
				draft.songs[i] = entry;
				this.log(`${loggingString} - updated ${file}`);
			} else {
				this.log(`${loggingString} - added file ${file}`);
				draft.songs.push(entry);
			}
		});
	}

	private walkSync(dir: string, filelist: string[] = []): string[] {
		const files = fs.readdirSync(dir);
		for (const file of files) {
			const fullPath = path.join(dir, file);
			if (fs.statSync(fullPath).isDirectory()) {
				this.walkSync(fullPath, filelist);
			} else {
				const fileExt = path.extname(file).replace(/^\./, "");
				if (this.appConfig?.ext?.includes(fileExt)) {
					filelist.push(fullPath);
				}
			}
		}
		return filelist;
	}

	public update(clear = false): CmdStatus {
		try {
			if (clear || this.size() === 0) {
				this.clearDb();
			}

			const audioFiles = this.walkSync(this.appConfig.rootDir, []);
			const chunks = chunkArray(audioFiles, 500);

			for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
				const chunk = chunks[chunkIndex];
				this.emit("updateLibrary", chunk, 0, chunkIndex);
				console.log(`Chunk ${chunkIndex + 1}/${chunks.length}...`);
				sleepSync(5000);
			}

			const endMsg = `Updated ${audioFiles.length} files`;
			console.log(endMsg);
			return {
				ok: true,
				message: endMsg,
			};
		} catch (error: unknown) {
			console.error(`caught exception ${String(error)}`);
			return {
				ok: false,
				message: String(error),
			};
		}
	}

	public clearDb(): void {
		this.db.update((draft) => {
			draft = EMPTY_DB;
		});
	}

	public drop(): void {
		this.db.update((draft) => {
			draft.songs = [];
			draft.albumArt = [];
		});
	}

	public size(): number {
		return this.db.data.songs?.length ?? 0;
	}

	public all() {
		return this.db.data.songs;
	}

	public searchAll(text: string, like?: boolean) {
		return this.search(text, "all", like);
	}

	public file(text: string, like?: boolean) {
		return this.search(text, "file", like);
	}

	public song(text: string, like?: boolean) {
		return this.title(text, like);
	}

	public title(text: string, like?: boolean) {
		return this.search(text, "title", like);
	}

	public artist(text: string, like?: boolean) {
		return this.search(text, "artist", like);
	}

	public album(text: string, like?: boolean) {
		return this.search(text, "album", like);
	}

	public search(text: string, type: SearchField = "title", exactMatch = false) {
		if (!text) {
			return [];
		}

		try {
			const properties: Array<keyof SongEntry> =
				type === "all" ? ["title", "album", "artist"] : [type];

			let results =
				this.db.data.songs?.filter((item) => {
					if (exactMatch) {
						return properties.some((prop) => item[prop] === text);
					}

					const pattern = text
						.split(/\s+/)
						.filter(Boolean)
						.map(escapeRegExp)
						.join(".*");
					const regex = new RegExp(`\\b${pattern}\\b`, "i");

					return properties.some((prop) => {
						const val = item[prop];
						return typeof val === "string" && regex.test(val);
					});
				}) ?? [];

			if (type === "all" || type === "title") {
				const files = this.db.data.songs?.filter((item) => {
					if (exactMatch) {
						return item.file === text;
					}
					const regex = new RegExp(`\\b${escapeRegExp(text)}\\b`, "i");
					return regex.test(item.file);
				});

				if (results.length === 0) {
					results = results.concat(files);
				} else {
					results = results.concat(
						files.filter(
							(item) => item.title === undefined || item.artist === undefined,
						),
					);
				}
			}

			for (const item of results) {
				try {
					if (item.album) {
						const albumArt = this.db.data.albumArt?.find(
							(a) => a.album === item.album,
						);
						if (albumArt) {
							this.db.update((draft) => {
								const itemEditable = draft.songs?.find(
									(s) => s.file === item.file,
								);
								if (itemEditable) {
									itemEditable.albumArtUrl = albumArt.url;
									this.log(`Updated album art for ${itemEditable.file}`);
								}
							});
						}
					}
				} catch {
					console.error(`cannot check albumArt for '${String(item.album)}'`);
				}
			}

			return results;
		} catch (error: unknown) {
			console.log(`Error searching ${text}`, error);
			return [];
		}
	}

	public random(numberOfSongs: number) {
		if (!numberOfSongs || numberOfSongs <= 0) {
			return [];
		}

		const limit = Math.min(numberOfSongs, 100);
		const allSongs = this.all();
		const maxIndex = allSongs.length;

		if (maxIndex === 0) {
			return [];
		}

		const indexes = new Set<number>();
		const targetCount = Math.min(limit, maxIndex);
		while (indexes.size < targetCount) {
			indexes.add(Math.floor(Math.random() * maxIndex));
		}

		return allSongs.filter((_, index) => indexes.has(index));
	}
}

export default Library;
