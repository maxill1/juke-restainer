export type StatusBucket =
	"queue" | "downloading" | "converting" | "done" | "errors";

export interface DownloadStatusItem {
	url: string;
	downloadDir?: string;
	downloadVideo?: boolean;
	playlistTitle?: string;
	origin?: string;
	source?: string;
	progress?: string;
	error?: string;
	[key: string]: unknown;
}

export interface DownloaderStatus {
	queue: DownloadStatusItem[];
	downloading: DownloadStatusItem[];
	converting: DownloadStatusItem[];
	done: DownloadStatusItem[];
	errors: DownloadStatusItem[];
	setQueue: (queue: DownloadStatusItem[]) => void;
	addToQueue: (
		url: string,
		outputPath?: string,
		downloadVideo?: boolean,
		playlistTitle?: string,
	) => void;
	addToDownloading: (url: string) => void;
	progress: (url: string, type: StatusBucket, progress: string) => void;
	addToConverting: (url: string) => void;
	addToDone: (url: string) => void;
	addToErrors: (url: string, err?: unknown) => void;
}

function stepElement(
	url: string,
	currentNames: StatusBucket | readonly StatusBucket[],
	nextName: StatusBucket,
	extraData?: Partial<DownloadStatusItem>,
): void {
	const buckets = Array.isArray(currentNames)
		? currentNames
		: [currentNames as StatusBucket];

	for (const name of buckets) {
		const current = downloaderStatus[name as StatusBucket].find(
			(item) => item.url === url,
		);
		if (current !== undefined) {
			downloaderStatus[name as StatusBucket] = downloaderStatus[
				name as StatusBucket
			].filter((item) => item.url !== url);
			downloaderStatus[nextName].push({
				...current,
				...(extraData ?? {}),
			});
		}
	}
}

function serializeError(err: unknown): string {
	if (err instanceof Error) {
		return err.message;
	}
	if (typeof err === "string") {
		return err;
	}
	try {
		return JSON.stringify(err);
	} catch {
		return String(err);
	}
}

export const downloaderStatus: DownloaderStatus = {
	queue: [],
	downloading: [],
	converting: [],
	done: [],
	errors: [],

	setQueue(queue: DownloadStatusItem[]): void {
		downloaderStatus.queue = [...downloaderStatus.queue, ...(queue ?? [])];
	},

	addToQueue(
		url: string,
		outputPath?: string,
		downloadVideo = false,
		playlistTitle = "",
	): void {
		const exists =
			downloaderStatus.queue.some((item) => item.url === url) ||
			downloaderStatus.downloading.some((item) => item.url === url) ||
			downloaderStatus.converting.some((item) => item.url === url) ||
			downloaderStatus.done.some((item) => item.url === url);

		if (!exists) {
			downloaderStatus.queue.push({
				url,
				downloadDir: outputPath,
				downloadVideo,
				playlistTitle,
			});
		}
	},

	addToDownloading(url: string): void {
		stepElement(url, "queue", "downloading");
	},

	progress(url: string, type: StatusBucket, progress: string): void {
		console.log(`progress: ${url} ${progress}`);
		const current = downloaderStatus[type].find((item) => item.url === url);
		if (current) {
			current.progress = progress;
		}
	},

	addToConverting(url: string): void {
		console.log(`Converting mp3 for ${url}`);
		stepElement(url, ["converting", "downloading"], "converting");
	},

	addToDone(url: string): void {
		stepElement(url, ["converting", "downloading"], "done");
	},

	addToErrors(url: string, err?: unknown): void {
		const error = `Download error for ${url}: ${serializeError(err)}`;
		console.log(error);
		stepElement(url, ["queue", "downloading", "converting"], "errors", {
			error,
		});
	},
};

export default downloaderStatus;
