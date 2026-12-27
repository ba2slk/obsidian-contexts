import { Notice } from 'obsidian';
import type ContextsPlugin from './main';
import { ActiveState } from './context-store';
import { SavedContext } from './types';
import { captureOpenFiles, captureTabs, describeUnopened, filePaths, replaceTabs, Tab } from './workspace-io';
import { ConfirmOverwriteModal } from './modals/confirm-overwrite-modal';
import { SaveContextModal } from './modals/save-context-modal';

/** The tabs replaced by the last switch, with the context they belonged to. */
export interface TabSnapshot {
    tabs: Tab[];
    active: ActiveState | null;
}

const BUSY = 'Contexts is still working. Try again in a moment.';

/**
 * Run `work` unless another operation is running. Overlapping operations would
 * mix the tabs of two contexts or save them under the wrong one.
 * Returns whether `work` ran and succeeded.
 */
async function exclusively(plugin: ContextsPlugin, failure: string, work: () => Promise<boolean>): Promise<boolean> {
    if (plugin.operation) {
        return false;
    }

    // Deferred, so that the lock is taken before any work happens.
    const operation = Promise.resolve().then(work).catch(error => {
        console.error('Contexts:', failure, error);
        new Notice(failure);
        return false;
    });
    plugin.operation = operation;

    try {
        return await operation;
    } finally {
        plugin.operation = null;
    }
}

function isBusy(plugin: ContextsPlugin): boolean {
    if (plugin.operation) {
        new Notice(BUSY);
        return true;
    }
    return false;
}

/** Switch to `target`, reporting the outcome. Returns whether the switch happened. */
export async function switchToContext(plugin: ContextsPlugin, target: SavedContext): Promise<boolean> {
    const failure = `Could not switch to "${target.name}". Your tabs were left as they were.`;

    return exclusively(plugin, failure, async () => {
        const { store } = plugin;
        store.markMissing();
        const tabs = captureTabs(plugin.app);

        // Switching to the active context reloads it, so there is nothing to save.
        const isReload = store.getActive()?.name === target.name;
        if (!isReload && !await autoSave(plugin, filePaths(tabs))) {
            return false;
        }

        // Taken after auto-save, so that it matches the list just written.
        const snapshot = { tabs, active: store.getActiveState() };
        const { opened, unopened } = await replaceTabs(plugin.app, target.items.map(file => ({ file })));

        if (opened === 0) {
            new Notice(`None of the files in "${target.name}" could be opened.`);
            return false;
        }

        store.setActive(target.name, target.items, unopened);

        // A reload that closes nothing must not replace an older, more useful snapshot.
        const isClosed = (tab: Tab) =>
            'view' in tab || unopened.includes(tab.file) || !target.items.includes(tab.file);
        if (!isReload || tabs.some(isClosed)) {
            keepSnapshot(plugin, snapshot);
        }

        new Notice(unopened.length > 0
            ? `Switched to "${target.name}" — ${describeUnopened(unopened.length)}.`
            : `Switched to "${target.name}".`);
        return true;
    });
}

/**
 * Bring back the tabs that the last switch replaced. The current tabs become the
 * new snapshot, so running this twice returns to where the user started.
 */
export async function restorePreviousTabs(plugin: ContextsPlugin): Promise<void> {
    if (isBusy(plugin)) {
        return;
    }

    const previous = plugin.getSnapshot();
    if (!previous) {
        new Notice('No previous tabs to restore.');
        return;
    }

    await exclusively(plugin, 'Could not restore the previous tabs.', async () => {
        const { store } = plugin;
        store.markMissing();
        const tabs = captureTabs(plugin.app);

        const isSameContext = store.getActive()?.name === previous.active?.name;
        if (!isSameContext && !await autoSave(plugin, filePaths(tabs))) {
            return false;
        }

        const snapshot = { tabs, active: store.getActiveState() };
        const { opened, unopened } = await replaceTabs(plugin.app, previous.tabs);

        if (opened === 0) {
            new Notice('None of the previous tabs could be opened.');
            return false;
        }

        // Without its context, the next auto-save would write these tabs to the wrong one.
        const { active } = previous;
        store.setActiveState(active && {
            ...active,
            unopened: active.loaded.filter(path => active.unopened.includes(path) || unopened.includes(path))
        });
        keepSnapshot(plugin, snapshot);

        new Notice(unopened.length > 0
            ? `Restored previous tabs — ${describeUnopened(unopened.length)}.`
            : 'Restored previous tabs.');
        return true;
    });
}

export function leaveCurrentContext(plugin: ContextsPlugin): void {
    if (isBusy(plugin)) {
        return;
    }

    const active = plugin.store.getActive();
    if (!active) {
        new Notice('Not in a context.');
        return;
    }

    plugin.store.setActiveState(null);
    new Notice(`Left "${active.name}". Your tabs stay open.`);
}

