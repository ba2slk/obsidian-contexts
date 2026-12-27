import { Notice } from 'obsidian';
import type ContextsPlugin from './main';
import { ActiveState } from './context-store';
import { SavedContext } from './types';
import { applyContext, captureOpenFiles, describeMissing } from './workspace-io';
import { ConfirmOverwriteModal } from './modals/confirm-overwrite-modal';
import { SaveContextModal } from './modals/save-context-modal';

/** The tabs replaced by the last switch, with the context they belonged to. */
export interface TabSnapshot {
    tabs: string[];
    active: ActiveState | null;
}

/** Switch to `target`, reporting the outcome. Returns whether the switch happened. */
export async function switchToContext(plugin: ContextsPlugin, target: SavedContext): Promise<boolean> {
    return whileSwitching(plugin, `Could not switch to "${target.name}".`, async () => {
        const active = plugin.store.getActive();
        const tabs = captureOpenFiles(plugin.app);

        // Switching to the active context reloads it, so there is nothing to save.
        if (plugin.settings.autoSaveOnSwitch && active && active.name !== target.name
            && !await autoSave(plugin, active, tabs)) {
            return false;
        }

        // Taken after auto-save, so that it matches the list just written.
        const snapshot = { tabs, active: plugin.store.getActiveState() };
        const { opened, missing } = await applyContext(plugin.app, target);

        if (opened === 0) {
            new Notice(`No valid files found in context "${target.name}".`);
            return false;
        }

        plugin.store.setActive(target.name, target.items, missing);
        keepSnapshot(plugin, snapshot);

        new Notice(missing.length > 0
            ? `Switched to "${target.name}" — ${describeMissing(missing.length)}.`
            : `Switched to "${target.name}".`);
        return true;
    });
}

/**
 * Bring back the tabs that the last switch replaced. The current tabs become the
 * new snapshot, so running this twice returns to where the user started.
 */
export async function restorePreviousTabs(plugin: ContextsPlugin): Promise<void> {
    const previous = plugin.getSnapshot();
    if (!previous) {
        new Notice('No previous tabs to restore.');
        return;
    }

    await whileSwitching(plugin, 'Could not restore the previous tabs.', async () => {
        const snapshot = { tabs: captureOpenFiles(plugin.app), active: plugin.store.getActiveState() };
        const { opened, missing } = await applyContext(plugin.app, { name: '', items: previous.tabs });

        if (opened === 0) {
            new Notice('The previous tabs no longer exist.');
            return false;
        }

        // Without its context, the next auto-save would write these tabs to the wrong one.
        const active = previous.active;
        plugin.store.setActiveState(active && {
            ...active,
            unopened: active.loaded.filter(path => active.unopened.includes(path) || missing.includes(path))
        });
        keepSnapshot(plugin, snapshot);

        new Notice(missing.length > 0
            ? `Restored previous tabs — ${describeMissing(missing.length)}.`
            : 'Restored previous tabs.');
        return true;
    });
}

export function leaveCurrentContext(plugin: ContextsPlugin): void {
    // A running switch would set the context again when it finishes.
    if (plugin.isSwitching) {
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
    if (plugin.isSwitching) {
        return;
    }

    const active = plugin.store.getActive();

    // No active context yet, so there is nothing to update. Fall through to the
    // normal save flow rather than leaving the command inert.
    if (!active) {
        new SaveContextModal(plugin.app, plugin).open();
        return;
    }

    const items = captureOpenFiles(plugin.app);

    if (items.length === 0) {
        new Notice('No open files to save.');
        return;
    }

    const save = async () => {
        try {
            await plugin.store.saveCapture(active.name, items);
        } catch (error) {
            console.error('Contexts: could not update context', error);
            new Notice(`Could not update "${active.name}".`);
            return;
        }

        new Notice(`Context "${active.name}" updated.`);
    };

    // Checked apart from the status: even unchanged tabs would overwrite a newer list.
    const reason = plugin.store.changedElsewhere()
        ? `"${active.name}" was changed elsewhere since you opened it here.`
        : plugin.store.getStatus(items) === 'unrelated'
            ? `None of the files you opened with "${active.name}" are still open.`
            : null;

    if (reason) {
        new ConfirmOverwriteModal(plugin.app, active.name, () => { void save(); }, reason).open();
    } else {
        await save();
    }
}

/** Run `work` unless a switch is running: overlapping switches would mix their tabs. */
async function whileSwitching(plugin: ContextsPlugin, failure: string, work: () => Promise<boolean>): Promise<boolean> {
    if (plugin.isSwitching) {
        return false;
    }
    plugin.isSwitching = true;

    try {
        return await work();
    } catch (error) {
        console.error('Contexts: could not switch', error);
        new Notice(`${failure} Your tabs were left as they were.`);
        return false;
    } finally {
        plugin.isSwitching = false;
    }
}

/** An empty window is not worth restoring, so it does not replace an older snapshot. */
function keepSnapshot(plugin: ContextsPlugin, snapshot: TabSnapshot): void {
    if (snapshot.tabs.length > 0) {
        plugin.setSnapshot(snapshot);
    }
}

/**
 * Save the open tabs to the outgoing context if they still belong to it.
 * Returns whether switching may go on.
 */
async function autoSave(plugin: ContextsPlugin, active: SavedContext, tabs: string[]): Promise<boolean> {
    const status = plugin.store.getStatus(tabs);

    if (status === 'clean') {
        return true;
    }
    if (tabs.length === 0) {
        new Notice(`Nothing to auto-save — "${active.name}" left unchanged.`);
        return true;
    }
    if (status !== 'changed') {
        const reason = status === 'conflict' ? 'it was changed elsewhere' : 'none of its files were open';
        new Notice(`Did not auto-save "${active.name}" because ${reason}. Use "Restore previous tabs" to go back.`);
        return true;
    }

    try {
        await plugin.store.saveCapture(active.name, tabs);
        return true;
    } catch (error) {
        console.error('Contexts: auto-save failed', error);
        new Notice(`Could not auto-save "${active.name}". Switch cancelled.`);
        return false;
    }
}
