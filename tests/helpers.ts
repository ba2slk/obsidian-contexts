/* eslint-disable @typescript-eslint/no-explicit-any */
import { FileView, TFile, TFolder, Modal, Notice } from 'obsidian';
import { FakeEl, WorkspaceWindow } from './stubs/obsidian';

(globalThis as any).window ??= globalThis;
import ContextsPlugin from '../src/main';

const StubModal = Modal as any;

export function resetStubs() {
    StubModal.opened = [];
    (Notice as any).messages = [];
}

export const notices = (): string[] => (Notice as any).messages;

/**
 * Where the real app differs from what its types suggest, this follows the app:
 * getLeaf('tab') reuses an empty active tab, openFile() resolves even if the file
 * cannot be shown, and deleting a file closes its tab.
 *
 * A fake workspace whose vault contains `files` and whose open tabs are `tabs`.
 */
export function makeWorkspace(files: string[], tabs: string[]) {
    const root = new (TFolder as any)();
    root.path = '/';
    const vault = new Map<string, any>([['/', root]]);
    const add = (entry: any, path: string, parent: any) => {
        Object.assign(entry, { path, name: path.split('/').pop(), parent });
        parent.children.push(entry);
        vault.set(path, entry);
        return entry;
    };
    const addFile = (path: string) => {
        const folders = path.split('/').slice(0, -1);
        const parent = folders.reduce((above, _, depth) => {
            const folderPath = folders.slice(0, depth + 1).join('/');
            return vault.get(folderPath) ?? add(new (TFolder as any)(), folderPath, above);
        }, root);
        add(new (TFile as any)(), path, parent);
    };
    files.forEach(addFile);
    const storage = new Map<string, any>();
    let leaves: any[] = [];
    const popoutLeaves: any[] = [];
    let created = 0;
    let active: any = null;
    let failing: string | null = null;
    let throwing: string | null = null;
    let hanging: string | null = null;
    let focusNewTabs = true;
    const listeners: Record<string, (...args: any[]) => void> = {};

    const addLeaf = (path: string | null, deferred = false) => {
        const show = (file: any) => {
            const view = new (FileView as any)();
            view.file = file;
            return view;
        };
        const leaf: any = {
            isDeferred: deferred,
            // A deferred leaf holds a placeholder that is not a FileView.
            view: path && !deferred
                ? show(vault.get(path))
                : { getViewType: () => path ? 'markdown' : 'empty' },
            getViewState: () => ({ type: 'markdown', state: { file: path } }),
            openFile: async (file: any) => {
                await Promise.resolve();
                if (file.path === hanging) await new Promise(() => undefined);
                if (file.path === throwing) throw new Error(`cannot open ${file.path}`);
                leaf.view = show(file.path === failing ? null : file);
            },
            setViewState: async (state: any) => {
                leaf.view = { getViewType: () => state.type };
                leaf.getViewState = () => state;
            },
            getContainer: () => null,
            detach: () => { leaves = leaves.filter(other => other !== leaf); }
        };
        leaves.push(leaf);
        return leaf;
    };
    tabs.forEach(path => { active = addLeaf(path); });

    return {
        app: {
            loadLocalStorage: (key: string) => storage.get(key) ?? null,
            saveLocalStorage: (key: string, value: any) => { storage.set(key, structuredClone(value)); },
            vault: {
                getAbstractFileByPath: (path: string) => vault.get(path) ?? null,
                on: (event: string, listener: (...args: any[]) => void) => { listeners[event] = listener; }
            },
            workspace: {
                on: (event: string, listener: (...args: any[]) => void) => { listeners[event] = listener; },
                iterateAllLeaves: (visit: (leaf: any) => void) => [...leaves, ...popoutLeaves].forEach(leaf => { visit(leaf); }),
                iterateRootLeaves: (visit: (leaf: any) => void) => [...leaves].forEach(leaf => { visit(leaf); }),
                // Like Obsidian, reuse the active tab if it is empty.
                getLeaf: () => {
                    if (leaves.includes(active) && active.view.getViewType() === 'empty') return active;
                    created++;
                    const leaf = addLeaf(null);
                    if (leaves.includes(active)) {
                        leaves.pop();
                        leaves.splice(leaves.indexOf(active) + 1, 0, leaf);
                    }
                    if (focusNewTabs || !active) active = leaf;
                    return leaf;
                },
                containerEl: new FakeEl(),
                rootSplit: {},
                onLayoutReady: (callback: () => void) => { callback(); },
                getMostRecentLeaf: () => active,
                setActiveLeaf: (leaf: any) => { active = leaf; }
            }
        },
        addDeferredTab: (path: string) => { addLeaf(path, true); },
        addFile,
        /** Delete a file, which closes its tabs. */
        removeFile: (path: string) => {
            vault.delete(path);
            leaves = leaves.filter(leaf => leaf.view.file?.path !== path);
            listeners.delete?.();
        },
        openView: (type: string) => { active = addLeaf(null); void active.setViewState({ type, state: {} }); },
        viewTypes: () => leaves.map(leaf => leaf.view.getViewType()),
        turnOffFocusNewTabs: () => { focusNewTabs = false; },
        /** Rename a file or folder, which updates the paths of the files below it. */
        rename: (from: string, to: string) => {
            for (const [path, entry] of [...vault]) {
                if (path === from || path.startsWith(`${from}/`)) {
                    vault.delete(path);
                    entry.path = to + path.slice(from.length);
                    vault.set(entry.path, entry);
                }
            }
            listeners.rename(vault.get(to), from);
        },
        closeTabs: () => { leaves = []; active = null; },
        openTab: (path: string) => {
            active = addLeaf(path);
            listeners['file-open']?.(vault.get(path));
        },
        closeTab: (path: string) => { leaves = leaves.filter(leaf => leaf.view.file?.path !== path); },
        moveToPopout: (path: string) => {
            const leaf = leaves.find(other => other.view.file?.path === path);
            leaves = leaves.filter(other => other !== leaf);
            leaf.getContainer = () => new WorkspaceWindow();
            popoutLeaves.push(leaf);
        },
        hangOnOpen: (path: string) => { hanging = path; },
        addEmptyTab: () => { active = addLeaf(null); },
        /** Fail as the app does: the tab opens, but shows no file. */
        failToOpen: (path: string) => { failing = path; },
        throwOnOpen: (path: string) => { throwing = path; },
        activePath: () => active?.view.file?.path ?? null,
        createdTabs: () => created,
        openPaths: () => leaves.map(leaf => leaf.view.file?.path ?? null)
    };
}

