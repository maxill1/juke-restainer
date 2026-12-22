import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import {
	type DownloadOptions,
	Quality,
	type Thumbnail,
	type VideoDetails,
	Ytdl,
} from "@distube/ytdl-core";
import NodeID3 from "node-id3";
import sharp from "sharp";
import downloaderStatus from "./downloaderStatus";
import Mp3Converter from "./mp3-converter";
import stringutils from "./stringutils";

const ytdl = new Ytdl();

const BLACKLIST: readonly string[] = ["tv", "amv", "and", "anime", "op"];

export interface DownloadItem {
	url: string;
	downloadDir: string;
	downloadVideo: boolean;
	playlistTitle: string;
	origin: string;
}

export interface DownloadFileInfo {
	url: string;
	downloadDir: string;
	downloadVideo: boolean;
	playlistTitle?: string;
	source?: string;
	tags?: NodeID3.Tags;
	error?: string;
}

export type OnFileDone = (fileInfo: DownloadFileInfo) => void;

interface DownloaderStatusModule {
	setQueue: (list: DownloadItem[]) => void;
	addToDownloading: (url: string) => void;
	addToErrors: (url: string, err?: unknown) => void;
	progress: (url: string, state: string, diagnosis: string) => void;
	addToConverting: (url: string) => void;
	addToDone: (url: string) => void;
}

const typedStatus = downloaderStatus as unknown as DownloaderStatusModule;

function extractTags(
	videoDetails: VideoDetails,
	playlistTitle?: string,
	trackNumber?: number,
): NodeID3.Tags {
	function wordFreq(
		input: string,
		stringWithWeight?: string,
	): Record<string, number> {
		const words = input.replace(/\./g, "").split(/\s/);
		const freqMap: Record<string, number> = {};
		const normalizedWeight = stringWithWeight?.toLowerCase();

		for (const raw of words) {
			const w = raw.toLowerCase().replace(/[^a-zA-Z0-9]/g, "");
			freqMap[w] = (freqMap[w] ?? 0) + 1;

			if (w.trim().length > 2 && normalizedWeight?.includes(w)) {
				freqMap[w] += 1;
			}
		}

		return freqMap;
	}

	const title = stringutils.cleanupTitle(videoDetails.title);
	let song: string | null = null;
	let artist: string | null = null;

	const author = videoDetails.author?.name?.toLowerCase().trim();
	const authorPart = author ? author : "";
	const wordMap = `${title} ${(videoDetails.keywords ?? []).join(" ")} ${authorPart} ${playlistTitle ?? ""}`;

	const occurrences = wordFreq(wordMap, playlistTitle);

	const match = Object.keys(occurrences).reduce<string | null>((best, key) => {
		const trimmed = key.trim();
		if (trimmed.length < 2 || BLACKLIST.includes(trimmed)) {
			return best;
		}
		const currentCount = occurrences[key] ?? 0;
		const bestCount = best ? (occurrences[best] ?? 0) : 0;
		return currentCount > bestCount ? key : best;
	}, null);

	if (match) {
		artist = match.substring(0, 1).toUpperCase() + match.substring(1);
		song = title.replace(`${artist} - `, "").replace(artist, "");
	} else {
		artist = title;
		song = title;
		const parsed = /^(.*)[:-](.*)/gm.exec(title);
		if (parsed && parsed.length === 3) {
			artist = parsed[1].trim();
			song = parsed[2].trim();
		}
	}

	if (!artist) {
		artist = playlistTitle ?? "Youtube";
	}

	return {
		artist,
		performerInfo: artist,
		title: song ?? title,
		album: playlistTitle || "Youtube",
		trackNumber: String(trackNumber ?? 1),
		fileUrl: videoDetails.url ?? "",
		originalTitle: videoDetails.title,
	};
}

function writeId3Tag(file: string, tags?: NodeID3.Tags): void {
	if (!tags) {
		throw new Error(`NO Tag to write on ${file}: ${JSON.stringify(tags)}`);
	}

	const success = NodeID3.write(tags, file);
	if (!success) {
		throw new Error(`NO Tag written ${JSON.stringify(tags)}`);
	}

	const tagsOut = NodeID3.read(file);
	console.log(tagsOut);
}

