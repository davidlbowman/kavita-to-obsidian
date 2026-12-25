# Contributing to Kavita Sync

This guide covers the development setup, branch and release flow, code conventions, and tests.

## Prerequisites

- [Bun](https://bun.sh/) (the exact version is pinned in `package.json` → `packageManager`)
- Node.js 24 or newer (Vitest and ESLint run on Node; CI uses 26)
- [Docker](https://www.docker.com/) for the live Kavita integration tests

## Setup

```bash
git clone https://github.com/davidlbowman/kavita-to-obsidian.git
cd kavita-to-obsidian
bun install
bun run check
```

`bun run check` is the same gate CI runs: oxlint (type-aware) and oxfmt, the Obsidian ESLint rules, `tsc` (TypeScript 7), unit tests with coverage thresholds, and a production build.

Dependencies are pinned to exact versions. `typescript` is deliberately TypeScript 6: the Obsidian ESLint rules need its JavaScript API, which TypeScript 7 no longer ships. The project itself is checked with TypeScript 7, installed as `@typescript/native`.

| Command                                                            | What it does                                                                                   |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `bun run dev`                                                      | Development build with inline source maps                                                      |
| `bun run build`                                                    | Minified production build (`main.js`)                                                          |
| `bun run lint` / `lint:fix`                                        | oxlint (type-aware) + oxfmt check / auto-fix                                                   |
| `bun run format`                                                   | Format with oxfmt                                                                              |
| `bun run dev:vault`                                                | Build, start a seeded Kavita, and open a ready-made Obsidian test vault                        |
| `bun run review:scan`                                              | Approximate the Obsidian community review: whole-repo lint, bundle API check, dependency audit |
| `bun run lint:obsidian`                                            | Obsidian plugin review rules (must pass before release)                                        |
| `bun run typecheck`                                                | `tsc --noEmit` with TypeScript 7                                                               |
| `bun run test` / `test:watch` / `test:coverage`                    | Unit tests                                                                                     |
| `bun run integration`                                              | Fresh Kavita container + live integration tests                                                |
| `bun run integration:up` / `integration:test` / `integration:down` | The same, step by step                                                                         |

## Branches and releases

```
commit ──▶ staging ──release PR (merge commit)──▶ main ──▶ GitHub release
```

- **`staging` is where work happens.** Commit and push straight to it; there are no feature branches or PRs. Every push runs CI: the `check` job and the live Kavita jobs (0.8.8 and 0.9.1). Keep it green.
- **`main` is the released code.** It only changes through a **release PR from `staging`**, merged with a **merge commit** (never squashed), so `main`'s history is one merge per release. A ruleset enforces the PR, the merge method, and passing CI; CI rejects a PR into `main` from any other branch.
- Force-pushes and deletion are blocked on both branches.

### Releasing

1. Bump the version on `staging`. All four must agree, and CI fails if they don't (`bun run scripts/check-version.ts`):
   - `package.json` → `version`
   - `manifest.json` → `version` (and `minAppVersion` if it changes)
   - `versions.json` → add `"<version>": "<minAppVersion>"`
   - `CHANGELOG.md` → a `## [<version>] - YYYY-MM-DD` entry written for users. It becomes the release notes.
2. Check it locally: `bun run check`, `bun run integration` (also with `KAVITA_VERSION=0.8.8`), and `bun run review:scan`, which must print "Ready for review."
3. Try it by hand with `bun run dev:vault` (see [Trying it in Obsidian](#trying-it-in-obsidian)).
4. Run the Obsidian community review on the `staging` branch and fix everything it raises: warnings, recommendations, and disclosures alike.
5. Open the release PR, `staging` → `main`, titled `Release <version>`, with `Closes #N` for each issue it delivers. Merge it with a merge commit once CI passes.
6. The `Release` workflow builds, attests `main.js` and `styles.css`, and publishes a GitHub release tagged with the manifest version (Obsidian requires the tag to equal the version, with no `v` prefix). If that version is already released, it does nothing.

If the review of the published release raises something new, fix it on `staging`, bump the patch version, and release again.

### Passing the Obsidian review

`bun run review:scan` approximates the review: it lints the whole repository with the review's rules, inspects the bundle, and audits dependencies. The real review has the final say. What it has flagged before, and the fix:

| Review item                        | Fix                                                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Node built-ins in any `.ts`        | The review lints test support too (everything but `*.test.ts`, `scripts/`, and config files). Use web-standard APIs.            |
| `fetch`                            | Use Effect's `HttpClient` in tests and `requestUrl` in the plugin.                                                              |
| `no-unsafe-return` on `JSON.parse` | Assign the result to an `unknown` first.                                                                                        |
| Vulnerable dependency              | The review reads `bun.lock`, dev tools included. Update, or pin a fixed version under `overrides` in `package.json`.            |
| Vault enumeration                  | Never call `getMarkdownFiles()` or `getFiles()`. Walk the plugin's own folder (`ObsidianVault.bookNotes`).                      |
| `atob` / `btoa` in the bundle      | Import Effect HTTP modules one by one (`effect/http/HttpClientRequest`), not from `effect/http`, so unused helpers are dropped. |
| Network calls                      | Keep one `requestUrl` call site (`ObsidianHttpClient`) and list every endpoint in the README's Network & Privacy table.         |

## Architecture

```
src/
  main.ts                    Plugin entry: settings, commands, ribbon, status bar, auto-sync
  sync.ts                    Wires layers for a sync or connection check; summary text
  schemas.ts                 Every data type: Kavita payloads, settings, books, summaries
  errors.ts                  Tagged errors (Schema.TaggedError)
  services/
    PluginConfig.ts          Validates settings into a SyncConfig (URL, redacted key)
    KavitaClient.ts          Auth-key exchange, current user, annotations, volumes, covers
    ChapterCatalog.ts        Book titles, authors, genres; groups highlights into books
    NoteSync.ts              Writes book notes or the single note, covers, library, cleanup
    SyncProgress.ts          Progress messages for the live notice
    ObsidianVault.ts         Vault reads/writes, book-note index by Kavita ID
    ObsidianApp.ts           The narrow slice of Obsidian's App the plugin uses
    ObsidianHttpClient.ts    HttpClient over Obsidian's requestUrl (bypasses CORS)
  formatters/                Pure: highlights, book/single notes, note merging, links, library base
  ui/                        Setup window, settings tab, template page, sync controller, errors
styles.css                   Highlight-color callouts and plugin UI styles
test-support/FakeApp.ts      In-memory vault used by unit and integration tests
test-integration/            Live Kavita harness (fixtures, seeding, tests, docker-compose)
```

The plugin talks to Kavita with: `POST /api/Plugin/authenticate` (auth key → JWT), `GET /api/Account` (current user id), `POST /api/Annotation/all-filtered` (filtered to the current owner, and re-checked client-side), `GET /api/Series/volumes`, and `GET /api/Image/chapter-cover`. They are listed once, in `ENDPOINTS` (`KavitaClient.ts`).

## Code conventions

### Effect 4

- Services extend `Context.Service<Self, Shape>()("kavita-to-obsidian/Name")` and expose `layerNoDeps` (requires its dependencies) and, where useful, a `layer` that provides them.
- Errors are `Schema.TaggedError` classes. Map external failures to them at the boundary (see `toKavitaError`).
- Use `Effect.fn("Name.method")` for traced service methods and `Effect.fnUntraced` for helpers.
- Use `DateTime.now` instead of `new Date()` so tests control time.
- Use `Predicate` helpers and `Schema` decoding instead of hand-written type guards or parsing.

### Types

- Every data type is derived from a schema in `schemas.ts` (`type X = typeof X.Type`). Do not write parallel interfaces.
- No `as` casts (including `as const`) and no `!` non-null assertions.

### Style

- JSDoc only: no `//` or `/* */` comments.
- oxfmt formats and oxlint lints (it enforces no `as`, no `!`, and no floating promises); run `bun run lint:fix`.
- ESLint only runs Obsidian's review rules (`eslint-plugin-obsidianmd`); `eslint.config.mjs` holds them, and `review:scan` reuses them.
- Follow [Obsidian's plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines): use `app.vault` and `fileManager` rather than the adapter, `normalizePath` on constructed paths, sentence case in UI text, and no default hotkeys.

## Tests

### Unit tests

`src/**/*.test.ts` run under `@effect/vitest`, with `obsidian` aliased to `src/__mocks__/obsidian.ts`.

- **Test data comes from schemas.** Use `it.prop` / `it.effect.prop` with schemas, or `Arbitrary.schema(Schema)` with `Arbitrary.sampleEffect`, and spread overrides for the fields a test cares about. Literal strings are fine for curated vectors (HTML entities, unsafe path characters, template syntax).
- **Use the real services.** Syncer tests run the real `ObsidianVault` over `makeFakeApp()`, and `KavitaClient` tests run against a routed fake `HttpClient`.
- Coverage thresholds (enforced): 100% lines, statements, and functions; 95% branches. The Obsidian-facing UI classes (`main.ts` and most of `ui/`) are excluded; they are exercised by hand with `bun run dev:vault`.

### Live integration tests

`test-integration/live.test.ts` runs the plugin's real services, including `ObsidianHttpClient` (with `requestUrl` backed by `fetch`), against a real Kavita container.

Building the `LiveKavita` layer:

1. Generates fixture EPUBs (`test-integration/fixtures`), with no `zip` binary needed.
2. Waits for Kavita, registers an admin, creates and scans a library.
3. Creates a second user who shares annotations, so tests prove other users' highlights never sync.
4. Resets every annotation to the fixture set, so re-runs against the same container are safe.

```bash
bun run integration                     # Kavita 0.9.1 (default)
KAVITA_VERSION=0.8.8 bun run integration # any jvmilazz0/kavita tag
KAVITA_PORT=5056 bun run integration     # if 5055 is taken
```

CI runs the live suite against 0.8.8 (the minimum supported version) and 0.9.1 on every push. The `Kavita compatibility` workflow runs it daily against `latest` and `nightly`.

## Trying it in Obsidian

```bash
bun run dev:vault
```

This builds the plugin, starts and seeds Kavita (`admin` / `Admin123!` on http://localhost:5055), and opens a throwaway **Kavita Test Vault** in Obsidian with the plugin installed, configured, synced, and hot-reloading. Re-run it after changes. Do this before every release.

- `bun run dev:vault --fresh` clears the plugin's settings so the first-run setup window appears; the URL and auth key to use are printed at the end.
- `KAVITA_SERVER=http://your-server:5000 KAVITA_AUTH_KEY=<key> bun run dev:vault` uses a real Kavita instead and writes a separate **Kavita Homelab** vault. The plugin is read-only toward Kavita. Never commit the key.
- `KAVITA_VERSION=0.8.8 bun run dev:vault` tests another version; run `bun run integration:down` first, because the config volume is version-specific.
- `bun run integration` re-seeds Kavita, which invalidates the key in the test vault; re-run `bun run dev:vault` afterwards.
- It never touches your real vault. Stop Kavita with `bun run integration:down`.

## Before pushing to staging

- [ ] `bun run check` passes
- [ ] `bun run integration` passes if you touched Kavita calls, syncing, or the vault
- [ ] New behaviour has tests; new data types are schemas
- [ ] `CHANGELOG.md` updated for user-visible changes
