// Renames the plugin everywhere, before its first release:  node tools/rename.mjs "New Name" [new-id]
// The ID can't change once the plugin is published.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const old = JSON.parse(readFileSync("manifest.json", "utf8"));
const [name, id = name?.toLowerCase().replace(/[^a-z]+/g, "-")] = process.argv.slice(2);
if (!name || !/^[a-z]+(-[a-z]+)*$/.test(id)) { console.error('Usage: node tools/rename.mjs "New Name" [new-id]'); process.exit(2); }
for (const file of execFileSync("git", ["ls-files"], { encoding: "utf8" }).trim().split("\n")) {
	if (/\.png$/.test(file)) continue;
	const text = readFileSync(file, "utf8"), next = text.replaceAll(old.name, name).replaceAll(old.id, id);
	if (next !== text) { writeFileSync(file, next); console.log(`Changed ${file}`); }
}
console.log(`Now "${name}" (${id}). Next: npm run build, then npm run check-release.`);
