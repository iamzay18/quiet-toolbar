import { StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

const setRange = StateEffect.define<{ from: number; to: number } | null>();
const mark = Decoration.mark({ class: "selection-bar-target" });

/** The browser stops drawing the selection once focus moves to the link field, so draw it ourselves. */
const field = StateField.define<DecorationSet>({
	create: () => Decoration.none,
	update(ranges, transaction) {
		let next = ranges.size ? ranges.map(transaction.changes) : ranges;
		for (const effect of transaction.effects)
			if (effect.is(setRange))
				next = effect.value ? Decoration.set(mark.range(effect.value.from, effect.value.to)) : Decoration.none;
		return next;
	},
	provide: (self) => EditorView.decorations.from(self),
});

export const linkHighlight: Extension = field;

export function highlightSelection(view: EditorView): void {
	const { from, to, empty } = view.state.selection.main;
	if (!empty) view.dispatch({ effects: setRange.of({ from, to }) });
}

export function clearHighlight(view: EditorView): void {
	if (view.state.field(field, false)?.size) view.dispatch({ effects: setRange.of(null) });
}
