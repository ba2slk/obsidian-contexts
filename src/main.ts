import { Plugin, Notice, Platform } from 'obsidian';
import { ContextsPluginSettings, DEFAULT_SETTINGS, SavedContext } from './types';
import { ContextsSettingTab } from './settings';
import { SaveContextModal } from './modals/save-context-modal';
import { TabSnapshot } from './actions';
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

export default class ContextsPlugin extends Plugin {
    settings: ContextsPluginSettings;
    ribbonIconEl: HTMLElement | null = null;
    statusBarEl: HTMLElement | null = null;
    isSwitching = false;
    store: ContextStore;
    contextCommandIds: string[] = [];

    async onload() {
        await this.loadSettings();

        this.store = new ContextStore(
            {
                read: () => this.settings.savedContexts,
                write: async (contexts) => {
                    const before = this.settings.savedContexts;
                    this.settings.savedContexts = contexts;
                    try {
                        await this.saveSettings();
                    } catch (error) {
                        this.settings.savedContexts = before;
                        throw error;
                    }
                    refreshContextCommands(this);
                    this.refreshStatusBar();
                }
            },
            {
                get: () => asActiveState(this.app.loadLocalStorage(ACTIVE_CONTEXT_KEY)),
                set: (state) => {
                    this.app.saveLocalStorage(ACTIVE_CONTEXT_KEY, state);
                    this.refreshStatusBar();
                }
            }
        );

        this.refreshRibbonIcon();

        this.addSettingTab(new ContextsSettingTab(this.app, this));

        registerStaticCommands(this);
        refreshContextCommands(this);

        // Obsidian mobile has no status bar.
        if (!Platform.isMobile) {
            this.statusBarEl = this.addStatusBarItem();
            this.refreshStatusBar();
        }

        this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
            void this.followRename(oldPath, file.path);
        }));
    }

    onunload() {

    }

    // data.json changed on disk, usually through sync. Without a reload, the next
    // save would write our stale list back over contexts from other devices.
    async onExternalSettingsChange() {
        await this.loadSettings();
        this.refreshRibbonIcon();
        refreshContextCommands(this);
        this.refreshStatusBar();
    }

    /** The tabs replaced by the last switch on this device. */
    getSnapshot(): TabSnapshot | null {
        const value = this.app.loadLocalStorage(SNAPSHOT_KEY) as Partial<TabSnapshot> | null;
        return value && Array.isArray(value.tabs) ? { tabs: value.tabs, active: asActiveState(value.active) } : null;
    }

    setSnapshot(snapshot: TabSnapshot) {
        this.app.saveLocalStorage(SNAPSHOT_KEY, snapshot);
    }

    async followRename(from: string, to: string) {
        const snapshot = this.getSnapshot();
        if (snapshot) {
            this.setSnapshot({
                tabs: snapshot.tabs.map(path => renamedPath(path, from, to)),
                active: snapshot.active && renameInState(snapshot.active, from, to)
            });
        }

        try {
            await this.store.renamePath(from, to);
        } catch (error) {
            console.error('Contexts: could not follow a rename', error);
        }
    }

    refreshStatusBar() {
        const active = this.store.getActive();
        this.statusBarEl?.setText(active ? `Context: ${active.name}` : '');
        this.statusBarEl?.toggle(!!active);
    }

    async loadSettings() {
        this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<ContextsPluginSettings>);
        // A damaged data.json must not stop the plugin from loading.
        if (!Array.isArray(this.settings.savedContexts)) {
            this.settings.savedContexts = [];
        }
    }

    async saveSettings() {
        await this.saveData(this.settings);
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
        await this.store.delete(context.name);
        new Notice(`Context "${context.name}" deleted.`);
    }
}