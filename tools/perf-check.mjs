// Checks the assumptions behind perf.mjs, and times batches, because the browser clock only ticks every 0.1 ms.
import { setup, openNote, PLUGIN } from "./lib.mjs";
const { browser, page } = await setup();
const cdp = await page.context().newCDPSession(page);
const T = Array.from({ length: 5000 }, (_, i) => `Line ${i} has **some bold** words, *italics* and a [link](http://a.b) to read.`).join("\n\n");
await openNote(page, "Long", T); await page.waitForTimeout(1000);
const spin = () => page.evaluate(() => { const t = performance.now(); let x = 0; for (let i = 0; i < 3e7; i++) x += i % 7; return performance.now() - t; });
await spin(); const a = await spin(); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 }); const b = await spin(); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
console.log(`fixed work: ${a.toFixed(0)} ms, with 4x slowdown ${b.toFixed(0)} ms`);
const r = { off: { type: [], sel: [], all: [] }, on: { type: [], sel: [], all: [] } }; let seen = 0, runs = 0;
for (let round = 0; round < 6; round++) for (const on of round % 2 ? [true, false] : [false, true]) {
  const o = await page.evaluate(async ([id, on]) => {
    await app.plugins[on ? "enablePlugin" : "disablePlugin"](id); const cm = __leaves.Long.view.editor.cm, w = (n) => new Promise((r) => setTimeout(r, n)); cm.focus(); await w(200);
    const at = cm.state.doc.line(41).from; let t = performance.now(); for (let i = 0; i < 300; i++) cm.dispatch({ changes: { from: at + 6 + i, insert: "x" }, selection: { anchor: at + 7 + i }, userEvent: "input.type" }); const type = (performance.now() - t) / 300; cm.dispatch({ changes: { from: at + 6, to: at + 306 } }); await w(60);
    cm.dispatch({ selection: { anchor: at, head: at + 4 }, effects: __cm.view.EditorView.scrollIntoView(at, { y: "center" }) }); await w(120); const vis = (cm.dom.querySelector(".selection-bar")?.getBoundingClientRect().top ?? -1) > 0;
    t = performance.now(); for (let i = 0; i < 300; i++) cm.dispatch({ selection: { anchor: at, head: at + 5 + (i % 40) } }); const sel = (performance.now() - t) / 300; const still = !!cm.dom.querySelector(".selection-bar");
    cm.dispatch({ selection: { anchor: 0 } }); await w(60); t = performance.now(); cm.dispatch({ selection: { anchor: 0, head: cm.state.doc.length } }); const all = performance.now() - t; await w(60);
    return { type, sel, all, vis: vis && still, parts: [vis, still] };
  }, [PLUGIN, on]);
  const k = on ? "on" : "off"; for (const n of ["type", "sel", "all"]) r[k][n].push(o[n]); if (on) { runs++; seen += o.vis; } else if (o.parts[1]) throw new Error("toolbar while off");
}
const med = (x) => [...x].sort((p, q) => p - q)[x.length >> 1];
console.log(`toolbar visible in ${seen}/${runs} "on" runs`);
for (const [n, l] of [["type", "typing, per change"], ["sel", "changing a selection, per change"], ["all", "select all, 10,000 lines"]]) console.log(l.padEnd(34), "off", med(r.off[n]).toFixed(3), " on", med(r.on[n]).toFixed(3), " difference", (med(r.on[n]) - med(r.off[n])).toFixed(3), "ms   runs off", r.off[n].map((x) => +x.toFixed(2)).join(" "), "on", r.on[n].map((x) => +x.toFixed(2)).join(" "));
await browser.close();
