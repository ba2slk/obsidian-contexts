import { Plugin, Notice } from 'obsidian';
import { ContextsPluginSettings, DEFAULT_SETTINGS, SavedContext } from './types';
import { ContextsSettingTab } from './settings';
import { SaveContextModal } from './modals/save-context-modal';
import { SwitchContextModal } from './modals/switch-context-modal';
import { ManageContextsModal } from './modals/manage-contexts-modal';
import { ContextStore } from './context-store';
import { updateCurrentContext } from './actions';

const ACTIVE_CONTEXT_KEY = 'contexts:active';

export default class ContextsPlugin extends Plugin {
    settings: ContextsPluginSettings;
    ribbonIconEl: HTMLElement | null = null;
    isSwitching = false;
    store: ContextStore;

    async onload() {
        await this.loadSettings();

        this.store = new ContextStore(
            {
                read: () => this.settings.savedContexts,
                write: async (contexts) => {
                    this.settings.savedContexts = contexts;
                    await this.saveSettings();
                }
            },
            {
                get: () => this.app.loadLocalStorage(ACTIVE_CONTEXT_KEY) as string | null,
                set: (name) => { this.app.saveLocalStorage(ACTIVE_CONTEXT_KEY, name); }
            }
        );

        this.refreshRibbonIcon();

        this.addSettingTab(new ContextsSettingTab(this.app, this));

        this.addCommand({
            id: 'save-context',
            name: 'Save current context',
            callback: () => {
                new SaveContextModal(this.app, this).open();
            }
        });

        this.addCommand({
            id: 'update-current-context',
            name: 'Update current context',
            callback: () => {
                void updateCurrentContext(this);
            }
        });

        this.addCommand({
            id: 'switch-context',
            name: 'Switch context',
            callback: () => {
                new SwitchContextModal(this.app, this).open();
            }
        });
        
        this.addCommand({
            id: 'manage-context',
            name: 'Manage context',
            callback: () => {
                new ManageContextsModal(this.app, this).open();
            }
        })
    }

    onunload() {

    }

    // data.json changed on disk, usually through sync. Without a reload, the next
    // save would write our stale list back over contexts from other devices.
    async onExternalSettingsChange() {
        await this.loadSettings();
        this.refreshRibbonIcon();
    }

    async loadSettings() {
        this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<ContextsPluginSettings>);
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