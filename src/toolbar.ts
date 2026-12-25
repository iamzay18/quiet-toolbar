import type { EditorView, ViewUpdate } from "@codemirror/view";
import { Menu, setIcon, type App, type TFile } from "obsidian";
import { applyInline, lineReader, readForEdit, unsafeInSelection } from "./formatting";
import type { Mark } from "./inline-parse";
import { blockStates, inlineStates, trimBreaks, type FormatState, type LinkTarget, type ReadLine, type Unsafe } from "./inline-toggle";
import { clearHighlight, highlightSelection } from "./link-highlight";
import { applyLink, currentLink } from "./links";
import { NoteSuggest } from "./note-suggest";
import { runCommand } from "./obsidian-commands";
import { BUTTON_GROUPS, type ButtonId, type Settings } from "./settings";

/** Reading every format in a very long selection is wasted work, so sample the start of it. */
const STATE_LIMIT = 20_000;

const ICONS: Record<ButtonId, [icon: string, label: string]> = {
	bold: ["bold", "Bold"],
	italic: ["italic", "Italic"],
	link: ["link", "Link"],
	heading: ["heading", "Heading"],
	quote: ["quote", "Quote"],
	more: ["ellipsis", "More formats"],
};

/** Makes element IDs unique, because several toolbars can exist in one window. */
let count = 0;

/** Adds an icon that screen readers skip, because the button already has a name. */
function addIcon(button: HTMLElement, icon: string): void {
	setIcon(button, icon);
	button.querySelector("svg")?.setAttribute("aria-hidden", "true");
}

/**
 * Runs one of Obsidian's commands. If it would break something in the selection, it returns what it
 * read there instead.
 */
function runSafely(app: App, view: EditorView, command: string, format?: keyof Unsafe): ReadLine | null {
	const { state } = view;
	if (format) {
		const read = readForEdit(state);
		// The buttons can be wrong about the unread end of a very long note, so check again.
		if (!read || unsafeInSelection(state, read)[format]) return read;
	}
	// These commands would also change the next line when only the break before it is selected.
	const { main } = state.selection;
	const { from, to } = trimBreaks(state.doc, main.from, main.to);
	if (from !== main.from || to !== main.to)
		view.dispatch({ selection: main.anchor === main.from ? { anchor: from, head: to } : { anchor: to, head: from } });
	runCommand(app, command);
	return null;
}

/**
 * What the items in the More menu do. The system's own menus keep these functions in memory after
 * they close, so they must not hold on to the toolbar or its note. Made outside the class for that.
 */
function menuActions(app: App, view: EditorView) {
	const note = new WeakRef(view);
	const act = (run: (view: EditorView) => void) => () => {
		const open = note.deref();
		// The note can close first, for example through sync.
		if (open?.dom.isConnected) run(open);
	};
	return {
		strike: act((view) => applyInline(view, "strike")),
		highlight: act((view) => applyInline(view, "highlight")),
		code: act((view) => runSafely(app, view, "editor:toggle-code", "code")),
		clear: act((view) => runSafely(app, view, "editor:clear-formatting")),
	};
}

interface LinkField {
	form: HTMLFormElement;
	suggest: NoteSuggest;
	target: LinkTarget;
	/** The editor whose selection is highlighted meanwhile. */
	text: EditorView;
}

/** The toolbar's DOM and behaviour. One exists per editor, only while the toolbar is visible. */
export class Toolbar {
	readonly dom: HTMLElement;
	/** Where a click left the toolbar: from the left of the window, and from the top of the note. */
	held: { left: number; top: number } | null = null;
	/** True until the key or click that closes the More menu has been handled. */
	menuOpen = false;
	private readonly bar: HTMLElement;
	private readonly buttons = new Map<ButtonId, HTMLButtonElement>();
	private link: LinkField | null = null;
	private marks: Record<Mark, FormatState> = { bold: "off", italic: "off", strike: "off", highlight: "off" };
	private heading: number | null = 0;

