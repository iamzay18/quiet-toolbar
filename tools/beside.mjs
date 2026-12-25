// Running beside Editing Toolbar. Pass the folder that holds its main.js, manifest.json and styles.css.
import fs from "node:fs";
import { setup, openNote, coords, drag, frames } from "./lib.mjs";
import { check, done } from "./check.mjs";
const { browser, page } = await setup(), src = process.argv[2], ID = "editing-toolbar", errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200))); page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
const dir = `${await page.evaluate(() => app.vault.adapter.basePath)}/.obsidian/plugins/${ID}`; fs.mkdirSync(dir, { recursive: true }); for (const f of ["main.js", "manifest.json", "styles.css"]) fs.copyFileSync(`${src}/${f}`, `${dir}/${f}`);
await page.evaluate(async (id) => { await app.plugins.loadManifests(); await app.plugins.disablePlugin(id); await app.plugins.enablePlugin(id); }, ID); await page.waitForTimeout(1500);
while (await page.locator(".modal-container").count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(150); }
const T = "Some words and a plain part here.\n\nSecond paragraph.\n\n| a | b |\n| --- | --- |\n| cell | d |\n\nEnd";
const doc = () => page.evaluate(() => __leaves.Both.view.editor.cm.state.doc.toString()), btn = (id) => page.locator(`[data-button=${id}]`), bar = page.locator(".selection-bar");
const pick = async (t) => { const i = (await doc()).indexOf(t); await drag(page, await coords(page, "Both", i, i + t.length)); await page.waitForTimeout(400); };
for (const mode of ["top", "fixed", "following"]) {
  await page.evaluate(async ([id, m]) => { const p = app.plugins.plugins[id], s = p.settings; s.positionStyle = m; s.enableTopToolbar = m === "top"; s.enableFixedToolbar = m === "fixed"; s.enableFollowingToolbar = m === "following"; await p.saveSettings(); p.onPositionStyleChange(m); p.handleeditingToolbar(); }, [ID, mode]);
  await openNote(page, "Both", T); await pick("plain part");
  const o = await page.evaluate(() => { const a = document.querySelector(".selection-bar")?.getBoundingClientRect(), e = document.querySelector("#editingToolbarModalBar"), b = e?.getBoundingClientRect(); return a && b && { theirs: getComputedStyle(e).visibility, overlap: a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom }; });
  if (mode === "following") { console.log(`NOTE following mode: both open at the selection, overlapping: ${o?.overlap}`); await page.evaluate(() => getSelection().rangeCount); continue; }
  check(`${mode}: both show, not overlapping`, o?.theirs === "visible" && !o.overlap, o);
  await btn("bold").click(); await frames(page); check(`${mode}: our bold`, (await doc()).startsWith("Some words and a **plain part** here."), await doc());
  await page.locator("#editingToolbarModalBar [aria-label^=Italic i], #editingToolbarModalBar .editingToolbarCommandItem").filter({ has: page.locator("svg.lucide-italic") }).first().click(); await page.waitForTimeout(300); const both = await doc(); check(`${mode}: their italic on top`, /words and a (\*\*\*plain part\*\*\*|\*\*_plain part_\*\*|_\*\*plain part\*\*_) here/.test(both), both.split("\n")[0]);
  check(`${mode}: our toolbar notices`, (await btn("italic").getAttribute("aria-pressed")) === "true" && (await btn("bold").getAttribute("aria-pressed")) === "true"); await btn("italic").click(); await btn("bold").click(); await frames(page); check(`${mode}: ours takes both off`, (await doc()) === T, (await doc()).split("\n")[0]);
  await btn("link").click(); await page.keyboard.type("example.com"); await page.waitForTimeout(300); check(`${mode}: link field keeps focus`, await page.evaluate(() => document.activeElement.tagName === "INPUT")); await page.keyboard.press("Enter"); await frames(page); check(`${mode}: link added`, (await doc()).includes("[plain part](https://example.com)")); await page.keyboard.press("Meta+z"); await frames(page); check(`${mode}: undone`, (await doc()) === T);
  await page.locator(".cm-line", { hasText: /^End$/ }).click(); await page.locator(".table-cell-wrapper", { hasText: /^cell$/ }).dblclick(); await page.waitForTimeout(400); check(`${mode}: ours shows in a table cell`, (await bar.count()) === 1); await btn("bold").click(); await frames(page, 5); check(`${mode}: bold in a cell`, /\| \*\*cell\*\* +\|/.test(await doc()));
}
check("no errors", errors.length === 0, errors);
await page.evaluate(async (id) => { await app.plugins.disablePlugin(id); }, ID); await browser.close(); fs.rmSync(dir, { recursive: true }); done();
