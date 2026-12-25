// Opens and closes the More menu many times, then checks that its actions work and that nothing stays in memory.
// The native menus are real ones, but the test closes and picks from them itself, so none appears on the screen.
import { setup, openNote, PLUGIN } from "./lib.mjs";
import { check, done } from "./check.mjs";
const { browser, page } = await setup(); const cdp = await page.context().newCDPSession(page);
const native = (on) => page.evaluate((on) => app.vault.setConfig("nativeMenus", on), on);
/** Catches native menus in a window. `__pick(null)` closes one, `__pick(name, order)` also chooses an item. */
const catchMenus = (win) => win.evaluate(() => {
  const M = window.electron.remote.Menu; if (window.__build) return; const build = (window.__build = M.buildFromTemplate);
  M.buildFromTemplate = (t) => { const m = build.call(M, t); m.popup = () => {}; window.__menu = { m, labels: t.map((i) => i.label) }; return m; };
  window.__pick = async (label, order) => {
    const { m, labels } = window.__menu ?? {}; window.__menu = null; if (!m) throw new Error("no native menu opened");
    const wait = () => new Promise((r) => setTimeout(r, 60)), close = async () => { m.emit("menu-will-close"); await wait(); };
    if (order !== "click first") await close();
    if (order === "long after closing") await new Promise((r) => setTimeout(r, 500));
    if (label) { m.items[labels.indexOf(label)].click(); await wait(); }
    if (order === "click first") await close();
  };
});
const release = (win) => win.evaluate(() => { if (window.__build) window.electron.remote.Menu.buildFromTemplate = window.__build; delete window.__build; delete window.__menu; delete window.__pick; });
const collect = async () => { for (let i = 0; i < 3; i++) { await cdp.send("HeapProfiler.collectGarbage"); await page.waitForTimeout(120); } };
/** What is left of the toolbars and editors that this script marked. */
const left = async (tag) => {
  await collect(); const { result } = await cdp.send("Runtime.evaluate", { expression: "HTMLDivElement.prototype" }); const q = await cdp.send("Runtime.queryObjects", { prototypeObjectId: result.objectId });
  const n = await cdp.send("Runtime.callFunctionOn", { objectId: q.objects.objectId, arguments: [{ value: tag }], functionDeclaration: "function(tag){const m=this.filter(e=>e.menuCheck===tag);return{toolbars:m.filter(e=>e.classList.contains('selection-bar')).length,notes:m.filter(e=>e.classList.contains('cm-editor')).length}}", returnByValue: true });
  await cdp.send("Runtime.releaseObject", { objectId: q.objects.objectId }); return n.result.value; };

// Memory: 8 notes, each with More opened and closed 5 times.
async function memory(mode) {
  const tag = `${mode} ${Date.now()}`; await native(mode !== "off"); await openNote(page, "Base", "base"); if (mode !== "off") await catchMenus(page);
  const opened = await page.evaluate(async ([tag, mode]) => {
    const ws = app.workspace, wait = (t) => new Promise((r) => setTimeout(r, t)), path = "Menu.md", text = "alpha beta gamma"; let opened = 0;
    const f = app.vault.getFileByPath(path) ?? (await app.vault.create(path, text));
    for (let i = 0; i < 8; i++) {
      await app.vault.modify(f, text); const l = ws.getLeaf("tab"); await l.openFile(f, { state: { mode: "source", source: false }, active: true }); ws.setActiveLeaf(l, { focus: true }); await wait(50);
      const cm = l.view.editor.cm; cm.focus(); await wait(20); cm.dispatch({ selection: { anchor: 0, head: 5 } }); await wait(40); cm.dom.menuCheck = tag;
      for (let k = 0; k < 5; k++) {
        const bar = cm.dom.querySelector(".selection-bar"); if (!bar) break; bar.menuCheck = tag;
        // The mouse follows the setting. A click with no click count comes from a key.
        bar.querySelector("[data-button=more]").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: mode === "key" ? 0 : 1 })); await wait(20);
        const drawn = document.querySelectorAll(".menu .menu-item"), pick = k === 4;
        if (mode === "off") { if (drawn.length) opened++; if (pick) drawn[0].click(); else document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); await wait(20); }
        else if (window.__menu) { opened++; await window.__pick(pick ? "Strikethrough" : null); }
      }
      l.detach();
    }
    ws.setActiveLeaf(__leaves.Base, { focus: true }); await wait(100); return opened;
  }, [tag, mode]);
  await release(page); const name = { off: "native menus off", on: "native menus on", key: "opened with a key" }[mode], kept = await left(tag);
  check(`${name}: More opened 40 times`, opened === 40, opened); check(`${name}: no closed toolbar stays in memory`, kept.toolbars === 0, kept); check(`${name}: no closed note stays in memory`, kept.notes === 0, kept);
}

