// Makes the pictures in images/, at the 1200 by 800 pixels that Obsidian's community directory asks for.
import { setup, openNote, coords, drag, frames } from "./lib.mjs";
const { browser, page } = await setup(), cdp = await page.context().newCDPSession(page);
const NAME = "On tools";
const T = "Select a few words and a small toolbar appears beside them. It shows which formats are on and stays out of the way while you type.\n\n> Good tools are the ones you stop noticing.\n\n| Tool | Good for |\n| --- | --- |\n| Notebook | First drafts |\n| Camera | Things words miss |\n\nCarry only what you will use today.";
await page.evaluate(async () => { for (const p of ["Garden plans.md", "Gardening books.md"]) if (!app.vault.getFileByPath(p)) await app.vault.create(p, ""); app.changeTheme("moonstone"); });
await openNote(page, NAME, T);
// The ribbon is 44 wide and the tabs and header 78 high, so this leaves 600 by 400 for the note.
await cdp.send("Emulation.setDeviceMetricsOverride", { width: 644, height: 510, deviceScaleFactor: 2, mobile: false }); await page.waitForTimeout(400);
const shot = async (name) => { await page.mouse.move(5, 500); await frames(page, 15); await page.screenshot({ path: `images/${name}.png`, clip: { x: 44, y: 78, width: 600, height: 400 } }); };
const pick = async (w) => { const i = T.indexOf(w); await drag(page, await coords(page, NAME, i, i + w.length)); await frames(page); };
await pick("small toolbar"); await page.locator("[data-button=bold]").click(); await shot("toolbar");
await page.keyboard.press("Meta+z"); await pick("a small toolbar appears beside"); await page.locator("[data-button=link]").click(); await page.keyboard.type("[[gard"); await shot("note-link");
await cdp.send("Emulation.clearDeviceMetricsOverride"); await browser.close();
