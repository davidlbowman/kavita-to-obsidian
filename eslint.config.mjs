/**
 * Obsidian's community-review lint rules, and nothing else: oxlint covers
 * general linting. `bun run lint:obsidian` checks the plugin source with this
 * file; `bun run review:scan` reuses {@link reviewRules} over the whole
 * repository, the way the real review does.
 */
import { defineConfig } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";
import globals from "globals";

export const reviewRules = defineConfig([
	...obsidianmd.configs.recommended,
	{
		files: ["**/*.ts"],
		languageOptions: {
			parserOptions: { projectService: true },
			globals: globals.browser,
		},
		rules: {
			"obsidianmd/ui/sentence-case": [
				"warn",
				{ brands: ["Kavita", "Bases"], enforceCamelCaseLower: true },
			],
		},
	},
]);

export default defineConfig([
	{
		ignores: [
			"node_modules/**",
			"coverage/**",
			"main.js",
			"*.config.*",
			"**/*.test.ts",
			"**/__mocks__/**",
			"scripts/**",
			"test-integration/**",
			"test-support/**",
		],
	},
	...reviewRules,
]);
