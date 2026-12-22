import express from "express";
import {
	checkAuth,
	clientErrorHandler,
	errorHandler,
	logErrors,
} from "./app-init.js";
import config, { type AppConfig } from "./config-loader.js";
import {
	type AllLibrary,
	bootstrap,
	createRouter,
	type DownloadStatus,
	type DownloadYt,
	type Find,
	type FindAlbum,
	type FindArtist,
	type FindFilename,
	type FindSongByTitle,
	type FindTitle,
	type RandomCount,
	type RandomSingle,
	type RebuildLibrary,
	type UpdateLibrary,
} from "./generated/generated.js";
import downloaderStatus from "./handlers/downloaderStatus.js";
import Library from "./handlers/library.js";
import YoutubeHandler from "./handlers/youtube-handler.js";

const find: Find = async ({ params }, respond) => {
	try {
		const keyword = params.keyword;
		console.log(`Searching all fields ${keyword}`);
		const data = library.searchAll(keyword);
		console.log(`Results for all fields ${keyword}`, data);
		return respond.with200().body({
			...data,
		});
	} catch (e) {
		console.error("Error generating random list:", e);
		return respond.withStatus(500).body({
			error: "Server error",
		});
	}
};

const findFilename: FindFilename = async ({ params }, respond) => {
	try {
		const fileName = params.fileName;
		console.log(`Searching fileName ${fileName}`);
		const data = library.file(fileName);
		console.log(`Results for fileName ${fileName}`, data);
		return respond.with200().body({
			...data,
		});
	} catch (e) {
		console.error("Error generating random list:", e);
		return respond.withStatus(500).body({
			error: "Server error",
		});
	}
};

const findArtist: FindArtist = async ({ params }, respond) => {
	try {
		const artist = params.artist;
		console.log(`Searching artist ${artist}`);
		const data = library.artist(artist);
		console.log(`Results for artist ${artist}`, data);
		return respond.with200().body(data);
	} catch (e) {
		console.error("Error generating random list:", e);
		return respond.withStatus(500).body({
			error: "Server error",
		});
	}
};

const findSongByTitle: FindSongByTitle = async ({ params }, respond) => {
	try {
		const title = params.title;
		console.log(`Searching title ${title}`);
		const data = library.title(title);
		console.log(`Results for title ${title}`, data);
		return respond.with200().body(data);
	} catch (e) {
		console.error("Error generating random list:", e);
		return respond.withStatus(500).body({
			error: "Server error",
		});
	}
};

const findTitle: FindTitle = async ({ params }, respond) => {
	try {
		const title = params.title;
		console.log(`Searching title ${title}`);
		const data = library.title(title);
		console.log(`Results for title ${title}`, data);
		return respond.with200().body(data);
	} catch (e) {
		console.error("Error generating random list:", e);
		return respond.withStatus(500).body({
			error: "Server error",
		});
	}
};

const findAlbum: FindAlbum = async ({ params }, respond) => {
	try {
		const album = params.album;
		console.log(`Searching album ${album}`);
		const data = library.album(album);
		console.log(`Results for album ${album}`, data);
		return respond.with200().body(data);
	} catch (e) {
		console.error("Error generating random list:", e);
		return respond.withStatus(500).body({
			error: "Server error",
		});
	}
};

const randomSingle: RandomSingle = async (_req, respond) => {
	try {
		const count = 1;
		console.log(`Random songs (${count})`);
		const data = library.random(count);
		console.log(`Results for random ${count}`, data);
		return respond.with200().body(data[0]);
	} catch (e) {
		console.error("Error generating random list:", e);
		return respond.withStatus(500).body({
			error: "Server error",
		});
	}
};

const randomCount: RandomCount = async ({ params }, respond) => {
	try {
		const count = params.count || 10;
		console.log(`Random songs (${count})`);
		const data = library.random(count);
		console.log(`Results for random ${count}`, data);
		return respond.with200().body(data);
	} catch (e) {
		console.error("Error generating random list:", e);
		return respond.withStatus(500).body({
			error: "Server error",
		});
	}
};

