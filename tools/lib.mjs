import { connect } from "./connect.mjs";
export const PLUGIN = JSON.parse((await import("node:fs")).readFileSync(new URL("../manifest.json", import.meta.url))).id;
export async function setup() {
  const c = await connect();
  c.browser.contexts()[0].setDefaultTimeout(3000);
  await c.page.evaluate(async (id) => {
    if (!app.plugins.isEnabled()) await app.plugins.setEnable(true);
    // Scripts cannot see or click a macOS menu, so draw menus in the page. features.mjs checks the native one.
    app.vault.setConfig("nativeMenus", false);
    await app.plugins.loadManifests();
    for (const p of ["test-helper", id]) { await app.plugins.disablePlugin(p); await app.plugins.enablePluginAndSave(p); }
    document.querySelectorAll(".notice").forEach((e) => e.remove());
  }, PLUGIN);
  // Close the first-run dialog properly: removing it from the page would leave its focus trap on.
  while (await c.page.locator(".modal-container").count()) { await c.page.keyboard.press("Escape"); await c.page.waitForTimeout(100); }
  // Pop-outs left open by an earlier run would receive the next note.
  await c.page.evaluate(async () => {
    const old = [];
    app.workspace.iterateAllLeaves((l) => { if (l.view.containerEl.ownerDocument !== document) old.push(l); });
    old.forEach((l) => l.detach());
    await new Promise((r) => setTimeout(r, old.length ? 300 : 0));
  });
  return c;
}
/** Opens a note in a fresh leaf. split: null | "vertical" | "horizontal" | "window" */
export async function openNote(page, name, text, { split = null, source = false, reset = true } = {}) {
  await page.evaluate(async ({ name, text, split, source, reset }) => {
    const ws = app.workspace;
    if (reset) { ws.detachLeavesOfType("markdown"); ws.setActiveLeaf(ws.getMostRecentLeaf(ws.rootSplit)); ws.leftSplit.collapse(); ws.rightSplit.collapse(); }
    const path = name + ".md";
    let f = app.vault.getFileByPath(path);
    if (f) await app.vault.modify(f, text); else f = await app.vault.create(path, text);
    const leaf = split === "window" ? ws.openPopoutLeaf({ size: { width: 700, height: 560 } }) : split ? ws.getLeaf("split", split) : ws.getLeaf(false);
    await leaf.openFile(f, { state: { mode: "source", source }, active: true });
    ws.setActiveLeaf(leaf, { focus: true });
    (window.__leaves ??= {})[name] = leaf;
  }, { name, text, split, source, reset });
  await page.waitForFunction((n) => { const cm = __leaves[n].view?.editor?.cm; return cm?.dom.isConnected && cm.dom.getBoundingClientRect().width > 0; }, name);
  await frames(page, 6);
}
/** Waits for a few painted frames plus a short pause, which is longer than any timer in the plugin. */
export const frames = (page, n = 3) => page.evaluate(async (n) => { for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); await new Promise((r) => setTimeout(r, 25)); }, n);
/** Screen positions for a range of a note, in its own window. */
export const coords = (page, name, from, to, scroll = true) => page.evaluate(async ({ name, from, to, scroll }) => {
  const cm = __leaves[name].view.editor.cm;
  if (scroll) { cm.dispatch({ effects: __cm.view.EditorView.scrollIntoView(from, { y: "nearest", yMargin: 5 }) }); for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame); }
  const a = cm.coordsAtPos(from, 1), b = cm.coordsAtPos(to, -1);
  return { a: a && { x: a.left, y: (a.top + a.bottom) / 2 }, b: b && { x: b.right, y: (b.top + b.bottom) / 2 } };
}, { name, from, to, scroll });
/** Selects with real mouse events. */
export async function drag(win, { a, b }) {
  await win.mouse.move(a.x + 0.5, a.y); await win.mouse.down();
  await win.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 }); await win.mouse.move(b.x, b.y, { steps: 2 }); await win.mouse.up();
}
/** Where a tooltip is, whether it is fully visible, and what it covers. */
export const inspect = (page, name, cls = "selection-bar") => page.evaluate(({ name, cls }) => {
  const cm = __leaves[name].view.editor.cm, doc = cm.dom.ownerDocument, win = doc.defaultView;
  const el = cm.dom.querySelector("." + cls), r = (x) => Math.round(x * 10) / 10;
  const pane = cm.scrollDOM.getBoundingClientRect(), { from, to } = cm.state.selection.main;
  const a = cm.coordsAtPos(from, 1), b = cm.coordsAtPos(to, -1);
  const out = { shown: !!el, selected: cm.state.sliceDoc(from, to).slice(0, 24), docs: doc === document ? "main" : "popout" };
  if (!el) return out;
  const t = el.getBoundingClientRect();
  if (t.top < -5000) return { ...out, shown: false, offscreen: true };
  const hit = (x, y) => x >= 0 && y >= 0 && x < win.innerWidth && y < win.innerHeight && el.contains(doc.elementFromPoint(x, y));
  const pts = [[t.left + 3, t.top + 3], [t.right - 3, t.top + 3], [t.left + 3, t.bottom - 3], [t.right - 3, t.bottom - 3]];
  const selCentre = a && b ? (b.top >= a.bottom ? (cm.contentDOM.getBoundingClientRect().left + cm.contentDOM.getBoundingClientRect().right) / 2 : (a.left + b.right) / 2) : null;
  return { ...out, box: [t.left, t.top, t.width, t.height].map(r), pane: [pane.left, pane.top, pane.right, pane.bottom].map(r),
    side: a && t.bottom <= a.top + 1 ? "above" : b && t.top >= b.bottom - 1 ? "below" : "over", gap: a && t.bottom <= a.top + 1 ? r(a.top - t.bottom) : b ? r(t.top - b.bottom) : null,
    offCentre: selCentre === null ? null : r((t.left + t.right) / 2 - selCentre), visibleCorners: pts.filter(([x, y]) => hit(x, y)).length };
}, { name, cls });
