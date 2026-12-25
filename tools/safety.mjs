// Notes that a format could damage: links, tables, code far down a long note, footnotes, block IDs and line ends.
import { setup, openNote, coords, frames } from "./lib.mjs";
import { check, done } from "./check.mjs";
const { browser, page } = await setup();
const doc = () => page.evaluate(() => __leaves.Safe.view.editor.cm.state.doc.toString()), btn = (id) => page.locator(`[data-button=${id}]`);
const off = async (id) => (await btn(id).getAttribute("aria-disabled")) === "true", field = page.locator(".selection-bar input");
const range = async (from, to) => { await page.evaluate(([a, b]) => { const cm = __leaves.Safe.view.editor.cm; cm.focus(); cm.dispatch({ selection: { anchor: a, head: b } }); }, [from, to]); await frames(page, 4); };
/** Opens a note and selects `words`, or all of it. */
const open = async (text, words = text) => { await openNote(page, "Safe", text); const i = text.indexOf(words); await range(i, i + words.length); };
const press = async (id) => { await btn(id).click(); await frames(page, 4); };
const more = async (title) => { await press("more"); await page.locator(".menu .menu-item", { hasText: title }).click(); await frames(page, 4); if (await page.locator(".menu").count()) { await page.mouse.click(5, 500); await frames(page); } };
const link = async (text, words, address) => { await open(text, words); await press("link"); if (address !== undefined) await field.fill(address); await field.press("Escape").catch(() => {}); if (!(await field.count())) { await press("link"); if (address !== undefined) await field.fill(address); } await field.press("Enter"); await frames(page, 4); return doc(); };
const same = (name, got, want) => check(name, got === want, JSON.stringify(got).slice(-160));
/** Runs one group, so that a failure in it doesn't stop the rest. */
const group = async (name, run) => { try { await run(); } catch (e) { check(`${name}: finished`, false, e.message.split("\n")[0]); } };
await page.evaluate(async () => { for (const [p, t] of [["Note.md", "# Heading\n\ntext"], ["my.folder/plan.md", ""]]) { if (p.includes("/") && !app.vault.getFolderByPath("my.folder")) await app.vault.createFolder("my.folder"); if (!app.vault.getFileByPath(p)) await app.vault.create(p, t); } });

