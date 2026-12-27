import { Plugin, Notice, Platform, TFile } from 'obsidian';
import { ContextsPluginSettings, DEFAULT_SETTINGS, SavedContext } from './types';
import { ContextsSettingTab } from './settings';
import { SaveContextModal } from './modals/save-context-modal';
import { SwitchContextModal } from './modals/switch-context-modal';
import { deleteContext, TabSnapshot } from './actions';
import { ActiveState, ContextStore, renamedPath, renameInState } from './context-store';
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
    store: ContextStore;
    contextCommandIds: string[] = [];
    private dataQueue: Promise<unknown> = Promise.resolve();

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
                    this.app.saveLocalStorage(ACTIVE_CONTEXT_KEY, state);
                    this.refreshIndicator();
                }
            },
            path => this.app.vault.getAbstractFileByPath(path) instanceof TFile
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
    }

    /** The tabs replaced by the last switch on this device. */
    getSnapshot(): TabSnapshot | null {
        const value = this.app.loadLocalStorage(SNAPSHOT_KEY) as Partial<TabSnapshot> | null;
        return value && Array.isArray(value.tabs) && value.tabs.every(tab => typeof tab === 'object')
            ? { tabs: value.tabs, active: asActiveState(value.active) }
            : null;
    }

    setSnapshot(snapshot: TabSnapshot) {
        this.app.saveLocalStorage(SNAPSHOT_KEY, snapshot);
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

        const snapshot = this.getSnapshot();
        if (snapshot) {
            this.setSnapshot({
                tabs: snapshot.tabs.map(tab => 'file' in tab ? { file: renamedPath(tab.file, from, to) } : tab),
                active: snapshot.active && renameInState(snapshot.active, from, to)
            });
        }

        try {
            await this.store.renamePath(from, to);
        } catch (error) {
            console.error('Contexts: could not follow a rename', error);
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

        const text = name === null ? 'No context' : `Context: ${name}`;
        if (this.statusBarEl.textContent !== text) {
            // A new element, so that its animation plays on every change.
            this.statusBarEl.empty();
            this.statusBarEl.createSpan({ text, cls: 'contexts-badge' });
        }
        this.statusBarEl.toggleClass('contexts-is-active', name !== null);
    }

    /** Settings on disk, null if there are none, or undefined if they cannot be read. */
    private async readSettings(): Promise<ContextsPluginSettings | null | undefined> {
        // loadData() returns undefined for a half-synced or otherwise invalid file.
        const data = await this.loadData() as unknown;
        if (data === null) {
            return null;
        }
        return typeof data === 'object' && !Array.isArray(data) ? asSettings(data as object) : undefined;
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
                this.settings = settings;
            } else if (!this.settings) {
                this.settings = asSettings({});
                if (settings === undefined) {
                    new Notice('Could not read your saved contexts. Nothing will be saved until data.json is readable.');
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
        return this.enqueue(async () => {
            const onDisk = await this.readSettings();
            if (onDisk === undefined) {
                throw new Error('data.json cannot be read');
            }

            const current = onDisk ?? this.settings;
            const next = change(current);
            this.settings = current;

            try {
                if (next) {
                    await this.saveData(next);

                    // saveData() does not reject when writing fails, so check.
                    const written = await this.readSettings();
                    if (JSON.stringify(written) !== JSON.stringify(asSettings(next))) {
                        throw new Error('data.json was not written');
                    }
                    this.settings = next;
                }
            } finally {
                this.refresh();
            }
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
