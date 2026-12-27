import { Plugin, Notice } from 'obsidian';
import { ContextsPluginSettings, DEFAULT_SETTINGS, SavedContext } from './types';
import { ContextsSettingTab } from './settings';
import { SaveContextModal } from './modals/save-context-modal';
import { SwitchContextModal } from './modals/switch-context-modal';
import { ManageContextsModal } from './modals/manage-contexts-modal';

export default class ContextsPlugin extends Plugin {
    settings: ContextsPluginSettings;
    ribbonIconEl: HTMLElement | null = null;
    isSwitching = false;

    async onload() {
        await this.loadSettings();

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
        this.settings.savedContexts = this.settings.savedContexts.filter(c => c.name != context.name);
        await this.saveSettings();
        new Notice(`Context "${context.name}" deleted.`)
    }
}