# Testing

| Command | What it checks | When |
|---|---|---|
| `npm test` | The real plugin and modals against a stub of Obsidian | Every change, also in CI |
| `npm run test:e2e -- <vault>` | The built plugin in the real app | Changes to tabs, views, saving or sync, and before a release |

The stub in `tests/stubs/obsidian.ts` and `tests/helpers.ts` can only contain what we know about Obsidian. The app has differed from its typings before: a new tab may be an existing one, and failed writes do not reject. That is why the second kind exists. It does not run in CI, because it needs the app.

## Running the end-to-end tests

They drive a running Obsidian through its [command line interface](https://obsidian.md/help/cli). Use Obsidian 1.12 or later on desktop, and a vault made for testing.

1. Turn on **Settings** > **General** > **Command line interface**.
2. Make the plugin folder of the test vault a link to this repository, so that it always has the latest build:

   ```sh
   ln -s "$PWD" "/path/to/test-vault/.obsidian/plugins/contexts"
   ```

3. Enable **Contexts** in that vault and keep the vault open.
4. Build and run, giving the name of the vault's folder:

   ```sh
   npm run build
   npm run test:e2e -- test-vault
   ```

Tabs and dialogs open and close by themselves for about a minute. Leave the window alone until the results appear.

The run stops before changing anything if the vault is connected to Obsidian Sync, has another build of the plugin, or already has an `_e2e` folder. Otherwise it works in `_e2e`, then deletes that folder and puts back the saved contexts, the active context and the open tabs. A copy of `data.json` and `workspace.json` is kept in the temporary folder printed at the start. If the app closes during the run, copy `data.json` back from there.

Only Obsidian Sync is detected. Do not use a vault that another tool, such as Syncthing or iCloud, copies to other devices.

If `obsidian` is not on your `PATH`, set `OBSIDIAN_CLI` to its location.

## If the CLI cannot find Obsidian

Quit Obsidian completely and start it again. Closing the window may leave it running.

On Linux, all instances share one socket, `$XDG_RUNTIME_DIR/.obsidian-cli.sock`. Starting and quitting a second instance, for example with another `--user-data-dir`, removes the socket of the first. Give the second one its own `XDG_RUNTIME_DIR`.

## Adding a scenario

Add an entry to `scenarios` in `tests/e2e/scenarios.js` that returns the actual and the expected value. Call `reset()` first unless it continues from the previous scenario.

## Check by hand

The scenarios do not cover these:

- Mobile, where the line above the editor is the only sign of the active context
- Obsidian Sync or another sync tool between two devices. The scenarios only edit files from outside.
- How notices, dialogs and the status bar look
- Restarting the app. The scenarios only reload the plugin.
