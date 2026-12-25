import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
	globalIgnores(["node_modules", "main.js", "esbuild.config.mjs", "tools", ".context", "tests/cases.*"]),
	...obsidianmd.configs.recommended,
	{
		// The ID can't change once the plugin is published, so check it too.
		files: ["manifest.json"],
		rules: { "obsidianmd/validate-manifest": ["error", { checkId: true }] },
	},
	{
		// Obsidian's guidelines ask for this, but the recommended set leaves it off.
		files: ["src/**/*.ts"],
		rules: { "obsidianmd/ui/sentence-case": "error" },
	},
	{
		// Obsidian's community review reports these too. `obsidianmd/prefer-create-el` misses them
		// when the document comes from an element, as it does for pop-out windows.
		files: ["src/**/*.ts"],
		rules: {
			"no-restricted-syntax": ["error", {
				selector: "CallExpression[callee.property.name=/^create(Element|ElementNS|DocumentFragment)$/]",
				message: "Use Obsidian's createDiv, createSpan, createEl, createSvg or createFragment. Call it on an element in the right window.",
			}],
		},
	},
	{ languageOptions: { parserOptions: { projectService: { allowDefaultProject: ["eslint.config.*"] } } } },
]);
