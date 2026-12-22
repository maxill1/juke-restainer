import fs from "node:fs";
import path from "node:path";
import {
	type DownloadOptions,
	Quality,
	VideoFormat,
	Ytdl,
} from "@distube/ytdl-core";
import NodeID3 from "node-id3";
import config from "../config-loader";
import downloaderStatus from "./downloaderStatus";
import Mp3Converter from "./mp3-converter";

const ytdl = new Ytdl();

export type OnDownloadEnd = (filePath: string) => void;

interface AppConfig {
	downloadDir?: string;
	rootDir: string;
}

interface Mp3ConverterInstance {
	convert: (inputPath: string, onComplete: (filePath: string) => void) => void;
}

interface DownloaderStatusModule {
	addToQueue: (
		url: string,
		outputPath: string,
		downloadVideo?: boolean,
		playlistTitle?: string,
	) => void;
	addToDownloading: (url: string) => void;
	addToErrors: (url: string, err?: unknown) => void;
	progress: (url: string, state: string, diagnosis: string) => void;
	addToConverting: (url: string) => void;
	addToDone: (url: string) => void;
}

const typedConfig = config as AppConfig;
const typedStatus = downloaderStatus as unknown as DownloaderStatusModule;

export class Downloader {
	private readonly mp3Converter: Mp3ConverterInstance;

	constructor(mp3Converter?: Mp3ConverterInstance) {
		const ConverterClass =
			Mp3Converter as unknown as new () => Mp3ConverterInstance;
		this.mp3Converter = mp3Converter ?? new ConverterClass();
	}

	private handleError(url: string, error: unknown, targetPath?: string): void {
		const message = error instanceof Error ? error.message : String(error);
		let errorText = `${message}: cannot download ${url}`;
		if (targetPath) {
			errorText += ` on ${targetPath}`;
		}
		console.log(errorText);
	}

