import type { ChangeSpec, Text } from "@codemirror/state";
import { DEFAULT_MARKER, isPunctuation, linePrefix, LINK_TITLE, parseBlock, type Mark, type ParsedBlock, type Token } from "./inline-parse";

export type FormatState = "on" | "off" | "mixed";

/** What a line holds. Code (which includes maths) and properties are left alone; no format crosses a table cell. */
export type LineKind = "text" | "table" | "code" | "properties";
export type ReadLine = (lineFrom: number) => LineKind;

interface Block {
	from: number;
	text: string;
	table: boolean;
}

const RULE = /^[ \t]*(?:>[ \t]?)*(?:([-*_])[ \t]*(?:\1[ \t]*){2,}|[-:| \t]*\|[-:| \t]*)$/;
const HEADING = /^[ \t]*(?:>[ \t]?)*#{1,6}[ \t]/;
const LIST_ITEM = /^[ \t]*(?:>[ \t]?)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]/;
const FOOTNOTE = /^[ \t]*(?:>[ \t]?)*\[\^[^\]\n]+\]:[ \t]*/;
/** The address that `[words][name]` links use, on a line of its own: `[name]: address "title"`. */
const DEFINITION = new RegExp(
	/^[ \t]*(?:>[ \t]?)*\[(?!\^)(?:\\.|[^[\]\\])+\]:[ \t]*(?:<[^>]*>|[^\s<]\S*)/.source + `(?:${LINK_TITLE.source})?[ \\t]*$`,
);
const CALLOUT = /^[ \t]*(?:>[ \t]?)+\[![^\]]+\]/;
/** The name that `[[Note#^name]]` links to. It only works at the very end of a block. */
const BLOCK_ID = /(?<!\S)\^[A-Za-z0-9-]+[ \t]*$/;
/** Text that starts a code or maths block. */
const FENCE = /^(?:~{3}|`{3,}[^`]*$|\$\$(?!.*\$\$))/;
/** Text that is only a marker: an empty bullet or heading, or a horizontal line in a list. */
const BARE = /^(?:-|-{3,}|[+*]|#{1,6})[ \t]*$/;
/** Text that turns the line above it into a heading. */
const UNDERLINE = /^(?:=+|-+)[ \t]*$/;
const quoteDepth = (line: string): number => /^[ \t]*(?:>[ \t]?)*/.exec(line)?.[0].replace(/[^>]/g, "").length ?? 0;
const isBlank = (line: string): boolean => /^[ \t>]*$/.test(line);

/** Paragraphs longer than this are read from the selected line only, to bound the work. */
const MAX_LOOKBACK = 100;

/** Whether `line` continues the paragraph that `previous` belongs to. */
function continues(previous: string, line: string): boolean {
	return !(
		isBlank(previous) ||
		isBlank(line) ||
		RULE.test(previous) ||
		RULE.test(line) ||
		HEADING.test(previous) ||
		HEADING.test(line) ||
		LIST_ITEM.test(line) ||
		FOOTNOTE.test(line) ||
		CALLOUT.test(previous) ||
		DEFINITION.test(previous) ||
		quoteDepth(previous) !== quoteDepth(line)
	);
}

/** The whole blocks that the range touches, because a format can start on an earlier line. */
function blocksIn(doc: Text, from: number, to: number, read: ReadLine): Block[] {
	const blocks: Block[] = [];
	let line = doc.lineAt(from);
	for (let i = 0; i < MAX_LOOKBACK && line.number > 1; i++) {
		const previous = doc.line(line.number - 1);
		if (!continues(previous.text, line.text) || read(line.from) !== "text" || read(previous.from) !== "text") break;
		line = previous;
	}
	for (;;) {
		const kind = read(line.from);
		const block: Block = { from: line.from, text: line.text, table: kind === "table" };
		const usable =
			(kind === "text" || kind === "table") && !isBlank(line.text) && !RULE.test(line.text) && !DEFINITION.test(line.text);
		while (usable && kind === "text" && line.number < doc.lines) {
			const next = doc.line(line.number + 1);
			if (!continues(line.text, next.text) || read(next.from) !== "text") break;
			// `[name]: address` is ordinary text in the middle of a paragraph, but not in a footnote.
			if (FOOTNOTE.test(block.text) && DEFINITION.test(next.text)) break;
			block.text += "\n" + next.text;
			line = next;
		}
		if (!block.table) block.text = block.text.replace(BLOCK_ID, "");
		if (usable && block.text) blocks.push(block);
		if (line.to >= to || line.number >= doc.lines) return blocks;
		line = doc.line(line.number + 1);
	}
}

const isContent = (token: Token | undefined): boolean => token?.kind === "text" || token?.kind === "atom";
const isGap = (token: Token | undefined): boolean => token?.kind === "space" || token?.kind === "break";

/** The tokens covered by a range, without spaces at either end. */
function selectedTokens(tokens: Token[], from: number, to: number): [number, number] | null {
	let first = -1;
	let last = -1;
	tokens.forEach((token, index) => {
		if (token.to <= from || token.from >= to || isGap(token)) return;
		if (first < 0) first = index;
		last = index;
	});
	for (let i = first; i >= 0 && i <= last; i++) {
		const token = tokens[i];
		if (!token || !isContent(token)) continue;
		// Half a code span or link target cannot be formatted on its own.
		const inside = token.kind === "atom" && token.from < from && token.to > to;
		return inside ? null : [first, last];
	}
	return null;
}

interface Target {
	block: Block;
	parsed: ParsedBlock;
	first: number;
	last: number;
}

function findTargets(doc: Text, from: number, to: number, read: ReadLine): Target[] {
	const targets: Target[] = [];
	for (const block of blocksIn(doc, from, to, read)) {
		const parsed = parseBlock(block.text, block.table);
		const range = selectedTokens(parsed.tokens, from - block.from, to - block.from);
		if (range) targets.push({ block, parsed, first: range[0], last: range[1] });
	}
	return targets;
}

/** True when a marker between this token and its neighbour would touch both punctuation and a letter. */
function isStuckPunctuation(tokens: Token[], source: string, index: number, neighbour: number): boolean {
	const token = tokens[index];
	const other = tokens[neighbour];
	return (
		token?.kind === "text" &&
		other?.kind === "text" &&
		isPunctuation(source.slice(token.from, token.to)) &&
		!isPunctuation(source.slice(other.from, other.to))
	);
}

/**
 * The selected tokens that decide a button's state. In `foo(**bar**)baz` with `(bar)` selected,
 * the brackets cannot be bold, so they should not make the button say "mixed".
 */
function decidingRange({ block, parsed: { tokens }, first, last }: Target, mark: Mark): [number, number] {
	const skippable = (index: number, step: number) =>
		!tokens[index]?.marks.has(mark) && isStuckPunctuation(tokens, block.text, index, index + step);
	const from = first < last && skippable(first, -1) ? first + 1 : first;
	const to = from < last && skippable(last, 1) ? last - 1 : last;
	return [from, to];
}

function stateOf(targets: Target[], mark: Mark): FormatState {
	let on = false;
	let off = false;
	for (const target of targets) {
		const [first, last] = decidingRange(target, mark);
		for (let i = first; i <= last; i++) {
			const token = target.parsed.tokens[i];
			if (!token || !isContent(token)) continue;
			if (token.marks.has(mark)) on = true;
			else off = true;
			if (on && off) return "mixed";
		}
	}
	return on ? "on" : "off";
}

/** Whether the selected text carries each format: all of it, none of it, or some. */
export function inlineStates(doc: Text, from: number, to: number, read: ReadLine): Record<Mark, FormatState> {
	const targets = findTargets(doc, from, to, read);
	return {
		bold: stateOf(targets, "bold"),
		italic: stateOf(targets, "italic"),
		strike: stateOf(targets, "strike"),
		highlight: stateOf(targets, "highlight"),
	};
}

/**
 * Turns a format on or off for the selected text only. If any of it lacks the format, all of it
 * gets the format. Returns null when there is nothing to change.
 */
export function toggleInline(doc: Text, from: number, to: number, mark: Mark, read: ReadLine): ChangeSpec[] | null {
	const targets = findTargets(doc, from, to, read);
	if (!targets.length) return null;
	const add = stateOf(targets, mark) !== "on";
	const changes = targets.flatMap((target) => editBlock(target, mark, add));
	return changes.length ? changes : null;
}

const cloneTokens = (tokens: Token[]): Token[] => tokens.map((token) => ({ ...token, marks: new Map(token.marks) }));

function setMark(tokens: Token[], first: number, last: number, mark: Mark, add: boolean): void {
	const markerFor = (token: Token) => token.marks.get(mark) ?? DEFAULT_MARKER[mark];
	for (let i = first; i <= last; i++) {
		const token = tokens[i];
		if (!token || token.kind === "wall") continue;
		if (!add) token.marks.delete(mark);
		else if (token.kind !== "break") token.marks.set(mark, markerFor(token));
	}
	if (add)
		// `**a** b` with b made bold reads better as `**a b**` than `**a** **b**`.
		for (const step of [-1, 1]) {
			const edge = step < 0 ? first : last;
			let i = edge + step;
			while (tokens[i]?.kind === "space") i += step;
			if (i === edge + step || !tokens[i]?.marks.has(mark)) continue;
			for (let gap = edge + step; gap !== i; gap += step) tokens[gap]?.marks.set(mark, DEFAULT_MARKER[mark]);
		}
	// A format goes round a whole link or stays inside its text. It cannot cross a bracket.
	tokens.forEach((open, index) => {
		if (open.kind !== "link-open" || open.pair < 0) return;
		const link = tokens.slice(index, open.pair + 1);
		if (link.every((token) => isGap(token) || token.marks.has(mark))) return;
		open.marks.delete(mark);
		tokens[open.pair]?.marks.delete(mark);
	});
}

/** One stretch of formatted text, and the marker it was first written with. */
interface Run {
	mark: Mark;
	original: string;
	/** Token indexes; `to` is exclusive. */
	from: number;
	to: number;
}

/** Splits the tokens' marks into properly nested runs, in the order their markers are written. */
function nestRuns(tokens: Token[]): { runs: Run[]; order: { gap: number; run: Run }[] } {
	const runs: Run[] = [];
	const order: { gap: number; run: Run }[] = [];
	const runEnd = (mark: Mark, from: number, limit: number): number => {
		let end = from;
		while (end < limit && tokens[end]?.marks.has(mark)) end++;
		while (end > from && isGap(tokens[end - 1])) end--;
		return end;
	};
	const visit = (from: number, limit: number, open: ReadonlySet<Mark>): void => {
		let at = from;
		while (at < limit) {
			const token = tokens[at];
			let best: Run | null = null;
			if (token && !isGap(token))
				for (const [mark, original] of token.marks) {
					if (open.has(mark)) continue;
					const to = runEnd(mark, at, limit);
					if (!best || to > best.to) best = { mark, original, from: at, to };
				}
			if (!best) {
				at++;
				continue;
			}
			runs.push(best);
			order.push({ gap: at, run: best });
			visit(at, best.to, new Set(open).add(best.mark));
			order.push({ gap: best.to, run: best });
			at = best.to;
		}
	};
	visit(0, tokens.length, new Set());
	return { runs, order };
}

/**
 * Obsidian's Reading view does not follow CommonMark for `***one** two*` or `**a***b*`: it loses
 * the italics. Writing them as `_**one** two_` and `**a**_b_` works in every view.
 */
function needsUnderscore(run: Run, runs: Run[]): boolean {
	return (
		run.mark === "italic" &&
		runs.some(({ mark, from, to }) => {
			if (mark !== "bold") return false;
			const inside = from >= run.from && to <= run.to;
			return (inside && (from === run.from) !== (to === run.to)) || from === run.to || to === run.from;
		})
	);
}

type MarkerStyle = (run: Run, underscore: boolean) => string;

const STYLES: MarkerStyle[] = [
	(run, underscore) => (underscore ? "_" : run.original),
	(run, underscore) => (underscore ? "_" : DEFAULT_MARKER[run.mark]),
	(run) => run.original,
	(run) => DEFAULT_MARKER[run.mark],
	(run) => (run.mark === "italic" ? "_" : DEFAULT_MARKER[run.mark]),
];

/** Writes the markers that belong before each token, and after the last one. */
function writeGaps(tokens: Token[], original: Token[], style: MarkerStyle): string[] {
	const gaps = new Array<string>(tokens.length + 1).fill("");
	const { runs, order } = nestRuns(tokens);
	// Text elsewhere in the paragraph that was already written that way is not ours to change.
	const before = nestRuns(original).runs;
	const existed = (run: Run) =>
		before.some((old) => old.from === run.from && old.to === run.to && needsUnderscore(old, before));
	const markers = new Map(runs.map((run) => [run, style(run, needsUnderscore(run, runs) && !existed(run))]));
	for (const { gap, run } of order) gaps[gap] += markers.get(run) ?? "";
	return gaps;
}

/**
 * `foo**(bar)**baz` is not bold in Markdown, because a marker between a letter and punctuation
 * does not count. Moving the marker past the punctuation gives `foo(**bar**)baz`, which is.
 */
function shrinkPastPunctuation(tokens: Token[], source: string, mark: Mark): Token[] {
	const result = cloneTokens(tokens);
	const has = (index: number) => tokens[index]?.marks.has(mark) ?? false;
	const drop = (edge: number, step: number) => {
		if (!isStuckPunctuation(tokens, source, edge, edge - step)) return;
		for (let i = edge; has(i); i += step) {
			const token = tokens[i];
			if (token?.kind !== "text" || !isPunctuation(source.slice(token.from, token.to))) return;
			result[i]?.marks.delete(mark);
		}
	};
	tokens.forEach((_token, index) => {
		if (!has(index)) return;
		if (!has(index - 1)) drop(index, 1);
		if (!has(index + 1)) drop(index, -1);
	});
	return result;
}

function rebuild(source: string, start: number, tokens: Token[], gaps: string[]): string {
	return source.slice(0, start) + tokens.map((token, i) => gaps[i] + source.slice(token.from, token.to)).join("") + gaps[tokens.length];
}

/** Whether a line of the new text would become a different kind of block, as `~~~` starts a code block. */
function opensBlock(text: string, before: string): boolean {
	const opens = (line: string, index: number): boolean => {
		if (RULE.test(line) || isBlank(line)) return true;
		const prefix = linePrefix(line);
		const rest = line.slice(prefix.length);
		if (/#[ \t]+$/.test(prefix)) return false;
		if (FENCE.test(rest) || BARE.test(rest)) return true;
		if (index && UNDERLINE.test(rest)) return true;
		if (index && !FOOTNOTE.test(text)) return false;
		// `**[Note]: done**` would vanish from Reading view. One with an address was a definition before.
		return DEFINITION.test(rest) && !/[:/.#<]/.test(rest.slice(rest.indexOf("]:") + 2));
	};
	const old = before.split("\n");
	return text.split("\n").some((line, index) => opens(line, index) && !opens(old[index] ?? "", index));
}

/** Reads the new text back and checks that every character ended up with the intended formats. */
function readsBackAs(text: string, { block, parsed }: Target, wanted: Token[]): boolean {
	if (opensBlock(text, block.text)) return false;
	// Without its markers, `**1. One**` starts like a list item, but it is still the same text.
	const { tokens } = parseBlock(text, block.table, parsed.prefixes);
	return (
		tokens.length === wanted.length &&
		tokens.every((token, index) => {
			const other = wanted[index];
			if (!other || other.kind !== token.kind) return false;
			if (!isContent(token)) return true;
			return other.marks.size === token.marks.size && [...other.marks.keys()].every((mark) => token.marks.has(mark));
		})
	);
}

function editBlock(target: Target, mark: Mark, add: boolean): ChangeSpec[] {
	const { block, parsed, first, last } = target;
	const { start, tokens } = parsed;
	const wanted = cloneTokens(tokens);
	setMark(wanted, first, last, mark, add);

	for (const candidate of [wanted, shrinkPastPunctuation(wanted, block.text, mark)])
		for (const style of STYLES) {
			const gaps = writeGaps(candidate, tokens, style);
			if (readsBackAs(rebuild(block.text, start, candidate, gaps), target, candidate))
				return gapChanges(block, start, tokens, gaps);
		}
	// Leaving the text alone is better than writing markers that do not work.
	return [];
}

function gapChanges(block: Block, start: number, tokens: Token[], gaps: string[]): ChangeSpec[] {
	const changes: ChangeSpec[] = [];
	gaps.forEach((gap, index) => {
		const from = index ? (tokens[index - 1]?.to ?? start) : start;
		const to = tokens[index]?.from ?? block.text.length;
		const old = block.text.slice(from, to);
		if (old === gap) return;
		const base = block.from;
		// Prefer a pure insertion, so the selection keeps its place inside the markers.
		if (gap.endsWith(old)) changes.push({ from: base + from, insert: gap.slice(0, gap.length - old.length) });
		else if (gap.startsWith(old)) changes.push({ from: base + to, insert: gap.slice(old.length) });
		else changes.push({ from: base + from, to: base + to, insert: gap });
	});
	return changes;
}

/**
 * The range without the line breaks at its ends. Selecting a line with Shift+Down also selects the
 * break after it, which puts the end on the next line.
 */
export function trimBreaks(doc: Text, from: number, to: number): { from: number; to: number } {
	while (to > from && to === doc.lineAt(to).from) to--;
	while (from < to && from === doc.lineAt(from).to) from++;
	return { from, to };
}

/** Which formats would break something in the selected lines. */
export interface Unsafe {
	heading: boolean;
	quote: boolean;
	code: boolean;
}

/** Lines whose kind matters: those that can be part of a table, or of code or maths. */
const MAYBE_SPECIAL = /[|`~$]|^[ \t>]*(?: {4}|\t)/;
/** Lines that can be a rule, a footnote, a link definition, a callout title or a block ID. */
const MAYBE_STRUCTURE = /^[ \t>]*[-*_[|:]|\^/;

/**
 * Obsidian's commands for these three write to selected lines that they would break. A heading marker
 * breaks a table row or a line of code, and backticks break a footnote or a block ID. In Source mode
 * all three break the note's properties. Inline code does leave tables and code blocks alone.
 */
export function unsafeFormats(doc: Text, from: number, to: number, read: ReadLine): Unsafe {
	const first = doc.lineAt(from);
	const last = doc.lineAt(to);
	const unsafe: Unsafe = { heading: false, quote: false, code: false };
	const isCode = (number: number) => number >= 1 && number <= doc.lines && read(doc.line(number).from) === "code";
	// Quoting a whole code block is fine, but not part of one.
	if (isCode(first.number) && isCode(first.number - 1)) unsafe.quote = true;
	if (isCode(last.number) && isCode(last.number + 1)) unsafe.quote = true;
	let at = first.from;
	for (const text of doc.iterLines(first.number, last.number + 1)) {
		const maybe = at === first.from || at === last.from || MAYBE_SPECIAL.test(text) || MAYBE_STRUCTURE.test(text);
		const kind = maybe ? read(at) : "text";
		if (kind === "properties") unsafe.heading = unsafe.quote = unsafe.code = true;
		else if (kind === "table") unsafe.heading = unsafe.quote = true;
		else if (kind === "code") unsafe.heading = true;
		else if (kind === "text" && MAYBE_STRUCTURE.test(text)) {
			const note = FOOTNOTE.exec(text)?.[0].length ?? 0;
			const id = BLOCK_ID.exec(text)?.index ?? -1;
			const whole = RULE.test(text) || DEFINITION.test(text);
			if (whole || note || CALLOUT.test(text) || (id >= 0 && isBlank(text.slice(0, id)))) unsafe.heading = true;
			if (whole || (note && from < at + note) || (id >= 0 && to > at + id)) unsafe.code = true;
		}
		if (unsafe.heading && unsafe.quote && unsafe.code) break;
		at += text.length + 1;
	}
	return unsafe;
}

export interface BlockStates {
	/** The heading level shared by every selected line, 0 for none, or null when they differ. */
	heading: number | null;
	quote: FormatState;
}

/** Heading level and quote state of the selected lines. Blank lines are ignored. */
export function blockStates(doc: Text, from: number, to: number): BlockStates {
	let heading: number | null | undefined;
	let quoted = false;
	let plain = false;
	for (let line = doc.lineAt(from); ; line = doc.line(line.number + 1)) {
		if (!isBlank(line.text)) {
			const level = HEADING.test(line.text) ? (/#{1,6}/.exec(linePrefix(line.text))?.[0].length ?? 0) : 0;
			heading = heading === undefined || heading === level ? level : null;
			if (quoteDepth(line.text)) quoted = true;
			else plain = true;
		}
		if (line.to >= to || line.number >= doc.lines) break;
	}
	return { heading: heading ?? (heading === null ? null : 0), quote: quoted ? (plain ? "mixed" : "on") : "off" };
}

export interface LinkTarget {
	/** The range to replace. */
	from: number;
	to: number;
	label: string;
	/** The current address, or `[[note]]` for a note link. Empty when there is no link yet. */
	address: string;
	exists: boolean;
	/** The title after the address, with the space before it. */
	title?: string;
	/** Inside a table, where `|` has to be written as `\|`. */
	table: boolean;
}

const ADDRESS_AND_TITLE = new RegExp(`^[ \\t]*(<[^>]*>|\\S*?)(${LINK_TITLE.source})?[ \\t]*$`);
const NOTE_LINK = /^\[\[([^\]|\\]+)(?:\\?\|([^\]]*))?\]\]$/;

/** The link the selection touches, or the text that would become one. Null across blocks. */
export function linkTarget(doc: Text, from: number, to: number, read: ReadLine): LinkTarget | null {
	const block = blocksIn(doc, from, to, read);
	const only = block[0];
	if (!only || block.length > 1) return null;
	const { text, from: base, table } = only;
	const parsed = parseBlock(text, table);
	const { tokens } = parsed;
	const a = from - base;
	const b = to - base;
	for (const token of tokens) {
		const note = token.kind === "atom" ? NOTE_LINK.exec(text.slice(token.from, token.to)) : null;
		const close = token.kind === "link-open" ? tokens[token.pair] : undefined;
		const end = close?.to ?? token.to;
		if ((!note && !close) || end <= a || token.from >= b) continue;
		// Links cannot nest, so a selection that runs past the link has no single target.
		if (a < token.from || b > end) return null;
		const link = { from: base + token.from, to: base + end, exists: true, table };
		if (note?.[1]) return { ...link, label: note[2] ?? note[1], address: `[[${note[1]}]]` };
		if (close) {
			const inside = text.slice(close.from + 2, close.to - 1);
			const [, address = inside.trim(), title] = ADDRESS_AND_TITLE.exec(inside) ?? [];
			return { ...link, label: text.slice(token.to, close.from), address: address.replace(/^<(.*)>$/, "$1"), title };
		}
	}
	const range = selectedTokens(tokens, a, b);
	const first = tokens[range?.[0] ?? -1];
	const last = tokens[range?.[1] ?? -1];
	if (!range || !first || !last) return null;
	if (tokens.slice(range[0], range[1] + 1).some(({ kind }) => kind === "break" || kind === "wall")) return null;
	// Prefer the words without their markers: `**[word](url)**` rather than `[**word**](url)`.
	const start = Math.max(a, parsed.start);
	const raw = text.slice(start, b);
	const lead = raw.length - raw.trimStart().length;
	for (const [x, y] of [
		[first.from, last.to],
		[start + lead, start + raw.trimEnd().length],
	] as const)
		if (canWrap(only, tokens, x, y))
			return { from: base + x, to: base + y, label: text.slice(x, y), address: "", exists: false, table };
	return null;
}

/** Whether a link round this range keeps every format as it is, unlike `wo[rd** x](url)`. */
function canWrap({ text, table }: Block, tokens: Token[], from: number, to: number): boolean {
	const linked = parseBlock(`${text.slice(0, from)}[${text.slice(from, to)}](u)${text.slice(to)}`, table).tokens;
	const plain = linked.filter((token) => token.kind !== "link-open" && token.kind !== "link-close");
	const marks = (token: Token | undefined) => [...(token?.marks.keys() ?? [])].join();
	return (
		plain.length === tokens.length &&
		linked.length === tokens.length + 2 &&
		plain.every((token, i) => marks(token) === marks(tokens[i]))
	);
}

/** True when text would show markers literally as the name of a note link. */
export function hasMarkup(label: string): boolean {
	const { start, tokens } = parseBlock(label);
	const visible = tokens.reduce((sum, { from, to }) => sum + to - from, 0);
	return start > 0 || visible !== label.length || /[[\]|]/.test(label) || tokens.some(({ kind }) => kind === "atom");
}

/** Protects characters that would end a link early. */
export function formatPath(path: string): string {
	return /[\s()<>]/.test(path) ? `<${path.replace(/[<>]/g, encodeURIComponent)}>` : path;
}

const DOMAIN = /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}([/?#:]|$)/i;
/** Files that Obsidian can open, and other common ones. `report.pdf` is a file, not a web address. */
const FILE =
	/^[^/?:#]+\.(?:md|canvas|base|pdf|avif|bmp|gif|jpe?g|png|svg|webp|flac|m4a|mp3|ogg|wav|webm|3gp|mkv|mov|mp4|ogv|csv|docx?|epub|html?|json|pptx?|txt|xlsx?|zip)(?:#.*)?$/i;

/** The start of a web address with a common ending, as in `github.com/user/README.md`. */
const WEBSITE = /^[\w.-]+\.(?:com|org|net|edu|gov|io|dev|app|ai|co|me|info|blog|site|eu|uk|de|fr|nl|in|sg|au|ca)[/:]/i;

/** Whether an address names a file, going by its extension. A note can be in a folder such as `my.notes/`. */
export const isFileName = (address: string): boolean =>
	FILE.test(address) || (/\.md(?:#.*)?$/i.test(address) && !WEBSITE.test(address));

/** Adds `https://` to bare domains and protects characters that would end the link early. */
export function formatUrl(input: string): string {
	const url = input.trim();
	return formatPath(DOMAIN.test(url) && !isFileName(url) ? `https://${url}` : url);
}