async function downloadFile(url: string, fileName: string): Promise<void> {
	const res = await fetch(url);
	if (!res.ok || !res.body) {
		throw new Error(`Failed to fetch image (${res.status}) from ${url}`);
	}

	const destination = path.resolve(fileName);
	const fileStream = fs.createWriteStream(destination, { flags: "w" });
	const readable = Readable.fromWeb(
		res.body as unknown as import("stream/web").ReadableStream,
	);
	await finished(readable.pipe(fileStream));
}

export const YoutubeHandler = (downloadDir: string) => {
	// checking root dir
	if (!fs.existsSync(downloadDir)) {
		throw `download directory "${downloadDir}" doesn't exists.`;
	}

	function isPlaylist(url: string): boolean {
		return url.includes("list=");
	}

	async function downloadImage(
		thumbnails: readonly Thumbnail[] = [],
		fileRoot: string,
		title: string,
	): Promise<NodeID3.Tags["image"] | null> {
		try {
			if (!thumbnails || thumbnails.length === 0) {
				return null;
			}

			const bigger = thumbnails.reduce<Thumbnail | null>((prev, curr) => {
				if (!prev || (curr?.width ?? 0) > (prev?.width ?? 0)) {
					return curr;
				}
				return prev;
			}, null);

			if (!bigger?.url) {
				return null;
			}

			const webpPath = path.join(fileRoot, `${title}.webp`);
			await downloadFile(bigger.url, webpPath);
			console.log(`Cover downloaded for ${title}`);

			const bufferJpeg = await sharp(webpPath).jpeg().toBuffer();
			fs.rmSync(webpPath, { force: true });
			console.log(`Cover removed from ${webpPath}`);

			return {
				mime: "image/jpeg",
				type: {
					id: 3,
					name: "front cover",
				},
				description: "cover",
				imageBuffer: bufferJpeg,
			};
		} catch {
			return null;
		}
	}

	async function getFileList(
		url: string = "",
		downloadVideo = false,
	): Promise<DownloadItem[]> {
		if (url && fs.existsSync(downloadDir)) {
			try {
				if (!downloadDir.endsWith("/")) {
					downloadDir += "/";
				}

				if (isPlaylist(url)) {
					const playlist = await ytdl.getPlaylist(url, { limit: 200 });
					console.log(
						`Downloading playlist ${playlist.title} ${playlist.videos.length} videos`,
					);

					const title = stringutils.cleanupTitle(playlist.title);
					const playlistPath = `${path.join(downloadDir, title)}/`;
					if (!fs.existsSync(playlistPath)) {
						fs.mkdirSync(playlistPath, { recursive: true });
					}

					const list: DownloadItem[] = playlist.videos.map((item) => ({
						url: item.url || item.id,
						downloadDir: playlistPath,
						downloadVideo,
						playlistTitle: title,
						origin: url,
					}));

					return list;
				} else {
					const urlList = Array.isArray(url) ? url : [url];
					console.log(
						`Downloading array of files ${JSON.stringify(urlList)} ${downloadDir}`,
					);

					const list: DownloadItem[] = urlList.map((item) => ({
						url: item,
						downloadDir,
						downloadVideo,
						playlistTitle: "",
						origin: item,
					}));

					return list;
				}
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				console.error(`Error downloading playlist: `, message);
			}
		}
		return [];
	}

	async function analize(list: string[] = []) {
		const results: {
			list: {
				url: string;
				totalVideos: number;
			}[];
			playlistCount: number;
			videoCount: number;
		} = {
			list: [],
			playlistCount: 0,
			videoCount: 0,
		};

		for (let index = 0; index < list.length; index++) {
			const url = list[index];
			try {
				const partial = await getFileList(url, false);
				const videoCount = partial?.length ?? 0;
				if (videoCount > 0) {
					results.list.push({
						url,
						totalVideos: videoCount,
					});
					if (videoCount > 1) {
						results.playlistCount++;
					}
					results.videoCount = results.videoCount + videoCount;
				}
			} catch (error) {
				console.error(`Error retrieving file list from url: ${url}`, error);
			}
		}
		return results;
	}

	function process(
		list: DownloadItem[],
		index: number,
		onDone?: OnFileDone,
		origin?: string,
	): void {
		const current = list[index];
		if (current) {
			const label = current.playlistTitle || "queue";
			console.log(
				`Queue processing ${index + 1}/${list.length} (${current.url} ${label})`,
			);

			const trackNumber = index + 1;
			download(
				current.url,
				current.downloadDir,
				current.downloadVideo,
				current.playlistTitle,
				trackNumber,
			)
				.then((fileInfo) => {
					process(list, index + 1, onDone, origin);
					if (onDone) {
						onDone(fileInfo);
					}
				})
				.catch((err: unknown) => {
					console.error(err);
					process(list, index + 1, onDone, origin);
				});
		} else {
			console.log(`Queue done ${index}/${list.length} (${origin ?? ""})`);
		}
	}

	function download(
		url: string,
		fileRoot: string,
		downloadVideo?: boolean,
		playlistTitle?: string,
		trackNumber?: number,
		source?: string,
	): Promise<DownloadFileInfo> {
		return new Promise((resolve, reject) => {
			if (!fs.existsSync(fileRoot)) {
				fs.mkdirSync(fileRoot, { recursive: true });
			}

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

			console.log(`Fetching info ${url}`);

			ytdl
				.getInfo(url)
				.then((info) => {
					const videoDetails = info.videoDetails;
					const title = stringutils.cleanupTitle(videoDetails.title);
					const tags = extractTags(videoDetails, playlistTitle, trackNumber);
					const output = path.join(
						fileRoot,
						`${tags.artist} - ${tags.title}.${ext}`,
					);

					console.log(`Received info for ${url}`);
					typedStatus.addToDownloading(url);

					return downloadImage(videoDetails.thumbnails, fileRoot, title).then(
						(imageTag) => {
							const fileInfo: DownloadFileInfo = {
								url,
								downloadDir: output,
								downloadVideo: Boolean(downloadVideo),
								playlistTitle,
								source,
								tags: {
									...tags,
									...(imageTag ? { image: imageTag } : {}),
								},
							};

							const video = ytdl.download(info, options);
							const outputPath = path.resolve(output);
							video.pipe(fs.createWriteStream(outputPath));

							let startTime = Date.now();
							video.once("response", () => {
								startTime = Date.now();
								console.log(
									`Download started for ${url} on output at ${startTime}`,
								);
								typedStatus.addToDownloading(url);
							});

							video.on("error", (err: Error) => {
								typedStatus.addToErrors(url, err);
								video.destroy();
								reject({ ...fileInfo, error: err.message });
							});

							video.on(
								"progress",
								(_chunkLength: number, downloaded: number, total: number) => {
									const downloadedMb = (downloaded / 1024 / 1024).toFixed(2);
									const totalMb = (total / 1024 / 1024).toFixed(2);
									const diagn = `${downloadedMb}MB of ${totalMb}MB`;
									typedStatus.progress(url, "downloading", diagn);
								},
							);

							video.on("end", () => {
								const endTime = Date.now();
								typedStatus.addToConverting(url);

								console.log(
									`Done ${url} in ${(endTime - startTime) / 1000} seconds`,
								);
								video.destroy();

								const mp3Converter = new Mp3Converter();
								mp3Converter.convert(output, (filePath: string) => {
									try {
										writeId3Tag(filePath, fileInfo.tags);
										typedStatus.addToDone(url);

										resolve({
											...fileInfo,
											downloadDir: filePath,
										});
									} catch (e: unknown) {
										const message = e instanceof Error ? e.message : String(e);
										console.log(`Error writing tags to ${filePath}`, e);
										typedStatus.addToErrors(url, e);
										reject({
											...fileInfo,
											error: `Error writing tags to ${filePath}: ${message}`,
										});
									}
								});
							});
						},
					);
				})
				.catch((err: unknown) => {
					const message = err instanceof Error ? err.message : String(err);
					console.error(err);
					typedStatus.addToErrors(url, err);

					const fileInfo: DownloadFileInfo = {
						url,
						downloadDir: fileRoot,
						downloadVideo: Boolean(downloadVideo),
						playlistTitle,
						error: message,
					};

					reject(fileInfo);
				});
		});
	}

	function start(url: string, onDone?: OnFileDone): void {
		getFileList(url)
			.then((list) => {
				console.log(list);
				typedStatus.setQueue(list);
				process(list, 0, onDone, url);
			})
			.catch((err: unknown) => {
				console.error(err);
			});
	}

	return {
		isPlaylist,
		getFileList,
		analize,
		downloadImage,
		download,
		start,
		process,
	};
};

export default YoutubeHandler;