	private cleanupTitle(title?: string): string {
		if (!title) {
			return "";
		}
		return title
			.replace(/\//g, "-")
			.replace(/\\/g, "-")
			.replace(/&/g, "and")
			.replace(/ HQ/g, "")
			.replace(/"/g, "");
	}

	private writeId3Tag(
		file: string,
		title: string,
		artist: string,
		album?: string,
		trackNumber?: number,
	): void {
		const tags: NodeID3.Tags = {
			title,
			artist,
			album: album || "Youtube",
			trackNumber: String(trackNumber ?? 1),
		};

		const success = NodeID3.write(tags, file);
		if (!success) {
			throw new Error(`NO Tag written ${JSON.stringify(tags)}`);
		}

		const tagsOut = NodeID3.read(file);
		console.log(tagsOut);
	}

	private download(
		index: number,
		urlList: string[],
		targetPath: string,
		onEnd?: OnDownloadEnd,
		downloadVideo?: boolean,
		playlistTitle?: string,
	): void {
		const size = urlList.length;
		if (index >= size) {
			console.log("Completed");
			return;
		}

		const currentUrl = urlList[index];
		const prefix = `${index + 1}/${size}`;

		console.log(`${prefix} starting`);

		let options: DownloadOptions = {
			quality: Quality.HighestAudio,
			filter: { hasAudio: true, hasVideo: false }, //"audioonly"
		};
		let ext = "opus";
		if (downloadVideo) {
			options = {
				filter: (format) => format.container === "mp4",
			};
			ext = "mp4";
		}

		ytdl
			.getInfo(currentUrl)
			.then((info) => {
				const title = this.cleanupTitle(info.videoDetails.title);
				const output = path.join(targetPath, `${title}.${ext}`);

				typedStatus.addToQueue(
					currentUrl,
					targetPath,
					downloadVideo,
					playlistTitle,
				);
				console.log(`Downloading ${currentUrl} on ${output}`);

				const video = ytdl.download(info, options);
				let startTime: number | undefined;
				let advancedToNext = false;

				const goNext = (): void => {
					if (advancedToNext) {
						return;
					}
					advancedToNext = true;
					this.download(
						index + 1,
						urlList,
						targetPath,
						onEnd,
						downloadVideo,
						playlistTitle,
					);
				};

				video.pipe(fs.createWriteStream(output));

				video.once("response", () => {
					startTime = Date.now();
					typedStatus.addToDownloading(currentUrl);
				});

				video.on("error", (err: Error) => {
					console.log("\n");
					console.log(`${prefix} Error: ${JSON.stringify(err)}`);
					typedStatus.addToErrors(currentUrl, err);

					video.destroy();
					goNext();
				});

				video.on(
					"progress",
					(_chunkLength: number, downloaded: number, total: number) => {
						void startTime;
						const downloadedMb = (downloaded / 1024 / 1024).toFixed(2);
						const totalMb = (total / 1024 / 1024).toFixed(2);
						const diagn = `${prefix} (${downloadedMb}MB of ${totalMb}MB)\n`;
						typedStatus.progress(currentUrl, "downloading", diagn);
					},
				);

				video.on("end", () => {
					typedStatus.addToConverting(currentUrl);
					console.log("\n\n");
					console.log(`${prefix} Done`);

					video.destroy();

					this.mp3Converter.convert(output, (filePath: string) => {
						try {
							let artist = title;
							let song = title;
							const match = /^(.*)[:-](.*)/.exec(title);
							if (match && match.length === 3) {
								artist = match[1].trim();
								song = match[2].trim();
							}

							this.writeId3Tag(
								filePath,
								song,
								artist,
								playlistTitle,
								index + 1,
							);
							typedStatus.addToDone(currentUrl);

							if (onEnd) {
								onEnd(filePath);
							}
						} catch (e) {
							console.log(`Error writing tags to ${filePath}`, e);
						}
					});

					goNext();
				});
			})
			.catch((err: unknown) => {
				const message = err instanceof Error ? err.message : String(err);
				console.error(message);
				typedStatus.addToErrors(currentUrl, err);
				this.download(
					index + 1,
					urlList,
					targetPath,
					onEnd,
					downloadVideo,
					playlistTitle,
				);
			});
	}

	private isPlaylist(url: string): boolean {
		return url.includes("list=");
	}

	private downloadPlaylist(
		playlistUrl: string,
		targetPath: string,
		onEnd?: OnDownloadEnd,
		downloadVideo?: boolean,
	): void {
		ytdl
			.getPlaylist(playlistUrl, { limit: Infinity })
			.then((playlist) => {
				console.log(
					`Downloading playlist ${playlist.title} ${playlist.videos.length} videos`,
				);

				const title = this.cleanupTitle(playlist.title);
				const playlistPath = path.join(targetPath, title);
				if (!fs.existsSync(playlistPath)) {
					fs.mkdirSync(playlistPath, { recursive: true });
				}

				const urlList = playlist.videos.map((item) => item.url || item.id);
				this.download(0, urlList, playlistPath, onEnd, downloadVideo, title);
			})
			.catch((err: unknown) => {
				const message = err instanceof Error ? err.message : String(err);
				console.error(message);
			});
	}

	public start(
		url: string | string[],
		onEnd?: OnDownloadEnd,
		downloadVideo?: boolean,
	): void {
		const targetPath = typedConfig.downloadDir || typedConfig.rootDir;

		try {
			console.log("Starting");

			if (!targetPath || !fs.existsSync(targetPath)) {
				throw new Error(`Invalid download path: ${targetPath}`);
			}
			if (!url || (Array.isArray(url) && url.length === 0)) {
				throw new Error("No url provided");
			}

			if (this.isPlaylist(Array.isArray(url) ? url[0] : url)) {
				const playlistUrl = Array.isArray(url) ? url[0] : url;
				this.downloadPlaylist(playlistUrl, targetPath, onEnd, downloadVideo);
			} else {
				const urlList = Array.isArray(url) ? url : [url];
				console.log(`Downloading ${urlList.join(", ")} on ${targetPath}`);
				this.download(0, urlList, targetPath, onEnd, downloadVideo);
			}
		} catch (e) {
			const urlLabel = Array.isArray(url) ? url.join(", ") : String(url);
			this.handleError(urlLabel, e, targetPath);
		}
	}
}

export default Downloader;
