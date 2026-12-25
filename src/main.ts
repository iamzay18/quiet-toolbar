import { Plugin } from "obsidian";
import { DEFAULT_SETTINGS, ToolbarSettingTab, type Settings } from "./settings";
import { toolbarExtension } from "./toolbar-extension";

export default class SelectionBarPlugin extends Plugin {
	override settings: Settings = DEFAULT_SETTINGS;

	override async onload(): Promise<void> {
		this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<Settings> | null) };
		// Obsidian removes all of these when the plugin is turned off.
		this.addSettingTab(new ToolbarSettingTab(this.app, this));
		const toolbar = toolbarExtension(this.app, () => this.settings);
		this.registerEditorExtension(toolbar.extension);
		this.addCommand({
			id: "focus",
			name: "Focus toolbar",
			editorCallback: () => void toolbar.focus(),
		});
	}
}
