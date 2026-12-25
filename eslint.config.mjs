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
	{ languageOptions: { parserOptions: { projectService: { allowDefaultProject: ["eslint.config.*"] } } } },
]);
