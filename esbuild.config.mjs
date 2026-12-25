import esbuild from "esbuild";
import { statSync } from "node:fs";

const LIMIT_KB = 30;
const watch = process.argv.includes("--watch");
const options = {
	entryPoints: ["src/main.ts"],
	outfile: "main.js",
	bundle: true,
	format: "cjs",
	target: "es2022",
	minify: !watch,
	sourcemap: watch ? "inline" : false,
	logLevel: "info",
	// Obsidian provides these. Bundling a second CodeMirror would break editor extensions.
	external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
};

if (watch) {
	const context = await esbuild.context(options);
	await context.watch();
} else {
	await esbuild.build(options);
	const size = statSync("main.js").size / 1024;
	console.log(`main.js is ${size.toFixed(1)} KB (limit ${LIMIT_KB} KB)`);
	if (size > LIMIT_KB) process.exit(1);
}
