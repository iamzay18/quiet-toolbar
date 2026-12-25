// Question 1: does the toolbar sit in the right place in panes, at edges, while scrolling and in pop-outs?
import { setup, openNote, coords, drag, inspect, frames, PLUGIN } from "./lib.mjs";
import { writeFileSync } from "node:fs";
const { browser, page, pages } = await setup();
const para = "First words of a paragraph that is long enough to wrap in a narrow pane and reach its right edge several times over, so that both edges get tested. ";
const TEXT = Array.from({ length: 60 }, (_, i) => `P${i} ${para}`).join("\n\n");
const rows = [];
const line = (i) => TEXT.indexOf(`P${i} `);
async function selectAt(win, name, which) {
  // which: first/last word on the first visual line of a paragraph, top line, bottom line, several lines
  const range = await page.evaluate(({ name, which, base }) => {
    const cm = __leaves[name].view.editor.cm, end = cm.moveToLineBoundary(__cm.state.EditorSelection.cursor(base), true).head;
    const text = cm.state.doc;
    if (which === "left") return [base, base + 2];
    if (which === "right") { const s = text.sliceString(base, end).trimEnd(); return [base + s.lastIndexOf(" ") + 1, base + s.length]; }
    if (which === "multi") return [base + 3, base + 3 + para_len()]; function para_len() { return text.lineAt(base).length + 20; }
    return [base + 9, base + 14];
  }, { name, which, base: which === "top" ? 0 : line(3) });
  const c = await coords(page, name, ...range); await drag(win, c); await frames(page);
}
async function record(where, which, name) {
  rows.push({ kind, where, which, ...(await inspect(page, name, kind === "ours" ? "selection-bar" : "plain-tooltip")) });
}
async function edges(where, win, name) {
  for (const which of ["left", "right", "middle", "top", "multi"]) {
    await page.evaluate((n) => { __leaves[n].view.editor.cm.scrollDOM.scrollTop = 0; }, name); await frames(page, 1);
    await selectAt(win, name, which); await record(where, which, name);
  }
  // A line pushed right up to the top edge of the pane
  await page.evaluate(([n, p]) => { const cm = __leaves[n].view.editor.cm; cm.dispatch({ effects: __cm.view.EditorView.scrollIntoView(p, { y: "start", yMargin: 2 }) }); }, [name, line(9)]); await frames(page);
  await drag(win, await coords(page, name, line(9) + 9, line(9) + 14, false)); await frames(page); await record(where, "at top", name);
  // Last visible line of the pane
  const at = await page.evaluate((n) => { const cm = __leaves[n].view.editor.cm, r = cm.scrollDOM.getBoundingClientRect(); const p = cm.posAtCoords({ x: cm.contentDOM.getBoundingClientRect().left + 60, y: r.bottom - 14 }, false); const w = cm.state.wordAt(p) ?? { from: p, to: p + 4 }; return [w.from, w.to]; }, name);
  await drag(win, await coords(page, name, ...at, false)); await frames(page); await record(where, "bottom", name);
  // Whole note
  await win.keyboard.press("Meta+a"); await frames(page); await record(where, "all", name);
}
let kind;
for (kind of process.argv.slice(2)) {
  // One at a time: CodeMirror moves tooltips out of each other's way, and they share settings.
  await page.evaluate(async ([k, id]) => { app.workspace.detachLeavesOfType("markdown"); __plain(k === "plain"); await app.plugins[k === "plain" ? "disablePlugin" : "enablePlugin"](id); }, [kind, PLUGIN]);
await openNote(page, "One", TEXT); await edges("one pane", page, "One");
await openNote(page, "Two", TEXT, { split: "vertical", reset: false }); await edges("right split", page, "Two"); await edges("left split", page, "One");
await openNote(page, "Three", TEXT, { split: "horizontal", reset: false }); await edges("lower split", page, "Three");
const opened = browser.contexts()[0].waitForEvent("page").catch(() => null);
await openNote(page, "Pop", TEXT, { split: "window", reset: false });
const pop = await Promise.race([opened, new Promise((r) => setTimeout(() => r(null), 3000))]) ?? pages().at(-1);
await edges("pop-out", pop, "Pop");
}
await page.evaluate(async (id) => { app.workspace.detachLeavesOfType("markdown"); __plain(false); await app.plugins.enablePlugin(id); }, PLUGIN);
writeFileSync(`.context/tmp/q1-${process.argv.slice(2).join("-")}.json`, JSON.stringify(rows, null, 1));
const f = (o) => (!o.shown ? "hidden" + (o.offscreen ? "(off)" : "") : `${o.side} gap=${o.gap} corners=${o.visibleCorners}/4 off-centre=${o.offCentre}`);
for (const r of rows) console.log(kind.padEnd(6), r.where.padEnd(12), r.which.padEnd(7), f(r));
const good = rows.filter((r) => r.shown && r.visibleCorners === 4 && (r.side !== "over" || r.which === "all")).length;
console.log(`${kind}: fully visible and clear of the text ${good}/${rows.length}`);
await browser.close();