const allLibrary: AllLibrary = async (_req, respond) => {
	try {
		console.log("Requested full library");
		const data = library.all();
		return respond.with200().body({
			...data,
		});
	} catch (e) {
		console.error("Error requesting full library:", e);
		return respond.withStatus(500).body({
			error: "Server error",
		});
	}
};

const updateLibrary: UpdateLibrary = async (_req, respond) => {
	try {
		console.log("Requesting library update");
		library.update();
		return respond
			.with200()
			.body({ status: "ok", message: "Library update queued" });
	} catch (e) {
		console.error("Error rebuilding library:", e);
		return respond.withStatus(500).body({
			error: "Server error",
		});
	}
};

const rebuildLibrary: RebuildLibrary = async (_req, respond) => {
	try {
		console.log("Requested full library");
		library.drop();
		return respond.with200().body({ status: "ok", message: "Library rebuilt" });
	} catch (e) {
		console.error("Error rebuilding library:", e);
		return respond.withStatus(500).body({
			error: "Server error",
		});
	}
};

const downloadYt: DownloadYt = async ({ body }, respond) => {
	const downloadDir = appConfig.downloadDir ?? appConfig.rootDir;

	const toDownload = body.list ?? [];

	if (toDownload.length === 0) {
		return respond.with400().body({
			error: `Bad request`,
		});
	} else {
		console.log(`Downloading ${JSON.stringify(body.list)}`);

		try {
			const handler = YoutubeHandler(downloadDir);

			const expectedResults = await handler.analize(body.list);

			for (let index = 0; index < body.list.length; index++) {
				const url = body.list[index];
				handler.start(url, (fileInfo) => {
					//library add
					library.parseAndAdd(fileInfo.downloadDir).then(
						(_data) => {
							console.log(`Added to library: ${fileInfo.downloadDir}`);
						},
						(err) => {
							console.log(
								`Error adding to library ${fileInfo.downloadDir} : ${err.message}`,
							);
						},
					);
				});
			}

			const message = `Download of ${expectedResults.list?.length} url started. Expecting ${expectedResults.videoCount} videos${expectedResults.playlistCount > 0 ? ` (${expectedResults.playlistCount} playlists)` : ""}.`;
			console.log(message);
			return respond.with202().body({
				status: "queued",
				message: message,
			});
		} catch (e) {
			return respond.with400().body({
				error: String(e),
			});
		}
	}
};

const downloadStatus: DownloadStatus = async (_req, respond) => {
	const { queue, downloading, done, errors } = downloaderStatus;
	try {
		const data = {
			done: done.length,
			errors: errors.length,
			downloading: downloading.length,
			queue: queue.length,
			lists: {
				done: done?.map((e) => e.url),
				errors: errors?.map((e) => e.url),
				downloading: downloading?.map((e) => e.url),
				queue: queue?.map((e) => e.url),
			},
		};
		console.log(`Download status ${JSON.stringify(data)} `);
		return respond.with200().body(data);
	} catch (e) {
		console.error("Error checking download status:", e);
		return respond.withStatus(500).body({
			error: "Server error",
		});
	}
};

let appConfig: AppConfig;
let library: Library;
try {
	const app = express();
	app.use(express.json());

	console.log("Creating routes... ");
	const router = createRouter({
		find,
		findFilename,
		findArtist,
		findSongByTitle,
		findTitle,
		findAlbum,
		randomSingle,
		randomCount,
		allLibrary,
		updateLibrary,
		rebuildLibrary,
		downloadYt,
		downloadStatus,
	});

	appConfig = config;

	console.log("Configuring library... ");
	library = new Library(appConfig);
	library.on("done", (message, indexDone, chunks) => {
		console.log(`${indexDone}/${chunks} - ${message}`);
		if (indexDone === chunks) {
			console.log("UPDATE COMPLETED!");
		}
	});

	console.log("Library ready.");

	console.log("Launching server... ");
	bootstrap({
		router,
		port: Number(process.env.PORT ?? 3000),
	}).then(({ app }) => {
		console.log("Configuring server");
		app.use(logErrors);
		app.use(checkAuth);
		app.use(clientErrorHandler);
		app.use(errorHandler);

		console.log("Server up and running");
	});
} catch (error) {
	console.log(`Error starting up application:`, error);
	process.exit(1);
}
