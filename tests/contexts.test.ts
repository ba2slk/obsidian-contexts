import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveContextModal } from '../src/modals/save-context-modal';
import { ManageContextsModal } from '../src/modals/manage-contexts-modal';
import { SwitchContextModal } from '../src/modals/switch-context-modal';
import { lastModal, loadPlugin, makeWorkspace, notices, press, pressEnter, resetStubs, typeName } from './helpers';

type Loaded = Awaited<ReturnType<typeof loadPlugin>>;

async function save({ plugin }: Loaded, name: string) {
    new SaveContextModal(plugin.app, plugin).open();
    typeName(name);
    await press('Save');
}

const names = ({ disk }: Loaded) => disk.data.savedContexts.map((c: { name: string }) => c.name);

beforeEach(resetStubs);
afterEach(() => { vi.restoreAllMocks(); });

describe('saving a context', () => {
    it('stores the open tabs in order', async () => {
        const loaded = await loadPlugin(makeWorkspace(['a.md', 'b.pdf'], ['b.pdf', 'a.md']).app);

        await save(loaded, 'Work');

        expect(loaded.disk.data.savedContexts).toEqual([{ name: 'Work', items: ['b.pdf', 'a.md'] }]);
    });

    it('includes tabs that are still deferred after a restart', async () => {
        const workspace = makeWorkspace(['a.md', 'b.md'], ['a.md']);
        workspace.addDeferredTab('b.md');
        const loaded = await loadPlugin(workspace.app);

        await save(loaded, 'Work');

        expect(loaded.disk.data.savedContexts[0].items).toEqual(['a.md', 'b.md']);
    });

    it('skips a deferred tab whose file no longer exists', async () => {
        const workspace = makeWorkspace(['a.md'], ['a.md']);
        workspace.addDeferredTab('gone.md');
        const loaded = await loadPlugin(workspace.app);

        await save(loaded, 'Work');

        expect(loaded.disk.data.savedContexts[0].items).toEqual(['a.md']);
    });

    it('saves when Enter is pressed in the name field', async () => {
        const loaded = await loadPlugin(makeWorkspace(['a.md'], ['a.md']).app);

        new SaveContextModal(loaded.plugin.app, loaded.plugin).open();
        typeName('Work');
        await pressEnter();

        expect(names(loaded)).toEqual(['Work']);
    });

    it('saves nothing without a name or without open files', async () => {
        const unnamed = await loadPlugin(makeWorkspace(['a.md'], ['a.md']).app);
        await save(unnamed, '');
        const noFiles = await loadPlugin(makeWorkspace([], []).app);
        await save(noFiles, 'Work');

        expect(unnamed.disk.data).toBeNull();
        expect(noFiles.disk.data).toBeNull();
    });

    it('overwrites an existing context only after confirmation', async () => {
        const old = { name: 'Work', items: ['old.md'] };
        const loaded = await loadPlugin(makeWorkspace(['a.md'], ['a.md']).app, { savedContexts: [old] });

        await save(loaded, 'Work');
        expect(loaded.disk.data.savedContexts).toEqual([old]);

        await press('Save anyway');
        expect(loaded.disk.data.savedContexts).toEqual([{ name: 'Work', items: ['a.md'] }]);
    });
});

describe('switching contexts', () => {
    const open = ({ plugin }: Loaded) => { new SwitchContextModal(plugin.app, plugin).open(); };

    it('replaces the open tabs with the saved ones', async () => {
        const workspace = makeWorkspace(['x.md', 'a.md', 'b.md'], ['x.md']);
        const loaded = await loadPlugin(workspace.app, { savedContexts: [{ name: 'Work', items: ['a.md', 'b.md'] }] });

        open(loaded);
        await press('Switch', 'Work');

        expect(workspace.openPaths()).toEqual(['a.md', 'b.md']);
        expect(lastModal()).toBeUndefined();
    });

    it('reuses a lone empty tab', async () => {
        const workspace = makeWorkspace(['a.md'], []);
        workspace.addEmptyTab();
        const loaded = await loadPlugin(workspace.app, { savedContexts: [{ name: 'Work', items: ['a.md'] }] });

        open(loaded);
        await press('Switch', 'Work');

        expect(workspace.openPaths()).toEqual(['a.md']);
        expect(workspace.createdTabs()).toBe(0);
    });

    it('ignores repeated clicks while a switch is running', async () => {
        const workspace = makeWorkspace(['x.md', 'a.md', 'b.md', 'c.md'], ['x.md']);
        const loaded = await loadPlugin(workspace.app, {
            savedContexts: [{ name: 'Work', items: ['a.md', 'b.md'] }, { name: 'Other', items: ['c.md'] }]
        });

        open(loaded);
        await Promise.all([press('Switch', 'Work'), press('Switch', 'Work'), press('Switch', 'Other')]);
        expect(workspace.openPaths()).toEqual(['a.md', 'b.md']);

        // The guard must be released afterwards.
        open(loaded);
        await press('Switch', 'Other');
        expect(workspace.openPaths()).toEqual(['c.md']);
    });

    it('restores the previous tabs and tells the user when a file fails to open', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const workspace = makeWorkspace(['x.md', 'y.md', 'a.md', 'b.md'], ['x.md', 'y.md']);
        workspace.failToOpen('b.md');
        const loaded = await loadPlugin(workspace.app, {
            savedContexts: [{ name: 'Broken', items: ['a.md', 'b.md'] }, { name: 'Fine', items: ['a.md'] }]
        });

        open(loaded);
        await press('Switch', 'Broken');
        expect(workspace.openPaths()).toEqual(['x.md', 'y.md']);
        expect(workspace.activePath()).toBe('y.md');
        expect(notices()).toEqual(['Could not switch to "Broken". Your tabs were left as they were.']);

        await press('Switch', 'Fine');
        expect(workspace.openPaths()).toEqual(['a.md']);
    });

    it('returns a reused empty tab to empty when a file fails to open', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const workspace = makeWorkspace(['a.md', 'b.md'], []);
        workspace.addEmptyTab();
        workspace.failToOpen('b.md');
        const loaded = await loadPlugin(workspace.app, { savedContexts: [{ name: 'Broken', items: ['a.md', 'b.md'] }] });

        open(loaded);
        await press('Switch', 'Broken');

        expect(workspace.openPaths()).toEqual([null]);
    });

    it('keeps the current tabs when every saved file is missing', async () => {
        const workspace = makeWorkspace(['x.md'], ['x.md']);
        const loaded = await loadPlugin(workspace.app, { savedContexts: [{ name: 'Work', items: ['gone.md'] }] });

        open(loaded);
        await press('Switch', 'Work');

        expect(workspace.openPaths()).toEqual(['x.md']);
        expect(notices()).toContain('No valid files found in context "Work"');
    });

    it('deletes only the chosen context', async () => {
        const loaded = await loadPlugin(makeWorkspace([], []).app, {
            savedContexts: [{ name: 'A', items: ['a.md'] }, { name: 'B', items: ['b.md'] }]
        });

        open(loaded);
        await press('✕', 'A');

        expect(names(loaded)).toEqual(['B']);
    });
});

