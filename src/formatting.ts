import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { Mark } from "./inline-parse";
import { toggleInline, type ReadLine } from "./inline-toggle";

/** Obsidian names whole-line nodes `HyperMD-codeblock_…`, `HyperMD-table-row` and so on. */
const CODE_LINE = /HyperMD-(?:codeblock|frontmatter|math)/;
const TABLE_LINE = /HyperMD-table/;
const SKIPPED_INLINE = /(?:^|_)(?:inline-code|math)(?:_|$)/;

export function lineReader(state: EditorState): ReadLine {
	const tree = syntaxTree(state);
	return (lineFrom) => {
		for (let node = tree.resolve(lineFrom, 1); ; ) {
			if (CODE_LINE.test(node.name)) return "code";
			if (TABLE_LINE.test(node.name)) return "table";
			if (!node.parent) return "text";
			node = node.parent;
		}
	};
}

/** Whether the toolbar has anything to offer: one range of ordinary text. */
export function canFormat(state: EditorState): boolean {
	const { ranges, main } = state.selection;
	if (ranges.length !== 1 || main.empty || state.readOnly) return false;
	const first = state.doc.lineAt(main.from);
	if (main.to <= first.to && !state.sliceDoc(main.from, main.to).trim()) return false;

	const tree = syntaxTree(state);
	const start = tree.resolveInner(main.from, 1);
	if (SKIPPED_INLINE.test(start.name) && start.name === tree.resolveInner(main.to, -1).name && main.to <= first.to)
		return false;
	// A selection that starts and ends in code, properties or maths is treated as being inside it.
	const read = lineReader(state);
	return !(read(first.from) === "code" && read(state.doc.lineAt(main.to).from) === "code");
}

/** Whether the selection starts or ends in a table, where a heading or quote would break the row. */
export function touchesTable(state: EditorState): boolean {
	const read = lineReader(state);
	const { from, to } = state.selection.main;
	return [from, to].some((pos) => read(state.doc.lineAt(pos).from) === "table");
}

export function applyInline(view: EditorView, mark: Mark): boolean {
	const { state } = view;
	const { from, to } = state.selection.main;
	const spec = toggleInline(state.doc, from, to, mark, lineReader(state));
	if (!spec) return false;
	const changes = state.changes(spec);
	const { anchor, head } = state.selection.main;
	const map = (pos: number) => changes.mapPos(pos, pos === from ? 1 : -1);
	view.dispatch({ changes, selection: { anchor: map(anchor), head: map(head) }, userEvent: "input.format" });
	return true;
}
