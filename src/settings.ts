import { PluginSettingTab, type App, type Plugin, type SettingDefinitionItem } from "obsidian";

/** Every button, in the order it appears. Each inner list is one group on the toolbar. */
export const BUTTON_GROUPS = [["bold", "italic", "link"], ["heading", "quote"], ["more"]] as const;

export type ButtonId = (typeof BUTTON_GROUPS)[number][number];

/** Which buttons to show. */
export type Settings = Record<ButtonId, boolean>;

export const DEFAULT_SETTINGS: Settings = {
	bold: true,
	italic: true,
	link: true,
	heading: true,
	quote: true,
	more: true,
};

const ROWS: Record<ButtonId, { name: string; desc?: string }> = {
	bold: { name: "Bold button" },
	italic: { name: "Italic button" },
	link: { name: "Link button", desc: "Links to a web address, or to a note when you type [[." },
	heading: { name: "Heading button", desc: "Cycles through heading 2, heading 3 and plain text." },
	quote: { name: "Quote button" },
	more: { name: "More button", desc: "Strikethrough, highlight, inline code and clear formatting." },
};

export class ToolbarSettingTab extends PluginSettingTab {
	constructor(app: App, plugin: Plugin) {
		super(app, plugin);
	}

	/** Obsidian draws these, and saves each change to `plugin.settings`. */
	override getSettingDefinitions(): SettingDefinitionItem[] {
		return BUTTON_GROUPS.flat().map((id) => ({ ...ROWS[id], control: { type: "toggle", key: id } }));
	}
}
