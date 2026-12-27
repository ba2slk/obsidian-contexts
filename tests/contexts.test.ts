import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveContextModal } from '../src/modals/save-context-modal';
import { ManageContextsModal } from '../src/modals/manage-contexts-modal';
import { SwitchContextModal } from '../src/modals/switch-context-modal';
import { lastModal, loadPlugin, makeWorkspace, notices, press, pressEnter, runCommand, resetStubs, settle, typeName } from './helpers';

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
        workspace.throwOnOpen('b.md');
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
        workspace.throwOnOpen('b.md');
        const loaded = await loadPlugin(workspace.app, { savedContexts: [{ name: 'Broken', items: ['a.md', 'b.md'] }] });

        open(loaded);
        await press('Switch', 'Broken');

        expect(workspace.openPaths()).toEqual([null]);
    });

    it('opens every file when the active tab is an empty one among others', async () => {
        const workspace = makeWorkspace(['x.md', 'a.md', 'b.md'], ['x.md']);
        workspace.addEmptyTab();
        const loaded = await loadPlugin(workspace.app, { savedContexts: [{ name: 'Work', items: ['a.md', 'b.md'] }] });

        open(loaded);
        await press('Switch', 'Work');

        expect(workspace.openPaths()).toEqual(['a.md', 'b.md']);
    });

    it('keeps the current tabs when every saved file is missing', async () => {
        const workspace = makeWorkspace(['x.md'], ['x.md']);
        const loaded = await loadPlugin(workspace.app, { savedContexts: [{ name: 'Work', items: ['gone.md'] }] });

        open(loaded);
        await press('Switch', 'Work');

        expect(workspace.openPaths()).toEqual(['x.md']);
        expect(notices()).toContain('None of the files in "Work" could be opened.');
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
    it('loads despite a damaged data.json', async () => {
        const { plugin } = await loadPlugin(makeWorkspace([], []).app, { savedContexts: null });

        expect(plugin.settings.savedContexts).toEqual([]);
    });

    it('registers commands with stable ids that open their modal', async () => {
        const { plugin } = await loadPlugin(makeWorkspace([], []).app);
        const opened = plugin.commands.map((command: { id: string, callback: () => void }) => {
            resetStubs();
            command.callback();
            return [command.id, lastModal()?.constructor];
        });

        expect(opened).toEqual([
            ['save-context', SaveContextModal],
            // Without an active context there is nothing to update, so it asks for a name.
            ['update-current-context', SaveContextModal],
            ['leave-current-context', undefined],
            ['restore-previous-tabs', undefined],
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

describe('quick save, auto-save and per-context commands', () => {
    const contexts = () => [{ name: 'A', items: ['a.md'] }, { name: 'B', items: ['b.md'] }];
    const files = ['a.md', 'b.md', 'extra.md'];
    const itemsOf = ({ disk }: Loaded, name: string) =>
        disk.data.savedContexts.find((c: { name: string }) => c.name === name).items;

    it('updates the current context with the open tabs', async () => {
        const workspace = makeWorkspace(files, []);
        const loaded = await loadPlugin(workspace.app, { savedContexts: contexts() });

        await runCommand(loaded.plugin, 'switch-to:A');
        workspace.openTab('extra.md');
        await runCommand(loaded.plugin, 'update-current-context');

        expect(itemsOf(loaded, 'A')).toEqual(['a.md', 'extra.md']);
        expect(itemsOf(loaded, 'B')).toEqual(['b.md']);
    });

    it('saves the outgoing context only when auto-save is on', async () => {
        for (const autoSaveOnSwitch of [true, false]) {
            const workspace = makeWorkspace(files, []);
            const loaded = await loadPlugin(workspace.app, { savedContexts: contexts(), autoSaveOnSwitch });

            await runCommand(loaded.plugin, 'switch-to:A');
            workspace.openTab('extra.md');
            await runCommand(loaded.plugin, 'switch-to:B');

            expect(workspace.openPaths()).toEqual(['b.md']);
            expect(loaded.plugin.store.get('A').items).toEqual(autoSaveOnSwitch ? ['a.md', 'extra.md'] : ['a.md']);
        }
    });

    it('cancels the switch when auto-save fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const workspace = makeWorkspace(files, []);
        const loaded = await loadPlugin(workspace.app, { savedContexts: contexts(), autoSaveOnSwitch: true });

        await runCommand(loaded.plugin, 'switch-to:A');
        workspace.openTab('extra.md');
        loaded.plugin.saveData = async () => { throw new Error('disk full'); };
        await runCommand(loaded.plugin, 'switch-to:B');

        expect(workspace.openPaths()).toEqual(['a.md', 'extra.md']);
        expect(notices()).toContain('Could not auto-save "A". Your tabs were left as they were.');
    });

    it('does not drop files that had not synced yet, even if they arrive later', async () => {
        const workspace = makeWorkspace(['a.md', 'b.md'], []);
        const loaded = await loadPlugin(workspace.app, {
            savedContexts: [{ name: 'A', items: ['late.md', 'a.md'] }, { name: 'B', items: ['b.md'] }],
            autoSaveOnSwitch: true
        });

        await runCommand(loaded.plugin, 'switch-to:A');
        await runCommand(loaded.plugin, 'update-current-context');
        expect(itemsOf(loaded, 'A')).toEqual(['late.md', 'a.md']);

        workspace.addFile('late.md');
        await runCommand(loaded.plugin, 'switch-to:B');
        expect(itemsOf(loaded, 'A')).toEqual(['late.md', 'a.md']);

        await runCommand(loaded.plugin, 'switch-to:A');
        expect(workspace.openPaths()).toEqual(['late.md', 'a.md']);
    });

    it('reloads the current context, whether or not auto-save is on', async () => {
        for (const autoSaveOnSwitch of [true, false]) {
            const workspace = makeWorkspace(files, []);
            const loaded = await loadPlugin(workspace.app, { savedContexts: contexts(), autoSaveOnSwitch });

            await runCommand(loaded.plugin, 'switch-to:A');
            workspace.openTab('extra.md');
            await runCommand(loaded.plugin, 'switch-to:A');

            expect(workspace.openPaths()).toEqual(['a.md']);
            expect(loaded.plugin.store.get('A').items).toEqual(['a.md']);
        }
    });

    it('does not update a context while a switch is running', async () => {
        const workspace = makeWorkspace(files, []);
        const loaded = await loadPlugin(workspace.app, { savedContexts: contexts() });
        await runCommand(loaded.plugin, 'switch-to:A');

        await Promise.all([
            runCommand(loaded.plugin, 'switch-to:B'),
            runCommand(loaded.plugin, 'update-current-context')
        ]);

        expect(loaded.plugin.store.get('A').items).toEqual(['a.md']);
    });

    it('follows contexts added and removed on another device', async () => {
        const loaded = await loadPlugin(makeWorkspace(files, []).app, { savedContexts: contexts() });

        loaded.disk.data = { savedContexts: [{ name: 'Phone', items: ['a.md'] }] };
        await loaded.plugin.onExternalSettingsChange();

        const ids = loaded.plugin.commands.map((command: { id: string }) => command.id);
        expect(ids.filter((id: string) => id.startsWith('switch-to:'))).toEqual(['switch-to:Phone']);
    });

    it('stores the auto-save setting', async () => {
        const { plugin, disk } = await loadPlugin(makeWorkspace([], []).app);

        plugin.settingTab.display();
        await plugin.settingTab.containerEl.children
            .find((row: { name: string }) => row.name === 'Auto-save on switch').onToggle(true);

        expect(disk.data.autoSaveOnSwitch).toBe(true);
    });
});

describe('checking the active context before saving', () => {
    const files = ['a.md', 'b.md', 'c.md', 'x.md', 'dir/d.md'];
    const setup = async (autoSaveOnSwitch = true, items = ['a.md', 'b.md']) => {
        const workspace = makeWorkspace(files, []);
        const loaded = await loadPlugin(workspace.app, {
            savedContexts: [{ name: 'A', items }, { name: 'B', items: ['c.md'] }], autoSaveOnSwitch
        });
        await runCommand(loaded.plugin, 'switch-to:A');
        const saved = (name: string) => loaded.plugin.store.get(name)?.items;
        const editElsewhere = async (next: string[]) => {
            loaded.disk.data = {
                ...loaded.plugin.settings,
                savedContexts: [{ name: 'A', items: next }, { name: 'B', items: ['c.md'] }]
            };
            await loaded.plugin.onExternalSettingsChange();
        };
        return { ...loaded, workspace, saved, editElsewhere, run: (id: string) => runCommand(loaded.plugin, id) };
    };

    it('does not auto-save tabs that share nothing with the context', async () => {
        const h = await setup();
        h.workspace.closeTabs();
        h.workspace.openTab('x.md');

        await h.run('switch-to:B');

        expect(h.saved('A')).toEqual(['a.md', 'b.md']);
        expect(h.workspace.openPaths()).toEqual(['c.md']);
        expect(notices().some(text => text.startsWith('Did not auto-save "A"'))).toBe(true);
    });

    it('does not auto-save over a newer edit from another device', async () => {
        const h = await setup();
        h.workspace.openTab('x.md');
        await h.editElsewhere(['a.md', 'c.md']);

        await h.run('switch-to:B');

        expect(h.saved('A')).toEqual(['a.md', 'c.md']);
    });

    it('leaves a newer edit alone, silently, when the tabs did not change', async () => {
        const h = await setup();
        await h.editElsewhere(['a.md', 'c.md']);

        await h.run('switch-to:B');

        expect(h.saved('A')).toEqual(['a.md', 'c.md']);
        expect(notices().some(text => text.includes('auto-save'))).toBe(false);
    });

    it('does not write anything when leaving an unchanged context', async () => {
        const h = await setup();
        const saveData = vi.spyOn(h.plugin, 'saveData');

        await h.run('switch-to:B');

        expect(saveData).not.toHaveBeenCalled();
    });

    it('asks before updating over an edit made elsewhere, even with unchanged tabs', async () => {
        const h = await setup();
        await h.editElsewhere(['a.md', 'c.md']);

        await h.run('update-current-context');
        expect(h.saved('A')).toEqual(['a.md', 'c.md']);

        await press('Save anyway');
        expect(h.saved('A')).toEqual(['a.md', 'b.md']);

        // The conflict is resolved, so the next update does not ask.
        h.workspace.openTab('x.md');
        await h.run('update-current-context');
        expect(h.saved('A')).toEqual(['a.md', 'b.md', 'x.md']);
    });

    it('asks before updating with unrelated tabs', async () => {
        const h = await setup();
        h.workspace.closeTabs();
        h.workspace.openTab('x.md');

        await h.run('update-current-context');

        expect(h.saved('A')).toEqual(['a.md', 'b.md']);
        expect(lastModal()).toBeDefined();
    });

    it('keeps the old list in memory when writing it fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const h = await setup();
        h.workspace.openTab('x.md');
        h.plugin.saveData = async () => { throw new Error('disk full'); };

        await h.run('update-current-context');

        expect(h.saved('A')).toEqual(['a.md', 'b.md']);
        expect(h.plugin.store.getStatus(['a.md', 'b.md', 'x.md'])).toBe('changed');
    });

    it('restores the previous tabs together with their context', async () => {
        const h = await setup();
        h.workspace.closeTabs();
        h.workspace.openTab('x.md');
        await h.run('switch-to:B');

        await h.run('restore-previous-tabs');
        expect(h.workspace.openPaths()).toEqual(['x.md']);
        expect(h.plugin.store.getActive().name).toBe('A');

        // Running it again goes back to where the user came from.
        await h.run('restore-previous-tabs');
        expect(h.workspace.openPaths()).toEqual(['c.md']);
        expect(h.plugin.store.getActive().name).toBe('B');
        expect(h.saved('B')).toEqual(['c.md']);
    });

    it('does not drop a file that went missing before the tabs were restored', async () => {
        const h = await setup();
        await h.run('switch-to:B');
        h.workspace.removeFile('b.md');
        await h.run('restore-previous-tabs');
        expect(h.workspace.openPaths()).toEqual(['a.md']);

        h.workspace.openTab('x.md');
        await h.run('switch-to:B');

        expect(h.saved('A')).toEqual(['a.md', 'b.md', 'x.md']);
    });

    it('restores tabs that were never saved', async () => {
        const workspace = makeWorkspace(files, ['x.md', 'c.md']);
        const { plugin } = await loadPlugin(workspace.app, { savedContexts: [{ name: 'A', items: ['a.md'] }] });
        await runCommand(plugin, 'restore-previous-tabs');
        expect(notices()).toEqual(['No previous tabs to restore.']);

        await runCommand(plugin, 'switch-to:A');
        await runCommand(plugin, 'restore-previous-tabs');

        expect(workspace.openPaths()).toEqual(['x.md', 'c.md']);
        expect(plugin.store.getActive()).toBeUndefined();
    });

    it('leaves a context without touching the tabs or the saved list', async () => {
        const h = await setup();
        await h.run('leave-current-context');
        h.workspace.openTab('x.md');
        await h.run('switch-to:B');

        expect(h.saved('A')).toEqual(['a.md', 'b.md']);
        expect(notices()).toContain('Left "A". Roaming freely, tabs still open.');
    });

    it('shows whether the user is in a context, and which one', async () => {
        const h = await setup();
        const badge = h.plugin.badgeEl;
        const shown = () => [badge.textContent, badge.classes.has('contexts-is-active')];
        expect(shown()).toEqual(['A', true]);

        await h.run('switch-to:B');
        expect(shown()).toEqual(['B', true]);

        await h.run('leave-current-context');
        expect(shown()).toEqual(['Roaming', false]);

        await h.run('restore-previous-tabs');
        expect(shown()).toEqual(['A', true]);

        await h.plugin.deleteContext({ name: 'A', items: [] });
        expect(shown()).toEqual(['Roaming', false]);
        expect(badge.visible).toBe(true);
    });

    it('shows no context badge to someone without saved contexts', async () => {
        const { plugin } = await loadPlugin(makeWorkspace([], []).app);

        expect(plugin.badgeEl.visible).toBe(false);
    });

    it('replaces the badge only when the context changes', async () => {
        const h = await setup();
        const badge = h.plugin.badgeEl.children[0];

        await h.run('update-current-context');
        expect(h.plugin.badgeEl.children[0]).toBe(badge);
    });

    it('opens the switch dialog from the context badge', async () => {
        const h = await setup();
        h.plugin.badgeEl.trigger('click');

        expect(lastModal()).toBeInstanceOf(SwitchContextModal);
    });

    it('can leave or reload the current context from the switch dialog', async () => {
        const h = await setup();
        h.workspace.openTab('x.md');
        h.plugin.badgeEl.trigger('click');
        await press('Reload', 'A');
        expect(h.workspace.openPaths()).toEqual(['a.md', 'b.md']);

        h.plugin.badgeEl.trigger('click');
        await press('Leave', 'A');

        expect(lastModal()).toBeUndefined();
        expect(h.plugin.badgeEl.textContent).toBe('Roaming');
        expect(h.workspace.openPaths()).toEqual(['a.md', 'b.md']);
    });

    it('offers to leave only the current context', async () => {
        const h = await setup();
        h.plugin.badgeEl.trigger('click');

        await expect(press('Leave', 'B')).rejects.toThrow();
    });

    it('follows renamed files and folders everywhere', async () => {
        const h = await setup(true, ['a.md', 'dir/d.md']);
        h.workspace.rename('a.md', 'renamed.md');
        h.workspace.rename('dir', 'moved');
        await settle();

        // Checked before switching: auto-save would write the new paths anyway.
        expect(h.saved('A')).toEqual(['renamed.md', 'moved/d.md']);
        expect(h.plugin.store.getStatus(h.workspace.openPaths())).toBe('clean');
        await h.run('switch-to:B');
        expect(notices().some(text => text.includes('auto-save'))).toBe(false);

        h.workspace.rename('renamed.md', 'again.md');
        await h.run('restore-previous-tabs');
        expect(h.workspace.openPaths()).toEqual(['again.md', 'moved/d.md']);
        expect(h.plugin.store.getStatus(h.workspace.openPaths())).toBe('clean');
    });

    it('ignores local storage written by an older version', async () => {
        const workspace = makeWorkspace(files, []);
        workspace.app.saveLocalStorage('contexts:active', { name: 'A', unopened: [] });
        workspace.app.saveLocalStorage('contexts:previous', 'nonsense');

        const { plugin } = await loadPlugin(workspace.app, { savedContexts: [{ name: 'A', items: ['a.md'] }] });

        expect(plugin.store.getActive()).toBeUndefined();
        expect(plugin.getSnapshot()).toBeNull();
    });
});

describe('data.json', () => {
    const list = [{ name: 'A', items: ['a.md'] }, { name: 'B', items: ['b.md'] }];
    const files = ['a.md', 'b.md', 'x.md'];

    beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); });

    it('is never overwritten while it cannot be read', async () => {
        const loaded = await loadPlugin(makeWorkspace(files, ['x.md']).app, { savedContexts: list });

        // loadData() returns undefined for invalid JSON, such as a half-synced file.
        loaded.disk.data = undefined;
        await loaded.plugin.onExternalSettingsChange();
        expect(loaded.plugin.store.list()).toEqual(list);

        await save(loaded, 'New');
        loaded.plugin.settingTab.display();
        await loaded.plugin.settingTab.containerEl.children
            .find((row: { name: string }) => row.name === 'Show ribbon icon').onToggle(false);
        expect(loaded.disk.data).toBeUndefined();
        expect(notices().some(text => text.startsWith('Could not save "New". The file'))).toBe(true);

        loaded.disk.data = { savedContexts: list };
        await press('Save');
        expect(names(loaded)).toEqual(['A', 'B', 'New']);
    });

    it('is left alone if it cannot be read at startup', async () => {
        const loaded = await loadPlugin(makeWorkspace(files, ['x.md']).app, undefined);
        loaded.disk.data = undefined;
        await loaded.plugin.onExternalSettingsChange();

        await save(loaded, 'New');

        expect(loaded.disk.data).toBeUndefined();
    });

    it('keeps edits from other devices that were not loaded yet', async () => {
        const loaded = await loadPlugin(makeWorkspace(files, ['x.md']).app, { savedContexts: list });

        loaded.disk.data = { savedContexts: [...list, { name: 'Phone', items: ['a.md'] }] };
        await save(loaded, 'New');

        expect(names(loaded)).toEqual(['A', 'B', 'Phone', 'New']);
    });

    it('does not auto-save over an edit that was not loaded yet', async () => {
        const workspace = makeWorkspace(files, []);
        const loaded = await loadPlugin(workspace.app, { savedContexts: list, autoSaveOnSwitch: true });
        await runCommand(loaded.plugin, 'switch-to:A');
        workspace.openTab('x.md');

        loaded.disk.data = {
            savedContexts: [{ name: 'A', items: ['b.md'] }, list[1]], autoSaveOnSwitch: true
        };
        await runCommand(loaded.plugin, 'switch-to:B');

        expect(loaded.disk.data.savedContexts[0].items).toEqual(['b.md']);
        expect(notices().some(text => text.includes('its saved list has changed'))).toBe(true);
    });

    it('reports a write that failed silently', async () => {
        const workspace = makeWorkspace(files, []);
        const loaded = await loadPlugin(workspace.app, { savedContexts: list, autoSaveOnSwitch: true });
        await runCommand(loaded.plugin, 'switch-to:A');
        workspace.openTab('x.md');
        // The real saveData() resolves even if nothing was written.
        loaded.plugin.saveData = async () => undefined;

        await runCommand(loaded.plugin, 'update-current-context');
        expect(notices()).toContain('Could not update "A".');
        expect(notices()).not.toContain('Context "A" updated.');

        await runCommand(loaded.plugin, 'switch-to:B');
        expect(workspace.openPaths()).toEqual(['a.md', 'x.md']);
    });

    it('tolerates malformed entries', async () => {
        const loaded = await loadPlugin(makeWorkspace(files, []).app, {
            savedContexts: [{ name: 'Broken' }, null, { items: ['a.md'] }, ...list]
        });
        new ManageContextsModal(loaded.plugin.app, loaded.plugin).open();
        await press('Delete', 'Broken');

        expect(names(loaded)).toEqual(['A', 'B']);
    });
});

describe('operations that overlap or wait', () => {
    const files = ['a.md', 'b.md', 'c.md', 'x.md', 'y.md'];
    const start = async (autoSaveOnSwitch = false) => {
        const workspace = makeWorkspace(files, []);
        const loaded = await loadPlugin(workspace.app, {
            savedContexts: [{ name: 'A', items: ['a.md', 'b.md'] }, { name: 'B', items: ['c.md'] }], autoSaveOnSwitch
        });
        await runCommand(loaded.plugin, 'switch-to:A');
        const edit = async (next: { name: string, items: string[] }[]) => {
            loaded.disk.data = { savedContexts: next, autoSaveOnSwitch };
            await loaded.plugin.onExternalSettingsChange();
        };
        return { ...loaded, workspace, edit, run: (id: string) => runCommand(loaded.plugin, id) };
    };

    it('does not switch or leave until a slow save has finished', async () => {
        const h = await start();
        h.workspace.openTab('x.md');
        let finish: () => void = () => undefined;
        const write = h.plugin.saveData;
        h.plugin.saveData = async (data: unknown) => {
            await new Promise<void>(resolve => { finish = resolve; });
            await write(data);
        };

        await h.run('update-current-context');
        await h.run('switch-to:B');
        await h.run('leave-current-context');
        expect(h.workspace.openPaths()).toEqual(['a.md', 'b.md', 'x.md']);

        finish();
        await settle();
        expect(h.plugin.store.getActive()).toEqual({ name: 'A', items: ['a.md', 'b.md', 'x.md'] });
        await h.run('switch-to:B');
        expect(h.workspace.openPaths()).toEqual(['c.md']);
    });

    it('asks again if the context changed while the question was open', async () => {
        const h = await start();
        h.workspace.closeTabs();
        h.workspace.openTab('x.md');
        await h.run('update-current-context');
        const newer = [{ name: 'A', items: ['y.md'] }];
        await h.edit(newer);

        await press('Save anyway');
        expect(h.disk.data.savedContexts).toEqual(newer);

        await press('Save anyway');
        expect(h.disk.data.savedContexts).toEqual([{ name: 'A', items: ['x.md'] }]);
    });

    it('says so if the context was deleted while the question was open', async () => {
        const h = await start();
        h.workspace.closeTabs();
        h.workspace.openTab('x.md');
        await h.run('update-current-context');
        await h.edit([]);

        await press('Save anyway');

        expect(h.disk.data.savedContexts).toEqual([]);
        expect(notices()).not.toContain('Context "A" updated.');
        expect(notices().some(text => text.includes('Nothing was saved'))).toBe(true);
    });

    it('asks if someone else created the name while the save dialog was open', async () => {
        const h = await start();
        new SaveContextModal(h.plugin.app, h.plugin).open();
        typeName('Taken');
        h.disk.data = { savedContexts: [{ name: 'Taken', items: ['y.md'] }] };

        await press('Save');
        expect(h.disk.data.savedContexts).toEqual([{ name: 'Taken', items: ['y.md'] }]);
        await press('Save anyway');
        expect(h.disk.data.savedContexts).toEqual([{ name: 'Taken', items: ['a.md', 'b.md'] }]);
    });

    it('creates one context when the button is pressed twice', async () => {
        const h = await start();
        new ManageContextsModal(h.plugin.app, h.plugin).open();
        await press('Add file');
        await press('📄 x.md');
        typeName('  Twice ');
        await Promise.all([press('Create context'), press('Create context')]);

        expect(names(h)).toEqual(['A', 'B', 'Twice']);
    });

    it('follows a file renamed during a switch', async () => {
        const h = await start();
        const { workspace } = h.workspace.app;
        const getLeaf = workspace.getLeaf;
        workspace.getLeaf = () => {
            workspace.getLeaf = getLeaf;
            h.workspace.rename('c.md', 'c2.md');
            h.workspace.rename('a.md', 'a2.md');
            return getLeaf();
        };
        await h.run('switch-to:B');
        await settle();

        expect(h.plugin.store.getStatus(h.workspace.openPaths())).toBe('clean');
        await h.run('restore-previous-tabs');
        expect(h.workspace.openPaths()).toEqual(['a2.md', 'b.md']);
        expect(h.plugin.store.list()).toEqual([{ name: 'A', items: ['a2.md', 'b.md'] }, { name: 'B', items: ['c2.md'] }]);
    });
});

describe('tabs as the real app handles them', () => {
    const files = ['a.md', 'b.md', 'c.md', 'x.md'];
    const start = async (items: string[], prepare: (w: ReturnType<typeof makeWorkspace>) => void = () => undefined) => {
        const workspace = makeWorkspace(files, ['x.md']);
        prepare(workspace);
        const loaded = await loadPlugin(workspace.app, {
            savedContexts: [{ name: 'A', items }, { name: 'B', items: ['c.md'] }], autoSaveOnSwitch: true
        });
        await runCommand(loaded.plugin, 'switch-to:A');
        return { ...loaded, workspace, run: (id: string) => runCommand(loaded.plugin, id) };
    };

    it('keeps a file that this device cannot show', async () => {
        const h = await start(['a.md', 'b.md'], w => { w.failToOpen('a.md'); });
        expect(h.workspace.openPaths()).toEqual(['b.md']);
        expect(notices()).toContain('Switched to "A" — 1 file could not be opened.');

        h.workspace.openTab('x.md');
        await h.run('switch-to:B');

        expect(h.disk.data.savedContexts[0].items).toEqual(['a.md', 'b.md', 'x.md']);
    });

    it('keeps the current tabs if no file can be shown', async () => {
        const h = await start(['a.md'], w => { w.failToOpen('a.md'); });

        expect(h.workspace.openPaths()).toEqual(['x.md']);
        expect(h.plugin.store.getActive()).toBeUndefined();
    });

    it('does not lose a file to a reused empty tab that could not show the first one', async () => {
        const h = await start(['a.md', 'b.md', 'c.md'], w => { w.addEmptyTab(); w.failToOpen('a.md'); });

        expect(h.workspace.openPaths()).toEqual(['b.md', 'c.md']);
    });

    it('does not drop a file that sync deleted and brought back', async () => {
        const h = await start(['a.md', 'b.md']);
        h.workspace.removeFile('b.md');
        await settle();
        h.workspace.addFile('b.md');
        h.workspace.openTab('x.md');

        await h.run('switch-to:B');

        expect(h.disk.data.savedContexts[0].items).toEqual(['a.md', 'b.md', 'x.md']);
    });

    it('keeps the order if new tabs are not focused', async () => {
        const h = await start(['a.md', 'b.md', 'c.md'], w => { w.turnOffFocusNewTabs(); });

        expect(h.workspace.openPaths()).toEqual(['a.md', 'b.md', 'c.md']);
    });

    it('restores views without a file', async () => {
        const h = await start(['a.md']);
        h.workspace.openView('graph');

        await h.run('switch-to:B');
        await h.run('restore-previous-tabs');

        expect(h.workspace.viewTypes()).toEqual(['markdown', 'graph']);
    });

    it('keeps the previous tabs when an unchanged context is reloaded', async () => {
        const h = await start(['a.md']);
        await h.run('switch-to:A');
        await h.run('restore-previous-tabs');

        expect(h.workspace.openPaths()).toEqual(['x.md']);
    });

    it('can bring back a tab that a reload closed', async () => {
        const h = await start(['a.md']);
        h.workspace.openTab('b.md');
        await h.run('switch-to:A');
        expect(h.workspace.openPaths()).toEqual(['a.md']);

        await h.run('restore-previous-tabs');

        expect(h.workspace.openPaths()).toEqual(['a.md', 'b.md']);
    });

    it('auto-saves the context that a restore leaves', async () => {
        const h = await start(['a.md']);
        await h.run('switch-to:B');
        h.workspace.openTab('b.md');

        await h.run('restore-previous-tabs');

        expect(h.disk.data.savedContexts[1].items).toEqual(['c.md', 'b.md']);
    });
});

describe('problems found in the second review', () => {
    const files = ['a.md', 'b.md', 'c.md', 'x.md', 'y.md'];
    const start = async (contexts: Record<string, string[]>, autoSaveOnSwitch = true, tabs: string[] = []) => {
        const workspace = makeWorkspace(files, tabs);
        const loaded = await loadPlugin(workspace.app, {
            savedContexts: Object.entries(contexts).map(([name, items]) => ({ name, items })), autoSaveOnSwitch
        });
        const { plugin, disk } = loaded;
        const onDisk = (name: string) => disk.data.savedContexts.find((c: { name: string }) => c.name === name)?.items;
        return { ...loaded, workspace, onDisk, run: (id: string) => runCommand(plugin, id) };
    };
    const quiet = () => { vi.spyOn(console, 'error').mockImplementation(() => undefined); };

    it('follows a file renamed twice in a row', async () => {
        const h = await start({ A: ['a.md', 'b.md'], B: ['a.md'] });
        h.workspace.rename('a.md', 'temporary.md');
        h.workspace.rename('temporary.md', 'final.md');
        await settle();

        expect([h.onDisk('A'), h.onDisk('B')]).toEqual([['final.md', 'b.md'], ['final.md']]);
    });

    it('follows two files that swap names', async () => {
        const h = await start({ A: ['a.md'], B: ['b.md'] });
        h.workspace.rename('a.md', 'temporary.md');
        h.workspace.rename('b.md', 'a.md');
        h.workspace.rename('temporary.md', 'b.md');
        await settle();

        expect([h.onDisk('A'), h.onDisk('B')]).toEqual([['b.md'], ['a.md']]);
        expect(h.plugin.store.get('A').items).toEqual(['b.md']);
    });

    it('writes a rename once data.json is readable again', async () => {
        quiet();
        const h = await start({ A: ['a.md'] });
        const good = h.disk.data;
        h.disk.data = undefined;
        h.workspace.rename('a.md', 'renamed.md');
        await settle();
        expect(h.disk.data).toBeUndefined();

        h.disk.data = good;
        await h.plugin.onExternalSettingsChange();

        expect(h.onDisk('A')).toEqual(['renamed.md']);
    });

    it('never saves an empty list, even if the last file goes while asking', async () => {
        const h = await start({ A: ['a.md'] }, false, ['x.md']);
        await save(h, 'A');
        h.workspace.removeFile('x.md');
        await press('Save anyway');

        expect(h.onDisk('A')).toEqual(['a.md']);
        expect(notices()).toContain('No open files to save.');
    });

    it('gives up on a file that never finishes loading', async () => {
        const setTimeout = window.setTimeout;
        vi.spyOn(window, 'setTimeout').mockImplementation(((run: () => void) => setTimeout(run, 0)) as never);
        const h = await start({ A: ['a.md', 'b.md'], B: ['c.md'] });
        h.workspace.hangOnOpen('a.md');
        await h.run('switch-to:A');
        await settle();
        await settle();

        expect(h.workspace.openPaths()).toEqual(['b.md']);
        expect(h.plugin.operation).toBeNull();
        await h.run('switch-to:B');
        expect(h.onDisk('A')).toEqual(['a.md', 'b.md']);
    });

    it('says so when a command is ignored because of a slow switch', async () => {
        const h = await start({ A: ['a.md'], B: ['b.md'] });
        h.workspace.hangOnOpen('a.md');
        await h.run('switch-to:A');
        await h.run('switch-to:B');
        expect(notices()).toEqual([]);

        h.plugin.operationStartedAt -= 5000;
        await h.run('switch-to:B');
        expect(notices()).toEqual(['Contexts is still working. Try again in a moment.']);
    });

    it('does not switch if the device storage is full', async () => {
        quiet();
        for (const full of ['contexts:active', 'contexts:previous']) {
            const h = await start({ A: ['a.md'], B: ['b.md'] });
            await h.run('switch-to:A');
            const write = h.workspace.app.saveLocalStorage;
            // The real one ignores the error.
            h.workspace.app.saveLocalStorage = (key: string, value: unknown) => {
                if (key !== full || value === null) write(key, value);
            };
            await h.run('switch-to:B');

            expect(h.workspace.openPaths()).toEqual(['a.md']);
            expect(h.plugin.store.getActive().name).toBe('A');
            expect(h.plugin.getSnapshot()).toBeNull();
        }
    });

    it('remembers the files if a view is too large to store', async () => {
        const h = await start({ A: ['a.md'] }, true, ['x.md']);
        h.workspace.openView('huge');
        const write = h.workspace.app.saveLocalStorage;
        h.workspace.app.saveLocalStorage = (key: string, value: unknown) => {
            if (!JSON.stringify(value).includes('huge')) write(key, value);
        };
        await h.run('switch-to:A');
        await h.run('restore-previous-tabs');

        expect(h.workspace.openPaths()).toEqual(['x.md']);
    });

    it('can replace a damaged data.json, keeping a copy', async () => {
        const h = await start({ A: ['a.md'] });
        const copies: string[][] = [];
        h.workspace.app.vault.adapter = {
            copy: async (from: string, to: string) => { copies.push([from, to]); },
            exists: async () => true
        };
        h.disk.data = undefined;
        await h.plugin.onExternalSettingsChange();

        const tab = h.plugin.settingTab;
        tab.display();
        tab.containerEl.flatten().find((el: { text: string }) => el.text === 'Replace file').trigger('click');
        await settle();

        expect(h.onDisk('A')).toEqual(['a.md']);
        expect(copies[0][0]).toBe('plugins/contexts/data.json');
        expect(copies[0][1]).toMatch(/data\.damaged-\d+\.json$/);
        expect(tab.containerEl.flatten().some((el: { text: string }) => el.text === 'Replace file')).toBe(false);
    });

    it('does not replace a data.json that became readable, or that it could not copy', async () => {
        quiet();
        const h = await start({ A: ['a.md'] });
        h.workspace.app.vault.adapter = { copy: async () => undefined, exists: async () => false };
        await expect(h.plugin.startOver()).rejects.toThrow('readable again');

        h.disk.data = undefined;
        await expect(h.plugin.startOver()).rejects.toThrow('could not be copied');
        expect(h.disk.data).toBeUndefined();
    });

    it('keeps the only copy of unsaved tabs through later switches', async () => {
        const h = await start({ A: ['a.md'], B: ['b.md'], C: ['c.md'] });
        await h.run('switch-to:A');
        h.workspace.closeTabs();
        h.workspace.openTab('x.md');
        await h.run('switch-to:B');
        await h.run('switch-to:C');
        await h.run('restore-previous-tabs');

        expect(h.workspace.openPaths()).toEqual(['x.md']);
        expect(h.plugin.store.getActive().name).toBe('A');
    });

    it('drops a file that came back, was opened and then closed', async () => {
        const h = await start({ A: ['a.md', 'b.md'] });
        await h.run('switch-to:A');
        h.workspace.removeFile('b.md');
        await settle();
        h.workspace.addFile('b.md');
        h.workspace.openTab('b.md');
        h.workspace.closeTab('b.md');
        await h.run('update-current-context');

        expect(h.onDisk('A')).toEqual(['a.md']);
    });

    it('keeps a file that was moved to a pop-out window', async () => {
        const h = await start({ A: ['a.md', 'b.md'], B: ['c.md'] });
        await h.run('switch-to:A');
        h.workspace.moveToPopout('b.md');
        h.workspace.openTab('x.md');
        await h.run('switch-to:B');

        expect(h.onDisk('A')).toEqual(['a.md', 'b.md', 'x.md']);
    });

    it('takes over what another device wrote at the same moment', async () => {
        quiet();
        const h = await start({ A: ['a.md'] }, false, ['x.md']);
        const theirs = { savedContexts: [{ name: 'Theirs', items: ['y.md'] }] };
        h.plugin.saveData = async () => { h.disk.data = theirs; };
        await save(h, 'Mine');

        expect(notices()).toContain('Could not save "Mine".');
        expect(h.plugin.store.list()).toEqual(theirs.savedContexts);
    });

    it('writes everything back if data.json is gone', async () => {
        const h = await start({ A: ['a.md'], B: ['b.md'] }, false, ['x.md']);
        h.disk.data = null;
        await h.plugin.onExternalSettingsChange();
        await save(h, 'New');

        expect(names(h)).toEqual(['A', 'B', 'New']);
    });

    it('says at startup that data.json cannot be read', async () => {
        const workspace = makeWorkspace([], []);
        const { plugin } = await loadPlugin(workspace.app);
        plugin.settings = undefined;
        plugin.loadData = async () => undefined;
        await plugin.loadSettings();

        expect(notices().some(text => text.includes('cannot be read'))).toBe(true);
        expect(plugin.store.list()).toEqual([]);
    });

    it('notices at startup that a file is missing, before it comes back', async () => {
        const workspace = makeWorkspace(['a.md'], ['a.md']);
        workspace.app.saveLocalStorage('contexts:active', { name: 'A', loaded: ['a.md', 'b.md'], unopened: [] });
        const loaded = await loadPlugin(workspace.app, { savedContexts: [{ name: 'A', items: ['a.md', 'b.md'] }] });
        workspace.addFile('b.md');
        await runCommand(loaded.plugin, 'update-current-context');

        expect(loaded.disk.data.savedContexts[0].items).toEqual(['a.md', 'b.md']);
    });

    it('does not let an empty window replace the previous tabs', async () => {
        const h = await start({ A: ['a.md'] }, true, ['x.md']);
        await h.run('switch-to:A');
        h.workspace.closeTabs();
        await h.run('switch-to:A');
        await h.run('restore-previous-tabs');

        expect(h.workspace.openPaths()).toEqual(['x.md']);
    });

    it('does not auto-save when restoring within the same context', async () => {
        const h = await start({ A: ['a.md'] });
        await h.run('switch-to:A');
        h.workspace.openTab('b.md');
        await h.run('switch-to:A');
        h.workspace.openTab('c.md');
        await h.run('restore-previous-tabs');

        expect(h.workspace.openPaths()).toEqual(['a.md', 'b.md']);
        expect(h.onDisk('A')).toEqual(['a.md']);
    });

    it('keeps tabs whose saved list was replaced elsewhere', async () => {
        const h = await start({ A: ['a.md'], B: ['b.md'] }, true, ['x.md']);
        await h.run('switch-to:A');
        h.disk.data = { savedContexts: [{ name: 'A', items: ['y.md'] }, { name: 'B', items: ['b.md'] }] };
        await h.plugin.onExternalSettingsChange();
        await h.run('switch-to:B');
        await h.run('restore-previous-tabs');

        expect(h.workspace.openPaths()).toEqual(['a.md']);
    });

    it('does not hold on to previous tabs that no longer exist', async () => {
        const h = await start({ A: ['a.md'], B: ['b.md'] }, true, ['x.md']);
        await h.run('switch-to:A');
        h.workspace.removeFile('x.md');
        await h.run('switch-to:B');
        await h.run('restore-previous-tabs');

        expect(h.workspace.openPaths()).toEqual(['a.md']);
    });

    it('keeps a file that could not be restored, even after it comes back', async () => {
        const h = await start({ A: ['a.md', 'b.md'], B: ['c.md'] });
        await h.run('switch-to:A');
        await h.run('switch-to:B');
        h.workspace.removeFile('b.md');
        await h.run('restore-previous-tabs');
        h.workspace.addFile('b.md');
        h.workspace.openTab('x.md');
        await h.run('switch-to:B');

        expect(h.onDisk('A')).toEqual(['a.md', 'b.md', 'x.md']);
    });

    it('uses a new file name at once, before it is written', async () => {
        const h = await start({ A: ['a.md'] });
        h.workspace.rename('a.md', 'renamed.md');
        await h.run('switch-to:A');

        expect(h.workspace.openPaths()).toEqual(['renamed.md']);
    });
});
