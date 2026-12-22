import { describe, expect, test } from "vitest";
import type { AppConfig } from "../config-loader";
import Library from "./library";

const libraryRoot = "~";
const rootDir = `${libraryRoot}/music`;
const downloadDir = `${libraryRoot}/music/download`;

describe("Library", () => {
	const config: AppConfig = {
		configPath: ".",
		rootDir,
		downloadDir,
		webPath: "http://192.168.1.100/music",
		port: 3000,
		ext: ["mp3", "ogg"],
	};
	var handler = new Library(config);

	test("update", () => {
		const status = handler.update(true);
		expect(status.ok, status.message).toBeTruthy();

		/*
		handler.on("done", (message, indexDone, chunks) => {
			console.log(indexDone + "/" + chunks + " - " + message);

			if (indexDone === chunks) {
			    
			}
		});*/
	}, 60000);

	test("search", () => {
		const songs = handler.search("Heal");
		expect(songs.length, "No results").toBe(1);
	}, 60000);
});
