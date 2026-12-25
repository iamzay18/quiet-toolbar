import { Prec, StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Direction, EditorView, keymap, repositionTooltips, showTooltip, tooltips, ViewPlugin, type Rect, type Tooltip, type TooltipView } from "@codemirror/view";
import type { App } from "obsidian";
import { canFormat } from "./formatting";
import { linkHighlight } from "./link-highlight";
import type { Settings } from "./settings";
import { Toolbar } from "./toolbar";

const EDGE = 8;
const GAP = 8;

const setBusy = StateEffect.define<boolean>();
const setFocused = StateEffect.define<boolean>();
const setDismissed = StateEffect.define<boolean>();

interface BarState {
	/** True while the user is dragging out a selection, or composing text with an input method. */
	busy: boolean;
	/** True while the caret or the toolbar has focus. */
	focused: boolean;
	/** True after Escape, until the selection changes. */
	dismissed: boolean;
	tooltip: Tooltip | null;
}

/** The editor around this one, when this is a table cell being edited in Live Preview. */
function outerEditor(view: EditorView): EditorView | null {
	const outer = view.dom.parentElement?.closest<HTMLElement>(".cm-editor");
	return outer ? EditorView.findFromDOM(outer) : null;
}

const HIDDEN: BarState = { busy: false, focused: false, dismissed: false, tooltip: null };

/** The part of the pane the toolbar may use. Obsidian clips anything drawn outside a pane. */
function paneSpace(view: EditorView): Rect {
	const pane = view.scrollDOM.getBoundingClientRect();
	// In a right-to-left editor the scroll bar can be on the left.
	const left = pane.left + view.scrollDOM.clientLeft;
	const { innerWidth, innerHeight } = view.dom.ownerDocument.defaultView ?? window;
	return {
		left: Math.max(left, 0) + EDGE,
		right: Math.min(left + view.scrollDOM.clientWidth, innerWidth) - EDGE,
		top: Math.max(pane.top, 0) + EDGE,
		bottom: Math.min(pane.bottom, innerHeight) - EDGE,
	};
}

/**
 * Where the toolbar should point, for CodeMirror to place it above or below. Runs in CodeMirror's
 * measure phase, so reading layout here is cheap. `text` is the editor with the caret: `view` itself, or a
 * table cell inside it.
 */
function anchorFor(view: EditorView, text: EditorView, { dom, held }: Toolbar): Rect {
	const { offsetWidth: width, offsetHeight: height } = dom;
	const { from, to } = text.state.selection.main;
	const space = paneSpace(view);
	const column = text.contentDOM.getBoundingClientRect();
	// Positions far outside the viewport are not drawn, so estimate those from the line heights.
	const estimate = (pos: number): Rect => {
		const { top, bottom } = text.lineBlockAt(pos);
		return { left: column.left, right: column.right, top: text.documentTop + top, bottom: text.documentTop + bottom };
	};
	const start = text.coordsAtPos(from, 1) ?? estimate(from);
	const end = text.coordsAtPos(to, -1) ?? estimate(to);
	// Several lines: centre over the text column.
	const lines = end.top >= start.bottom ? column : { left: Math.min(start.left, end.left), right: Math.max(start.right, end.right) };
	const left = held?.left ?? (lines.left + lines.right - width) / 2;
	const x = Math.min(Math.max(left, space.left), Math.max(space.left, space.right - width));
	const right = x + width;
	// In a right-to-left editor, CodeMirror puts the toolbar's right edge at `left`.
	const edge = view.textDirection === Direction.RTL ? Math.min(right, space.right) : x;
	const at = (top: number, bottom: number): Rect => ({ left: edge, right, top, bottom });

	const needed = height + GAP;
	const gone = end.bottom <= space.top || start.top >= space.bottom;
	const fitsAbove = start.top - needed >= space.top;
	const fitsBelow = end.bottom + needed <= space.bottom;
	if (held && fitsAbove) {
		// Stay where the click was, unless that covers the text or leaves the toolbar far from it.
		const top = held.top - view.scrollDOM.scrollTop;
		const extra = start.top - needed - top;
		if (top >= space.top && extra > 0 && extra <= height) return at(top + needed, end.bottom);
	}
	if (gone || fitsAbove || fitsBelow) return at(start.top, end.bottom);
	// The selection fills the pane, so keep the toolbar at the top of the pane.
	return at(space.top + needed, space.top + needed);
}

