import { Plugin, Notice, Platform, TFile } from 'obsidian';
import { ContextsPluginSettings, DEFAULT_SETTINGS, SavedContext } from './types';
import { ContextsSettingTab } from './settings';
import { SaveContextModal } from './modals/save-context-modal';
import { SwitchContextModal } from './modals/switch-context-modal';
import { deleteContext, TabSnapshot, UNREADABLE } from './actions';
import { ActiveState, ContextStore, renamedPath, renameInContexts, renameInState } from './context-store';
import { isInPopout } from './workspace-io';
import { registerStaticCommands, refreshContextCommands } from './commands';

const ACTIVE_CONTEXT_KEY = 'contexts:active';
const SNAPSHOT_KEY = 'contexts:previous';

/** Local storage outlives plugin versions, so its shape cannot be trusted. */
function asActiveState(value: unknown): ActiveState | null {
    const state = value as Partial<ActiveState> | null;
    return typeof state?.name === 'string' && Array.isArray(state.loaded) && Array.isArray(state.unopened)
        ? state as ActiveState
        : null;
}

/** Settings as stored, with defaults for anything missing or damaged. */
function asSettings(value: object): ContextsPluginSettings {
    const settings = Object.assign({}, DEFAULT_SETTINGS, value);
    const contexts: Partial<SavedContext>[] = Array.isArray(settings.savedContexts) ? settings.savedContexts : [];

    settings.savedContexts = contexts
        .filter(context => typeof context?.name === 'string')
        .map(context => ({
            ...context,
            name: context.name as string,
            items: Array.isArray(context.items) ? context.items.filter(path => typeof path === 'string') : []
        }));
    return settings;
}

export default class ContextsPlugin extends Plugin {
    settings: ContextsPluginSettings;
    ribbonIconEl: HTMLElement | null = null;
    statusBarEl: HTMLElement | null = null;
    /** The running switch, save or delete. Only one may run at a time. */
    operation: Promise<unknown> | null = null;
    operationStartedAt = 0;
    /** Whether data.json was invalid when last read. Nothing is written while it is. */
    isDataUnreadable = false;
    store: ContextStore;
    contextCommandIds: string[] = [];
    private dataQueue: Promise<unknown> = Promise.resolve();
    /** Renames that are not in data.json yet, oldest first. */
    private pendingRenames: { from: string, to: string }[] = [];

