// Buttons, link field, menu, keyboard, undo, places the toolbar must stay away from, and unloading.
import { setup, openNote, coords, drag, inspect, frames, PLUGIN } from "./lib.mjs";
import { check, done } from "./check.mjs";
const { browser, page } = await setup();
const doc = (n = "Act") => page.evaluate((n) => __leaves[n].view.editor.cm.state.doc.toString(), n);
const sel = () => page.evaluate(() => { const s = __leaves.Act.view.editor.cm.state; return s.sliceDoc(s.selection.main.from, s.selection.main.to); });
const bar = page.locator(".selection-bar"), btn = (id) => page.locator(`[data-button="${id}"]`), shown = async () => (await inspect(page, "Act")).shown;
const caretInText = () => page.evaluate(() => document.activeElement === __leaves.Act.view.editor.cm.contentDOM);
const pick = async (text) => { const t = await doc(), i = t.indexOf(text); await drag(page, await coords(page, "Act", i, i + text.length)); await frames(page); };
const attr = (id, name) => btn(id).getAttribute(name);
for (const source of [false, true]) {
  const m = source ? "source" : "live preview";
  await openNote(page, "Act", "alpha beta gamma\n\nsecond para\n\nthird para", { source });
  // Dragging
  const t = await doc(), c = await coords(page, "Act", 6, 10);
  await page.mouse.move(c.a.x + 0.5, c.a.y); await page.mouse.down(); await page.mouse.move(c.b.x, c.b.y, { steps: 5 }); await frames(page);
  check(`${m}: hidden while dragging`, !(await shown())); await page.mouse.up(); await frames(page); check(`${m}: shown on release`, await shown()); check(`${m}: focus stays in the text`, await caretInText(), await page.evaluate(() => `active: ${document.activeElement.className.slice(0, 60)} | page focused: ${document.hasFocus()} | leaf active: ${app.workspace.activeLeaf === __leaves.Act}`));
  await btn("bold").click(); await frames(page); check(`${m}: bold`, (await doc()).startsWith("alpha **beta** gamma"));
  check(`${m}: bold shows as on`, (await attr("bold", "aria-pressed")) === "true"); check(`${m}: selection kept`, (await sel()) === "beta", await sel());
  await btn("italic").click(); await frames(page); check(`${m}: italic on bold`, (await doc()).startsWith("alpha ***beta*** gamma"));
  await page.keyboard.press("Meta+z"); await frames(page); check(`${m}: one undo removes italic only`, (await doc()).startsWith("alpha **beta** gamma"), await doc());
  await page.keyboard.press("Meta+z"); await frames(page); check(`${m}: one undo removes bold`, (await doc()) === t); await page.keyboard.press("Meta+Shift+z"); await frames(page); check(`${m}: redo`, (await doc()).startsWith("alpha **beta** gamma"));
  await page.keyboard.press("Meta+z"); await page.keyboard.press("Meta+a"); await frames(page);
  await btn("bold").click(); await frames(page); check(`${m}: bold three paragraphs`, (await doc()) === "**alpha beta gamma**\n\n**second para**\n\n**third para**", await doc());
  await btn("bold").click(); await frames(page); check(`${m}: unbold three paragraphs`, (await doc()) === t, await doc());
  await pick("beta"); const seen = [];
  for (let i = 0; i < 3; i++) { await btn("heading").click(); await frames(page); seen.push((await doc()).split("\n")[0]); }
  check(`${m}: heading cycles`, seen.join("|") === "## alpha beta gamma|### alpha beta gamma|alpha beta gamma", seen.join("|"));
  await btn("quote").click(); await frames(page); check(`${m}: quote`, (await doc()).startsWith("> alpha")); check(`${m}: quote shows as on`, (await attr("quote", "aria-pressed")) === "true"); await btn("quote").click(); await frames(page); check(`${m}: unquote`, (await doc()) === t);
  // Link
  await pick("beta"); await btn("link").click(); await frames(page); check(`${m}: link field has focus`, await page.evaluate(() => document.activeElement.matches(".selection-bar input")));
  await page.keyboard.type("example.com"); await page.keyboard.press("Enter"); await frames(page); check(`${m}: link added`, (await doc()).startsWith("alpha [beta](https://example.com) gamma"), (await doc()).split("\n")[0]); check(`${m}: focus back in text`, await caretInText());
  await btn("link").click(); await frames(page); check(`${m}: link pre-filled`, (await page.locator(".selection-bar input").inputValue()) === "https://example.com"); await page.keyboard.press("Escape"); await frames(page); check(`${m}: Escape cancels the field, keeps the bar`, (await shown()) && (await page.locator(".selection-bar input").count()) === 0 && (await caretInText()));
  await btn("link").click(); await frames(page); await page.keyboard.press("Backspace"); await page.keyboard.press("Enter"); await frames(page); check(`${m}: empty field removes the link`, (await doc()) === t, (await doc()).split("\n")[0]);
  // Menu
  await pick("beta"); await btn("more").click(); await frames(page, 6); await page.locator(".menu .menu-item", { hasText: "Strikethrough" }).click(); await frames(page); check(`${m}: strikethrough from More`, (await doc()).startsWith("alpha ~~beta~~ gamma"), (await doc()).split("\n")[0]);
  await btn("more").click({ timeout: 2000 }).catch(() => {}); await frames(page, 6); await page.locator(".menu .menu-item", { hasText: "Clear" }).click({ timeout: 2000 }).catch(() => {}); await frames(page); check(`${m}: clear formatting`, (await doc()) === t, (await doc()).split("\n")[0]);
  // Keyboard only
  await pick("beta"); await page.keyboard.press("Escape"); await frames(page); check(`${m}: Escape hides the bar`, !(await shown())); check(`${m}: Escape keeps the selection`, (await sel()) === "beta", await sel());
  await page.evaluate((id) => app.commands.executeCommandById(`${id}:focus`), PLUGIN); await frames(page); const focusCls = () => page.evaluate(() => (document.activeElement.dataset.button ?? document.activeElement.className));
  check(`${m}: focus command shows and focuses the bar`, (await focusCls()).includes("bold"), await focusCls());
  await page.keyboard.press("ArrowRight"); check(`${m}: right arrow`, (await focusCls()).includes("italic")); await page.keyboard.press("End"); check(`${m}: End`, (await focusCls()).includes("more")); await page.keyboard.press("ArrowRight"); check(`${m}: wraps`, (await focusCls()).includes("bold")); await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter"); await frames(page); check(`${m}: Enter applies italic`, (await doc()).startsWith("alpha *beta* gamma"), (await doc()).split("\n")[0]); check(`${m}: focus stays on the button`, (await focusCls()).includes("italic"));
  await page.keyboard.press("Space"); await frames(page); check(`${m}: Space removes italic`, (await doc()) === t); await page.keyboard.press("Escape"); await frames(page); check(`${m}: Escape returns to the text`, await caretInText());
  await page.keyboard.press("ArrowRight"); await frames(page); check(`${m}: hides when the selection collapses`, !(await shown()));
  await page.keyboard.press("Shift+ArrowLeft"); await frames(page); check(`${m}: shows for a keyboard selection`, await shown());
  await page.keyboard.type("x"); await frames(page); check(`${m}: hides on typing over`, !(await shown()));
}
// Where it must not appear
const S = "---\ntag: hello\n---\n\nplain `code here` text $a+b$ end\n\n```js\nlet value = 1\n```\n\n$$\nmath block\n$$\n\n| head one | two |\n| --- | --- |\n| cell | x |\n\nlast";
await openNote(page, "Act", S, { source: true });
for (const w of ["hello", "code", "a+b", "value", "math"]) { await pick(w); check(`not shown in ${w}`, !(await shown()) && (await sel()) === w, await sel()); }
for (const w of ["plain", "cell", "last"]) { await pick(w); check(`shown on ${w}`, await shown()); }
await page.evaluate(() => { const cm = __leaves.Act.view.editor.cm, E = __cm.state.EditorSelection; cm.dispatch({ selection: E.create([E.range(20, 25), E.range(37, 41)]) }); }); await frames(page); check("not shown for several cursors", !(await shown()));
// Focus and other panes
await openNote(page, "Act", "alpha beta gamma"); await openNote(page, "Other", "delta epsilon", { split: "vertical", reset: false });
await pick("beta"); check("shown in first pane", await shown()); await drag(page, await coords(page, "Other", 0, 5)); await frames(page);
check("only one toolbar when moving between panes", (await bar.count()) === 1 && (await inspect(page, "Other")).shown, await bar.count());
await btn("bold").click(); await frames(page); check("applies to the active pane", (await doc("Other")) === "**delta** epsilon" && (await doc()) === "alpha beta gamma");
// Vim mode keeps its own Escape
await page.evaluate(() => { app.vault.setConfig("vimMode", true); app.workspace.updateOptions(); }); await openNote(page, "Act", "alpha beta gamma"); await pick("beta");
check("vim: shown on selection", await shown()); await page.keyboard.press("Escape"); await frames(page); check("vim: Escape leaves visual mode", !(await shown()) && (await sel()) === "" && (await doc()) === "alpha beta gamma", { sel: await sel(), vim: await page.evaluate(() => __leaves.Act.view.editor.cm.scrollDOM.className) });
await page.evaluate(() => { app.vault.setConfig("vimMode", false); app.workspace.updateOptions(); });
// Clicking again without moving the mouse, although the first click moved the text
const ONCE = "Plan the garden before spring and buy seeds early.\n\nA second line with some words in it to select, long enough to wrap in this pane and carry on for a while after that point so there is more than one row.\n\nEnd.";
for (const [word, where] of [["the garden", "first line"], ["second line", "middle"], ["while after", "wrapped line"]]) {
  for (const [id, open, close] of [["heading", "## ", ""], ["quote", "> ", ""], ["bold", "**", "**"], ["italic", "*", "*"]]) {
    await openNote(page, "Act", ONCE); await pick(word); const b = await btn(id).boundingBox(); await page.mouse.move(b.x + 15, b.y + 15);
    const click = async () => { await page.mouse.down(); await page.mouse.up(); await frames(page, 4); return (await doc()).split("\n").find((l) => l.includes(word)); };
    const plain = ONCE.split("\n").find((l) => l.includes(word)), on = close ? plain.replace(word, `${open}${word}${close}`) : open + plain, got = [await click(), await click()];
    check(`${id} twice in one spot, ${where}`, got[0] === on && got[1] === (id === "heading" ? `### ${plain}` : plain), got.map((l) => l.slice(0, 30)));
    if (id === "heading") { const last = await click(); check(`heading a third time, ${where}`, last === plain, last.slice(0, 30)); }
    const over = await page.evaluate(() => { const t = document.querySelector(".selection-bar").getBoundingClientRect(), cm = __leaves.Act.view.editor.cm, a = cm.coordsAtPos(cm.state.selection.main.from, 1), z = cm.coordsAtPos(cm.state.selection.main.to, -1); return t.bottom > a.top && t.top < z.bottom; });
    check(`${id}: the toolbar stays clear of the text, ${where}`, !over);
  }
}
for (const id of ["bold", "italic"]) {
  await openNote(page, "Act", "Above\n\n| one | two |\n| --- | --- |\n| first | d |\n\nBelow"); await page.locator(".table-cell-wrapper", { hasText: /^first$/ }).dblclick(); await frames(page, 8); const b = await btn(id).boundingBox(); await page.mouse.move(b.x + 15, b.y + 15); const got = [];
  for (let i = 0; i < 2; i++) { await page.mouse.down(); await page.mouse.up(); await frames(page, 6); got.push((await doc()).split("\n")[4].split("|")[1].trim()); } check(`${id} twice in one spot, table cell`, /^\*+first\*+$/.test(got[0]) && got[1] === "first", got);
}
{
  const at = async () => { const b = await bar.boundingBox(); return [Math.round(b.x), Math.round(b.y)]; }, same = (a, b) => a.join() === b.join();
  await openNote(page, "Act", ONCE + "\n\nMore.".repeat(60)); await pick("second line"); const usual = await at(); await btn("heading").click(); await frames(page, 4); const held = await at(); check("a click leaves the toolbar in place", same(usual, held), [usual, held]);
  const scroll = (by) => page.evaluate((by) => { __leaves.Act.view.editor.cm.scrollDOM.scrollTop += by; }, by);
  await scroll(20); await frames(page, 6); const moved = await at(); check("a toolbar left in place still scrolls with the text", moved[0] === held[0] && moved[1] === held[1] - 20, [held, moved]);
  await scroll(-20); await frames(page, 6); await page.mouse.move(5, 500); await page.keyboard.press("Shift+ArrowRight"); await frames(page, 4); const free = await at(); check("it is centred again after the pointer leaves", free[0] !== held[0], [held, free]);
  const fill = () => btn("more").evaluate((e) => getComputedStyle(e).backgroundColor), closed = await fill(); await btn("more").click(); await frames(page); const hovered = await fill();
  await page.locator(".menu .menu-item").nth(1).hover(); await frames(page, 4); const open = await fill(); check("More looks open while its menu is", open !== closed && open === hovered, [closed, hovered, open]);
  await page.keyboard.press("Escape"); await frames(page);
}
// Escape closes one thing at a time
for (const cell of [false, true]) {
  const where = cell ? "table cell" : "text", menus = () => page.locator(".menu").count();
  await openNote(page, "Act", "alpha beta gamma\n\n| one | two |\n| --- | --- |\n| first | d |\n\nend"); if (cell) { await page.locator(".table-cell-wrapper", { hasText: /^first$/ }).dblclick(); await frames(page, 8); } else await pick("beta");
  await btn("more").click(); await frames(page); check(`${where}: the menu opens`, (await menus()) === 1); await page.keyboard.press("Escape"); await frames(page, 4); check(`${where}: Escape closes only the menu`, (await menus()) === 0 && (await shown()));
  await page.keyboard.press("Escape"); await frames(page, 4); check(`${where}: a second Escape hides the toolbar`, !(await shown()));
}
// Unload
await openNote(page, "Act", "alpha beta gamma"); await pick("beta"); await page.evaluate((id) => app.plugins.disablePlugin(id), PLUGIN); await frames(page);
check("unloading removes the toolbar", (await bar.count()) === 0); check("unloading removes the command", await page.evaluate((id) => !app.commands.commands[`${id}:focus`], PLUGIN)); await pick("gamma"); check("nothing appears after unloading", (await bar.count()) === 0);
await page.evaluate((id) => app.plugins.enablePlugin(id), PLUGIN); await frames(page); await pick("beta"); check("works after turning it on again", await shown());
done(); await browser.close();