const RESULT = { Strikethrough: "alpha ~~beta~~ **gamma**", Highlight: "alpha ==beta== **gamma**", "Inline code": "alpha `beta` **gamma**", "Clear formatting": "alpha beta gamma" };
const doc = () => page.evaluate(() => __leaves.Menu.view.editor.getValue());
async function actions(where) {
  const t = "alpha beta **gamma**"; await openNote(page, "Menu", t); let win = page;
  if (where === "pop-out") {
    const known = new Set(browser.contexts().flatMap((c) => c.pages())); await openNote(page, "Menu", t, { split: "window" }); await page.waitForTimeout(500);
    win = browser.contexts().flatMap((c) => c.pages()).find((p) => !known.has(p)); if (!win) throw new Error("no pop-out");
    await page.evaluate(() => { const w = __leaves.Menu.view.containerEl.ownerDocument.defaultView; w.dispatchEvent(new w.FocusEvent("focus")); });
  }
  const select = async (words) => { await page.evaluate(async ([t, words]) => { const { editor } = __leaves.Menu.view; editor.setValue(t); editor.focus(); const i = t.indexOf(words); editor.cm.dispatch({ selection: { anchor: i, head: i + words.length } }); }, [t, words]); await win.waitForTimeout(90); };
  const more = win.locator("[data-button=more]"), word = (label) => (label === "Clear formatting" ? "**gamma**" : "beta");
  const ends = async (name, label) => { await win.waitForTimeout(60); const got = await doc(); check(`${where}: ${name}: ${label}`, got === RESULT[label], got); };
  await native(false);
  for (const label of Object.keys(RESULT)) {
    await select(word(label)); await more.click(); await win.locator(".menu .menu-item", { hasText: label }).click(); await ends("mouse", label);
    await select(word(label)); await more.click(); await win.waitForTimeout(60); for (let i = 0; i <= Object.keys(RESULT).indexOf(label); i++) await win.keyboard.press("ArrowDown"); await win.keyboard.press("Enter"); await ends("arrow keys in the menu", label);
  }
  for (const on of [false, true]) {
    await native(on); await catchMenus(win);
    for (const label of Object.keys(RESULT)) for (const order of ["click first", "close first", "long after closing"]) {
      await select(word(label)); await page.evaluate((id) => app.commands.executeCommandById(`${id}:focus`), PLUGIN); await win.keyboard.press("End"); await win.keyboard.press("Enter"); await win.waitForTimeout(60);
      if (order === "long after closing") await collect();
      await win.evaluate(([label, order]) => window.__pick(label, order), [label, order]); await ends(`key, native menus ${on ? "on" : "off"}, ${order}`, label);
    }
    if (on) { await select("beta"); await more.click(); await win.waitForTimeout(60); await win.evaluate(() => window.__pick("Highlight")); await ends("mouse, native menus on", "Highlight"); }
    // The same toolbar still works after its menu has closed.
    await select("alpha"); await more.evaluate((e) => e.click()); await win.waitForTimeout(60); await win.evaluate(() => window.__pick(null)); await win.locator("[data-button=bold]").click(); await win.waitForTimeout(60); check(`${where}: Bold works after the menu closes`, (await doc()) === "**alpha** beta **gamma**", await doc());
    await more.evaluate((e) => e.click()); await win.waitForTimeout(60); await win.evaluate(() => window.__pick("Strikethrough")); await win.waitForTimeout(60); check(`${where}: More works a second time`, (await doc()) === "**~~alpha~~** beta **gamma**" || (await doc()) === "~~**alpha**~~ beta **gamma**", await doc());
    await release(win);
  }
  await native(false); await page.evaluate(() => __leaves.Menu.detach());
}
for (const [name, run] of [["off", () => memory("off")], ["on", () => memory("on")], ["key", () => memory("key")], ["note", () => actions("note")], ["pop-out", () => actions("pop-out")]])
  if (!process.argv[2] || process.argv[2] === name) { try { await run(); } catch (e) { check(`${name}: stopped early`, false, e.message.split("\n")[0]); } }
await native(false); done(); await browser.close();
