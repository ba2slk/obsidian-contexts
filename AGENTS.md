# AGENTS.md

Contexts is an Obsidian plugin that saves the open tabs as a named "context" and switches between them, on desktop and mobile.

## Commands

```sh
npm ci            # install
npm run dev       # rebuild main.js on change
npm run lint
npm test          # npx vitest run -t "name" runs a single test
npm run build     # type check, then a production main.js
npm run test:e2e -- <vault>   # real app, see docs/testing.md
```

Lint, tests and build must pass before a change is done. CI runs the same three on pull requests and on `main`.

## Layout

- `src/main.ts`: plugin lifecycle and settings
- `src/context-store.ts`: saved contexts and the active context. Must not import `obsidian`.
- `src/workspace-io.ts`: reads and replaces the open tabs
- `src/actions.ts`: switch and update flows, shared by commands and modals
- `src/commands.ts`: static commands and one `switch-to:<name>` command per context
- `src/modals/`: UI only. Put logic in the files above.
- `tests/`: `helpers.ts` drives the real plugin and modals against `stubs/obsidian.ts`
- `tests/e2e/`: scenarios for the real app
- `docs/adr/`: design decisions. Read the relevant one before changing behaviour it covers, and add one for decisions that are costly to reverse.

## Things that are easy to break

Mistakes here lose users' saved contexts, often on every synced device.

- **Synced or per-device:** `data.json` syncs between devices. State about this device, such as the active context, belongs in `app.saveLocalStorage`.
- **Writing `data.json`:** always go through `updateSettings`, which applies one change to the latest file. Never write settings from memory, which may be older than what another device synced.
- **Silent failures:** `openFile()` and `saveData()` resolve even if they failed, `loadData()` returns `undefined` for an unreadable file, and `saveLocalStorage()` ignores a full storage. Check the outcome.
- **Reused tabs:** `getLeaf('tab')` returns the active tab if it is empty, instead of a new one.
- **Deferred tabs:** after a restart, tabs that have not been shown are not `FileView`s. Read open files through `captureOpenFiles`.
- **Missing files:** a file that does not exist may simply not have synced yet. Do not drop it from a context without the user asking.
- **Overlap:** run anything that switches, saves or deletes through `exclusively` in `actions.ts`. Open the new tabs before closing the old ones, and roll back on failure.
- **Command ids:** hotkeys are bound to them, so do not rename them. `removeCommand` takes the id without the `contexts:` prefix.
- **API level:** newer Obsidian APIs may require raising `minAppVersion` in `manifest.json`.

## Tests

- Add a regression test with every bug fix, and check that it fails without the fix.
- The stub only imitates Obsidian, including the behaviours listed above. If the app behaves differently, fix the stub first. Check changes to tabs, views, saving or sync in the real app too, as described in `docs/testing.md`. This takes over a window of the maintainer's app, so ask first, and use only a test vault.

## Conventions

- Write code, comments, docs and commit messages in English. Commit subjects use prefixes such as `fix:`, `feat:`, `docs:` and `ci:`.
- UI text uses sentence case.
- `main.js` and `data.json` are not committed.

## Releases

Release only when the maintainer asks. `npm version <x.y.z>` updates `manifest.json` and `versions.json` and creates a tag without a `v` prefix. Pushing the tag builds a draft GitHub release.