export interface ToolbarExtension {
	extension: Extension;
	/** Moves keyboard focus to the toolbar, showing it again if Escape hid it. */
	focus: () => boolean;
}

export function toolbarExtension(app: App, settings: () => Settings): ToolbarExtension {
	/** The editor that last had the caret. */
	let current: EditorView | null = null;
	const toolbars = new WeakMap<EditorView, Toolbar>();
	/** The table cell being edited inside an editor, if any. */
	const cells = new WeakMap<EditorView, EditorView>();
	const textView = (view: EditorView): EditorView => {
		const cell = cells.get(view);
		return cell?.dom.isConnected && !cell.state.selection.main.empty ? cell : view;
	};

	// CodeMirror keeps a tooltip's DOM for as long as `create` is the same function.
	const create = (view: EditorView): TooltipView => {
		const toolbar = new Toolbar(app, view, () => textView(view), settings());
		toolbars.set(view, toolbar);
		return {
			dom: toolbar.dom,
			offset: { x: 0, y: GAP },
			getCoords: () => anchorFor(view, textView(view), toolbar),
			update: (update) => toolbar.update(update),
			destroy: () => {
				toolbars.delete(view);
				toolbar.destroy();
			},
		};
	};

	const tooltipFor = (state: EditorState, bar: BarState): Tooltip | null => {
		if (bar.busy || bar.dismissed || !bar.focused || !canFormat(state)) return null;
		if (!Object.values(settings()).includes(true)) return null;
		const { from, to } = state.selection.main;
		const old = bar.tooltip;
		return old && old.pos === from && old.end === to ? old : { pos: from, end: to, above: true, create };
	};

	const field = StateField.define<BarState>({
		create: () => HIDDEN,
		update(bar, transaction) {
			let { busy, focused, dismissed } = bar;
			for (const effect of transaction.effects) {
				if (effect.is(setBusy)) busy = effect.value;
				else if (effect.is(setFocused)) focused = effect.value;
				else if (effect.is(setDismissed)) dismissed = effect.value;
			}
			if (transaction.selection && !transaction.newSelection.eq(transaction.startState.selection)) dismissed = false;
			const same = busy === bar.busy && focused === bar.focused && dismissed === bar.dismissed;
			// The usual case, typing with nothing selected, ends here.
			if (same && !bar.tooltip && transaction.newSelection.main.empty) return bar;
			if (same && !transaction.docChanged && !transaction.selection) return bar;
			const next: BarState = { busy, focused, dismissed, tooltip: bar.tooltip };
			next.tooltip = tooltipFor(transaction.state, next);
			return same && next.tooltip === bar.tooltip ? bar : next;
		},
		provide: (self) => showTooltip.from(self, (bar) => bar.tooltip),
	});

	const isShown = (view: EditorView) => !!view.state.field(field, false)?.tooltip;

	/**
	 * Watches focus and the mouse. These are plain DOM listeners because CodeMirror does not report
	 * events from the table cells inside an editor. The editor of a cell leaves it all to the outer one,
	 * because a cell would clip the toolbar.
	 */
	const tracker = ViewPlugin.fromClass(
		class {
			private stopWaiting: (() => void) | null = null;
			private timer = 0;

			constructor(private readonly view: EditorView) {
				view.dom.addEventListener("focusin", this.checkFocus);
				view.dom.addEventListener("focusout", this.checkFocus);
				view.dom.addEventListener("mousedown", this.waitForRelease, true);
				view.dom.addEventListener("scroll", this.follow, true);
				view.dom.addEventListener("compositionstart", this.compose);
				view.dom.addEventListener("compositionend", this.compose);
				this.checkFocus();
			}

			destroy(): void {
				const { dom } = this.view;
				dom.removeEventListener("focusin", this.checkFocus);
				dom.removeEventListener("focusout", this.checkFocus);
				dom.removeEventListener("mousedown", this.waitForRelease, true);
				dom.removeEventListener("scroll", this.follow, true);
				dom.removeEventListener("compositionstart", this.compose);
				dom.removeEventListener("compositionend", this.compose);
				this.stopWaiting?.();
				window.clearTimeout(this.timer);
				if (current === this.view) current = null;
			}

			/** Waits for the release, wherever it happens, so the toolbar never appears mid-drag. */
			private readonly waitForRelease = (event: MouseEvent): void => {
				const { contentDOM, dom } = this.view;
				if (event.button !== 0 || !contentDOM.contains(event.target as Node) || outerEditor(this.view)) return;
				this.stopWaiting?.();
				// Read the document each time: a pane can move to another window.
				const doc = dom.ownerDocument;
				const release = () => {
					this.stopWaiting?.();
					// Let CodeMirror finish its own handling of the release first.
					window.setTimeout(() => this.send(setBusy.of(false)));
				};
				const events = ["mouseup", "dragend", "keydown"] as const;
				for (const name of events) doc.addEventListener(name, release, true);
				this.stopWaiting = () => {
					for (const name of events) doc.removeEventListener(name, release, true);
					this.stopWaiting = null;
				};
				this.send(setBusy.of(true));
			};

			/** Input methods select the part being converted, which is not a selection to format. */
			private readonly compose = (event: Event): void => {
				const { contentDOM } = this.view;
				if (!contentDOM.contains(event.target as Node) || outerEditor(this.view)) return;
				const busy = event.type === "compositionstart";
				// Composition events can arrive while CodeMirror is updating.
				window.setTimeout(() => this.send(setBusy.of(busy)));
			};

			/** A wide table scrolls on its own, which CodeMirror does not notice. */
			private readonly follow = (event: Event): void => {
				if (event.target !== this.view.scrollDOM && isShown(this.view)) repositionTooltips(this.view);
			};

			private readonly checkFocus = (): void => {
				window.clearTimeout(this.timer);
				this.timer = window.setTimeout(() => {
					const { view } = this;
					if (outerEditor(view)) return;
					const active = view.dom.ownerDocument.activeElement;
					let focused = active === view.contentDOM;
					if (focused) cells.delete(view);
					else if (active && view.dom.contains(active)) {
						const content = active.closest<HTMLElement>(".cm-content");
						const cell = content === active ? EditorView.findFromDOM(content) : null;
						if (cell) cells.set(view, cell);
						focused = !!cell || !!toolbars.get(view)?.dom.contains(active);
					}
					if (focused) current = view;
					if (view.state.field(field, false)?.focused !== focused) this.send(setFocused.of(focused));
				});
			};

			private send(effect: StateEffect<boolean>): void {
				if (this.view.dom.isConnected || !effect.value) this.view.dispatch({ effects: effect });
			}
		},
	);

	const extension: Extension = [
		field,
		linkHighlight,
		tracker,
		tooltips({ tooltipSpace: paneSpace }),
		Prec.high(
			keymap.of([
				{
					key: "Escape",
					run: (view) => {
						const shown = outerEditor(view) ?? view;
						if (!isShown(shown)) return false;
						// The note has focus while a menu opened with the mouse is showing. Close only the menu.
						if (toolbars.get(shown)?.menuOpen) return true;
						shown.dispatch({ effects: setDismissed.of(true) });
						// Vim needs Escape itself, to leave visual mode. Otherwise keep the selection.
						return !view.scrollDOM.classList.contains("cm-vimMode");
					},
				},
			]),
		),
	];

	const focus = (): boolean => {
		const view = current;
		if (!view?.dom.isConnected || !canFormat(view.state)) return false;
		view.dispatch({ effects: [setFocused.of(true), setDismissed.of(false), setBusy.of(false)] });
		toolbars.get(view)?.focus();
		return true;
	};

	return { extension, focus };
}
