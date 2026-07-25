import type ContextsPlugin from './main';
import { switchToContext, updateCurrentContext } from './actions';
import { SaveContextModal } from './modals/save-context-modal';
import { SwitchContextModal } from './modals/switch-context-modal';
import { ManageContextsModal } from './modals/manage-contexts-modal';

const SWITCH_TO_PREFIX = 'switch-to:';

export function registerStaticCommands(plugin: ContextsPlugin): void {
    plugin.addCommand({
        id: 'save-context',
        name: 'Save current context',
        callback: () => { new SaveContextModal(plugin.app, plugin).open(); }
    });

    plugin.addCommand({
        id: 'update-current-context',
        name: 'Update current context',
        callback: () => { void updateCurrentContext(plugin); }
    });

    plugin.addCommand({
        id: 'switch-context',
        name: 'Switch context',
        callback: () => { new SwitchContextModal(plugin.app, plugin).open(); }
    });

    plugin.addCommand({
        id: 'manage-context',
        name: 'Manage context',
        callback: () => { new ManageContextsModal(plugin.app, plugin).open(); }
    });
}

/**
 * Re-register one switch command per saved context.
 *
 * Plugin.removeCommand() prefixes the plugin id itself, so it takes the bare id
 * we passed to addCommand() — not the prefixed id addCommand() returns. Passing
 * the returned id yields "contexts:contexts:switch-to:…" and removes nothing.
 */
export function refreshContextCommands(plugin: ContextsPlugin): void {
    for (const id of plugin.contextCommandIds) {
        plugin.removeCommand(id);
    }

    plugin.contextCommandIds = [];

    for (const context of plugin.store.list()) {
        const id = `${SWITCH_TO_PREFIX}${context.name}`;

        plugin.addCommand({
            id,
            name: `Switch to "${context.name}"`,
            callback: () => {
                // Resolve by name at call time: the context may have been
                // deleted or rewritten since this command was registered.
                const target = plugin.store.get(context.name);
                if (!target) {
                    return;
                }
                void switchToContext(plugin, target);
            }
        });

        plugin.contextCommandIds.push(id);
    }
}
