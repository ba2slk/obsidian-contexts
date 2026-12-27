/*
 * Scenarios for the real app. run.mjs evaluates this file inside Obsidian, so it
 * can use `app` but cannot import anything. See docs/testing.md.
 *
 * It works in an `_e2e` folder, and puts the saved contexts, device state and
 * open tabs back when it finishes, whether or not the scenarios pass.
 */
window.contextsE2E = { done: false, results: [] };

(async () => {
    const report = window.contextsE2E;
    const fs = require('fs');
    const { vault, workspace, plugins } = app;
    const FOLDER = '_e2e';
    const DEVICE_KEYS = ['contexts:active', 'contexts:previous'];

    const plugin = () => plugins.plugins.contexts;
    const dataFile = `${vault.adapter.basePath}/${plugin().manifest.dir}/data.json`;
    const folderOnDisk = `${vault.adapter.basePath}/${FOLDER}`;

    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const inFolder = name => `${FOLDER}/${name}`;
    const withoutFolder = path => path.replace(`${FOLDER}/`, '');
    const file = name => vault.getAbstractFileByPath(inFolder(name));

    // --- Reading the app ---

    const leaves = () => {
        const all = [];
        // The braces matter: a truthy return value stops the iteration.
        workspace.iterateRootLeaves(leaf => { all.push(leaf); });
        return all;
    };
    const tabs = () => leaves().map(leaf => leaf.getViewState().state?.file).filter(Boolean).map(withoutFolder);
    const viewTypes = () => leaves().map(leaf => leaf.view.getViewType());
    const readData = () => JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    const saved = name => readData().savedContexts.find(context => context.name === name)?.items.map(withoutFolder);
    const modal = () => [...document.querySelectorAll('.modal')].pop();
    /** What the context badge says, or null outside any context. */
    const badge = () => {
        const el = plugin().badgeEl;
        return el?.classList.contains('contexts-is-active') ? el.textContent : null;
    };

    /** Notices shown since the last command. */
    let notices = [];
    const saw = pattern => notices.some(text => pattern.test(text));
    const observer = new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        [node, ...node.querySelectorAll('.notice')]
            .filter(el => el.classList.contains('notice'))
            .forEach(el => notices.push(el.textContent));
    })));

    // --- Acting on the app ---

    const command = async id => {
        notices = [];
        if (!app.commands.executeCommandById(`contexts:${id}`)) throw new Error(`no command ${id}`);
        await sleep(450);
    };
    const open = name => workspace.getLeaf('tab').openFile(file(name));
    const openOnly = async (...names) => {
        const before = leaves();
        const used = new Set();
        for (const name of names) {
            const leaf = workspace.getLeaf('tab');
            used.add(leaf);
            await leaf.openFile(file(name));
        }
        before.filter(leaf => !used.has(leaf)).forEach(leaf => leaf.detach());
        await sleep(150);
    };
    const openGraph = async () => {
        await workspace.getLeaf('tab').setViewState({ type: 'graph' });
        await sleep(350);
    };
    const click = async (text, row) => {
        const root = row === undefined ? modal() : [...modal().querySelectorAll('.setting-item')]
            .find(item => item.querySelector('.setting-item-name')?.textContent === row);
        const target = [...root.querySelectorAll('button, .contexts-file-item')].find(el => el.textContent === text);
        if (!target) throw new Error(`no button "${text}"`);
        target.click();
        await sleep(350);
    };
    const typeName = (name, { enter = false } = {}) => {
        const input = modal().querySelector('input[type=text]');
        input.value = name;
        input.dispatchEvent(new Event('input'));
        if (enter) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    };
    const closeModals = async () => {
        for (let i = 0; i < 5 && modal(); i++) {
            document.querySelectorAll('.modal-container .modal-close-button').forEach(button => button.click());
            (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', {
                key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true
            }));
            await sleep(120);
        }
    };

    /** Start from known contexts, with none of them active. */
    const reset = async (contexts, { autoSave = false } = {}) => {
        await closeModals();
        DEVICE_KEYS.forEach(key => app.saveLocalStorage(key, null));
        await plugin().saveData({
            savedContexts: Object.entries(contexts).map(([name, items]) => ({ name, items: items.map(inFolder) })),
            showRibbonIcon: true,
            autoSaveOnSwitch: autoSave
        });
        await plugin().onExternalSettingsChange();
        await sleep(60);
    };

    /** Change data.json from outside, as a sync tool would, and wait for the plugin to notice. */
    const editOutside = async change => {
        // Obsidian ignores changes that are not newer than its own last write.
        await sleep(700);
        const data = readData();
        change(data);
        fs.writeFileSync(dataFile, JSON.stringify(data, null, 2));
        for (let i = 0; i < 40; i++) {
            if (same(plugin().settings.savedContexts, data.savedContexts)) return true;
            await sleep(100);
        }
        return false;
    };

    const oldCopies = fs.readdirSync(dataFile.slice(0, -'/data.json'.length));

    const TWO = { A: ['a.md', 'b.md'], B: ['c.md'] };

    // Each scenario returns [actual, expected]. They run in order, and some
    // continue from the tabs that the previous one left open.
    const scenarios = {
        // Saving
        'Save with a typed name and Enter': async () => {
            await reset({});
            await openOnly('a.md', 'b.md');
            await command('save-context');
            typeName('작업 "1"/x', { enter: true });
            await sleep(400);
            return [[saved('작업 "1"/x'), badge(), !!modal()], [['a.md', 'b.md'], '작업 "1"/x', false]];
        },
        'The command of a context with an odd name works': async () => {
            await openOnly('c.md');
            await command('switch-to:작업 "1"/x');
            return [tabs(), ['a.md', 'b.md']];
        },
        'An empty name is refused': async () => {
            await command('save-context');
            await click('Save');
            return [[saw(/enter a context name/), !!modal()], [true, true]];
        },
        'Update saves an added tab without asking': async () => {
            await reset(TWO);
            await command('switch-to:A');
            await open('x.md');
            await command('update-current-context');
            return [[saved('A'), !!modal()], [['a.md', 'b.md', 'x.md'], false]];
        },
        'Update with unrelated tabs asks, and Cancel keeps the list': async () => {
            await reset(TWO);
            await command('switch-to:A');
            await openOnly('x.md');
            await command('update-current-context');
            const asked = !!modal();
            await click('Cancel');
            return [[asked, saved('A')], [true, ['a.md', 'b.md']]];
        },

        // Switching
        'Switch from the modal, which then closes': async () => {
            await reset(TWO);
            await openOnly('x.md');
            await command('switch-context');
            await click('Switch', 'A');
            return [[tabs(), !!modal(), badge()], [['a.md', 'b.md'], false, 'A']];
        },
        'Switching to the active context reloads it': async () => {
            await openOnly('a.md');
            await command('switch-to:A');
            return [tabs(), ['a.md', 'b.md']];
        },
        'Rapid switching runs only the first': async () => {
            await reset({ ...TWO, C: ['x.md'] }, { autoSave: true });
            await command('switch-to:A');
            ['B', 'C', 'B'].forEach(name => app.commands.executeCommandById(`contexts:switch-to:${name}`));
            await sleep(900);
            return [[tabs(), badge(), saved('A')], [['c.md'], 'B', ['a.md', 'b.md']]];
        },
        'No file is lost when the active tab is empty': async () => {
            await reset(TWO, { autoSave: true });
            await openOnly('x.md');
            app.commands.executeCommandById('workspace:new-tab');
            await sleep(250);
            await command('switch-to:A');
            const opened = tabs();
            await command('switch-to:B');
            return [[opened, saved('A')], [['a.md', 'b.md'], ['a.md', 'b.md']]];
        },
        'A pinned tab is replaced like the others': async () => {
            await reset(TWO);
            await openOnly('a.md');
            leaves()[0].setPinned(true);
            await command('switch-to:B');
            return [tabs(), ['c.md']];
        },
        'The order is kept with "Always focus new tabs" off': async () => {
            await reset({ A: ['a.md', 'b.md', 'c.md'] });
            await openOnly('x.md');
            const setting = vault.getConfig('focusNewTab');
            try {
                vault.setConfig('focusNewTab', false);
                await command('switch-to:A');
            } finally {
                vault.setConfig('focusNewTab', setting);
            }
            return [tabs(), ['a.md', 'b.md', 'c.md']];
        },

        // Auto-save
        'Auto-save off: switching does not save': async () => {
            await reset(TWO);
            await command('switch-to:A');
            await open('x.md');
            await command('switch-to:B');
            return [saved('A'), ['a.md', 'b.md']];
        },
        'Auto-save on: the tabs are there on return': async () => {
            await reset(TWO, { autoSave: true });
            await command('switch-to:A');
            await open('x.md');
            await command('switch-to:B');
            await command('switch-to:A');
            return [tabs(), ['a.md', 'b.md', 'x.md']];
        },
        'Unchanged tabs do not rewrite data.json': async () => {
            await reset(TWO, { autoSave: true });
            await command('switch-to:A');
            const before = fs.statSync(dataFile).mtimeMs;
            await command('switch-to:B');
            return [fs.statSync(dataFile).mtimeMs, before];
        },
        'Unrelated tabs are not auto-saved, with a notice': async () => {
            await command('switch-to:A');
            await openOnly('x.md');
            await command('switch-to:B');
            return [[saved('A'), saw(/Did not auto-save "A"/)], [['a.md', 'b.md'], true]];
        },
        'Those tabs can be restored with their context': async () => {
            await command('restore-previous-tabs');
            return [[tabs(), badge()], [['x.md'], 'A']];
        },
        'Mostly replaced tabs are not auto-saved': async () => {
            await reset({ A: ['a.md', 'b.md', 'c.md'], B: ['c.md'] }, { autoSave: true });
            await command('switch-to:A');
            await openOnly('a.md', 'x.md');
            await command('switch-to:B');
            return [saved('A'), ['a.md', 'b.md', 'c.md']];
        },
        'The auto-save toggle in settings is stored': async () => {
            await reset(TWO);
            app.setting.open();
            app.setting.openTabById('contexts');
            await sleep(400);
            [...app.setting.activeTab.containerEl.querySelectorAll('.setting-item')]
                .find(item => item.querySelector('.setting-item-name')?.textContent === 'Auto-save on switch')
                .querySelector('.checkbox-container').click();
            await sleep(300);
            app.setting.close();
            return [readData().autoSaveOnSwitch, true];
        },

        // Restoring and leaving
        'Restore brings back tabs that were never saved': async () => {
            await reset(TWO);
            await openOnly('x.md', 'c.md');
            await command('switch-to:A');
            await command('restore-previous-tabs');
            return [[tabs(), badge()], [['x.md', 'c.md'], null]];
        },
        'Restoring again goes back to the context': async () => {
            await command('restore-previous-tabs');
            return [[tabs(), badge()], [['a.md', 'b.md'], 'A']];
        },
        'Leave keeps the tabs and saves nothing': async () => {
            await reset(TWO, { autoSave: true });
            await command('switch-to:A');
            await command('leave-current-context');
            const left = [tabs(), badge()];
            await open('x.md');
            await command('switch-to:B');
            return [[...left, saved('A')], [['a.md', 'b.md'], null, ['a.md', 'b.md']]];
        },
        'Leave from the dialog that the context badge opens': async () => {
            await reset(TWO);
            await command('switch-to:A');
            plugin().badgeEl.click();
            await sleep(300);
            await click('Leave', 'A');
            return [[tabs(), badge(), !!modal()], [['a.md', 'b.md'], null, false]];
        },
        'A split pane and a graph: only files are saved': async () => {
            await reset(TWO);
            await openOnly('a.md');
            await workspace.getLeaf('split').openFile(file('b.md'));
            await openGraph();
            await command('save-context');
            typeName('Split', { enter: true });
            await sleep(400);
            const list = saved('Split');
            await command('switch-to:B');
            return [[list, tabs()], [['a.md', 'b.md'], ['c.md']]];
        },
        'Files from both panes can be restored': async () => {
            await command('restore-previous-tabs');
            return [tabs(), ['a.md', 'b.md']];
        },
        'Restore brings a graph view back': async () => {
            await reset(TWO, { autoSave: true });
            await command('switch-to:A');
            await openGraph();
            await command('switch-to:B');
            await command('restore-previous-tabs');
            return [viewTypes(), ['markdown', 'markdown', 'graph']];
        },

        // Changes from other devices
        'An outside edit is noticed and not auto-saved over': async () => {
            await reset(TWO, { autoSave: true });
            await command('switch-to:A');
            await open('x.md');
            const noticed = await editOutside(data => { data.savedContexts[0].items = [inFolder('a.md')]; });
            await command('switch-to:B');
            return [[noticed, saved('A')], [true, ['a.md']]];
        },
        'Update over an outside edit asks, then saves': async () => {
            await reset(TWO);
            await command('switch-to:A');
            await editOutside(data => { data.savedContexts[0].items = [inFolder('c.md')]; });
            await command('update-current-context');
            const asked = !!modal();
            await click('Save anyway');
            return [[asked, saved('A')], [true, ['a.md', 'b.md']]];
        },
        'The active context is deleted outside': async () => {
            await reset(TWO);
            await command('switch-to:A');
            await editOutside(data => { data.savedContexts.shift(); });
            return [
                [tabs(), badge(), 'contexts:switch-to:A' in app.commands.commands],
                [['a.md', 'b.md'], null, false]
            ];
        },
        'A file that syncs late is never dropped': async () => {
            await reset({ A: ['late.md', 'a.md'], B: ['c.md'] }, { autoSave: true });
            await command('switch-to:A');
            await open('x.md');
            await command('update-current-context');
            const updated = saved('A');
            await vault.create(inFolder('late.md'), 'late');
            await command('switch-to:B');
            const autoSaved = saved('A');
            await command('switch-to:A');
            const all = ['late.md', 'a.md', 'x.md'];
            return [[updated, autoSaved, tabs()], [all, all, all]];
        },
        'A file deleted and brought back stays in the context': async () => {
            await reset(TWO, { autoSave: true });
            await command('switch-to:A');
            fs.rmSync(`${folderOnDisk}/b.md`);
            await sleep(900);
            const without = tabs();
            fs.writeFileSync(`${folderOnDisk}/b.md`, '# b');
            await sleep(900);
            await open('x.md');
            await command('switch-to:B');
            return [[without, saved('A')], [['a.md'], ['a.md', 'b.md', 'x.md']]];
        },

        'A file moved to a pop-out window stays in the context': async () => {
            await reset(TWO, { autoSave: true });
            await command('switch-to:A');
            const moved = leaves().find(leaf => leaf.getViewState().state?.file === inFolder('b.md'));
            workspace.moveLeafToPopout(moved);
            await sleep(1000);
            workspace.setActiveLeaf(leaves()[0], { focus: true });
            await open('x.md');
            await command('switch-to:B');
            const result = [saved('A'), tabs(), moved.getViewState().state?.file === inFolder('b.md')];
            moved.detach();
            await sleep(300);
            return [result, [['a.md', 'b.md', 'x.md'], ['c.md'], true]];
        },
        'A file renamed twice in a row is followed': async () => {
            await reset(TWO);
            await vault.rename(file('a.md'), inFolder('t.md'));
            await vault.rename(file('t.md'), inFolder('a3.md'));
            await sleep(500);
            const list = saved('A');
            await vault.rename(file('a3.md'), inFolder('a.md'));
            await sleep(400);
            return [[list, saved('A')], [['a3.md', 'b.md'], ['a.md', 'b.md']]];
        },

        // Failures
        'A damaged data.json can be replaced from the settings': async () => {
            await reset(TWO);
            await sleep(700);
            fs.writeFileSync(dataFile, '{ "savedContexts": [');
            await sleep(900);
            app.setting.open();
            app.setting.openTabById('contexts');
            await sleep(400);
            const button = () => [...app.setting.activeTab.containerEl.querySelectorAll('button')]
                .find(el => el.textContent === 'Replace file');
            const offered = !!button();
            button()?.click();
            await sleep(600);
            const gone = !button();
            app.setting.close();
            const pluginFolder = dataFile.slice(0, -'/data.json'.length);
            const copies = fs.readdirSync(pluginFolder).filter(name => name.startsWith('data.damaged-') && !oldCopies.includes(name));
            const contents = copies.map(name => fs.readFileSync(`${pluginFolder}/${name}`, 'utf8'));
            copies.forEach(name => fs.rmSync(`${pluginFolder}/${name}`));
            return [[offered, gone, contents, saved('A')], [true, true, ['{ "savedContexts": ['], ['a.md', 'b.md']]];
        },
        'A half-written data.json is not overwritten': async () => {
            await reset(TWO);
            await command('switch-to:A');
            await open('x.md');
            const good = fs.readFileSync(dataFile, 'utf8');
            const half = good.slice(0, 40);
            await sleep(700);
            fs.writeFileSync(dataFile, half);
            await sleep(900);
            await command('update-current-context');
            const during = [fs.readFileSync(dataFile, 'utf8') === half, saw(/Could not update/)];
            await sleep(700);
            fs.writeFileSync(dataFile, good);
            await sleep(900);
            await command('update-current-context');
            return [[...during, saved('A'), saved('B')], [true, true, ['a.md', 'b.md', 'x.md'], ['c.md']]];
        },
        'A failed write is reported': async () => {
            await reset(TWO);
            await command('switch-to:A');
            await open('x.md');
            const write = vault.adapter.write;
            try {
                vault.adapter.write = () => Promise.reject(new Error('disk full'));
                await command('update-current-context');
            } finally {
                vault.adapter.write = write;
            }
            return [[saw(/Could not update/), saw(/updated\./), saved('A')], [true, false, ['a.md', 'b.md']]];
        },
        'The tabs roll back if a file fails to open': async () => {
            await reset(TWO);
            await openOnly('x.md', 'c.md');
            const leafType = workspace.getLeaf(false).constructor.prototype;
            const openFile = leafType.openFile;
            try {
                leafType.openFile = function (target, ...rest) {
                    return target.path === inFolder('b.md')
                        ? Promise.reject(new Error('injected'))
                        : openFile.call(this, target, ...rest);
                };
                await command('switch-to:A');
            } finally {
                leafType.openFile = openFile;
            }
            return [[tabs(), saw(/Could not switch/), badge()], [['x.md', 'c.md'], true, null]];
        },
        'The tabs stay if every file of a context is missing': async () => {
            await reset({ A: ['gone.md'] });
            await command('switch-to:A');
            return [[tabs(), badge()], [['x.md', 'c.md'], null]];
        },

        // Managing
        'Create a context with the file picker': async () => {
            await reset({});
            await command('manage-context');
            typeName('Picked');
            await click('Add file');
            await click(`📁 ${FOLDER}`);
            await click('📄 x.md');
            await click('Create context');
            await closeModals();
            return [[saved('Picked'), badge()], [['x.md'], null]];
        },
        'Deleting the active context keeps its tabs': async () => {
            await reset(TWO);
            await command('switch-to:A');
            await command('manage-context');
            await click('Delete', 'A');
            const bar = badge();
            await closeModals();
            return [[bar, tabs(), saved('A') ?? null], [null, ['a.md', 'b.md'], null]];
        },
        'A renamed file and folder are followed': async () => {
            await reset({ A: ['a.md', 'dir/d.md'], B: ['c.md'] });
            await command('switch-to:A');
            await app.fileManager.renameFile(file('a.md'), inFolder('a2.md'));
            await app.fileManager.renameFile(file('dir'), inFolder('dir2'));
            await sleep(500);
            const list = saved('A');
            await command('switch-to:B');
            await command('switch-to:A');
            const opened = tabs();
            await app.fileManager.renameFile(file('a2.md'), inFolder('a.md'));
            await sleep(300);
            return [[list, opened], [['a2.md', 'dir2/d.md'], ['a2.md', 'dir2/d.md']]];
        },
        'Reloading the plugin keeps the active context': async () => {
            await reset(TWO);
            await command('switch-to:A');
            await plugins.disablePlugin('contexts');
            await plugins.enablePlugin('contexts');
            await sleep(400);
            return [badge(), 'A'];
        },
        'Update still needs no name after a reload': async () => {
            await open('x.md');
            await command('update-current-context');
            return [saved('A'), ['a.md', 'b.md', 'x.md']];
        }
    };

    const backup = {
        data: fs.existsSync(dataFile) ? fs.readFileSync(dataFile, 'utf8') : null,
        device: DEVICE_KEYS.map(key => app.loadLocalStorage(key)),
        layout: workspace.getLayout()
    };
    const startedAt = Date.now();
    observer.observe(document.body, { childList: true, subtree: true });

    let isFolderOurs = false;
    try {
        await vault.createFolder(FOLDER);
        isFolderOurs = true;
        await vault.createFolder(inFolder('dir'));
        for (const name of ['a.md', 'b.md', 'c.md', 'x.md', 'dir/d.md']) {
            await vault.create(inFolder(name), `# ${name}`);
        }
        await sleep(300);

        for (const [name, scenario] of Object.entries(scenarios)) {
            report.running = name;
            try {
                const [actual, expected] = await scenario();
                report.results.push({ name, ok: same(actual, expected), actual, expected });
            } catch (error) {
                report.results.push({ name, ok: false, error: String(error) });
            }
        }
    } catch (error) {
        report.error = String(error);
    } finally {
        report.running = 'putting things back';
        try {
            await closeModals();
            app.setting.close();
            await plugins.disablePlugin('contexts');
            if (backup.data === null) fs.rmSync(dataFile, { force: true });
            else fs.writeFileSync(dataFile, backup.data);
            DEVICE_KEYS.forEach((key, i) => app.saveLocalStorage(key, backup.device[i]));
            await workspace.changeLayout(backup.layout);
            // Not adapter.rmdir(), which has been seen to never finish here.
            if (isFolderOurs) fs.rmSync(folderOnDisk, { recursive: true, force: true });
            await plugins.enablePlugin('contexts');
            await sleep(500);

            report.restored = (backup.data === null || fs.readFileSync(dataFile, 'utf8') === backup.data)
                && same(DEVICE_KEYS.map(key => app.loadLocalStorage(key)), backup.device)
                && !(isFolderOurs && fs.existsSync(folderOnDisk));
        } catch (error) {
            report.restored = false;
            report.restoreError = String(error);
        }
        observer.disconnect();
        report.seconds = Math.round((Date.now() - startedAt) / 1000);
        report.done = true;
    }
})();
