import { App, Modal, Notice, Setting } from 'obsidian';
import type ContextsPlugin from '../main';
import { ConfirmOverwriteModal } from './confirm-overwrite-modal';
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
            if (!contextName) {
                new Notice("Please enter a context name.");
                return;
            }

            const items = captureOpenFiles(this.app);

            if (items.length === 0) {
                new Notice("No open files to save.");
                return;
            }

            const executeSave = async () => {
                await this.plugin.store.upsert(contextName, items);
                this.plugin.store.setActive(contextName, items);

                new Notice(`Context "${contextName}" saved with ${items.length} items.`);
                this.close();
            };

            const exists = this.plugin.store.get(contextName) !== undefined;

            if (exists) {
                new ConfirmOverwriteModal(this.app, contextName, () => {
                    void executeSave();
                }).open();
            } else {
                await executeSave();
            }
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