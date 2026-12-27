import { describe, it, expect } from 'vitest';
import { refreshContextCommands } from '../src/commands';
import { SavedContext } from '../src/types';

// Derived from the function under test rather than imported from '../src/main',
// so this file never pulls in the (types-only) 'obsidian' package.
type FakePlugin = Parameters<typeof refreshContextCommands>[0];

interface FakeCommand {
    id: string;
    name: string;
    callback: () => void;
}

function makePlugin(initial: SavedContext[] = []) {
    let contexts = [...initial];
    const added: string[] = [];
    const removed: string[] = [];

    const fake = {
        contextCommandIds: [] as string[],
        store: {
            list: () => contexts
        },
        addCommand: (command: FakeCommand) => {
            added.push(command.id);
            return command;
        },
        removeCommand: (id: string) => {
            removed.push(id);
        }
    };

    return {
        plugin: fake as unknown as FakePlugin,
        setContexts: (next: SavedContext[]) => { contexts = next; },
        added,
        removed
    };
}

describe('refreshContextCommands', () => {
    it('registers a switch command for each saved context using the id switch-to:<name>', () => {
        const h = makePlugin([{ name: 'Foo', items: [] }]);

        refreshContextCommands(h.plugin);

        expect(h.added).toEqual(['switch-to:Foo']);
        expect(h.plugin.contextCommandIds).toEqual(['switch-to:Foo']);
    });

    it('removes commands using the bare id, never the plugin-prefixed id', () => {
        const h = makePlugin([{ name: 'Foo', items: [] }]);
        refreshContextCommands(h.plugin);

        // Change the name set so the second call does not take the no-op path.
        h.setContexts([{ name: 'Bar', items: [] }]);
        refreshContextCommands(h.plugin);

        // Plugin.removeCommand() prefixes the plugin id itself, so removeCommand
        // must be called with the bare id we passed to addCommand(), never with
        // a "contexts:switch-to:…" id — passing the prefixed id removes nothing.
        expect(h.removed).toEqual(['switch-to:Foo']);
        expect(h.removed).not.toContain('contexts:switch-to:Foo');
    });

    it('performs no add or remove on a second call with an unchanged context list', () => {
        const h = makePlugin([{ name: 'Foo', items: [] }]);

        refreshContextCommands(h.plugin);
        refreshContextCommands(h.plugin);

        expect(h.added).toEqual(['switch-to:Foo']);
        expect(h.removed).toEqual([]);
    });

    it('re-registers commands when the context list changes', () => {
        const h = makePlugin([{ name: 'Foo', items: [] }]);
        refreshContextCommands(h.plugin);

        h.setContexts([{ name: 'Foo', items: [] }, { name: 'Bar', items: [] }]);
        refreshContextCommands(h.plugin);

        expect(h.plugin.contextCommandIds).toEqual(['switch-to:Foo', 'switch-to:Bar']);
        expect(h.removed).toEqual(['switch-to:Foo']);
    });
});
