# Changelog

## 1.0.2

This version fixes edits that could damage a note. When the toolbar can't be sure an edit is safe, it now leaves the text unchanged.

- **Links:** opening a link and pressing Enter changes nothing. Changing the address keeps the link's title, and links to files and note headings no longer turn into web addresses. Web pages that end in `.md`, such as a README on GitHub, now get `https://`.
- **Heading and Quote:** they are off when the selection includes a table, or properties in Source mode. Heading is also off with code, maths, horizontal lines, footnotes, link definitions and callout titles.
- **Long notes:** code and tables far down a long note are recognised, so formats leave them alone.
- **Block IDs, footnotes and link definitions:** formats and inline code no longer break them.
- **Strikethrough:** it no longer turns text that starts with `~` into a code block.
- **Bold and italic:** they can be turned off around text such as `**1. Intro**`.
- **Whole lines:** selecting a line with Shift+Down no longer changes the line below it, and Link works.
- **Right-to-left text:** the toolbar opens beside the selection and stays inside the pane.
- **After a click:** the toolbar stays where it is, so you can press the same button again.
- **Memory:** a note whose More menu was used no longer stays in memory after you close it.
- **More:** the button looks pressed while its menu is open.
- **Esc:** if you opened More with the mouse, it closes only the menu. Press it again to hide the toolbar.

## 1.0.1

- The README now explains why the plugin reads the names of your notes: to suggest them after you type `[[`.
- The toolbar is created with Obsidian's own helper, as Obsidian's plugin review asks. It works the same as before.

## 1.0.0

First release.

- A toolbar appears beside selected text, with Bold, Italic, Link, Heading, Quote and More (strikethrough, highlight, inline code and clear formatting).
- Works in Live Preview and Source mode, including table cells and pop-out windows.
- Links to web addresses, or to notes with suggestions after `[[`.
- Works from the keyboard, with a command to move focus to the toolbar.
- Each button can be turned off in settings.
