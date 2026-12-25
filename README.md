# Quiet Toolbar

Select some text in Obsidian and a small toolbar appears beside it, so you can format it without remembering Markdown or shortcuts. It goes away when you type or click elsewhere.

![Selecting text in a note and using the toolbar to make it a heading, bold and a quote](images/format.gif)

## What it does

| Button | Action |
|---|---|
| Bold, Italic | Turns the format on or off for the selected text only |
| Link | Links to a web address or a note |
| Heading | Changes the line to heading 2, then heading 3, then plain text |
| Quote | Turns the quote on or off |
| More | Strikethrough, highlight, inline code and clear formatting |

A tinted button means the format is on. A line under the icon means only part of the selection has it.

It works in Live Preview and Source mode, inside table cells and in pop-out windows. Heading and Quote are off when the selection includes a table, which they would break. Heading is also off with code, maths, horizontal lines, footnotes, link definitions and callout titles.

It follows your Obsidian theme, light or dark.

![The toolbar above selected text in dark mode](images/toolbar-dark.png)

### Link to a note

Select some words, press Link and type `[[` to see your notes. Choose one with the arrow keys and press Enter. You can also type a heading, as in `[[Note#Heading]]`, or the name of a note that doesn't exist yet.

![Selecting two words, pressing Link and choosing a note from the list](images/link.gif)

Enter adds the link and Esc cancels. To remove a link, empty the field and press Enter.

### Use the keyboard

Run the **Focus toolbar** command, or give it a hotkey in **Settings → Hotkeys**. The arrow keys move between buttons and Esc returns to your text. Pressing Esc in the text hides the toolbar.

## Install

Quiet Toolbar needs the Obsidian desktop app, version 1.16.2 or later. It doesn't work on phones or tablets.

Open **Settings → Community plugins → Browse**, search for Quiet Toolbar, then install it and turn it on.

To install it by hand:

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/iamzay18/quiet-toolbar/releases/latest).
2. In your vault, open the hidden `.obsidian` folder, then `plugins`. Create a folder there called `quiet-toolbar` and put the three files in it.
3. Restart Obsidian and turn on Quiet Toolbar in **Settings → Community plugins**.

## Settings

Each button has a switch in **Settings → Quiet Toolbar**. All six are on to begin with.

## Known limits

- It doesn't appear in Reading view, code blocks or properties.
- If an edit could damage your note, the toolbar leaves the text unchanged. In a very long selection, it may ask you to select less.
- Clear formatting is Obsidian's own command. It also removes list bullets, footnote marks and the marks around a code block.
- Note suggestions search note names and folders, not aliases.
- **Editing Toolbar:** its "following" mode also opens at the selection, so the two toolbars overlap. Its top and fixed modes work beside this one.
- **Screen readers:** open More with the keyboard or your screen reader's own press command. If you click it with the mouse while Obsidian's Native menus setting is off, the items aren't announced.

## What has been tested

Tested on a Mac with Obsidian 1.16.2, in light and dark, with the default theme, Minimal, Things and AnuPpuccin.

Not tested yet:

- Windows and Linux.
- Listening with a screen reader. The names and states a screen reader gets have been checked.
- Typing with real Chinese, Japanese and Korean input methods. This has only been simulated.

## Privacy

Quiet Toolbar works offline. It makes no network requests, collects nothing and only changes the note you are editing.

When you type `[[` in the link field, it looks through the names and folders of your notes to suggest matches. Obsidian's review lists this as Vault Enumeration. It doesn't open those notes, save the list or send it anywhere.

## Problems and ideas

[Open an issue](https://github.com/iamzay18/quiet-toolbar/issues) on GitHub. For a problem, include your Obsidian version, your theme and the text you selected.

## For developers

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to build, test and release it.

## Licence

[MIT](LICENSE)
