// Connects to a test copy started with OB_SLOT=4 (to 9) tools/obsidian.sh start.
// Without a slot it stops, so a script can never touch the copy someone is trying, or a normal Obsidian.
import { chromium } from "playwright-core";
const SLOT = process.env.OB_SLOT ?? "";
if (!/^[4-9]$/.test(SLOT)) throw new Error("Set OB_SLOT to 4-9 and start that copy first.");
export const PORT = Number(`933${SLOT}`);
export async function connect() {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const pages = () => browser.contexts().flatMap((c) => c.pages());
  const page = pages().find((p) => p.url().includes("index.html"));
  if (!page) throw new Error("No Obsidian window found");
  const base = await page.evaluate(() => window.app.vault.adapter.basePath);
  if (!base.endsWith(`.context/tmp/vault${SLOT}`)) throw new Error(`Refusing to touch vault: ${base}`);
  return { browser, page, pages };
}