describe('external data.json changes', () => {
    it('keeps contexts synced from another device when saving afterwards', async () => {
        const phone = { name: 'Phone', items: ['a.md'] };
        const loaded = await loadPlugin(makeWorkspace(['a.md'], ['a.md']).app, { savedContexts: [] });

        loaded.disk.data = { savedContexts: [phone] };
        await loaded.plugin.onExternalSettingsChange();
        await save(loaded, 'Desktop');

        expect(names(loaded)).toEqual(['Phone', 'Desktop']);
    });

    it('applies a changed ribbon icon setting', async () => {
        const loaded = await loadPlugin(makeWorkspace([], []).app, { showRibbonIcon: true });
        expect(loaded.plugin.ribbonIconEl).not.toBeNull();

        loaded.disk.data = { showRibbonIcon: false };
        await loaded.plugin.onExternalSettingsChange();

        expect(loaded.plugin.ribbonIconEl).toBeNull();
    });
});

describe('managing contexts', () => {
    const files = ['a.md', 'notes/b.md'];
    const open = ({ plugin }: Loaded) => { new ManageContextsModal(plugin.app, plugin).open(); };

    it('creates a context from files picked across folders', async () => {
        const loaded = await loadPlugin(makeWorkspace(files, []).app);

        open(loaded);
        await press('Add file');
        await press('📁 notes');
        await press('📄 b.md');
        await press('Add file');
        await press('📁 notes');
        await press('📁 ..');
        await press('📄 a.md');
        typeName('Work');
        await press('Create context');

        expect(loaded.disk.data.savedContexts).toEqual([{ name: 'Work', items: ['notes/b.md', 'a.md'] }]);
    });

    it('drops files that are picked twice or removed from the list', async () => {
        const loaded = await loadPlugin(makeWorkspace(files, []).app);

        open(loaded);
        for (const step of ['Add file', '📄 a.md', 'Add file', '📄 a.md']) await press(step);
        expect(notices()).toContain('File already in list.');
        await press('✕');
        typeName('Work');
        await press('Create context');

        expect(notices()).toContain('Please add at least one file.');
        expect(loaded.disk.data).toBeNull();
    });

    it('overwrites an existing context only after confirmation', async () => {
        const old = { name: 'Work', items: ['old.md'] };
        const loaded = await loadPlugin(makeWorkspace(files, []).app, { savedContexts: [old] });

        open(loaded);
        await press('Add file');
        await press('📄 a.md');
        typeName('Work');
        await press('Create context');
        expect(loaded.disk.data.savedContexts).toEqual([old]);

        await press('Save anyway');
        expect(loaded.disk.data.savedContexts).toEqual([{ name: 'Work', items: ['a.md'] }]);
    });

    it('deletes only the chosen context', async () => {
        const loaded = await loadPlugin(makeWorkspace([], []).app, {
            savedContexts: [{ name: 'A', items: ['a.md'] }, { name: 'B', items: ['b.md'] }]
        });

        open(loaded);
        await press('Delete', 'B');

        expect(names(loaded)).toEqual(['A']);
    });
});

describe('plugin setup', () => {
    // Users' hotkeys are bound to these ids, so renaming one breaks them.
    it('registers commands with stable ids that open their modal', async () => {
        const { plugin } = await loadPlugin(makeWorkspace([], []).app);
        const opened = plugin.commands.map((command: { id: string, callback: () => void }) => {
            command.callback();
            return [command.id, lastModal().constructor];
        });

        expect(opened).toEqual([
            ['save-context', SaveContextModal],
            ['switch-context', SwitchContextModal],
            ['manage-context', ManageContextsModal]
        ]);
    });

    it('saves and applies the ribbon icon toggle', async () => {
        const { plugin, disk } = await loadPlugin(makeWorkspace([], []).app);

        plugin.settingTab.display();
        await plugin.settingTab.containerEl.children
            .find((row: { name: string }) => row.name === 'Show ribbon icon').onToggle(false);

        expect(disk.data.showRibbonIcon).toBe(false);
        expect(plugin.ribbonIconEl).toBeNull();
    });
});
