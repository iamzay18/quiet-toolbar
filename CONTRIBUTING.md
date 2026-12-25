# Working on Quiet Toolbar

You need Node.js 22.13 or later.

```sh
git clone https://github.com/iamzay18/quiet-toolbar.git
cd quiet-toolbar
npm install
npm run build   # checks types and writes main.js
npm test        # Markdown toggling
npm run lint    # Obsidian's plugin rules
```

To try a build, copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/quiet-toolbar/`.

On a Mac you can try it without touching your own vaults or settings. `tools/obsidian.sh start` opens a separate Obsidian with a throwaway vault, and `tools/obsidian.sh stop` closes it. That copy uses the build saved by `tools/obsidian.sh freeze`, so building again doesn't change it.

## How it works

- `src/inline-parse.ts` and `src/inline-toggle.ts` read and rewrite bold, italic, strikethrough and highlight. Obsidian's own commands add these correctly but often remove them wrongly.
- `src/obsidian-commands.ts` runs Obsidian's commands for heading, quote, inline code and clear formatting. It is the only file that uses an API outside Obsidian's public types.
- `src/toolbar-extension.ts` decides when the toolbar shows and where. It uses CodeMirror's `showTooltip`, limited to the visible pane. A table cell in Live Preview is a small editor inside the note's editor, so the toolbar belongs to the note and only takes its position from the cell.
- `src/toolbar.ts` is the toolbar itself, and `src/settings.ts` its settings.
- `src/links.ts` reads and writes links, `src/note-suggest.ts` suggests notes, and `src/link-highlight.ts` keeps the selection visible while the link field is open.

`main.js` contains only the code in `src`. Obsidian provides everything else it uses.

## Checks in a real Obsidian

These need a Mac. The scripts in `tools/` drive a separate Obsidian with a test vault of its own. They need a slot number from 4 to 9, and refuse to run without one:

```sh
npm run build
OB_SLOT=4 tools/obsidian.sh start
OB_SLOT=4 node tools/features.mjs
OB_SLOT=4 tools/obsidian.sh stop
```

After another build, run `OB_SLOT=4 tools/obsidian.sh install`. Use two slots to run scripts at the same time, but run the speed checks alone.

| Script | Checks |
|---|---|
| `q1-position.mjs ours` or `plain` | Position in panes, at edges and in pop-outs, against a plain `showTooltip` |
| `q1-motion.mjs` | Scrolling, resizing, moving a pane to a pop-out |
| `q2-commands.mjs` | What Obsidian's own commands do with nested and multi-paragraph text. 12 of its 58 cases fail, which is why the plugin has its own |
| `q2-toolbar.mjs` | The same cases through the toolbar, in both editing modes |
| `interactions.mjs` | Buttons, link field, keyboard, undo, Vim, unloading |
| `safety.mjs` | Edits that could damage a note: links, tables, code, properties, footnotes, block IDs, long notes |
| `rtl.mjs` | Right-to-left text: position, repeated clicks, pop-outs, table cells |
| `features.mjs` | Table cells, note links, settings, the More menu, pop-outs |
| `menu.mjs` | The More menu: its actions after it closes, and nothing left in memory, with native menus on and off |
| `access.mjs` | Screen reader names and states, contrast modes, reduced motion, Chinese, Japanese and Korean input |
| `themes.mjs <theme folders>` | Size, contrast and link field under community themes |
| `beside.mjs <plugin folder>` | Running beside Editing Toolbar |
| `perf.mjs`, `perf-check.mjs`, `leaks.mjs` | Typing and selection cost, memory |
| `screenshots.mjs`, `demo.mjs` | Make the pictures and the GIFs in `images/`. The GIFs need `ffmpeg` |

## Release a new version

1. Change `version` in `manifest.json`, then run `npm version --no-git-tag-version <version>` so `package.json` matches.
2. If `minAppVersion` changed, add a line to `versions.json`.
3. Add the version to `CHANGELOG.md`.
4. Run `npm run build` and `npm run check-release`, then commit and push to the default branch.
5. Push a tag that is exactly the version, without a `v`: `git tag -a 1.0.1 -m 1.0.1`, then `git push origin 1.0.1`.
6. GitHub builds a draft release. Check it and publish it. Obsidian picks it up from there.
