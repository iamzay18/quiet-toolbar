// Checks that the files are ready to release, by Obsidian's rules for the community directory.
//   node tools/release-check.mjs [tag]     fails if anything is wrong, or if the tag is not the version
//   node tools/release-check.mjs --notes   prints this version's part of the changelog
import { existsSync, readFileSync } from "node:fs";

const read = (file) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const manifest = JSON.parse(read("manifest.json")), pkg = JSON.parse(read("package.json"));
const { id, name, version, description, author, minAppVersion } = manifest;
const notes = read("CHANGELOG.md").split(/^## /m).find((part) => part.split(/\s/)[0] === version)?.split("\n").slice(1).join("\n").trim();
const arg = process.argv[2];
if (arg === "--notes") { console.log(notes); process.exit(notes ? 0 : 1); }

const main = read("main.js"), versions = JSON.parse(read("versions.json"));
const rules = {
	"The version is x.y.z": /^\d+\.\d+\.\d+$/.test(version),
	"package.json has the same version": pkg.version === version,
	"package.json has the plugin's ID as its name": pkg.name === id,
	"The tag is the version, without a v": !arg || arg === version,
	"The ID has only lowercase letters and hyphens, and no reserved words": /^[a-z]+(-[a-z]+)*$/.test(id) && !/obsidian|plugin$/.test(id),
	"The name has only allowed characters and words": /^[A-Za-z0-9 ()+-]+$/.test(name) && !/obsi|sidian|plugin/i.test(name),
	"The description is 10 to 250 characters, ends with a full stop and has no reserved words": /^.{9,249}\.$/.test(description) && !/obsidian|this plugin/i.test(description),
	"The author is not an email address": Boolean(author) && !author.includes("@"),
	"versions.json gives this minimum Obsidian version": Object.values(versions).at(-1) === minAppVersion,
	"The changelog covers this version": Boolean(notes),
	"There is a README": Boolean(read("README.md")),
	"There is a licence file in the author's name, and package.json names it": read("LICENSE").match(/Copyright \(c\) \d{4} (.+)/)?.[1] === author && Boolean(pkg.license),
	"main.js and styles.css are built": Boolean(main) && Boolean(read("styles.css")),
	"main.js has no source map or local paths": !/sourceMappingURL|\/Users\/|\/home\/|[A-Z]:\\\\Users/.test(main),
};
for (const [rule, ok] of Object.entries(rules)) console.log(`${ok ? "PASS" : "FAIL"} ${rule}`);
if (Object.values(rules).includes(false)) process.exit(1);
