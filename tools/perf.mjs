// Cost of typing and selecting in a 10,000-line note, with the plugin on and off in turn.
import { setup, openNote, coords, drag, frames, PLUGIN } from "./lib.mjs";
const { browser, page } = await setup();
const cdp = await page.context().newCDPSession(page); await cdp.send("Performance.enable");
const T = Array.from({ length: 5000 }, (_, i) => `Line ${i} has **some bold** words, *italics* and a [link](http://a.b) to read.`).join("\n\n");
await openNote(page, "Long", T); await page.waitForTimeout(1200);
const pct = (a, p) => { a = [...a].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * p))]; };
const show = (n, a) => console.log(`${n.padEnd(46)} median ${pct(a, .5).toFixed(3)} ms   95th ${pct(a, .95).toFixed(3)} ms   n=${a.length}`);
const set = (on) => page.evaluate(async ([id, on]) => { await app.plugins[on ? "enablePlugin" : "disablePlugin"](id); const cm = __leaves.Long.view.editor.cm; cm.focus(); await new Promise((r) => setTimeout(r, 250)); }, [PLUGIN, on]);
const metric = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
const res = { type: { on: [], off: [] }, sel: { on: [], off: [] }, layout: { on: [], off: [] }, style: { on: [], off: [] } };
// Alternate on and off, so warm-up and drift affect both equally.
for (let round = 0; round < 6; round++) for (const on of round % 2 ? [true, false] : [false, true]) {
  const k = on ? "on" : "off"; await set(on);
  res.type[k].push(...await page.evaluate(() => { const cm = __leaves.Long.view.editor.cm, at = cm.state.doc.line(11).from + 6, out = []; for (let i = 0; i < 120; i++) { const t = performance.now(); cm.dispatch({ changes: { from: at + i, insert: "x" }, selection: { anchor: at + i + 1 }, userEvent: "input.type" }); if (i >= 20) out.push(performance.now() - t); } cm.dispatch({ changes: { from: at, to: at + 120 } }); return out; }));
  res.sel[k].push(...await page.evaluate(() => { const cm = __leaves.Long.view.editor.cm, at = cm.state.doc.line(11).from, out = []; for (let i = 0; i < 70; i++) { const t = performance.now(); cm.dispatch({ selection: { anchor: at, head: at + 5 + (i % 40) }, userEvent: "select" }); if (i >= 10) out.push(performance.now() - t); } cm.dispatch({ selection: { anchor: at } }); return out; }));
  // Real key presses: count style and layout passes
  await page.evaluate(() => { const cm = __leaves.Long.view.editor.cm; cm.focus(); }); await frames(page, 6); const a = await metric(); await page.keyboard.type("hello wide world, hi", { delay: 12 }); await frames(page, 4); const b = await metric();
  res.layout[k].push(b.LayoutCount - a.LayoutCount); res.style[k].push(b.RecalcStyleCount - a.RecalcStyleCount); for (let i = 0; i < 20; i++) await page.keyboard.press("Backspace");
}
show("typing, nothing selected, plugin off", res.type.off); show("typing, nothing selected, plugin on", res.type.on);
show("changing a selection, plugin off", res.sel.off); show("changing a selection, toolbar showing", res.sel.on);
console.log("layout passes for 20 key presses   off", res.layout.off, " on", res.layout.on); console.log("style passes for 20 key presses    off", res.style.off, " on", res.style.on);
await set(true);
// Release of the mouse to a visible toolbar
for (const rate of [1, 4]) {
  await cdp.send("Emulation.setCPUThrottlingRate", { rate }); const out = [], long = [];
  for (let i = 0; i < 15; i++) {
    const from = await page.evaluate((i) => __leaves.Long.view.editor.cm.state.doc.line(3 + 2 * (i % 8)).from, i); await page.evaluate((f) => __leaves.Long.view.editor.cm.dispatch({ selection: { anchor: f } }), from);
    const c = await coords(page, "Long", from, from + 6);
    await page.evaluate(() => { window.__shown = new Promise((done) => { window.__long = 0; const o = new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__long = Math.max(window.__long, e.duration)))); o.observe({ entryTypes: ["longtask"] }); document.addEventListener("mouseup", (e) => { const t = e.timeStamp; const look = () => { const el = document.querySelector(".selection-bar"); if (el && el.getBoundingClientRect().top > 0) { const m = new MessageChannel(); m.port1.onmessage = () => { const d = performance.now() - t; setTimeout(() => { o.disconnect(); done([d, window.__long]); }, 60); }; m.port2.postMessage(0); } else requestAnimationFrame(look); }; requestAnimationFrame(look); }, { once: true, capture: true }); }); });
    await drag(page, c); const [d, l] = await page.evaluate(() => window.__shown); out.push(d); long.push(l);
  }
  show(`mouse release to toolbar painted, ${rate}x CPU slowdown`, out); console.log(`  longest task ${Math.max(...long).toFixed(0)} ms (0 means none over 50 ms)`);
}
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
const big = await page.evaluate(async () => { const cm = __leaves.Long.view.editor.cm, ed = __leaves.Long.view.editor, w = () => new Promise((r) => setTimeout(r, 80)), o = { select: [], bold: [] }; for (let i = 0; i < 6; i++) { cm.dispatch({ selection: { anchor: 0 } }); await w(); let t = performance.now(); cm.dispatch({ selection: { anchor: 0, head: cm.state.doc.length } }); o.select.push(performance.now() - t); await w(); t = performance.now(); cm.dom.querySelector("[data-button=bold]").click(); o.bold.push(performance.now() - t); await w(); ed.undo(); await w(); } return o; });
show("select all 10,000 lines", big.select); show("bold all 10,000 lines", big.bold);
const load = await page.evaluate(async (id) => { app.workspace.detachLeavesOfType("markdown"); const o = []; for (let i = 0; i < 15; i++) { await app.plugins.disablePlugin(id); const t = performance.now(); await app.plugins.enablePlugin(id); o.push(performance.now() - t); } return o; }, PLUGIN);
show("turning the plugin on (read, compile, load)", load);
await browser.close();
