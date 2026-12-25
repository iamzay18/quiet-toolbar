import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { editorInfoField, parseLinktext, type App, type TFile } from "obsidian";
import { lineReader } from "./formatting";
import { formatPath, formatUrl, hasMarkup, isFileName, linkTarget, trimBreaks, type LinkTarget } from "./inline-toggle";

export function currentLink(state: EditorState): LinkTarget | null {
	const { from, to } = trimBreaks(state.doc, state.selection.main.from, state.selection.main.to);
	// A link cannot span lines, so there is no need to read a long selection.
	if (to > state.doc.lineAt(from).to) return null;
	return linkTarget(state.doc, from, to, lineReader(state));
}

/** Writes a link to a note in the style the user chose in Obsidian's own settings. */
function noteLink(app: App, sourcePath: string, label: string, file: TFile, subpath: string): string {
	const name = app.metadataCache.fileToLinktext(file, sourcePath);
	// `[[Note|**bold**]]` shows the stars, but `[**bold**](Note.md)` is bold.
	if (hasMarkup(label)) return `[${label}](${formatPath(app.metadataCache.fileToLinktext(file, sourcePath, false) + subpath)})`;
	return app.fileManager.generateMarkdownLink(file, sourcePath, subpath, label === name && !subpath ? "" : label);
}

/** Whether an address is the path of a file in the vault, even if it looks like `example.com`. */
function isVaultFile(app: App, sourcePath: string, address: string): boolean {
	let { path } = parseLinktext(address);
	try {
		path = decodeURI(path);
	} catch {
		// A lone `%` is just part of the name.
	}
	return !!path && !!app.metadataCache.getFirstLinkpathDest(path, sourcePath)?.path.endsWith(path);
}

/** The Markdown for a link, or null when the field holds nothing to apply. */
function writeLink(app: App, sourcePath: string, target: LinkTarget, value: string | TFile): string | null {
	const { label } = target;
	if (typeof value !== "string") return noteLink(app, sourcePath, label, value, "");
	const address = value.trim();
	const inner = /^\[\[([^\]|]*)/.exec(address)?.[1]?.trim();
	if (!address || inner === "") return target.exists && !address ? label : null;
	// Opening a link and pressing Enter leaves it exactly as it was.
	if (target.exists && address === target.address) return null;
	if (inner === undefined) return `[${label}](${isVaultFile(app, sourcePath, address) ? formatPath(address) : formatUrl(address)})`;
	const { path, subpath } = parseLinktext(inner);
	const file = app.metadataCache.getFirstLinkpathDest(path, sourcePath);
	if (file) return noteLink(app, sourcePath, label, file, subpath);
	// Obsidian creates a missing note when its link is opened.
	return hasMarkup(label) ? `[${label}](${formatPath((isFileName(path.slice(path.lastIndexOf("/") + 1)) ? path : `${path}.md`) + subpath)})` : `[[${inner}|${label}]]`;
}

/** Where the link's words sit in its Markdown: first in `[words](url)`, last in `[[note|words]]`. */
const labelIndex = (link: string, label: string): number =>
	link.startsWith("[[") ? link.lastIndexOf(label) : link.indexOf(label);

/** Applies what was typed or picked in the link field. An empty field removes the link. */
export function applyLink(app: App, view: EditorView, target: LinkTarget, value: string | TFile): void {
	const { from, to, label, table, title } = target;
	const { state } = view;
	let link = writeLink(app, state.field(editorInfoField, false)?.file?.path ?? "", target, value);
	if (link === null) return;
	// `[[note]]` has no room for a title, and a removed link needs none.
	if (title && link !== label && link.endsWith(")")) link = link.slice(0, -1) + title + ")";
	if (table) link = link.replace(/(?<!\\)\|/g, "\\|");
	const before = labelIndex(state.sliceDoc(from, to), label);
	const after = labelIndex(link, label);
	// The note may have changed while the field was open, for example through sync.
	if (before < 0 || after < 0) return;
	// Change only what surrounds the words. Replacing them as well would lose the selection on undo.
	const changes = state.changes([
		{ from, to: from + before, insert: link.slice(0, after) },
		{ from: from + before + label.length, to, insert: link.slice(after + label.length) },
	]);
	// Select the words of a web link, or the whole of a note link, which has to stay in one piece.
	const [anchor, head] = link.startsWith("[[")
		? [from, from + link.length]
		: [from + after, from + after + label.length];
	view.dispatch({ changes, selection: { anchor, head }, userEvent: "input.format" });
}
