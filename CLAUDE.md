# Kavita Sync

Obsidian plugin that syncs Kavita highlights into book notes. TypeScript, Effect 4, Bun. [CONTRIBUTING.md](./CONTRIBUTING.md) is the full guide; read it before changing code, CI, or the release flow.

## Workflow

- Work on `staging` and commit straight to it. No feature branches, no PRs.
- Never commit or push to `main`. It only changes through a `staging` → `main` release PR, merged with a merge commit (never squash), and only when asked to release.
- No AI attribution in commits or PR bodies (no `Co-Authored-By`).
- Before pushing: `bun run check`. If Kavita calls, syncing, or the vault changed: `bun run integration` (needs Docker). Before a release: `bun run review:scan`.
- User-visible changes get a `CHANGELOG.md` entry written for users. Every release bumps the version in `package.json`, `manifest.json`, and `versions.json` together.

## Code rules

- Every data type comes from a schema in `src/schemas.ts`. No parallel interfaces for data.
- No `as` casts (including `as const`), no `!`, no `any`. oxlint enforces this.
- JSDoc only; no `//` or `/* */` comments.
- No Node built-ins or `fetch` outside `scripts/` and `*.test.ts`: the plugin runs on mobile, and the Obsidian review lints test support too.
- All HTTP goes through `ObsidianHttpClient` (`requestUrl`). A new Kavita endpoint goes in `ENDPOINTS` and in the README's Network & Privacy table.
- Tests build data from schemas (`it.prop`, `Arbitrary`) and run the real services over `makeFakeApp()`.
