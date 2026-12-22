import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";

export type OnConvertEnd = (mp3Path: string) => void;
export type OnProcessClose = (code: number | null) => void;

export class Mp3Converter {
	private readonly ffmpegBin: string;

	constructor(ffmpegBin?: string) {
		const resolvedBin = ffmpegBin ?? (ffmpegPath as string | null);
		if (!resolvedBin) {
			throw new Error(
				"FFMPEG binary path not found (ffmpeg-static returned null)",
			);
		}
		this.ffmpegBin = resolvedBin;

		// Debug iniziale
		console.log(`FFMPEG location: ${this.ffmpegBin}`);
		this.execute(this.ffmpegBin, ["-version"]);
	}

	private execute(
		processName: string,
		processArgs: string[],
		onClose?: OnProcessClose,
	): void {
		const handleClose: OnProcessClose =
			onClose ??
			((code) => {
				if (code === 0) {
					console.log(`${processName} done.`);
				} else {
					console.error(
						`Process ${processName} exited with status code: ${code}`,
					);
				}
			});

		const child = spawn(processName, processArgs);

		child.stdout.on("data", (data: Buffer) => {
			console.log(`stdout: ${data.toString()}`);
		});

		child.stderr.on("data", (data: Buffer) => {
			console.error(`stderr: ${data.toString()}`);
		});

		child.on("close", handleClose);
	}

	public convert(input: string, onEnd?: OnConvertEnd): void {
		const parsed = path.parse(input);
		const mp3 = path.join(parsed.dir, `${parsed.name}.mp3`);

		const ffmpegArgs = ["-y", "-i", input, "-acodec", "libmp3lame", mp3];

		this.execute(this.ffmpegBin, ffmpegArgs, (code) => {
			if (code !== 0) {
				console.log(`Error converting ${input}: exited with code ${code}`);
				return;
			}

			console.log(`Mp3 converted: ${mp3}`);
			if (onEnd) {
				onEnd(mp3);
			}

			try {
				fs.unlinkSync(input);
				console.log("Successfully deleted the opus file.");
			} catch (err) {
				console.error(`Failed to delete source file ${input}:`, err);
			}
		});
	}
}

export default Mp3Converter;
