import { expect, test } from "vitest";
import YoutubeHandler from "./youtube-handler";

test("start", () => {
	const downloadDir = "~/Download";
	//single file
	YoutubeHandler(downloadDir).start("https://www.youtube.com/watch?v=x");

	//playlist
	YoutubeHandler(downloadDir).start(
		"https://www.youtube.com/playlist?list=XXXXX",
	);

	//expect(sum(1, 2)).toBe(3)
});
