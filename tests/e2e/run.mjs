// Runs scenarios.js in a vault that is open in the real app. See docs/testing.md.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const TIMEOUT_MS = 180_000;
const cli = process.env.OBSIDIAN_CLI ?? 'obsidian';
const root = join(import.meta.dirname, '../..');
const vault = process.argv[2];

function stop(message) {
    console.error(message);
    process.exit(1);
}

if (!vault) {
    stop('Usage: npm run test:e2e -- <name of an open test vault>');
}

/** Evaluate `code`, which must produce a string, in the vault's window. */
function evaluate(code) {
    let output;
    try {
        output = execFileSync(cli, [`vault=${vault}`, 'eval', `code=${code}`], { encoding: 'utf8', timeout: 15_000 });
    } catch (error) {
        stop(`Could not reach Obsidian: ${(error.stdout || error.message).trim()}\nSee docs/testing.md.`);
    }
    if (!output.startsWith('=> ')) {
        stop(`Unexpected answer from Obsidian: ${output.trim()}`);
    }
    return output.slice(3).trim();
}

const state = JSON.parse(evaluate(`JSON.stringify({
    path: app.vault.adapter.basePath,
    dir: app.plugins.plugins.contexts?.manifest.dir ?? null,
    synced: !!app.internalPlugins.plugins.sync?.instance?.vaultId,
    configDir: app.vault.configDir,
    leftover: require('fs').readdirSync(app.vault.adapter.basePath).some(name => name.toLowerCase() === '_e2e')
})`));

// Never run in a vault other than the one that was named.
if (basename(state.path) !== vault) stop(`Obsidian answered from another vault: ${state.path}`);
if (!state.dir) stop('The Contexts plugin is not enabled in this vault.');
if (state.synced) stop('This vault is connected to Obsidian Sync, so the test files would reach other devices.');
if (state.leftover) stop('The vault already has an "_e2e" folder. Check what is in it, then remove it.');

const pluginDir = join(state.path, state.dir);
if (!readFileSync(join(pluginDir, 'main.js')).equals(readFileSync(join(root, 'main.js')))) {
    stop('The vault has a different build of the plugin. Run "npm run build" and copy or link it to the vault.');
}

const backup = mkdtempSync(join(tmpdir(), 'contexts-e2e-'));
for (const path of [join(pluginDir, 'data.json'), join(state.path, state.configDir, 'workspace.json')]) {
    if (existsSync(path)) copyFileSync(path, join(backup, basename(path)));
}
console.log(`Running in ${state.path}. Leave its window alone for about a minute.\nBackup: ${backup}\n`);

// Reload the plugin first, in case the running one is older than the file.
evaluate(`(async () => {
    await app.plugins.disablePlugin('contexts');
    await app.plugins.enablePlugin('contexts');
})(); 'started'`);
await sleep(1500);
evaluate(`${readFileSync(join(import.meta.dirname, 'scenarios.js'), 'utf8')}\n'started'`);

const deadline = Date.now() + TIMEOUT_MS;
while (evaluate('String(window.contextsE2E.done)') !== 'true') {
    if (Date.now() > deadline) {
        stop(`Timed out during: ${evaluate('window.contextsE2E.running')}\nRestore from ${backup} if needed.`);
    }
    await sleep(2000);
}

const report = JSON.parse(evaluate('JSON.stringify(window.contextsE2E)'));
for (const { name, ok, error, actual, expected } of report.results) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
    if (!ok) {
        console.log(error ? `      ${error}` : `      expected ${JSON.stringify(expected)}\n      actual   ${JSON.stringify(actual)}`);
    }
}

const failed = report.results.filter(result => !result.ok).length;
console.log(`\n${report.results.length - failed} passed, ${failed} failed, ${report.seconds} s`);
if (report.error) console.error(report.error);
if (!report.restored) console.error(`The vault was not fully put back: ${report.restoreError ?? ''}\nBackup: ${backup}`);
process.exit(failed || report.error || !report.restored ? 1 : 0);
