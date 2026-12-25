import { ChangeSet, Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { blockStates, formatPath, formatUrl, hasMarkup, inlineStates, linkTarget, toggleInline, trimBreaks, unsafeFormats, type LineKind } from "../src/inline-toggle";
import { parseBlock, type Mark } from "../src/inline-parse";
import { CASES } from "./cases.mjs";

const never = () => "text" as const;

interface Marked {
	text: string;
	from: number;
	to: number;
}

function read(marked: string): Marked {
	const from = marked.indexOf("⟦");
	return { text: marked.replace(/[⟦⟧]/g, ""), from, to: marked.indexOf("⟧") - 1 };
}

function toggle({ text, from, to }: Marked, mark: Mark): Marked {
	const doc = Text.of(text.split("\n"));
	const changes = toggleInline(doc, from, to, mark, never);
	if (!changes) return { text, from, to };
	const set = ChangeSet.of(changes, doc.length);
	return { text: set.apply(doc).toString(), from: set.mapPos(from, 1), to: set.mapPos(to, -1) };
}

const COMMANDS: Record<string, Mark> = {
	"editor:toggle-bold": "bold",
	"editor:toggle-italics": "italic",
	"editor:toggle-strikethrough": "strike",
	"editor:toggle-highlight": "highlight",
};

describe("the cases that Obsidian's own commands were measured on", () => {
	for (const { name, cmd, text, expect: wanted } of CASES) {
		const mark = COMMANDS[cmd];
		if (!mark || !wanted) continue;
		it(name, () => expect(toggle(read(text), mark).text).toBe(wanted));
	}
});

describe("toggling twice restores the text", () => {
	const samples = [
		"a ⟦word⟧ b",
		"a **⟦word⟧** b",
		"a ⟦**word**⟧ b",
		"a _⟦word⟧_ b",
		"⟦one\n\ntwo⟧",
		"⟦- one\n- two⟧",
		"⟦- [ ] one\n- [x] two⟧",
		"⟦> one\n> two⟧",
		"⟦## Title\n\ntext⟧",
		"⟦a `b` c⟧",
		"⟦word ⟧b",
		"这是⟦重要⟧的",
		"a ⟦👩‍👩‍👧 hi⟧ b",
		"زر ⟦مرحبا⟧ هنا",
		"⟦[x](http://a.b)⟧",
		"[⟦x⟧](http://a.b)",
	];
	for (const sample of samples)
		for (const mark of ["bold", "italic", "strike", "highlight"] as const)
			it(`${mark}: ${JSON.stringify(sample)}`, () => {
				const start = read(sample);
				const once = toggle(start, mark);
				if (!once.text.includes("\n")) expect(once.text).not.toBe(start.text);
				// Removed `_` italics come back in the default style.
				const restored = sample.includes("_") && mark === "italic" ? start.text.replaceAll("_", "*") : start.text;
				expect(toggle(once, mark).text).toBe(restored);
			});

	it("removing part of a phrase and adding it back", () => {
		const once = toggle(read("**one ⟦two⟧ three**"), "bold");
		expect(toggle(once, "bold").text).toBe("**one two three**");
	});

	it("italic round a bold word, which Obsidian's command breaks", () => {
		const once = toggle(read("⟦a **b** c⟧"), "italic");
		expect(once.text).toBe("*a **b** c*");
		expect(toggle(once, "italic").text).toBe("a **b** c");
	});
});

describe("harder text", () => {
	const cases: [string, Mark, string, string][] = [
		["formats that overlap", "bold", "*a ⟦b* c⟧ d", "_a **b**_ **c** d"],
		["a format across a soft line break", "bold", "**one ⟦two\nthree⟧ four**", "**one** two\nthree **four**"],
		["italic inside a multi-line bold", "italic", "**one\n⟦two⟧**", "**one\n*two***"],
		["punctuation beside a letter", "bold", "foo⟦(bar)⟧baz", "foo(**bar**)baz"],
		["Chinese quotation marks", "bold", "他说⟦“你好”⟧了", "他说“**你好**”了"],
		["a selection that starts inside a link", "bold", "[a ⟦b](u) c⟧", "[a **b**](u) **c**"],
		["part of a bold link", "bold", "**[a ⟦b⟧](u)**", "[**a** b](u)"],
		["underscore italics", "italic", "_one ⟦two⟧_", "_one_ two"],
		["part of a word in underscores", "italic", "_un⟦believ⟧able_", "*un*believ*able*"],
		["escaped markers stay text", "bold", "\\*⟦a⟧\\*", "\\***a**\\*"],
		["unmatched markers stay text", "bold", "2 * ⟦3⟧ * 4", "2 * **3** * 4"],
		["code is left alone", "bold", "⟦a `**x**` b⟧", "**a `**x**` b**"],
		["wikilinks are left alone", "italic", "⟦see [[a_b|c]]⟧", "*see [[a_b|c]]*"],
		["bare URLs are left alone", "bold", "⟦http://a.b/c_d_e⟧", "**http://a.b/c_d_e**"],
		["callout titles", "bold", "⟦> [!note] Title⟧", "> [!note] **Title**"],
		["nested lists", "bold", "⟦- a\n  - b\n    1. c⟧", "- **a**\n  - **b**\n    1. **c**"],
		["rules are skipped", "bold", "⟦a\n\n---\n\nb⟧", "**a**\n\n---\n\n**b**"],
	];
	for (const [name, mark, before, after] of cases)
		it(name, () => expect(toggle(read(before), mark).text).toBe(after));

	it("removes a format that had to stop short of punctuation", () => {
		const once = toggle(read("foo⟦(bar)⟧baz"), "bold");
		expect(toggle(once, "bold").text).toBe("foo(bar)baz");
	});

	it("leaves markers elsewhere in the paragraph alone", () => {
		expect(toggle(read("***one** two* and ⟦three⟧"), "bold").text).toBe("***one** two* and **three**");
	});

	it("formats each table cell on its own", () => {
		const { text, from, to } = read("| ⟦a | b⟧ \\| c |");
		const doc = Text.of([text]);
		const changes = toggleInline(doc, from, to, "bold", () => "table");
		expect(ChangeSet.of(changes ?? [], doc.length).apply(doc).toString()).toBe("| **a** | **b** \\| c |");
	});

	it("does nothing inside a code span", () => {
		expect(toggle(read("`a ⟦b⟧ c`"), "bold").text).toBe("`a b c`");
	});

	it("skips lines that the caller marks as code", () => {
		const doc = Text.of(["a", "", "```", "x", "```", "", "b"]);
		const code = (from: number) => ([3, 4, 5].includes(doc.lineAt(from).number) ? "code" : "text");
		const changes = toggleInline(doc, 0, doc.length, "bold", code);
		expect(ChangeSet.of(changes ?? [], doc.length).apply(doc).toString()).toBe("**a**\n\n```\nx\n```\n\n**b**");
	});
});

describe("structure at the edges of a line", () => {
	const all = ["bold", "italic", "strike", "highlight"] as const;
	const marker = { bold: "**", italic: "*", strike: "~~", highlight: "==" };
	const samples: [string, string, string][] = [
		["a block ID", "⟦text here ^abc-123⟧", "@text here@ ^abc-123"],
		["a block ID after a list item", "⟦- one ^a\n- two ^b⟧", "- @one@ ^a\n- @two@ ^b"],
		["a block ID on its own line", "⟦text here\n^abc123⟧", "@text here@\n^abc123"],
		["a block ID in a quote", "⟦> text ^abc⟧", "> @text@ ^abc"],
		["a block ID with nothing before it", "⟦- one ^a\n- ^b\n- [ ] ^c\n# ^d⟧", "- @one@ ^a\n- ^b\n- [ ] ^c\n# ^d"],
		["a footnote", "⟦[^1]: note text⟧", "[^1]: @note text@"],
		["a footnote right after a paragraph", "⟦text\n[^1]: note⟧", "@text@\n[^1]: @note@"],
		["a footnote mark in a sentence", "⟦see[^1] here⟧", "@see[^1] here@"],
	];
	for (const [name, before, after] of samples)
		for (const mark of all)
			it(`${mark} leaves ${name} working`, () => {
				const once = toggle(read(before), mark);
				expect(once.text).toBe(after.replaceAll("@", marker[mark]));
				expect(toggle(once, mark).text).toBe(read(before).text);
			});

	for (const line of ["[name]: https://a.b", '[name]: <https://a.b> "A title"', "> [name]: Note.md"])
		it(`leaves a link definition alone: ${line}`, () => {
			expect(toggle(read(`⟦${line}⟧`), "bold").text).toBe(line);
			expect(toggle(read(`⟦a\n\n${line}\n\nb⟧`), "bold").text).toBe(`**a**\n\n${line}\n\n**b**`);
		});
	it("does not take a sentence for a link definition", () => {
		expect(toggle(read("⟦[Note]: this is text⟧"), "bold").text).toBe("**[Note]: this is text**");
	});

	for (const text of ["1. Intro", "1) Intro", "- a", "+ a", "- [ ] a", "# Title", "> a"])
		for (const mark of all)
			it(`${mark} comes off text that looks like the start of a block: ${text}`, () => {
				const m = marker[mark];
				expect(toggle(read(`⟦${m}${text}${m}⟧`), mark).text).toBe(text);
				expect(toggle(read(`one\n⟦${m}${text}${m}⟧`), mark).text).toBe(`one\n${text}`);
			});

	const unsafe: [Mark, string][] = [
		["strike", "⟦~a⟧"],
		["strike", "one\n⟦~a⟧"],
		["strike", "- ⟦~a⟧"],
		["bold", "⟦**~~~**⟧"],
		["bold", "⟦**```**⟧"],
		["bold", "⟦**$$**⟧"],
		["bold", "one\n⟦**---**⟧"],
		["highlight", "one\n⟦=⟧"],
		["bold", "⟦**---**⟧"],
		["bold", "⟦**[Note]: done**⟧"],
		["bold", "- ⟦**[Note]: done**⟧"],
		["bold", "- [ ] ⟦**[Note]: done**⟧"],
		["bold", "> [!note] ⟦**[Note]: done**⟧"],
		["bold", "> [!note] Title\n> ⟦**[Note]: done**⟧"],
		["bold", "[^1]: one\n⟦**[Note]: done**⟧"],
		["bold", "[^1]: one\n⟦[name]: https://a.b⟧"],
		["bold", "[^1]: one\ntwo\n⟦[name]: https://a.b⟧"],
		["bold", "[^1]: one\ntwo\n⟦**[Note]: done**⟧"],
		["bold", "1. ⟦**---**⟧"],
		["bold", "* ⟦**---**⟧"],
		["bold", "⟦**-**⟧"],
		["bold", "one\n⟦**+**⟧"],
		["italic", "⟦_*_⟧"],
		["bold", "⟦**#**⟧"],
		["bold", "⟦**>**⟧"],
	];
	for (const [mark, sample] of unsafe)
		it(`${mark} does nothing when the result would be another kind of block: ${JSON.stringify(sample)}`, () => {
			expect(toggle(read(sample), mark).text).toBe(read(sample).text);
		});
	it("still works where the same text is harmless", () => {
		expect(toggle(read("## ⟦~5 days⟧"), "strike").text).toBe("## ~~~5 days~~");
		expect(toggle(read("⟦**--**⟧"), "bold").text).toBe("--");
		for (const before of ["Intro line\n", "- item\n", "one\ntwo\n"]) {
			expect(toggle(read(`${before}⟦**[TODO]: fix**⟧`), "bold").text).toBe(`${before}[TODO]: fix`);
			expect(toggle(read(`${before}⟦[TODO]: fix⟧`), "bold").text).toBe(`${before}**[TODO]: fix**`);
		}
		expect(toggle(read("⟦**=**⟧\n\nend"), "bold").text).toBe("=\n\nend");
		expect(toggle(read("## ⟦**---**⟧"), "bold").text).toBe("## ---");
	});
	it("mends a link definition that was made bold", () => {
		expect(toggle(read("⟦**[name]: https://a.b**⟧"), "bold").text).toBe("[name]: https://a.b");
	});
	it("still strikes text with a tilde elsewhere", () => {
		expect(toggle(read("about ⟦~5 days⟧"), "strike").text).toBe("about ~~~5 days~~");
	});
});

describe("formats that would break the selected lines", () => {
	const kinds = (text: string): LineKind[] => {
		let fence = false;
		let properties = text.startsWith("---");
		return text.split("\n").map((line, index) => {
			if (properties) {
				properties = !index || line !== "---";
				return "properties";
			}
			const edge = line.startsWith("```");
			if (edge) fence = !fence;
			return edge || fence ? "code" : line.startsWith("|") ? "table" : "text";
		});
	};
	const unsafe = (marked: string) => {
		const { text, from, to } = read(marked);
		const doc = Text.of(text.split("\n"));
		const kind = kinds(text);
		const { heading, quote, code } = unsafeFormats(doc, from, to, (at) => kind[doc.lineAt(at).number - 1] ?? "text");
		return [heading && "heading", quote && "quote", code && "code"].filter(Boolean).join(" ");
	};
	const table = "| a | b |\n| --- | --- |\n| c | d |";
	const cases: [string, string, string][] = [
		["ordinary text", "⟦one\n\n- two\n\n> three⟧", ""],
		["a table in the middle", `⟦one\n\n${table}\n\ntwo⟧`, "heading quote"],
		["a table at the start", `| ⟦a | b |\n| --- | --- |\n| c | d |\n\ntwo⟧`, "heading quote"],
		["a table next to the selection", `⟦one⟧\n\n${table}`, ""],
		["a bar in a sentence", "⟦this | that⟧", ""],
		["a whole code block in the middle", "⟦one\n\n```\nx\n```\n\ntwo⟧", "heading"],
		["part of a code block", "⟦one\n\n```\nx⟧\ny\n```", "heading quote"],
		["a code block that holds a rule and a footnote", "⟦one\n\n```\n---\n[^1]: x\n```\n\ntwo⟧", "heading"],
		["properties", "⟦---\ntags: a\n---\nText⟧", "heading quote code"],
		["text after properties", "---\ntags: a\n---\n⟦Text⟧", ""],
		["a rule", "⟦one\n\n---\n\ntwo⟧", "heading code"],
		["a whole footnote", "⟦[^1]: note⟧", "heading code"],
		["words in a footnote", "[^1]: ⟦note⟧", "heading"],
		["a link definition", "⟦[name]: https://a.b⟧", "heading code"],
		["a callout title", "> [!note] ⟦Title⟧", "heading"],
		["a line with a block ID", "⟦text ^abc⟧", "code"],
		["words before a block ID", "⟦text⟧ ^abc", ""],
		["a block ID on its own line", "⟦text\n^abc⟧", "heading code"],
	];
	for (const [name, marked, wanted] of cases) it(name, () => expect(unsafe(marked)).toBe(wanted));
});

describe("a selection that ends with a line break", () => {
	const trim = (marked: string) => {
		const { text, from, to } = read(marked);
		const range = trimBreaks(Text.of(text.split("\n")), from, to);
		return text.slice(range.from, range.to);
	};
	it("leaves out the breaks at either end", () => {
		expect(trim("⟦one\n⟧two")).toBe("one");
		expect(trim("⟦one\n\n⟧two")).toBe("one");
		expect(trim("one⟦\ntwo⟧")).toBe("two");
		expect(trim("⟦one\ntwo⟧")).toBe("one\ntwo");
		expect(trim("⟦\n\n⟧")).toBe("");
	});
});

describe("random Markdown", () => {
	// A fixed seed keeps failures repeatable.
	let seed = 42;
	const random = (limit: number) => {
		seed = (seed * 1103515245 + 12345) & 0x7fffffff;
		return seed % limit;
	};
	const pieces = ["one", "b", " ", " ", " ", "**", "*", "_", "~~", "==", "`c`", "[l](u)", "[[w]]", ".", "(", ")", "\n", "\n\n", "\n- ", "好", "é"];
	const plain = (text: string) =>
		text.split(/\n\n+/).map((part) => {
			const { tokens } = parseBlock(part);
			return tokens.filter((t) => t.kind === "text" || t.kind === "atom").map((t) => part.slice(t.from, t.to)).join("");
		}).join("|");

	it("keeps every character and reaches the state it reports", () => {
		let changed = 0;
		for (let n = 0; n < 4000; n++) {
			const text = Array.from({ length: 3 + random(14) }, () => pieces[random(pieces.length)]).join("");
			const a = random(text.length + 1);
			const b = random(text.length + 1);
			const start = { text, from: Math.min(a, b), to: Math.max(a, b) };
			if (start.from === start.to) continue;
			const mark = (["bold", "italic", "strike", "highlight"] as const)[random(4)] ?? "bold";
			const before = inlineStates(Text.of(text.split("\n")), start.from, start.to, never);
			const after = toggle(start, mark);
			if (after.text === text) continue;
			changed++;
			const strip = (value: string) => value.replace(/[*_~=]/g, "");
			expect(strip(after.text), JSON.stringify(start)).toBe(strip(text));
			if (!text.includes("\n")) expect(plain(after.text), JSON.stringify(start)).toBe(plain(text));
			if (before[mark] === "on" && after.from < after.to && !text.includes("\n"))
				expect(inlineStates(Text.of(after.text.split("\n")), after.from, after.to, never)[mark], JSON.stringify(start)).toBe("off");
		}
		expect(changed).toBeGreaterThan(1000);
	});
});

describe("button states", () => {
	const states = (marked: string) => {
		const { text, from, to } = read(marked);
		return inlineStates(Text.of(text.split("\n")), from, to, never);
	};
	it("reports on, off and mixed", () => {
		expect(states("***⟦a⟧***")).toEqual({ bold: "on", italic: "on", strike: "off", highlight: "off" });
		expect(states("⟦**a** b⟧").bold).toBe("mixed");
		expect(states("⟦**a**\n\n**b**⟧").bold).toBe("on");
	});
	it("reads headings and quotes", () => {
		const of = (text: string) => blockStates(Text.of(text.split("\n")), 0, text.length);
		expect(of("## a")).toEqual({ heading: 2, quote: "off" });
		expect(of("> ### a\n> ### b")).toEqual({ heading: 3, quote: "on" });
		expect(of("# a\n\n> b")).toEqual({ heading: null, quote: "mixed" });
	});
});

describe("links", () => {
	const target = (marked: string) => {
		const { text, from, to } = read(marked);
		return linkTarget(Text.of(text.split("\n")), from, to, never);
	};
	it("uses the selected text without outer spaces", () => {
		expect(target("a⟦ b ⟧c")).toEqual({ from: 2, to: 3, label: "b", address: "", exists: false, table: false });
	});
	it("finds the link around the selection", () => {
		expect(target("x [a ⟦b⟧](http://u) y")).toEqual({ from: 2, to: 17, label: "a b", address: "http://u", exists: true, table: false });
	});
	it("reads note links", () => {
		expect(target("see [[Ideas|my ⟦id⟧ea]] now")).toMatchObject({ from: 4, to: 21, label: "my idea", address: "[[Ideas]]", exists: true });
		expect(target("⟦[[Ideas#Next]]⟧")).toMatchObject({ label: "Ideas#Next", address: "[[Ideas#Next]]" });
		expect(target("| [[A\\|⟦b⟧]] |")).toMatchObject({ label: "b", address: "[[A]]" });
	});
	it("puts a link inside the markers when it can", () => {
		expect(target("⟦**word**⟧")).toMatchObject({ from: 2, to: 6, label: "word" });
		expect(target("⟦**a** b⟧")).toMatchObject({ from: 0, to: 7, label: "**a** b" });
	});
	it("knows which names a note link would show literally", () => {
		expect(["plain words", "2 * 3", "a (b)"].map(hasMarkup)).toEqual([false, false, false]);
		expect(["**a** b", "a|b", "`x`", "a ]] b"].map(hasMarkup)).toEqual([true, true, true, true]);
	});
	it("refuses ranges that cannot be one link", () => {
		expect(target("⟦a\n\nb⟧")).toBeNull();
		expect(target("**wo⟦rd** x⟧")).toBeNull();
		expect(target("⟦a [[b]]⟧")).toBeNull();
	});
	it("reads the title of a link apart from its address", () => {
		for (const title of ['"T"', "'T'", "(T)", '"a \\" b"', '"with ) in it"', '"with (x) in it"'])
			for (const address of ["https://a.b", "<my file.md>", "Note.md#Heading"]) {
				const found = target(`x [a⟦b⟧c](${address} ${title}) y`);
				expect(found).toMatchObject({ from: 2, label: "abc", address: address.replace(/[<>]/g, ""), title: ` ${title}` });
				expect(found?.to).toBe(`x [abc](${address} ${title})`.length);
			}
		expect(target("[⟦a⟧](https://a.b)")?.title).toBeUndefined();
		expect(target('[⟦a⟧](my "file" name.md)')).toMatchObject({ address: 'my "file" name.md' });
	});
	it("formats round a link whose title holds a bracket", () => {
		expect(toggle(read('⟦[a](u "x) **y") b⟧'), "bold").text).toBe('**[a](u "x) **y") b**');
	});
	it("does not take a file for a web address", () => {
		for (const file of ["report.pdf", "photo.png", "Note.md#Heading", "Plan.canvas", "Books.base", "song.mp3", "page.html", "v1.2/new-note.md", "my.folder/new-note.md", "Node.js/new-note.md", "v1.2/My%20plan.md#Top"])
			expect(formatUrl(file)).toBe(file);
		for (const site of ["example.com", "a.b.co/x.pdf", "hackmd.io", "example.com#top", "readme.md/docs", "github.com/user/repo/blob/main/README.md", "user.github.io/a.md#top", "a.co.uk:8080/b.md"])
			expect(formatUrl(site)).toBe(`https://${site}`);
		expect(formatPath("example.com/My note.md")).toBe("<example.com/My note.md>");
	});
	it("tidies addresses", () => {
		expect(formatUrl(" example.com/a ")).toBe("https://example.com/a");
		expect(formatUrl("https://a.b/c d")).toBe("<https://a.b/c d>");
		expect(formatUrl("https://a.b/c_(d)")).toBe("<https://a.b/c_(d)>");
		expect(formatUrl("Note.md")).toBe("Note.md");
	});
});