	/**
	 * `view` holds the note. `textView` returns the editor with the caret, which is a smaller one
	 * inside `view` while a table cell is being edited.
	 */
	constructor(
		private readonly app: App,
		private readonly view: EditorView,
		private readonly textView: () => EditorView,
		settings: Settings,
	) {
		// Made inside the note's editor so it belongs to the right window. CodeMirror then moves it into place.
		this.dom = view.dom.createDiv({ cls: "selection-bar" });
		// Obsidian shows every `aria-label` as a tooltip, which here would cover the selected text.
		const name = this.dom.createSpan({ text: "Text formatting", attr: { id: `selection-bar-name-${++count}` } });
		name.hidden = true;
		this.bar = this.dom.createDiv({
			cls: "selection-bar-buttons",
			attr: { role: "toolbar", "aria-labelledby": name.id },
		});
		const actions: Record<ButtonId, (event: MouseEvent) => void> = {
			bold: () => applyInline(view, "bold"),
			italic: () => applyInline(view, "italic"),
			link: () => this.openLink(),
			heading: () => this.cycleHeading(),
			quote: () => this.run("editor:toggle-blockquote", "quote"),
			// Pressed by a key or a screen reader, a click has no click count.
			more: (event) => this.openMenu(event.detail === 0),
		};
		for (const group of BUTTON_GROUPS) {
			const shown = group.filter((id) => settings[id]);
			if (!shown.length) continue;
			const parent = this.bar.createDiv({ cls: "selection-bar-group" });
			for (const id of shown) this.addButton(parent, id, actions[id]);
		}
		this.buttons.get("more")?.setAttribute("aria-haspopup", "menu");

		// Keep the caret and selection in the text when a button is clicked.
		this.dom.addEventListener("mousedown", (event) => {
			if (!(event.target as Element).closest("input")) event.preventDefault();
		});
		this.bar.addEventListener("keydown", (event) => this.moveFocus(event));
		// Formatting can move the text. Stay put until the pointer leaves, so a second click reaches the same button.
		this.bar.addEventListener("click", ({ detail }) => {
			const { left, top } = this.dom.getBoundingClientRect();
			this.held = detail ? { left, top: top + view.scrollDOM.scrollTop } : null;
		}, true);
		this.dom.addEventListener("mouseleave", () => (this.held = null));
		this.refresh();
	}

	destroy(): void {
		const { link } = this;
		link?.suggest.close();
		// This can run while the editor is updating, when it does not accept another change.
		if (link) window.setTimeout(() => clearHighlight(link.text));
		this.dom.remove();
	}

	focus(): void {
		this.bar.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
	}

	update(update: ViewUpdate): void {
		if (!update.docChanged && !update.selectionSet) return;
		// Only a new selection by the user counts. A table cell sets its selection again after an edit.
		if (update.transactions.some((transaction) => transaction.isUserEvent("select"))) this.held = null;
		if (this.link && update.docChanged) {
			// The note can change while the field is open, for example through sync.
			const { target } = this.link;
			target.from = update.changes.mapPos(target.from, 1);
			target.to = Math.max(target.from, update.changes.mapPos(target.to, -1));
		}
		this.refresh();
	}

	private refresh(read = lineReader(this.view.state)): void {
		const { state } = this.view;
		const { from, to } = trimBreaks(state.doc, state.selection.main.from, state.selection.main.to);
		const end = Math.min(to, from + STATE_LIMIT);
		this.marks = inlineStates(state.doc, from, end, read);
		const { heading, quote } = blockStates(state.doc, from, end);
		this.heading = heading;
		const link = currentLink(state);
		const unsafe = unsafeInSelection(state, read);

		this.set("bold", this.marks.bold);
		this.set("italic", this.marks.italic);
		this.set("link", link?.exists ? "on" : "off", !link, link?.exists ? "Edit link" : "Link");
		this.set("heading", heading === null ? "mixed" : heading ? "on" : "off", unsafe.heading, heading ? `Heading ${heading}` : "Heading");
		this.set("quote", quote, unsafe.quote);
	}

	private addButton(parent: HTMLElement, id: ButtonId, run: (event: MouseEvent) => void): void {
		const [icon, label] = ICONS[id];
		const button = parent.createEl("button", {
			cls: "selection-bar-button clickable-icon",
			attr: {
				type: "button",
				"aria-label": label,
				"data-button": id,
				"data-tooltip-position": "top",
				tabindex: this.buttons.size ? "-1" : "0",
			},
		});
		addIcon(button, icon);
		button.addEventListener("click", (event) => {
			if (button.getAttribute("aria-disabled") !== "true") run(event);
		});
		this.buttons.set(id, button);
	}

	private set(id: ButtonId, state: FormatState, disabled = false, label = ICONS[id][1]): void {
		const button = this.buttons.get(id);
		if (!button) return;
		const values = {
			"aria-pressed": state === "on" ? "true" : state === "off" ? "false" : "mixed",
			"aria-label": label,
			// Stays focusable, so the arrow keys never land on nothing.
			"aria-disabled": String(disabled),
		};
		for (const [name, value] of Object.entries(values))
			if (button.getAttribute(name) !== value) button.setAttribute(name, value);
	}

