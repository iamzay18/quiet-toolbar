// Runs Obsidian's own formatting commands over a set of cases. [ and ] mark the selection.
import { setup, openNote } from "./lib.mjs";
import { writeFileSync } from "node:fs";
import { CASES } from "../tests/cases.mjs";
const { browser, page } = await setup();
const out = {};
for (const mode of ["live", "source"]) {
  await openNote(page, "Cases", "", { source: mode === "source" });
  out[mode] = await page.evaluate(async (cases) => {
    const res = [];
    const { Transaction } = __cm.state, { isolateHistory } = __cm.commands;
    const ed = app.workspace.activeEditor.editor, cm = ed.cm;
    const settle = () => new Promise((r) => setTimeout(r, 4));
    const mark = () => { const s = cm.state.selection.main, d = cm.state.doc.toString(); return d.slice(0, s.from) + "⟦" + d.slice(s.from, s.to) + "⟧" + d.slice(s.to); };
    for (const c of cases) {
      const from = c.text.indexOf("⟦"), to = c.text.indexOf("⟧") - 1;
      const text = c.text.replace(/[⟦⟧]/g, "");
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: text }, selection: { anchor: from, head: to }, annotations: [isolateHistory.of("full"), Transaction.addToHistory.of(true)] });
      cm.focus(); await settle();
      const once0 = app.commands.executeCommandById(c.cmd); await settle();
      const once = mark();
            app.commands.executeCommandById(c.cmd); await settle();
      const twice = mark(), roundTrip = cm.state.doc.toString() === text;
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: text }, selection: { anchor: from, head: to }, annotations: isolateHistory.of("full") });
      app.commands.executeCommandById(c.cmd); await settle(); ed.undo(); await settle();
      res.push({ ...c, ran: once0, once, twice, roundTrip, oneUndo: cm.state.doc.toString() === text });
    }
    return res;
  }, CASES);
}
writeFileSync(process.argv[2] ?? ".context/tmp/q2.json", JSON.stringify(out, null, 1));
const j = JSON.stringify;
for (const [i, a] of out.live.entries()) {
  const b = out.source[i];
  const ok = a.expect ? (a.once.replace(/[⟦⟧]/g, "") === a.expect ? "PASS" : "FAIL") : "    ";
  console.log(`${ok} ${a.name}\n     ${a.cmd.slice(7)} ${j(a.text)}\n     ->1 ${j(a.once)}${ok === "FAIL" ? "\n     exp " + j(a.expect) : ""}\n     ->2 ${j(a.twice)} roundTrip=${a.roundTrip} oneUndo=${a.oneUndo}${b.once !== a.once || b.twice !== a.twice ? `\n     SOURCE DIFFERS ${j(b.once)} ${j(b.twice)}` : ""}`);
}
await browser.close();
