/**
 * Bundle the plugin into `main.js` with esbuild.
 *
 * The bundle targets the browser so it also loads on mobile: importing a
 * Node built-in fails the build instead of failing on a phone.
 *
 * Usage:
 *   bun run scripts/build.ts              # development build, inline source map
 *   bun run scripts/build.ts --production # minified production build
 *
 * @module
 */
import esbuild from "esbuild";

const production = process.argv.includes("--production");

await esbuild.build({
	entryPoints: ["src/main.ts"],
	bundle: true,
	outfile: "main.js",
	platform: "browser",
	format: "cjs",
	target: "es2022",
	external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
	minify: production,
	sourcemap: production ? false : "inline",
	legalComments: "none",
	logLevel: "info",
});
