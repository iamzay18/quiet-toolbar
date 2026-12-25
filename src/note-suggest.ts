import { AbstractInputSuggest, prepareFuzzySearch, renderResults, type App, type SearchResult, type TFile } from "obsidian";

interface Match {
	file: TFile;
	/** The note's path without its extension, which is what the search matched. */
	path: string;
	result: SearchResult;
}

let count = 0;

/** Suggests notes once the link field starts with `[[`. Obsidian supplies the list and its keys. */
export class NoteSuggest extends AbstractInputSuggest<Match> {
	private readonly initial: string;
	private list: HTMLElement | null = null;

	constructor(
		app: App,
		private readonly input: HTMLInputElement,
		choose: (file: TFile) => void,
	) {
		super(app, input);
		this.limit = 20;
		this.initial = input.value;
		this.onSelect(({ file }) => choose(file));
		// Obsidian's list has no roles, so describe it to screen readers here.
		input.setAttribute("role", "combobox");
		input.setAttribute("aria-autocomplete", "list");
		input.setAttribute("aria-expanded", "false");
		input.addEventListener("keyup", () => this.describe());
	}

	override close(): void {
		super.close();
		this.list = null;
		this.describe();
	}

	/** Points the field at the highlighted note, so moving through the list is read out. */
	private describe(): void {
		const items = this.list?.children ?? [];
		let selected = "";
		for (const item of Array.from(items)) {
			const isSelected = item.hasClass("is-selected");
			item.setAttribute("aria-selected", String(isSelected));
			if (isSelected) selected = item.id;
		}
		this.input.setAttribute("aria-expanded", String(items.length > 0));
		if (selected) this.input.setAttribute("aria-activedescendant", selected);
		else this.input.removeAttribute("aria-activedescendant");
	}

	protected override getSuggestions(value: string): Match[] {
		// Leave Enter to the field when nothing was typed, the name is closed, or it points inside a note.
		if (value === this.initial || !value.startsWith("[[") || /\]\]$|[#|]/.test(value)) return [];
		const search = prepareFuzzySearch(value.slice(2).trim());
		const matches: Match[] = [];
		for (const file of this.app.vault.getMarkdownFiles()) {
			const path = file.path.slice(0, -file.extension.length - 1);
			const result = search(path);
			if (result) matches.push({ file, path, result });
		}
		// Equal matches: the most recently changed note first.
		return matches.sort((a, b) => b.result.score - a.result.score || b.file.stat.mtime - a.file.stat.mtime);
	}

	override renderSuggestion({ path, result }: Match, el: HTMLElement): void {
		renderResults(el, path, result);
		el.id = `selection-bar-note-${++count}`;
		el.setAttribute("role", "option");
		this.list = el.parentElement;
		this.list?.setAttribute("role", "listbox");
		this.list?.setAttribute("aria-label", "Notes");
		// Once the whole list is drawn and Obsidian has highlighted the first note.
		window.setTimeout(() => this.describe());
	}
}
