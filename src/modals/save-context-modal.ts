import { App, Modal, Notice, Setting } from 'obsidian';
import type ContextsPlugin from '../main';
import { saveContextAs } from '../actions';
import { captureOpenFiles } from '../workspace-io';

export class SaveContextModal extends Modal {
    plugin: ContextsPlugin;
    
    constructor(app: App, plugin: ContextsPlugin) {
        super(app);
        this.plugin = plugin;
    }

    onOpen() {
        const {contentEl} = this;
        let contextName = '';

        new Setting(contentEl)
            .setName('Save current context')
            .setHeading();
        
        const saveAndClose = async () => {
            const name = contextName.trim();
            if (!name) {
                new Notice("Please enter a context name.");
                return;
            }

            const getItems = () => captureOpenFiles(this.app);
            if (getItems().length === 0) {
                new Notice("No open files to save.");
                return;
            }

            await saveContextAs(this.plugin, name, getItems, items => {
                this.plugin.store.setActive(name, items);
                new Notice(`Context "${name}" saved with ${items.length} items.`);
                this.close();
            });
        };

        new Setting(contentEl)
            .setName('Context name')
            .addText(text => text
                .setPlaceholder('e.g., coding, reading...')
                .onChange(value => contextName = value)
                .inputEl.addEventListener('keydown', (e: KeyboardEvent) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        void saveAndClose();
                    }
                })
            );

        new Setting(contentEl)
            .addButton(button => button
                .setButtonText('Save')
                .setCta()
                .onClick(() => void saveAndClose()));
    }

    onClose() {
        const {contentEl} = this;
        contentEl.empty();
    }
}