    async onload() {
        await this.loadSettings();

        this.store = new ContextStore(
            {
                read: () => this.settings.savedContexts,
                update: change => this.updateSettings(settings => {
                    const savedContexts = change(settings.savedContexts);
                    return savedContexts && { ...settings, savedContexts };
                })
            },
            {
                get: () => asActiveState(this.app.loadLocalStorage(ACTIVE_CONTEXT_KEY)),
                set: (state) => {
                    this.saveOnDevice(ACTIVE_CONTEXT_KEY, state);
                    this.refreshIndicator();
                }
            },
            {
                exists: path => this.app.vault.getAbstractFileByPath(path) instanceof TFile,
                isInPopout: path => isInPopout(this.app, path)
            }
        );

        this.addSettingTab(new ContextsSettingTab(this.app, this));
        registerStaticCommands(this);

        // Obsidian mobile has no status bar.
        if (!Platform.isMobile) {
            this.statusBarEl = this.addStatusBarItem();
            this.statusBarEl.addClass('contexts-status', 'mod-clickable');
            this.statusBarEl.addEventListener('click', () => { new SwitchContextModal(this.app, this).open(); });
        }
        this.refresh();

        this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
            void this.followRename(oldPath, file.path);
        }));
        this.registerEvent(this.app.vault.on('delete', () => { void this.markMissing(); }));

        // While a switch runs, it keeps track of what opened by itself.
        this.registerEvent(this.app.workspace.on('file-open', file => {
            if (file && !this.operation) {
                this.store.markOpened(file.path);
            }
        }));

        // The vault is not indexed before this, so every file would look missing.
        this.app.workspace.onLayoutReady(() => { void this.markMissing(); });
    }

    onunload() {
        this.app.workspace.containerEl.removeClass('contexts-is-active');
    }

    // data.json changed on disk, usually through sync.
    async onExternalSettingsChange() {
        await this.loadSettings();
        this.refresh();
        await this.writeRenames();
    }

    /** Store something about this device. Obsidian ignores a failure, such as a full disk quota. */
    private saveOnDevice(key: string, value: unknown) {
        this.app.saveLocalStorage(key, value);
        if (JSON.stringify(this.app.loadLocalStorage(key)) !== JSON.stringify(value)) {
            throw new Error(`${key} was not stored`);
        }
    }

    /** The tabs replaced by the last switch on this device. */
    getSnapshot(): TabSnapshot | null {
        const value = this.app.loadLocalStorage(SNAPSHOT_KEY) as Partial<TabSnapshot> | null;
        return value && Array.isArray(value.tabs) && value.tabs.every(tab => typeof tab === 'object')
            ? { tabs: value.tabs, active: asActiveState(value.active), unsaved: value.unsaved === true }
            : null;
    }

    setSnapshot(snapshot: TabSnapshot | null) {
        try {
            this.saveOnDevice(SNAPSHOT_KEY, snapshot);
        } catch (error) {
            if (!snapshot) {
                throw error;
            }
            // A view can store any amount of state. The files matter more.
            this.saveOnDevice(SNAPSHOT_KEY, { ...snapshot, tabs: snapshot.tabs.filter(tab => 'file' in tab) });
        }
    }

    /** Wait for the running operation, which holds paths and state of its own. */
    private async idle() {
        while (this.operation) {
            await this.operation;
        }
    }

    private async markMissing() {
        if (this.operation) {
            await this.idle();
        }
        this.store.markMissing();
    }

    async followRename(from: string, to: string) {
        // Handled at once if possible, before a command can use the old paths.
        if (this.operation) {
            await this.idle();
        }

        try {
            const snapshot = this.getSnapshot();
            if (snapshot) {
                this.setSnapshot({
                    ...snapshot,
                    tabs: snapshot.tabs.map(tab => 'file' in tab ? { file: renamedPath(tab.file, from, to) } : tab),
                    active: snapshot.active && renameInState(snapshot.active, from, to)
                });
            }
            this.store.renameInActive(from, to);
        } catch (error) {
            console.error('Contexts: could not follow a rename on this device', error);
        }

        // In memory at once, so that the next command already uses the new path.
        this.settings.savedContexts = renameInContexts(this.settings.savedContexts, from, to);
        this.pendingRenames.push({ from, to });
        await this.writeRenames();
    }

    /** Write renames to data.json. If that fails, they stay pending until the next read or write. */
    private async writeRenames() {
        try {
            await this.enqueue(async () => {
                // Renaming a folder reports every file in it, but the first write covers them all.
                if (this.pendingRenames.length > 0) {
                    await this.applyToDisk(() => null);
                }
            });
        } catch (error) {
            console.error('Contexts: could not write a rename yet', error);
        }
    }

    /** Update everything that shows settings or the active context. */
    refresh() {
        this.refreshRibbonIcon();
        refreshContextCommands(this);
        this.refreshIndicator();
    }

    /** Show whether the open tabs belong to a context, and which one. */
    refreshIndicator() {
        const name = this.store.getActive()?.name ?? null;

        // Mobile has no status bar, so there the line is the only sign.
        this.app.workspace.containerEl.toggleClass(
            'contexts-is-active',
            name !== null && this.settings.highlightActiveContext
        );

        if (!this.statusBarEl) {
            return;
        }

        // Someone who has never saved a context does not need to know they are not in one.
        this.statusBarEl.toggle(name !== null || this.store.list().length > 0);

        const text = name ?? 'Roaming';
        if (this.statusBarEl.textContent !== text) {
            // A new element, so that its animation plays on every change.
            this.statusBarEl.empty();
            this.statusBarEl.createSpan({ text, cls: 'contexts-badge' });
            this.statusBarEl.setAttribute('aria-label', name === null ? 'Not in a context. Click to enter one.' : 'Current context. Click to switch.');
        }
        this.statusBarEl.toggleClass('contexts-is-active', name !== null);
    }

    /** Settings on disk, null if there are none, or undefined if they cannot be read. */
    private async readSettings(): Promise<ContextsPluginSettings | null | undefined> {
        // loadData() returns undefined for a half-synced or otherwise invalid file.
        const data = await this.loadData() as unknown;
        this.isDataUnreadable = typeof data !== 'object' || Array.isArray(data);
        if (data === null) {
            return null;
        }
        return this.isDataUnreadable ? undefined : asSettings(data as object);
    }

    /** Run reads and writes of data.json one at a time. */
    private enqueue<T>(work: () => Promise<T>): Promise<T> {
        const result = this.dataQueue.then(work);
        this.dataQueue = result.catch(() => undefined);
        return result;
    }

    loadSettings(): Promise<void> {
        return this.enqueue(async () => {
            const settings = await this.readSettings();
            if (settings) {
                this.settings = this.withPendingRenames(settings);
            } else if (!this.settings) {
                this.settings = asSettings({});
                if (settings === undefined) {
                    new Notice(UNREADABLE);
                }
            }
            // Otherwise keep what is in memory: the file is probably mid-sync.
        });
    }

    /**
     * Apply `change` to the settings on disk, which another device may have
     * updated since they were loaded. Returning null writes nothing.
     * Rejects, leaving the file alone, if it cannot be read.
     */
    updateSettings(change: (settings: ContextsPluginSettings) => ContextsPluginSettings | null): Promise<void> {
        return this.enqueue(() => this.applyToDisk(change));
    }

    private withPendingRenames(settings: ContextsPluginSettings): ContextsPluginSettings {
        return this.pendingRenames.reduce((renamed, { from, to }) => ({
            ...renamed, savedContexts: renameInContexts(renamed.savedContexts, from, to)
        }), settings);
    }

    /** The body of updateSettings(). Call it only from inside the queue. */
    private async applyToDisk(change: (settings: ContextsPluginSettings) => ContextsPluginSettings | null) {
        const onDisk = await this.readSettings();
        if (onDisk === undefined) {
            throw new Error('data.json cannot be read');
        }

        // Without a file, what is in memory is the best copy there is.
        const base = onDisk ?? this.settings;
        const renames = this.pendingRenames.length;
        const current = this.withPendingRenames(base);
        const next = change(current) ?? current;

        try {
            this.settings = current;
            if (JSON.stringify(next) !== JSON.stringify(onDisk ?? base)) {
                await this.writeAndVerify(next, renames);
            } else {
                this.pendingRenames.splice(0, renames);
            }
        } finally {
            this.refresh();
        }
    }

    /** Write `settings`, which already include the first `renames` pending ones. */
    private async writeAndVerify(settings: ContextsPluginSettings, renames: number) {
        await this.saveData(settings);

        // saveData() does not reject when writing fails, so check.
        const written = await this.readSettings();
        const isWritten = JSON.stringify(written) === JSON.stringify(asSettings(settings));
        if (isWritten) {
            this.pendingRenames.splice(0, renames);
        }
        if (written) {
            // If this is not what was written, another device was faster.
            this.settings = this.withPendingRenames(written);
        }
        if (!isWritten) {
            throw new Error('data.json was not written');
        }
    }

    /**
     * Replace an unreadable data.json with what is in memory, keeping a copy of
     * the old file. Returns the path of the copy.
     */
    startOver(): Promise<string> {
        return this.enqueue(async () => {
            const { adapter } = this.app.vault;
            const path = `${this.manifest.dir ?? ''}/data.json`;
            const copy = `${this.manifest.dir ?? ''}/data.damaged-${Date.now()}.json`;

            if (await this.readSettings() !== undefined) {
                this.refresh();
                throw new Error('data.json is readable again');
            }
            await adapter.copy(path, copy);
            if (!await adapter.exists(copy)) {
                throw new Error('data.json could not be copied');
            }
            try {
                await this.writeAndVerify(this.settings, this.pendingRenames.length);
            } finally {
                this.refresh();
            }
            return copy;
        });
    }

    refreshRibbonIcon() {
        if (this.settings.showRibbonIcon) {
            if (!this.ribbonIconEl) {
                this.ribbonIconEl = this.addRibbonIcon('save', 'Save current context', () => {
                    new SaveContextModal(this.app, this).open();
                });
            }
        } else {
            if (this.ribbonIconEl) {
                this.ribbonIconEl.remove();
                this.ribbonIconEl = null;
            }
        }
    }

    async deleteContext(context: SavedContext): Promise<void> {
        await deleteContext(this, context.name);
    }
}