export async function updateCurrentContext(plugin: ContextsPlugin): Promise<void> {
    // Mid-switch, the open tabs belong to two contexts at once.
    if (isBusy(plugin)) {
        return;
    }

    const { store } = plugin;
    store.markMissing();
    const active = store.getActive();

    // No active context yet, so there is nothing to update. Fall through to the
    // normal save flow rather than leaving the command inert.
    if (!active) {
        new SaveContextModal(plugin.app, plugin).open();
        return;
    }

    const open = captureOpenFiles(plugin.app);
    if (open.length === 0) {
        new Notice('No open files to save.');
        return;
    }

    const reason = overwriteReason(plugin, active.name, open);
    if (reason) {
        new ConfirmOverwriteModal(plugin.app, active.name, () => { void saveUpdate(plugin, active); }, reason).open();
    } else {
        await saveUpdate(plugin, active);
    }
}

/** Why saving the open tabs to the active context needs the user's consent, if it does. */
export function overwriteReason(plugin: ContextsPlugin, name: string, open: string[]): string | null {
    // Checked apart from the status: even unchanged tabs would overwrite a newer list.
    if (plugin.store.wouldOverwriteEdit(open)) {
        return `"${name}" was changed elsewhere since you opened it here.`;
    }
    return plugin.store.getStatus(open) === 'unrelated'
        ? `Most of the files you opened with "${name}" are no longer open.`
        : null;
}

/** Update `context`, unless it is no longer what the user saw when deciding to. */
async function saveUpdate(plugin: ContextsPlugin, context: SavedContext): Promise<void> {
    if (isBusy(plugin)) {
        return;
    }

    let askAgain = false;
    await exclusively(plugin, `Could not update "${context.name}".`, async () => {
        const { store } = plugin;
        store.markMissing();

        const result = store.getActive()?.name === context.name
            ? await store.saveCapture(captureOpenFiles(plugin.app), context.items)
            : 'gone';

        askAgain = result === 'conflict';
        if (!askAgain) {
            new Notice(result === 'saved'
                ? `Context "${context.name}" updated.`
                : `"${context.name}" is no longer the current context. Nothing was saved.`);
        }
        return result === 'saved';
    });

    if (askAgain) {
        await updateCurrentContext(plugin);
    }
}

/**
 * Save `getItems()` as `name`, asking before an existing context is overwritten.
 * `onSaved` runs only once the context has been written.
 */
export async function saveContextAs(
    plugin: ContextsPlugin,
    name: string,
    getItems: () => string[],
    onSaved: (items: string[]) => void
): Promise<void> {
    if (isBusy(plugin)) {
        return;
    }

    const existing = plugin.store.get(name);
    const save = async () => {
        if (isBusy(plugin)) {
            return;
        }

        let askAgain = false;
        await exclusively(plugin, `Could not save "${name}".`, async () => {
            const items = getItems();
            const result = await plugin.store.save(name, items, existing?.items ?? null);

            // The context was created, edited or deleted elsewhere in the meantime.
            askAgain = result !== 'saved';
            if (!askAgain) {
                onSaved(items);
            }
            return !askAgain;
        });

        if (askAgain) {
            await saveContextAs(plugin, name, getItems, onSaved);
        }
    };

    if (existing) {
        const isActive = plugin.store.getActive()?.name === name;
        const reason = isActive ? overwriteReason(plugin, name, getItems()) : null;
        new ConfirmOverwriteModal(plugin.app, name, () => { void save(); }, reason).open();
    } else {
        await save();
    }
}

export async function deleteContext(plugin: ContextsPlugin, name: string): Promise<void> {
    if (isBusy(plugin)) {
        return;
    }

    await exclusively(plugin, `Could not delete "${name}".`, async () => {
        await plugin.store.delete(name);
        new Notice(`Context "${name}" deleted.`);
        return true;
    });
}

/** An empty window is not worth restoring, so it does not replace an older snapshot. */
function keepSnapshot(plugin: ContextsPlugin, snapshot: TabSnapshot): void {
    if (snapshot.tabs.length > 0) {
        plugin.setSnapshot(snapshot);
    }
}

/**
 * If auto-save is on, save the open tabs to the context being left, provided they
 * still belong to it. Returns whether leaving may go on.
 */
async function autoSave(plugin: ContextsPlugin, open: string[]): Promise<boolean> {
    const { store } = plugin;
    const active = store.getActive();
    if (!plugin.settings.autoSaveOnSwitch || !active) {
        return true;
    }

    let status = store.getStatus(open);
    if (status === 'clean') {
        return true;
    }
    if (open.length === 0) {
        new Notice(`Nothing to auto-save — "${active.name}" left unchanged.`);
        return true;
    }

    if (status === 'changed') {
        try {
            const result = await store.saveCapture(open, active.items);
            if (result === 'saved') {
                return true;
            }
            status = 'conflict';
        } catch (error) {
            console.error('Contexts: auto-save failed', error);
            new Notice(`Could not auto-save "${active.name}". Your tabs were left as they were.`);
            return false;
        }
    }

    const reason = status === 'conflict' ? 'it was changed elsewhere' : 'most of its files were no longer open';
    new Notice(`Did not auto-save "${active.name}" because ${reason}. Use "Restore previous tabs" to go back.`);
    return true;
}
