/**
 * A small parser for the inline Markdown that matters when toggling formats.
 *
 * It turns one block of text (a paragraph, list item, heading or quote) into a flat list of
 * tokens. Formatting markers are not tokens: they are the gaps between them. That makes a toggle
 * simple to reason about: change which marks each token carries, then write the gaps again.
 */

export type Mark = "bold" | "italic" | "strike" | "highlight";

/** The marks on a token, outermost first, each with the marker it was written with. */
export type Marks = Map<Mark, string>;

type TokenKind =
	/** One visible character. */
	| "text"
	/** One space or tab. */
	| "space"
	/** A line end, together with the list, quote or heading prefix of the next line. */
	| "break"
	/** Something that must stay whole: code, maths, a wikilink, a bare URL, an escape. */
	| "atom"
	/** The two halves of a Markdown link: `[` and `](url)`. */
	| "link-open"
	| "link-close"
	/** A table cell border. No format can cross it. */
	| "wall";

export interface Token {
	kind: TokenKind;
	from: number;
	to: number;
	marks: Marks;
	/** For link halves, the index of the other half. */
	pair: number;
}

export interface ParsedBlock {
	/** Where inline content starts, after any list, quote or heading prefix. */
	start: number;
	/** The length of each line's prefix. */
	prefixes: number[];
	tokens: Token[];
}

export const DEFAULT_MARKER: Record<Mark, string> = {
	bold: "**",
	italic: "*",
	strike: "~~",
	highlight: "==",
};