/** The real plugin, loaded with an in-memory data.json that tests can edit. */
export async function loadPlugin(app: any, data: any = null) {
    const plugin: any = new (ContextsPlugin as any)(app);
    plugin.manifest = { dir: 'plugins/contexts' };
    const disk = { data };
    plugin.loadData = async () => structuredClone(disk.data);
    plugin.saveData = async (next: any) => { disk.data = structuredClone(next); };
    await plugin.onload();
    return { plugin, disk };
}

export const settle = () => new Promise(resolve => setTimeout(resolve, 0));

export async function runCommand(plugin: any, id: string) {
    plugin.commands.find((command: any) => command.id === id).callback();
    await settle();
}

export const lastModal = () => StubModal.opened[StubModal.opened.length - 1];

export function typeName(name: string) {
    lastModal().contentEl.children.find((row: any) => row.name === 'Context name').onInput(name);
}

export async function pressEnter() {
    const input = lastModal().contentEl.children.find((row: any) => row.name === 'Context name').children[0];
    input.trigger('keydown', { key: 'Enter', preventDefault: () => undefined });
    await settle();
}

/** Press a button in the newest modal, optionally only within the row named `row`. */
export async function press(text: string, row?: string) {
    const root = row === undefined
        ? lastModal().contentEl
        : lastModal().contentEl.children.find((child: any) => child.name === row);
    root.flatten().find((el: any) => el.text === text).trigger('click');
    await settle();
}
