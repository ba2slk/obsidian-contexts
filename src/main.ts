import { Plugin, Notice } from 'obsidian';
import { ContextsPluginSettings, DEFAULT_SETTINGS, SavedContext } from './types';
import { ContextsSettingTab } from './settings';
import { SaveContextModal } from './modals/save-context-modal';
import { ActiveState, ContextStore } from './context-store';
import { registerStaticCommands, refreshContextCommands } from './commands';

const ACTIVE_CONTEXT_KEY = 'contexts:active';

export default class ContextsPlugin extends Plugin {
    settings: ContextsPluginSettings;
    ribbonIconEl: HTMLElement | null = null;
    isSwitching = false;
    store: ContextStore;
    contextCommandIds: string[] = [];

    async onload() {
        await this.loadSettings();

        this.store = new ContextStore(
            {
                read: () => this.settings.savedContexts,
                write: async (contexts) => {
                    this.settings.savedContexts = contexts;
                    await this.saveSettings();
                    refreshContextCommands(this);
                }
            },
            {
                get: () => this.app.loadLocalStorage(ACTIVE_CONTEXT_KEY) as ActiveState | null,
                set: (state) => { this.app.saveLocalStorage(ACTIVE_CONTEXT_KEY, state); }
            }
        );

        this.refreshRibbonIcon();

        this.addSettingTab(new ContextsSettingTab(this.app, this));

        registerStaticCommands(this);
        refreshContextCommands(this);
    }

    onunload() {

    }

    // data.json changed on disk, usually through sync. Without a reload, the next
    // save would write our stale list back over contexts from other devices.
    async onExternalSettingsChange() {
        await this.loadSettings();
        this.refreshRibbonIcon();
        refreshContextCommands(this);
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