const NOISE_PHRASES: readonly string[] = ["Official Music Video"];

const NOISE_WORDS: readonly string[] = ["hq", "amv", "!!", '"', "()"];

const ISO_FILTER_REGEX =
	/[\u0020-\u007E\u00A0¤§¨­°´¸ÁÂÄÇÉËÍÎÓÔÖ×ÚÜÝßáâäçéëíîóôö÷úüýĂ-ćČ-đĘ-ěĹĺĽľŁ-ńŇňŐőŔŕŘ-śŞ-ťŮ-űŹ-žˇ˘˙˛˝!?\-()]+/gm;

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface StringUtils {
	cleanupTitle: (originalTitle?: string, onlyIso?: boolean) => string;
}

export const stringutils: StringUtils = {
	cleanupTitle(originalTitle = "", onlyIso = true): string {
		if (!originalTitle) {
			return "";
		}

		let title = originalTitle
			.replace(/\[.+?]/gm, " ")
			.replace(/\(.+?\)/gm, " ");

		const rawTokens = onlyIso
			? title.match(ISO_FILTER_REGEX)
			: title.split(/\s+/);

		const words = (rawTokens ?? []).filter(
			(word) => !NOISE_WORDS.includes(word.toLocaleLowerCase()),
		);

		title = words.join(" ");
		title = title.replace(/"/g, "");
		title = title.replace(/[\\/]/g, "-");
		title = title.replace(/&/g, "and");

		for (const phrase of NOISE_PHRASES) {
			const phraseRegex = new RegExp(escapeRegExp(phrase), "gi");
			title = title.replace(phraseRegex, " ");
		}

		// Collassa spazi multipli in un singolo spazio
		title = title.replace(/\s{2,}/g, " ");

		// Accorcia titoli molto lunghi mantenendo il pattern "Artista - Titolo" se presente
		if (title.length > 60) {
			const found = title.match(/(.+) - ([A-Za-z ]+)/);
			title = found?.[0] ?? title;
		}

		return title.trim();
	},
};

export default stringutils;
