// The toolbar under community themes. Pass folders that each hold a theme's manifest.json and theme.css.
import fs from "node:fs";
import { setup, openNote, coords, drag, frames } from "./lib.mjs";
import { check, done } from "./check.mjs";
const { browser, page } = await setup(), vault = await page.evaluate(() => app.vault.adapter.basePath);
const T = "## Title\n\nSome words and a **bold part** here, with more words after it.\n\n| a | b |\n| --- | --- |\n| cell | d |\n\nEnd";
const btn = (id) => page.locator(`[data-button=${id}]`);
const pick = async (t) => { await page.evaluate(() => { const cm = __leaves.Theme.view.editor.cm; cm.dispatch({ selection: { anchor: cm.state.doc.length } }); }); await frames(page); const i = T.indexOf(t); await drag(page, await coords(page, "Theme", i, i + t.length)); await page.mouse.move(5, 700); await frames(page, 12); };
const lum = (c) => { const [r, g, b] = c.map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return +((x + 0.05) / (y + 0.05)).toFixed(2); };
/** Colours as painted, with see-through layers resolved. */
const paint = (list) => page.evaluate((list) => { const g = document.createElement("canvas").getContext("2d", { willReadFrequently: true }); return list.map(([sel, prop]) => { let e = document.querySelector(sel); const layers = []; for (let x = e; x; x = x.parentElement) layers.unshift(getComputedStyle(x).backgroundColor); if (prop) layers.push(getComputedStyle(e)[prop]); g.clearRect(0, 0, 1, 1); for (const l of layers) { g.fillStyle = l; g.fillRect(0, 0, 1, 1); } return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); }); }, list);
await page.evaluate(async () => { for (const p of ["Ideas.md", "Idle thoughts.md"]) if (!app.vault.getFileByPath(p)) await app.vault.create(p, ""); });
const themes = [""]; let usual; // the field under Obsidian's own theme, to compare with
for (const dir of process.argv.slice(2)) { const { name } = JSON.parse(fs.readFileSync(`${dir}/manifest.json`)); fs.mkdirSync(`${vault}/.obsidian/themes/${name}`, { recursive: true }); for (const f of ["manifest.json", "theme.css"]) fs.copyFileSync(`${dir}/${f}`, `${vault}/.obsidian/themes/${name}/${f}`); themes.push(name); }
await page.evaluate(() => app.customCss.readThemes?.()); await page.waitForTimeout(500);
for (const theme of themes) for (const mode of ["moonstone", "obsidian"]) {
  await page.evaluate(([t, m]) => { app.changeTheme(m); app.customCss.setTheme(t); }, [theme, mode]); await page.waitForTimeout(600); await openNote(page, "Theme", T);
  const label = `${theme || "Default"} ${mode === "obsidian" ? "dark" : "light"}`, shot = (n) => page.screenshot({ path: `.context/tmp/theme-${theme || "Default"}-${mode}-${n}.png` });
  await pick("bold part"); await shot("bar");
  const p = await page.evaluate(() => { const e = document.querySelector(".selection-bar"), t = e.getBoundingClientRect(), s = getSelection().getRangeAt(0).getBoundingClientRect(); return { css: !!document.querySelector("style")?.sheet, corners: [[4, 4], [t.width - 4, 4], [4, t.height - 4], [t.width - 4, t.height - 4]].filter(([x, y]) => e.contains(document.elementFromPoint(t.left + x, t.top + y))).length, size: [t.width, t.height].map(Math.round), gap: Math.round(s.top - t.bottom), buttons: [...e.querySelectorAll("button")].map((b) => [b.offsetWidth, b.offsetHeight].join("x")), shadow: getComputedStyle(e).boxShadow !== "none" }; });
  check(`${label}: whole toolbar shows, clear of the text`, p.corners === 4 && p.gap >= 0 && p.gap <= 14, p); check(`${label}: buttons keep their size`, new Set(p.buttons).size === 1 && p.buttons[0].split("x").every((n) => n >= 28 && n <= 40), p.buttons);
  const c = await paint([["[data-button=bold]", "color"], ["[data-button=bold]"], ["[data-button=italic]", "color"], ["[data-button=italic]"]]), r = { on: ratio(c[0], c[1]), off: ratio(c[2], c[3]), stateColour: ratio(c[0], c[2]), stateFill: ratio(c[1], c[3]) };
  check(`${label}: icons at least 3:1`, r.on >= 3 && r.off >= 3, r); check(`${label}: on looks different from off`, String(c[0]) !== String(c[2]) && String(c[1]) !== String(c[3]), r);
  await btn("link").click(); await page.keyboard.type("[[Id"); await frames(page, 15); await shot("link");
  const f = await page.evaluate(() => { const b = document.querySelector(".selection-bar").getBoundingClientRect(), i = document.querySelector(".selection-bar input").getBoundingClientRect(), l = document.querySelector(".suggestion-container")?.getBoundingClientRect(), it = document.querySelectorAll(".suggestion-item"); return { bar: Math.round(b.height), inside: i.top >= b.top && i.bottom <= b.bottom && i.right <= b.right, width: Math.round(i.width), list: l && Math.round(l.top - b.bottom), items: it.length, mark: getComputedStyle(document.querySelector(".selection-bar-target")).backgroundColor }; });
  usual ??= f; check(`${label}: link field fits and suggests`, f.inside && f.width === usual.width && f.items === usual.items && f.items >= 2 && f.list >= -4 && f.list < 20 && f.bar <= p.size[1] + 4, f);
  const t = await paint([[".selection-bar input", "color"], [".selection-bar input"], [".suggestion-item.is-selected", "color"], [".suggestion-item.is-selected"]]); check(`${label}: field and list text at least 4.5:1`, ratio(t[0], t[1]) >= 4.5 && ratio(t[2], t[3]) >= 4.5, [ratio(t[0], t[1]), ratio(t[2], t[3])]);
  await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); await frames(page);
}
await page.evaluate(() => { app.customCss.setTheme(""); app.changeTheme("moonstone"); }); await browser.close(); done();
