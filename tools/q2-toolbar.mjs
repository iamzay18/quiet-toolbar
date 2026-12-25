// Runs the same cases through the real toolbar buttons, then checks how Obsidian itself renders the result.
import { setup, openNote } from "./lib.mjs";
import { check, done } from "./check.mjs";
import { CASES } from "../tests/cases.mjs";
const { browser, page } = await setup();
const BUTTON = { "editor:toggle-bold": "bold", "editor:toggle-italics": "italic" };
const cases = CASES.filter((c) => BUTTON[c.cmd]).map((c) => ({ ...c, button: BUTTON[c.cmd] }));
for (const source of [false, true]) {
  await openNote(page, "Toggle", "", { source });
  const results = await page.evaluate(async (cases) => {
    const { MarkdownRenderer, Component } = window.__ob, { isolateHistory } = __cm.commands, out = [];
    const cm = __leaves.Toggle.view.editor.cm, ed = __leaves.Toggle.view.editor, wait = () => new Promise((r) => setTimeout(r, 12));
    const press = async (id) => { const b = cm.dom.querySelector(`[data-button="${id}"]`); if (!b) return false; b.click(); await wait(); return true; };
    const tags = { bold: "strong", italic: "em" };
    // The visible characters that Obsidian renders inside the format's tag.
    const rendered = async (md, tag) => { const el = document.createElement("div"), c = new Component(); c.load(); await MarkdownRenderer.render(app, md, el, "", c); c.unload(); const text = el.textContent.replace(/\s/g, ""); return { text, marked: [...el.querySelectorAll(tag)].filter((e) => !e.parentElement.closest(tag)).map((e) => e.textContent.replace(/\s/g, "")).join("") }; };
    // The same, read from the editor's own syntax tree, which is what Live Preview draws.
    const drawn = (tag) => { const s = cm.state; __cm.language.ensureSyntaxTree(s, s.doc.length, 200); let text = ""; __cm.language.syntaxTree(s).iterate({ enter(n) { const parts = n.name.split("_"); if (parts.includes(tag) && !parts.includes("formatting")) text += s.sliceDoc(n.from, n.to).replace(/\s/g, ""); } }); return text; };
    for (const c of cases) {
      const from = c.text.indexOf("⟦"), to = c.text.indexOf("⟧") - 1, text = c.text.replace(/[⟦⟧]/g, "");
      const reset = async () => { cm.focus(); cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: text }, selection: { anchor: from, head: to }, annotations: isolateHistory.of("full") }); await wait(); };
      await reset(); const shown = await press(c.button), once = cm.state.doc.toString(), live = drawn(tags[c.button]);
      const before = await rendered(text, tags[c.button]), after = await rendered(once, tags[c.button]);
      ed.undo(); const undo = cm.state.doc.toString() === text;
      await reset(); await press(c.button); await press(c.button); const twice = cm.state.doc.toString();
      const twiceMarks = await rendered(twice, tags[c.button]);
      out.push({ ...c, live, shown, once, undo, twice, before, after, twiceMarks });
    }
    return out;
  }, cases);
  for (const r of results) {
    const mode = source ? "source" : "live";
    const problems = [];
    if (!r.shown) problems.push("no toolbar");
    if (r.expect && r.once !== r.expect) problems.push(`expected ${JSON.stringify(r.expect)}`);
    if (!r.undo) problems.push("undo");
    if (r.once === r.text.replace(/[⟦⟧]/g, "")) problems.push("no change");
    // Same words, and only the selected ones gained or lost the format.
    if (r.after.text !== r.before.text) problems.push(`rendered text changed: ${r.after.text}`);
    if (r.after.marked === r.before.marked) problems.push("rendering did not change");
    // Links and code print differently in the tree, so compare the plain-text cases only.
    if (!/link|code/.test(r.name) && r.live !== r.after.marked) problems.push(`Live Preview differs: ${r.live} / ${r.after.marked}`);
    // Pressing twice must bring back the same rendering, unless the selection was mixed.
    const mixed = /extend|mixed|overlap/.test(r.name), partial = /^un.*(first|last|middle|part|tails)/.test(r.name);
    if (!mixed && r.twiceMarks.marked !== r.before.marked) problems.push(`twice: ${JSON.stringify(r.twice)}`);
    check(`${mode}: ${r.name}`, !problems.length, `${JSON.stringify(r.once)} ${problems.join("; ")}`);
  }
}
done(); await browser.close();
