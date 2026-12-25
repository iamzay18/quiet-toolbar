// Makes the moving pictures in images/. Needs ffmpeg.
//   node tools/demo.mjs [format | link]
// Use a slot with a new vault, because other notes in it can show up among the suggestions.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { setup, openNote, coords, frames } from "./lib.mjs";
const { browser, page } = await setup(), cdp = await page.context().newCDPSession(page), FPS = 20, only = process.argv[2];
const NAME = "Morning walk", clip = { x: 44, y: 78, width: 600, height: 320, scale: 1 };
await page.evaluate(async () => { for (const p of ["Trail map.md", "Trail snacks.md"]) if (!app.vault.getFileByPath(p)) await app.vault.create(p, ""); app.changeTheme("moonstone"); });
await openNote(page, NAME, "");
await cdp.send("Emulation.setDeviceMetricsOverride", { width: 644, height: 510, deviceScaleFactor: 2, mobile: false }); await page.waitForTimeout(400);
// Page captures leave the pointer out, so draw one. The caret stays solid, because still moments are held as one frame.
await page.evaluate(() => {
  document.querySelector("#demo-pointer")?.remove(); const e = document.body.createDiv({ attr: { id: "demo-pointer" } });
  e.style.cssText = "position:fixed;left:0;top:0;z-index:99999;pointer-events:none;width:24px;height:24px";
  const svg = (d, w) => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">${w}</svg>`.replaceAll("D", d);
  const arrow = svg("M4 2v16l4.2-3.8 2.7 6.2 2.6-1.1-2.7-6.1H16.5z", '<path d="D" fill="#111" stroke="#fff" stroke-width="1.5"/>');
  const beam = svg("M9 4c2 0 3 .8 3 2v12c0 1.2-1 2-3 2M15 4c-2 0-3 .8-3 2v12c0 1.2 1 2 3 2", '<path d="D" stroke="#fff" stroke-width="3.5"/><path d="D" stroke="#111" stroke-width="1.5"/>');
  window.__point = (x, y) => { const text = document.elementFromPoint(x, y)?.closest(".cm-line, input"); e.innerHTML = text ? beam : arrow; e.style.transform = text ? `translate(${x - 12}px, ${y - 12}px)` : `translate(${x - 4}px, ${y - 2}px)`; };
});
const still = await page.addStyleTag({ content: ".cm-cursorLayer { animation: none !important } input { caret-animation: manual }" });
const REST = { x: 560, y: 350 }; let shots = [], at = REST;
const snap = async (hold = 1) => { const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip }); shots.push([Buffer.from(data, "base64"), hold]); };
const wait = async (seconds) => { await frames(page, 12); await snap(Math.round(seconds * FPS)); };
const put = async (x, y) => { await page.mouse.move(x, y); await page.evaluate(([x, y]) => __point(x, y), [x, y]); };
async function go(x, y, seconds = 0.6) {
  const n = Math.max(2, Math.round(seconds * FPS)), from = at;
  for (let i = 1; i <= n; i++) { const t = i / n, k = t * t * (3 - 2 * t); await put(from.x + (x - from.x) * k, from.y + (y - from.y) * k); await snap(); }
  at = { x, y };
}
const doc = () => page.evaluate((n) => __leaves[n].view.editor.cm.state.doc.toString(), NAME);
async function select(words, seconds = 0.6) {
  const i = (await doc()).indexOf(words), { a, b } = await coords(page, NAME, i, i + words.length);
  await go(a.x + 0.5, a.y); await page.mouse.down(); await go(b.x, b.y, seconds); await page.mouse.up(); await wait(0.5);
}
async function press(id) { const r = await page.locator(`[data-button=${id}]`).boundingBox(); await go(r.x + r.width / 2, r.y + r.height / 2, 0.5); await wait(0.2); await page.mouse.down(); await page.mouse.up(); await wait(0.9); }
async function start(text) { await openNote(page, NAME, text); await page.evaluate((n) => { const cm = __leaves[n].view.editor.cm; cm.dispatch({ selection: { anchor: cm.state.doc.length } }); }, NAME); shots = []; at = REST; await put(at.x, at.y); await wait(0.7); }
/** Puts the caret at the end of the note, which hides the toolbar and the Markdown marks. */
async function finish() { const end = (await doc()).length, { b } = await coords(page, NAME, end, end); await go(b.x + 60, b.y, 0.6); await page.mouse.down(); await page.mouse.up(); await wait(1.8); }
function save(name) {
  const dir = `.context/tmp/demo-${name}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); let n = 0;
  const file = () => `${dir}/${String(n++).padStart(4, "0")}.png`;
  for (const [png, hold] of shots) { const first = file(); writeFileSync(first, png); for (let i = 1; i < hold; i++) copyFileSync(first, file()); }
  // One palette for every frame and no dithering, so a closed toolbar leaves no trace of its shadow.
  execFileSync("ffmpeg", ["-y", "-v", "error", "-framerate", String(FPS), "-i", `${dir}/%04d.png`, "-vf", "split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", "-loop", "0", `images/${name}.gif`]);
  rmSync(dir, { recursive: true });
  console.log(`images/${name}.gif`, `${(n / FPS).toFixed(1)} s`, JSON.stringify(shots.length), "captures");
}
const expect = async (want) => { const got = await doc(); if (got !== want) throw new Error(`The note is not as expected:\n${got}`); };

if (!only || only === "format") {
  await start("What to bring\n\nA light jacket, water and comfortable shoes. The path is steep near the top.\n\nThe best view comes just after sunrise.\n\nBack by nine.");
  await select("What to bring"); await press("heading");
  await select("comfortable shoes"); await press("bold");
  await select("The best view comes just after sunrise.", 0.8); await press("quote");
  await finish(); await expect("## What to bring\n\nA light jacket, water and **comfortable shoes**. The path is steep near the top.\n\n> The best view comes just after sunrise.\n\nBack by nine."); save("format");
}
if (!only || only === "link") {
  await start("Meet at the station at six. Follow the marked path to the top, then rest by the lake.\n\nBack by nine.");
  await select("marked path"); await press("link"); await go(REST.x, REST.y, 0.5);
  for (const c of "[[trail") { await page.keyboard.type(c); await frames(page, 2); await snap(3); }
  await wait(0.9); await page.keyboard.press("Enter"); await wait(1);
  await finish(); await expect("Meet at the station at six. Follow the [[Trail map|marked path]] to the top, then rest by the lake.\n\nBack by nine."); save("link");
}
await still.evaluate((e) => e.remove()); await page.evaluate(() => document.querySelector("#demo-pointer").remove());
await cdp.send("Emulation.clearDeviceMetricsOverride"); await browser.close();
