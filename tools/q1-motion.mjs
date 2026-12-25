// Question 1, moving parts: scrolling, resizing, moving a pane to another window.
import { setup, openNote, coords, drag, inspect, frames } from "./lib.mjs";
import { check, done } from "./check.mjs";
const { browser, page } = await setup();
const TEXT = Array.from({ length: 300 }, (_, i) => `Line ${i} has some words to select.`).join("\n\n");
const at = (i) => TEXT.indexOf(`Line ${i} `);
await openNote(page, "Move", TEXT);
await drag(page, await coords(page, "Move", at(6), at(6) + 6)); await frames(page);
// Compare toolbar and text positions in every painted frame while the wheel turns.
const measure = (name, win) => page.evaluate(async ({ name, pos }) => {
  const cm = __leaves[name].view.editor.cm, w = cm.dom.ownerDocument.defaultView, out = [];
  for (let i = 0; i < 40; i++) await new Promise((r) => w.requestAnimationFrame(() => { const m = new w.MessageChannel(); m.port1.onmessage = () => { const el = cm.dom.querySelector(".selection-bar"), t = el?.getBoundingClientRect(), c = cm.coordsAtPos(pos); out.push(t && t.top > -5000 && c ? { gap: Math.min(Math.abs(c.top - t.bottom - 8), Math.abs(t.top - c.bottom - 8)), top: cm.scrollDOM.scrollTop } : { hidden: true, top: cm.scrollDOM.scrollTop }); r(); }; m.port2.postMessage(0); }));
  return out;
}, { name, pos: at(6) });
async function scrollTest(label, name, win) {
  const running = measure(name); 
  for (let i = 0; i < 10; i++) { await win.mouse.wheel(0, i < 6 ? 17 + i : -19); await win.waitForTimeout(25); }
  const s = await running, moved = new Set(s.map((x) => Math.round(x.top))).size, gaps = s.filter((x) => !x.hidden).map((x) => x.gap);
  check(`${label}: toolbar stays with the text while scrolling`, moved > 5 && Math.max(...gaps) < 1.5, `${moved} scroll positions, worst drift after paint ${Math.max(...gaps).toFixed(1)} px`);
  await win.mouse.wheel(0, 3000); await frames(page, 8); let r = await inspect(page, name); check(`${label}: hides when the text scrolls away`, !r.shown, r.box ?? "");
  await win.mouse.wheel(0, -4000); await frames(page, 8); r = await inspect(page, name); check(`${label}: returns when the text returns`, r.shown && r.visibleCorners === 4, r);
}
await scrollTest("main window", "Move", page);
await page.evaluate(() => app.workspace.leftSplit.expand()); await page.waitForTimeout(450);
let r = await inspect(page, "Move"); check("follows when a sidebar opens", r.shown && r.visibleCorners === 4 && Math.abs(r.gap) === 8, r);
await page.evaluate(() => app.workspace.leftSplit.collapse()); await page.waitForTimeout(450);
// Move the same pane to a pop-out
const wait = browser.contexts()[0].waitForEvent("page");
await page.evaluate(() => { app.workspace.moveLeafToPopout(__leaves.Move); });
const pop = await wait; await page.waitForTimeout(500); await pop.bringToFront().catch(() => {});
await drag(pop, await coords(page, "Move", at(8), at(8) + 6)); await frames(page, 5);
r = await inspect(page, "Move"); check("works after its pane moves to a pop-out", r.shown && r.docs === "popout" && r.visibleCorners === 4, r);
const box = r.box; await pop.mouse.click(box[0] + 20, box[1] + 20); await frames(page);
const text = () => page.evaluate((p) => __leaves.Move.view.editor.cm.state.doc.lineAt(p).text, at(8));
check("bold by mouse in the pop-out", (await text()).startsWith("**Line 8**"), await text());
await pop.keyboard.press("Meta+z"); await frames(page); check("undo in the pop-out", (await text()).startsWith("Line 8 "), await text());
await drag(pop, await coords(page, "Move", at(8), at(8) + 6)); await frames(page);
await pop.locator("[data-button=heading]").click(); await frames(page); check("heading command reaches the pop-out", (await text()).startsWith("## Line 8"), await text());
await pop.keyboard.press("Meta+z"); await frames(page);
await drag(pop, await coords(page, "Move", at(8), at(8) + 6)); await frames(page);
await pop.locator("[data-button=more]").click(); await frames(page, 6);
check("More menu opens in the pop-out", (await pop.locator(".menu .menu-item").count()) >= 4, await pop.locator(".menu .menu-item-title").allTextContents());
await pop.locator(".menu .menu-item", { hasText: "Highlight" }).click().catch(() => {}); await frames(page); check("highlight from the menu", (await text()).startsWith("==Line 8=="), await text());
// Rerun scrolling in the pop-out with a fresh selection
await drag(pop, await coords(page, "Move", at(6), at(6) + 6)); await frames(page); await scrollTest("pop-out", "Move", pop);
// Back to the main window
await page.evaluate(() => { const l = app.workspace.getLeaf("split"); }); 
await page.evaluate(() => app.workspace.detachLeavesOfType("markdown"));
done(); await browser.close();