await group("links", async () => {
  for (const address of ["report.pdf", "Note.md#Heading", "example.com", "<my file.md>", 'https://a.b "Title"', "photo.png 'T'", "#Heading", "my.folder/plan.md"]) { const t = `one [x](${address}) two`; same(`opening a link and pressing Enter changes nothing: ${address}`, await link(t, "x"), t); }
  for (const t of ["one [[Note]] two", "one [[Note#Heading|x]] two"]) same(`the same for a note link: ${t}`, await link(t, t.slice(4, -4)), t);
  same("a new address keeps the title", await link('one [x](https://a.b "T") two', "x", "c.d.com"), 'one [x](https://c.d.com "T") two');
  same("a note's heading, with formatted words", await link("one **a** b two", "**a** b", "[[Note#Heading]]"), "one [**a** b](Note.md#Heading) two");
  same("a missing note, with formatted words", await link("one **a** b two", "**a** b", "[[Nowhere#Top]]"), "one [**a** b](Nowhere.md#Top) two");
  same("a file", await link("one two", "two", "report.pdf"), "one [two](report.pdf)");
  same("a file in a folder with a dot in its name", await link("one two", "two", "my.folder/plan.md"), "one [two](my.folder/plan.md)");
  same("a web address still gets https", await link("one two", "two", "example.com"), "one [two](https://example.com)");
  same("a note in a folder with a dot, as Markdown writes it", await link("one two", "two", "my.folder/My%20plan.md"), "one [two](my.folder/My%20plan.md)");
  same("a web page that ends in .md", await link("one two", "two", "github.com/user/repo/blob/main/README.md"), "one [two](https://github.com/user/repo/blob/main/README.md)");
  same("a missing file in a folder, with formatted words", await link("one **a** b two", "**a** b", "[[folder/report.pdf]]"), "one [**a** b](folder/report.pdf) two");
  same("an empty field removes a link whose words end with a bracket", await link('one [foo (bar)](https://a.b "T") two', "foo (bar)", ""), "one foo (bar) two");
  same("an empty field still removes a link with a title", await link('one [x](https://a.b "T") two', "x", ""), "one x two");
});
await group("tables and code", async () => {
  const table = "Above\n\n| a | b |\n| --- | --- |\n| c | d |\n\nBelow", code = "Above\n\n```js\nf(**k) * a\n```\n\nBelow", math = "Above\n\n$$\na*b*c\n$$\n\nBelow";
  for (const [name, text] of Object.entries({ table, code, math })) {
    await open(text); check(`Heading is off with a ${name} in the selection`, await off("heading")); await btn("heading").evaluate((e) => e.click()); await frames(page, 4); same(`Heading leaves a ${name} alone`, await doc(), text);
    await open(text); await press("bold"); same(`Bold leaves a ${name} alone`, await doc(), name === "table" ? "**Above**\n\n| **a** | **b** |\n| --- | --- |\n| **c** | **d** |\n\n**Below**" : text.replace("Above", "**Above**").replace("Below", "**Below**"));
  }
  await open(table); check("Quote is off with a table in the selection", await off("quote"));
  await open(code); check("Quote is on with a whole code block", !(await off("quote"))); await press("quote"); same("Quote takes in the whole code block", await doc(), code.split("\n").map((l) => `> ${l}`).join("\n"));
  await open(code, "Above\n\n```js\nf("); check("Quote is off with part of a code block", await off("quote"));
  await open("Above\n\nBelow\n\n" + table, "Above\n\nBelow"); check("Heading is on beside a table", !(await off("heading")));
  const props = "---\ntags: a\n---\nText", whole = async () => { await openNote(page, "Safe", props, { source: true }); await range(0, props.length); };
  for (const [id, title] of [["heading", "Heading"], ["quote", "Quote"]]) { await open(props); await press(id); same(`${title} leaves properties alone`, await doc(), props.replace("Text", id === "quote" ? "> Text" : "## Text")); await whole(); check(`${title} is off with properties in Source mode`, await off(id)); await btn(id).evaluate((e) => e.click()); await frames(page, 4); same(`${title} leaves them alone there`, await doc(), props); }
  await whole(); await more("Inline code"); same("Inline code leaves properties alone in Source mode", await doc(), props); await whole(); await press("bold"); same("Bold leaves properties alone in Source mode", await doc(), props.replace("Text", "**Text**"));
  for (const [name, text] of Object.entries({ table, code, math })) { await open(text); await more("Inline code"); same(`Inline code leaves a ${name} alone`, await doc(), text.replace("Above", "`Above`").replace("Below", "`Below`")); }
  await open("---\ntags: a\n---\nText"); await press("bold"); same("Bold leaves properties alone", await doc(), "---\ntags: a\n---\n**Text**");
});
await group("a long note", async () => {
  const long = Array.from({ length: 4000 }, (_, i) => `Line ${i} with some ordinary words in it to pass the time.`).join("\n\n"), end = "\n\n```js\nconst code = 1;\n```\n\n| a | b |\n| --- | --- |\n| c | d |\n\nend";
  await openNote(page, "Safe", long + end); await range(0, long.length + end.length); await press("bold"); const bold = "me.**\n\n```js\nconst code = 1;\n```\n\n| **a** | **b** |\n| --- | --- |\n| **c** | **d** |\n\n**end**"; same("Bold leaves code alone at the end of a long note", (await doc()).slice(-bold.length), bold);
  await openNote(page, "Safe", long + end); await range(0, long.length + end.length); await btn("heading").evaluate((e) => e.click()); await frames(page, 6); same("Heading leaves the end of a long note alone", (await doc()).slice(-end.length), end); check("and then shows as off", await off("heading"));
});
await group("footnotes and names", async () => {
  await open("text here ^abc123\n\nend", "text here ^abc123"); await press("bold"); same("Bold leaves a block ID working", await doc(), "**text here** ^abc123\n\nend"); await press("bold"); same("and comes off again", await doc(), "text here ^abc123\n\nend");
  await open("see[^1]\n\n[^1]: note text", "[^1]: note text"); await press("italic"); same("Italic leaves a footnote working", await doc(), "see[^1]\n\n[^1]: *note text*"); check("Heading is off in a footnote", await off("heading"));
  await open("[x][name]\n\n[name]: https://a.b", "[name]: https://a.b"); await press("bold"); same("Bold leaves a link definition working", await doc(), "[x][name]\n\n[name]: https://a.b");
  for (const t of ["text here ^abc123", "[^1]: note", "[name]: https://a.b"]) { await open(t); await more("Inline code"); same(`Inline code leaves this alone: ${t}`, await doc(), t); }
  await open("text here ^abc123", "text here"); await more("Inline code"); same("Inline code still works beside a block ID", await doc(), "`text here` ^abc123");
  await open("> [!note] Title\n> body", "Title"); check("Heading is off in a callout title", await off("heading"));
});
await group("the start of a line", async () => {
  for (const [t, id] of [["**1. Intro**", "bold"], ["*- a*", "italic"], ["**# Title**", "bold"]]) { await open(`${t}\n\nend`, t); await press(id); same(`${id} comes off ${t}`, await doc(), `${t.replaceAll("*", "")}\n\nend`); }
  for (const t of ["**[TODO]: fix**", "- **[TODO]: fix**", "1. **---**", "**+**"]) { await open(`${t}\n\nend`, t.slice(t.indexOf("**"))); await press("bold"); same(`${t} stays, as it would vanish without bold`, await doc(), `${t}\n\nend`); }
  await open("Intro\n**[TODO]: fix**", "**[TODO]: fix**"); await press("bold"); same("bold comes off [TODO]: in the middle of a paragraph", await doc(), "Intro\n[TODO]: fix"); await press("bold"); same("and goes back on", await doc(), "Intro\n**[TODO]: fix**");
  await open("[^1]: one\n[name]: https://a.b\n\n[x][name][^1]", "[name]: https://a.b"); await press("bold"); same("Bold leaves a link definition after a footnote alone", await doc(), "[^1]: one\n[name]: https://a.b\n\n[x][name][^1]");
  await open("~a\n\nrest", "~a"); await more("Strikethrough"); same("Strikethrough does not start a code block", await doc(), "~a\n\nrest");
});
await group("a selection made with Shift+Down", async () => {
  const down = async (text) => { await openNote(page, "Safe", text); await range(0, 0); await page.keyboard.press("Shift+ArrowDown"); await frames(page, 4); };
  await down("## Title\nbody\n\nend"); check("Heading reads only the selected line", (await btn("heading").getAttribute("aria-label")) === "Heading 2"); await press("heading"); same("Heading changes only that line", await doc(), "### Title\nbody\n\nend"); await press("heading"); same("and again", await doc(), "Title\nbody\n\nend");
  await down("one\ntwo\n\nend"); await press("quote"); same("Quote changes only that line", (await doc()).split("\n").slice(0, 2).join("|"), "> one|two");
  await down("one\ntwo\n\nend"); await more("Inline code"); same("so does Inline code", await doc(), "`one`\ntwo\n\nend");
  await down("one word\ntwo\n\nend"); check("Link is on", !(await off("link"))); await press("link"); await field.fill("a.com"); await field.press("Enter"); await frames(page, 4); same("and links that line", await doc(), "[one word](https://a.com)\ntwo\n\nend");
});
await group("code spans", async () => {
  const shown = async (text, words) => { await open(text, words); return (await page.locator(".selection-bar").count()) === 1; }, t = "Use `npm install` or `yarn` here.";
  check("shown from one code span into another", await shown(t, "install` or `ya")); await press("bold"); same("and formats what it can", await doc(), "Use **`npm install` or `yarn`** here.");
  check("hidden inside one code span", !(await shown(t, "install"))); check("hidden on a whole code span", !(await shown(t, "`yarn`"))); check("hidden inside maths", !(await shown("so $a + b$ is", "a + b")));
  const blocks = "```\none\n```\n\ntext\n\n```\ntwo\n```"; check("shown from one code block into another", await shown(blocks, "one\n```\n\ntext\n\n```\ntw")); check("hidden inside one code block", !(await shown("```\none\n\ntwo\n```", "one\n\ntwo")));
});
done(); await browser.close();
