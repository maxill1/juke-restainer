import path from "path";

type Flag = "-w" | "-d" | "-p" | "-t" | "-c";
type ParsedArgs = Partial<Record<Flag, string>>;

export interface AppConfig {
	configPath: string;
	webPath: string;
	rootDir: string;
	downloadDir: string;
	port: number | string;
	token?: string;
	ext?: string[];
}

const VALID_FLAGS = new Set<Flag>(["-w", "-d", "-p", "-t", "-c"]);

const parseArgs = (args: string[] = process.argv.slice(2)): ParsedArgs => {
	const data: ParsedArgs = {};

	try {
		for (let index = 0; index < args.length; index++) {
			const item = args[index] as Flag;
			if (VALID_FLAGS.has(item)) {
				const value = args[index + 1];
				if (value !== undefined) {
					data[item] = value;
					console.error(`Found arg ${item} with value ${value}`);
					index++; // Salta il valore già consumato
				}
			}
		}
	} catch (error) {
		console.error("Error parsing arguments: ", error);
	}

	return data;
};

const loadConfig = (filePath: string): AppConfig => {
	const resolvedPath = path.resolve(process.cwd(), filePath);
	// eslint-disable-next-line @typescript-eslint/no-var-requires
	return require(resolvedPath) as AppConfig;
};

const cmdArgs = parseArgs();

const defaultConfigFile = "./config.json";
let configPath = "./";
let configFile = defaultConfigFile;

if (cmdArgs["-c"]) {
	configPath = `${cmdArgs["-c"]}/`;
	console.log("Found external config.json", configPath);
	configFile = path.join(configPath, "config.json");
}

let config: AppConfig;
try {
	config = loadConfig(configFile);
} catch (error) {
	console.log(`Error reading ${configFile}`, error);
	console.log("Fallback to default config.json");
	configFile = defaultConfigFile;
	config = loadConfig(configFile);
}

console.log("Config:", config);

config.configPath = configPath;
config.webPath = cmdArgs["-w"] ?? config.webPath;
config.rootDir = cmdArgs["-d"] ?? config.rootDir;
config.port = cmdArgs["-p"] ?? config.port;
config.token = cmdArgs["-t"] ?? config.token;
config.ext = config.ext ?? ["mp3", "ogg"];

export default config;
