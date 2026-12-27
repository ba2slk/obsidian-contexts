import { Notice } from 'obsidian';
import type ContextsPlugin from './main';
import { SavedContext } from './types';
import { applyContext } from './workspace-io';

/** Switch to `target`, reporting the outcome. Returns whether the switch happened. */
export async function switchToContext(plugin: ContextsPlugin, target: SavedContext): Promise<boolean> {
    // Two overlapping switches would mix the tabs of both contexts.
    if (plugin.isSwitching) {
        return false;
    }
    plugin.isSwitching = true;

    try {
        const { opened, missing } = await applyContext(plugin.app, target);
        missing.forEach(path => new Notice(`File not found: ${path}`));

        if (opened === 0) {
            new Notice(`No valid files found in context "${target.name}"`);
            return false;
        }

        new Notice(`Switched to context "${target.name}"`);
        return true;
    } catch (error) {
        console.error('Contexts: could not switch context', error);
        new Notice(`Could not switch to "${target.name}". Your tabs were left as they were.`);
        return false;
    } finally {
        plugin.isSwitching = false;
    }
}