const LINE_PREFIX =
	/^[ \t]*(?:>[ \t]?)*(?:\[![^\]\n]+\][+-]?[ \t]*|\[\^[^\]\n]+\]:[ \t]*)?[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[^\]\n]\][ \t]+)?)?(?:#{1,6}[ \t]+)?/;

/** The part of a line before its inline content, such as `> `, `- [ ] `, `## ` or `[^1]: `. */
export function linePrefix(line: string): string {
	return LINE_PREFIX.exec(line)?.[0] ?? "";
}

const ATOMS = [
	/\\[!-/:-@[-`{-~]/y,
	/(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/y,
	/!?\[\[[^\]\n]+\]\]/y,
	/!\[[^\]\n]*\]\([^)\n]*\)/y,
	/\[\^[^\]\n]+\]/y,
	/\$\$[^$\n]+\$\$/y,
	/\$(?!\s)[^$\n]*[^$\s]\$(?!\d)/y,
	/%%[^\n]*?%%/y,
	/<(?:https?:[^>\s]*|\/?[a-zA-Z][^>\n]*)>/y,
	/https?:\/\/(?:(?!\*|==|~~)[^\s<>()[\]])+/y,
];

/** The title after a link's address, as in `[words](address "title")`. */
export const LINK_TITLE = /[ \t]+(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\((?:\\.|[^()\\\n])*\))/;

const LINK_LABEL = /\[((?:\\.|[^[\]\\\n])*)\]/;
/** First with a proper address and title, then with anything between the brackets. */
const LINK_ADDRESS = [/[ \t]*(?:<[^>\n]*>|(?:[^\s()]|\([^\s()]*\))*)/, /(?:[^()\n]|\([^()\n]*\))*/] as const;
const LINK = new RegExp(
	`${LINK_LABEL.source}\\((?:${LINK_ADDRESS[0].source}(?:${LINK_TITLE.source})?[ \\t]*|${LINK_ADDRESS[1].source})\\)`,
	"y",
);
const DELIMITER = /\*+|_+|~~|==/y;

const PUNCTUATION = /[\p{P}\p{S}]/u;
const WHITESPACE = /\s/;

export const isPunctuation = (char: string): boolean => PUNCTUATION.test(char);

interface Delimiter {
	char: string;
	/** Index of the first token after this run. */
	at: number;
	/** The part of the run that is still unused. */
	from: number;
	to: number;
	length: number;
	canOpen: boolean;
	canClose: boolean;
	active: boolean;
}

interface Span {
	mark: Mark;
	marker: string;
	/** Position of the opening marker, used to order nesting. */
	from: number;
	first: number;
	last: number;
}

function matchAt(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
	pattern.lastIndex = at;
	return pattern.exec(text);
}

function charBefore(text: string, at: number): string {
	if (at <= 0) return "\n";
	const low = text.charCodeAt(at - 1);
	return low >= 0xdc00 && low <= 0xdfff && at > 1 ? text.slice(at - 2, at) : text.charAt(at - 1);
}

function charAt(text: string, at: number): string {
	return at >= text.length ? "\n" : String.fromCodePoint(text.codePointAt(at) ?? 10);
}

/** CommonMark's flanking rules decide whether a run of markers can open or close a format. */
function readDelimiter(text: string, run: string, from: number, start: number, at: number): Delimiter {
	const to = from + run.length;
	const before = from <= start ? "\n" : charBefore(text, from);
	const after = charAt(text, to);
	const spaceBefore = WHITESPACE.test(before);
	const spaceAfter = WHITESPACE.test(after);
	const punctBefore = isPunctuation(before);
	const punctAfter = isPunctuation(after);
	const left = !spaceAfter && (!punctAfter || spaceBefore || punctBefore);
	const right = !spaceBefore && (!punctBefore || spaceAfter || punctAfter);
	const char = run.charAt(0);
	const underscore = char === "_";
	return {
		char,
		at,
		from,
		to,
		length: run.length,
		canOpen: underscore ? left && (!right || punctBefore) : left,
		canClose: underscore ? right && (!left || punctAfter) : right,
		active: true,
	};
}

/** Pairs up markers between two positions in the list, following CommonMark's algorithm. */
function pairDelimiters(delimiters: Delimiter[], firstIndex: number, spans: Span[]): void {
	for (let c = firstIndex; c < delimiters.length; c++) {
		const closer = delimiters[c];
		if (!closer?.canClose || !closer.active) continue;
		let o = c - 1;
		while (o >= firstIndex && closer.to > closer.from) {
			const opener = delimiters[o];
			if (!opener || !opener.active || !opener.canOpen || opener.char !== closer.char || opener.to === opener.from) {
				o--;
				continue;
			}
			const emphasis = closer.char === "*" || closer.char === "_";
			const ambiguous = opener.canClose || closer.canOpen;
			if (
				emphasis &&
				ambiguous &&
				(opener.length + closer.length) % 3 === 0 &&
				(opener.length % 3 !== 0 || closer.length % 3 !== 0)
			) {
				o--;
				continue;
			}
			const size = !emphasis || (opener.to - opener.from >= 2 && closer.to - closer.from >= 2) ? 2 : 1;
			const mark: Mark =
				closer.char === "~" ? "strike" : closer.char === "=" ? "highlight" : size === 2 ? "bold" : "italic";
			opener.to -= size;
			closer.from += size;
			spans.push({ mark, marker: closer.char.repeat(size), from: opener.to, first: opener.at, last: closer.at });
			// Anything left open between the two can no longer match.
			for (let i = o + 1; i < c; i++) {
				const between = delimiters[i];
				if (between) between.active = false;
			}
		}
	}
	for (let i = firstIndex; i < delimiters.length; i++) {
		const delimiter = delimiters[i];
		if (delimiter) delimiter.active = false;
	}
}

/**
 * Parses one block. `text` holds whole lines, joined with `\n`. In a table, `|` ends a cell.
 * `known` gives the prefix lengths when the caller has them, so content is not taken for a prefix.
 */
export function parseBlock(text: string, isTable = false, known?: readonly number[]): ParsedBlock {
	const prefixes: number[] = [];
	const prefixOf = (line: string): number => {
		const length = known?.[prefixes.length] ?? linePrefix(line).length;
		prefixes.push(length);
		return length;
	};
	const start = prefixOf(text);
	const tokens: Token[] = [];
	const delimiters: Delimiter[] = [];
	const spans: Span[] = [];
	const push = (kind: TokenKind, from: number, to: number): number =>
		tokens.push({ kind, from, to, marks: new Map(), pair: -1 }) - 1;

	let segment = 0;
	let link: { open: number; end: number; closeFrom: number; delimiters: number } | null = null;
	let at = start;

	while (at < text.length) {
		if (link && at === link.closeFrom) {
			pairDelimiters(delimiters, link.delimiters, spans);
			const close = push("link-close", at, link.end);
			const open = tokens[link.open];
			const closing = tokens[close];
			if (open && closing) {
				open.pair = close;
				closing.pair = link.open;
			}
			at = link.end;
			link = null;
			continue;
		}
		const char = text.charAt(at);
		if (char === "\n") {
			const next = text.indexOf("\n", at + 1);
			const line = text.slice(at + 1, next < 0 ? text.length : next);
			const end = at + 1 + prefixOf(line);
			push("break", at, end);
			at = end;
			continue;
		}
		if (char === " " || char === "\t") {
			push("space", at, ++at);
			continue;
		}
		if (isTable && char === "|") {
			pairDelimiters(delimiters, segment, spans);
			push("wall", at, ++at);
			segment = delimiters.length;
			continue;
		}
		if (/[\\`![$%<h]/.test(char)) {
			let atom: RegExpExecArray | null = null;
			for (const pattern of ATOMS) if ((atom = matchAt(pattern, text, at))) break;
			if (atom && (!link || at + atom[0].length <= link.closeFrom)) {
				push("atom", at, at + atom[0].length);
				at += atom[0].length;
				continue;
			}
			const found: RegExpExecArray | null = !link && char === "[" ? matchAt(LINK, text, at) : null;
			if (found?.[1]) {
				const open = push("link-open", at, at + 1);
				link = {
					open,
					end: at + found[0].length,
					closeFrom: at + 1 + found[1].length,
					delimiters: delimiters.length,
				};
				at++;
				continue;
			}
		}
		const run = matchAt(DELIMITER, text, at);
		if (run) {
			delimiters.push(readDelimiter(text, run[0], at, start, tokens.length));
			at += run[0].length;
			continue;
		}
		const size = charAt(text, at).length;
		push("text", at, at + size);
		at += size;
	}
	pairDelimiters(delimiters, segment, spans);

	// Outermost first, so each token lists its marks in nesting order.
	spans.sort((a, b) => a.from - b.from);
	for (const span of spans)
		for (let i = span.first; i < span.last; i++) {
			const token = tokens[i];
			if (token && !token.marks.has(span.mark)) token.marks.set(span.mark, span.marker);
		}

	return { start, prefixes, tokens: withLiterals(tokens, delimiters) };
}

/** Markers that matched nothing are ordinary characters, so they become text tokens. */
function withLiterals(tokens: Token[], delimiters: Delimiter[]): Token[] {
	const left = delimiters.filter((delimiter) => delimiter.to > delimiter.from);
	if (!left.length) return tokens;
	const result: Token[] = [];
	const moved: number[] = [];
	let next = 0;
	const addLiterals = (index: number) => {
		for (let run = left[next]; run && run.at === index; run = left[++next]) {
			const before = tokens[index - 1]?.marks;
			const after = tokens[index]?.marks;
			for (let at = run.from; at < run.to; at++) {
				const marks: Marks = new Map();
				before?.forEach((marker, mark) => after?.has(mark) && marks.set(mark, marker));
				result.push({ kind: "text", from: at, to: at + 1, marks, pair: -1 });
			}
		}
	};
	tokens.forEach((token, index) => {
		addLiterals(index);
		moved.push(result.push(token) - 1);
	});
	addLiterals(tokens.length);
	for (const token of result) if (token.pair >= 0) token.pair = moved[token.pair] ?? -1;
	return result;
}
