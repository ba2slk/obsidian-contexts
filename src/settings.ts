import { App, Notice, PluginSettingTab, Setting } from 'obsidian';
import type ContextsPlugin from './main';
import { ContextsPluginSettings } from './types';
import { ManageContextsModal } from './modals/manage-contexts-modal';

export class ContextsSettingTab extends PluginSettingTab {
    plugin: ContextsPlugin;

    constructor(app: App, plugin: ContextsPlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    private async save(change: Partial<ContextsPluginSettings>) {
        try {
            await this.plugin.updateSettings(settings => ({ ...settings, ...change }));
        } catch (error) {
            console.error('Contexts: could not save settings', error);
            new Notice('Could not save this setting.');
            this.display();
        }
    }

    private async replaceFile() {
        try {
            const copy = await this.plugin.startOver();
            new Notice(`Saving works again. The old file is now ${copy}.`);
        } catch (error) {
            console.error('Contexts: could not replace data.json', error);
            if (this.plugin.isDataUnreadable) {
                new Notice('Could not replace the file.');
            }
        }
        this.display();
    }

    display(): void {
        const {containerEl} = this;
        containerEl.empty();

        if (this.plugin.isDataUnreadable) {
            const count = this.plugin.settings.savedContexts.length;
            new Setting(containerEl)
                .setName('Your saved contexts cannot be read')
                .setDesc('Nothing is saved until this is solved. If the file is still syncing, wait and open this page again. '
                    + `Otherwise you can replace it with the ${count} contexts in memory. A copy of the old file is kept.`)
                .addButton(button => button
                    .setButtonText('Replace file')
                    .setWarning()
                    .onClick(() => void this.replaceFile()));
        }

        new Setting(containerEl)
            .setName('Show ribbon icon')
            .setDesc('Show the "save current context" icon in the left ribbon sidebar.')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.showRibbonIcon)
                .onChange(value => this.save({ showRibbonIcon: value })));

        new Setting(containerEl)
            .setName('Auto-save on switch')
            .setDesc('Save the current context before switching away from it.')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.autoSaveOnSwitch)
                .onChange(value => this.save({ autoSaveOnSwitch: value })));

        new Setting(containerEl)
            .setName('Highlight active context')
            .setDesc('Draw a line above the editor while you are in a context.')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.highlightActiveContext)
                .onChange(value => this.save({ highlightActiveContext: value })));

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