	private moveFocus(event: KeyboardEvent): void {
		const buttons = [...this.buttons.values()];
		const index = buttons.indexOf(event.target as HTMLButtonElement);
		const rtl = this.isRtl() ? -1 : 1;
		const moves: Record<string, number> = {
			ArrowRight: index + rtl,
			ArrowLeft: index - rtl,
			Home: 0,
			End: buttons.length - 1,
		};
		const next = moves[event.key];
		if (event.key === "Escape") this.textView().focus();
		else if (next === undefined) return;
		else {
			buttons.forEach((button) => button.setAttribute("tabindex", "-1"));
			const target = buttons[(next + buttons.length) % buttons.length];
			target?.setAttribute("tabindex", "0");
			target?.focus();
		}
		event.preventDefault();
		event.stopPropagation();
	}

	private isRtl(): boolean {
		return this.bar.ownerDocument.defaultView?.getComputedStyle(this.bar).direction === "rtl";
	}

	/** Runs one of Obsidian's commands, or shows that it is off here. */
	private run(command: string, format: keyof Unsafe): void {
		const read = runSafely(this.app, this.view, command, format);
		if (read) this.refresh(read);
	}

	/** H2, then H3, then plain text, as in Medium. */
	private cycleHeading(): void {
		const next = this.heading === 2 ? 3 : this.heading === 3 ? 0 : 2;
		this.run(`editor:set-heading-${next}`, "heading");
	}

	private openMenu(native: boolean): void {
		const more = this.buttons.get("more");
		if (!more) return;
		// With "Native menus" off, Obsidian draws a menu that screen readers can't read. The system's own
		// menu has names and ticks, so use it for keyboards and screen readers. The mouse follows the setting.
		const menu = new Menu();
		if (native) menu.setUseNativeMenu(true);
		// Shows the button as open, as Obsidian's own buttons do.
		menu.setParentElement(more);
		const add = (title: string, icon: string, run: () => void, state: FormatState = "off", disabled = false) =>
			menu.addItem((item) =>
				item.setTitle(title).setIcon(icon).setChecked(state === "on").setDisabled(disabled).onClick(run),
			);
		const actions = menuActions(this.app, this.view);
		const { state } = this.view;
		const noCode = unsafeInSelection(state, lineReader(state)).code;
		add("Strikethrough", "strikethrough", actions.strike, this.marks.strike);
		add("Highlight", "highlighter", actions.highlight, this.marks.highlight);
		add("Inline code", "code", actions.code, "off", noCode);
		menu.addSeparator();
		add("Clear formatting", "eraser", actions.clear);
		const { left, bottom } = more.getBoundingClientRect();
		more.setAttribute("aria-expanded", "true");
		this.menuOpen = true;
		menu.onHide(() => {
			more.setAttribute("aria-expanded", "false");
			window.setTimeout(() => (this.menuOpen = false));
		});
		menu.showAtPosition({ x: left, y: bottom + 4 }, this.dom.ownerDocument);
	}

	private openLink(): void {
		const target = currentLink(this.view.state);
		if (!target) return;
		// Keep the width, so the toolbar does not move when the field replaces the buttons.
		const width = this.bar.offsetWidth;
		const form = this.dom.createEl("form", { cls: "selection-bar-link" });
		form.style.width = `${width}px`;
		const input = form.createEl("input", {
			type: "text",
			value: target.address,
			placeholder: "Link, or [[ for a note",
			attr: { "aria-label": "Web address, or [[ and a note name", spellcheck: "false", autocomplete: "off" },
		});
		const apply = form.createEl("button", {
			cls: "selection-bar-button clickable-icon",
			attr: { type: "submit", "aria-label": "Apply link", "data-tooltip-position": "top" },
		});
		addIcon(apply, "check");
		const submit = (value: string | TFile) => {
			this.closeLink();
			applyLink(this.app, this.view, target, value);
		};
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			submit(input.value);
		});
		form.addEventListener("keydown", (event) => {
			// While an input method is composing, Escape belongs to it.
			if (event.key !== "Escape" || event.isComposing) return;
			event.preventDefault();
			event.stopPropagation();
			this.closeLink();
		});
		const text = this.textView();
		highlightSelection(text);
		this.link = { form, suggest: new NoteSuggest(this.app, input, submit), target, text };
		this.bar.hidden = true;
		input.focus();
		input.select();
	}

	private closeLink(): void {
		if (!this.link) return;
		const { form, suggest, text } = this.link;
		this.link = null;
		suggest.close();
		form.remove();
		this.bar.hidden = false;
		clearHighlight(text);
		text.focus();
	}
}
