import { App, PluginSettingTab, Setting, SettingDefinitionItem } from 'obsidian';
import type ContextsPlugin from './main';
import { ManageContextsModal } from './modals/manage-contexts-modal';

export class ContextsSettingTab extends PluginSettingTab {
    plugin: ContextsPlugin;

    constructor(app: App, plugin: ContextsPlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    // Declarative settings API (Obsidian 1.13.0+) — powers the settings
    // search. `display()` below is kept as the fallback renderer for
    // Obsidian versions older than 1.13.0, which don't call this method.
    getSettingDefinitions(): SettingDefinitionItem[] {
        return [
            {
                name: 'Show ribbon icon',
                desc: 'Show the "save current context" icon in the left ribbon sidebar.',
                control: {
                    type: 'toggle',
                    key: 'showRibbonIcon',
                },
            },
            {
                type: 'group',
                heading: 'Management',
                items: [
                    {
                        name: 'Manage contexts',
                        desc: 'Manually add, view, or delete saved contexts.',
                        render: (setting) => {
                            setting.addButton(button => button
                                .setButtonText('Manage contexts')
                                .setCta()
                                .onClick(() => {
                                    new ManageContextsModal(this.app, this.plugin).open();
                                }));
                        },
                    },
                ],
            },
        ];
    }

    async setControlValue(key: string, value: unknown): Promise<void> {
        await super.setControlValue(key, value);
        if (key === 'showRibbonIcon') {
            this.plugin.refreshRibbonIcon();
        }
    }

    display(): void {
        const {containerEl} = this;
        containerEl.empty();

        new Setting(containerEl)
            .setName('Show ribbon icon')
            .setDesc('Show the "save current context" icon in the left ribbon sidebar.')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.showRibbonIcon)
                .onChange(async (value) => {
                    this.plugin.settings.showRibbonIcon = value;
                    await this.plugin.saveSettings();
                    this.plugin.refreshRibbonIcon();
                }));
                
        new Setting(containerEl)
            .setName('Management')
            .setHeading();

        new Setting(containerEl)
            .setName('Manage contexts')
            .setDesc('Manually add, view, or delete saved contexts.')
            .addButton(button => button
                .setButtonText('Manage contexts')
                .setCta()
                .onClick(() => {
                    new ManageContextsModal(this.app, this.plugin).open();
                }));
    }
}