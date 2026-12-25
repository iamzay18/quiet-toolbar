import type { App } from "obsidian";

/**
 * The only place that uses an API missing from Obsidian's public types. Running a command by ID is
 * how heading, quote, inline code and clear formatting stay identical to the user's own hotkeys.
 */
interface AppWithCommands extends App {
	commands?: { executeCommandById?: (id: string) => boolean };
}

export function runCommand(app: App, id: string): boolean {
	return (app as AppWithCommands).commands?.executeCommandById?.(id) ?? false;
}
