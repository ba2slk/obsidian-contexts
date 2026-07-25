import { Notice } from 'obsidian';
import type ContextsPlugin from './main';
import { SavedContext } from './types';
import { applyContext, captureOpenFiles, describeMissing } from './workspace-io';

/** Switch to `target`, reporting the outcome. Returns whether the switch happened. */
export async function switchToContext(plugin: ContextsPlugin, target: SavedContext): Promise<boolean> {
    // Two overlapping switches would mix the tabs of both contexts.
    if (plugin.isSwitching) {
        return false;
    }
    plugin.isSwitching = true;

    try {
        const active = plugin.store.getActive();

        if (active && active.name === target.name) {
            new Notice(`Already in "${target.name}".`);
            return false;
        }

        // Save before applying: applying closes the tabs we are reading.
        if (plugin.settings.autoSaveOnSwitch && active && !await autoSave(plugin, active)) {
            return false;
        }

        const { opened, missing } = await applyContext(plugin.app, target);

        if (opened === 0) {
            new Notice(`No valid files found in context "${target.name}".`);
            return false;
        }

        plugin.store.setActive(target.name);

        new Notice(missing.length > 0
            ? `Switched to "${target.name}" — ${describeMissing(missing.length)}.`
            : `Switched to "${target.name}".`);
        return true;
    } catch (error) {
        console.error('Contexts: could not switch context', error);
        new Notice(`Could not switch to "${target.name}". Your tabs were left as they were.`);
        return false;
    } finally {
        plugin.isSwitching = false;
    }
}

/** Save the open tabs to the outgoing context. Returns whether switching may go on. */
async function autoSave(plugin: ContextsPlugin, active: SavedContext): Promise<boolean> {
    try {
        const saved = await plugin.store.autoSave(active.name, captureOpenFiles(plugin.app));
        if (!saved) {
            new Notice(`Nothing to auto-save — "${active.name}" left unchanged.`);
        }
        return true;
    } catch (error) {
        console.error('Contexts: auto-save failed', error);
        new Notice(`Could not auto-save "${active.name}". Switch cancelled.`);
        return false;
    }
}
