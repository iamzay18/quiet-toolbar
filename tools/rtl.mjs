// The toolbar with Obsidian's right-to-left setting: position, repeated clicks, pop-outs, table cells and arrow keys.
import { setup, openNote, coords, drag, frames, inspect } from "./lib.mjs";
import { check, done } from "./check.mjs";
const { browser, page, pages } = await setup(); await page.evaluate(() => app.vault.setConfig("rightToLeft", true));
const P = "זאת פסקה ראשונה עם כמה מילים פשוטות כדי שיהיה מה לבחור בה, והיא ארוכה מספיק כדי לעבור לשורה הבאה גם בחלון רחב יותר מהרגיל.";
const T = `פתיחה קצרה\n\n${P}\n\nשורה עם מילה אחת\n\n| א | ב |\n| --- | --- |\n| תא ראשון | ד |\n\nEnglish words in the same note\n\n${"עוד שורה\n\n".repeat(40)}סוף`;
const doc = (n) => page.evaluate((n) => __leaves[n].view.editor.cm.state.doc.toString(), n);
async function run(where, win, name) {
  const btn = (id) => win.locator(`[data-button=${id}]`), bar = win.locator(".selection-bar");
  const pick = async (w) => { const i = (await doc(name)).indexOf(w); await page.evaluate((n) => { __leaves[n].view.editor.cm.scrollDOM.scrollTop = 0; }, name); const c = await coords(page, name, i, i + w.length); await drag(win, { a: { x: c.a.x - 1, y: c.a.y }, b: c.b }); await frames(page, 4); };
  // Text runs the other way, so work out the middle of the selection from its left and right sides.
  const look = () => page.evaluate((n) => { const cm = __leaves[n].view.editor.cm, s = cm.state.selection.main, t = cm.dom.querySelector(".selection-bar")?.getBoundingClientRect(), p = cm.scrollDOM.getBoundingClientRect(), a = cm.coordsAtPos(s.from, 1), b = cm.coordsAtPos(s.to, -1); const one = Math.abs(a.top - b.top) < 5, c = cm.contentDOM.getBoundingClientRect(), mid = one ? (Math.min(a.left, b.left) + Math.max(a.right, b.right)) / 2 : (c.left + c.right) / 2; return t && { dir: cm.textDirection, off: Math.round((t.left + t.right) / 2 - mid), inside: t.left >= p.left && t.right <= p.right, atEdge: t.left - p.left < 12 || p.right - t.right < 12, clear: t.bottom <= Math.min(a.top, b.top) + 1 || t.top >= Math.max(a.bottom, b.bottom) - 1 }; }, name);
  for (const [w, what] of [["מילים פשוטות", "middle"], ["זאת", "start of a line"], ["פתיחה קצרה", "first line"], ["words in", "English words"], [P, "several lines"]]) { await pick(w); const r = await look(); check(`${where}: in place, ${what}`, r?.dir === 1 && r.inside && r.clear && (Math.abs(r.off) <= 2 || r.atEdge), r); }
  for (const [id, wanted] of [["heading", ["## ", "### ", ""]], ["bold", ["**", ""]], ["italic", ["*", ""]], ["quote", ["> ", ""]]]) {
    await openNoteAgain(); await pick("מילה אחת"); const b = await btn(id).boundingBox(); await win.mouse.move(b.x + 15, b.y + 15); const got = [];
    for (const _ of wanted) { await win.mouse.down(); await win.mouse.up(); await frames(page, 5); got.push((await doc(name)).split("\n").find((l) => l.includes("מילה אחת"))); }
    check(`${where}: ${id} ${wanted.length} times in one spot`, wanted.every((m, i) => got[i] === (id === "bold" || id === "italic" ? `שורה עם ${m}מילה אחת${m}` : `${m}שורה עם מילה אחת`)), got);
  }
  await openNoteAgain(); await win.locator(".mod-active .table-cell-wrapper", { hasText: /^תא ראשון$/ }).dblclick(); await frames(page, 8);
  const cell = await page.evaluate((n) => { const cm = __leaves[n].view.editor.cm, t = cm.dom.querySelector(".selection-bar")?.getBoundingClientRect(), s = cm.dom.ownerDocument.getSelection().getRangeAt(0).getBoundingClientRect(), p = cm.scrollDOM.getBoundingClientRect(); return t && { off: Math.round((t.left + t.right) / 2 - (s.left + s.right) / 2), atEdge: t.left - p.left < 12 || p.right - t.right < 12 }; }, name); check(`${where}: in place, table cell`, cell && (Math.abs(cell.off) <= 3 || cell.atEdge), cell);
  const b = await btn("bold").boundingBox(); await win.mouse.move(b.x + 15, b.y + 15); const cells = []; for (let i = 0; i < 2; i++) { await win.mouse.down(); await win.mouse.up(); await frames(page, 6); cells.push(/\| [^|]*ראשון[^|]*\|/.exec(await doc(name))?.[0].replace(/ +\|/, " |")); } check(`${where}: bold twice in a table cell`, /\*\*/.test(cells[0]) && !/\*/.test(cells[1]), cells);
  await win.locator(".mod-active .cm-line", { hasText: /^פתיחה קצרה$/ }).click(); await pick("מילה אחת"); await page.evaluate((n) => { __leaves[n].view.editor.focus(); app.commands.executeCommandById("quiet-toolbar:focus"); }, name); await frames(page); const x = async () => win.evaluate(() => document.activeElement.getBoundingClientRect().x);
  const x0 = await x(); await win.keyboard.press("ArrowLeft"); const x1 = await x(); check(`${where}: the left arrow key moves left`, x1 < x0, [x0, x1]); await win.keyboard.press("Escape");
  async function openNoteAgain() { await page.evaluate(async ([n, t]) => { const v = __leaves[n].view; v.editor.cm.dispatch({ changes: { from: 0, to: v.editor.cm.state.doc.length, insert: t }, selection: { anchor: 0 } }); v.editor.focus(); }, [name, T]); await frames(page, 5); }
}
try {
  await openNote(page, "Right", T); await run("one pane", page, "Right");
  await openNote(page, "Right2", T, { split: "vertical", reset: false }); await run("split", page, "Right2");
  const before = pages().length; await openNote(page, "RightPop", T, { split: "window", reset: false }); for (let i = 0; i < 30 && pages().length === before; i++) await page.waitForTimeout(100);
  const win = pages().at(-1); await win.waitForTimeout(500); await page.evaluate(() => { const w = __leaves.RightPop.view.containerEl.ownerDocument.defaultView; w.dispatchEvent(new w.FocusEvent("focus")); }); await run("pop-out", win, "RightPop");
} catch (e) { check("finished", false, e.message.split("\n")[0]); }
await page.evaluate(() => app.vault.setConfig("rightToLeft", false)); await page.evaluate(() => __leaves.RightPop?.detach());
done(); await browser.close();
