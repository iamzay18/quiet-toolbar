import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { Notice } from "obsidian";
import type { Mark } from "./inline-parse";
import { toggleInline, trimBreaks, unsafeFormats, type ReadLine, type Unsafe } from "./inline-toggle";

/** Obsidian names whole-line nodes `HyperMD-codeblock_…`, `HyperMD-table-row` and so on. */
const CODE_LINE = /HyperMD-(?:codeblock|math)/;
const PROPERTY_LINE = /HyperMD-frontmatter/;
const TABLE_LINE = /HyperMD-table/;
const SKIPPED_INLINE = /(?:^|_)(?:inline-code|math)(?:_|$)/;

/** How long reading the rest of a very long note may take. A million characters need about 200 ms. */
const READ_TIME = 1000;
/** Lines to look through for ordinary text when a selection starts and ends in code. */
const CODE_LIMIT = 1000;

/** Tells what each line holds, as far as CodeMirror has read the note. That always covers the visible part. */
export function lineReader(state: EditorState, tree = syntaxTree(state)): ReadLine {
	return (lineFrom) => {
		for (let node = tree.resolve(lineFrom, 1); ; ) {
			if (CODE_LINE.test(node.name)) return "code";
			if (PROPERTY_LINE.test(node.name)) return "properties";
			if (TABLE_LINE.test(node.name)) return "table";
			if (!node.parent) return "text";
			node = node.parent;
		}
	};
}

/**
 * The same, for an edit: reads on to the end of the selection first. Otherwise code far down a long
 * note would look like text. When that takes too long it says so and returns null, and the note
 * has to stay as it is.
 */
export function readForEdit(state: EditorState): ReadLine | null {
	const { doc, selection } = state;
	const last = doc.lineAt(selection.main.to);
	const end = last.number < doc.lines ? doc.line(last.number + 1).to : last.to;
	const tree = ensureSyntaxTree(state, end, READ_TIME);
	if (tree) return lineReader(state, tree);
	new Notice("This selection is too long to format safely. Select less text.");
	return null;
}

/** Whether a selection that starts and ends in code or maths has nothing else in between. */
function isInsideCode(state: EditorState, from: number, to: number): boolean {
	const { doc } = state;
	const read = lineReader(state);
	const first = doc.lineAt(from);
	const last = doc.lineAt(to);
	const isCode = (kind: string) => kind === "code" || kind === "properties";
	if (isCode(read(first.from)) && isCode(read(last.from))) {
		const end = Math.min(last.number, first.number + CODE_LIMIT);
		for (let number = first.number + 1; number < end; number++) {
			const line = doc.line(number);
			if (line.text.trim() && !isCode(read(line.from))) return false;
		}
		return true;
	}
	if (first.number !== last.number) return false;
	const tree = syntaxTree(state);
	for (let at = from; at < to; ) {
		const node = tree.resolveInner(at, 1);
		if (!SKIPPED_INLINE.test(node.name)) return false;
		at = Math.max(at + 1, node.to);
	}
	return true;
}

/** Whether the toolbar has anything to offer: one range of ordinary text. */
export function canFormat(state: EditorState): boolean {
	const { ranges, main } = state.selection;
	if (ranges.length !== 1 || main.empty || state.readOnly) return false;
	const { from, to } = trimBreaks(state.doc, main.from, main.to);
	if (to <= state.doc.lineAt(from).to && !state.sliceDoc(from, to).trim()) return false;
	return !isInsideCode(state, from, to);
}

/** The formats that would break something in the selection, such as a heading in a table. */
export function unsafeInSelection(state: EditorState, read: ReadLine): Unsafe {
	const { from, to } = trimBreaks(state.doc, state.selection.main.from, state.selection.main.to);
	return unsafeFormats(state.doc, from, to, read);
}

export function applyInline(view: EditorView, mark: Mark): boolean {
	const { state } = view;
	const { from, to } = state.selection.main;
	const read = readForEdit(state);
	const spec = read && toggleInline(state.doc, from, to, mark, read);
	if (!spec) return false;
	const changes = state.changes(spec);
	const { anchor, head } = state.selection.main;
	const map = (pos: number) => changes.mapPos(pos, pos === from ? 1 : -1);
	view.dispatch({ changes, selection: { anchor: map(anchor), head: map(head) }, userEvent: "input.format" });
	return true;
}
