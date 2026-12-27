import { App, Modal, Setting } from 'obsidian';
import type ContextsPlugin from '../main';
import { switchToContext } from '../actions';

export class SwitchContextModal extends Modal {
    plugin: ContextsPlugin;

    constructor(app: App, plugin: ContextsPlugin) {
        super(app);
        this.plugin = plugin;
    }

    onOpen() {
        const {contentEl} = this;

        new Setting(contentEl)
            .setName('Switch context')
            .setHeading();

        const activeName = this.plugin.store.getActive()?.name ?? null;

        this.plugin.store.list().forEach(context => {
            const summary = `${context.items.length} items`;

            new Setting(contentEl)
                .setName(context.name)
                .setDesc(context.name === activeName ? `${summary} · current` : summary)
                .addButton(button => button
                    .setButtonText('Switch')
                    .setCta()
                    .onClick(() => {
                        void (async () => {
                            // Resolve by name at call time, same as the per-context
                            // hotkey commands: the context may have been deleted or
                            // rewritten since this modal was opened.
                            const target = this.plugin.store.get(context.name);
                            if (target && await switchToContext(this.plugin, target)) {
                                this.close();
                            }
                        })();
                    })
                )
                .addButton(button => button
                    .setButtonText('✕')
                    .onClick(()=>{
                        void (async () => {
                            await this.plugin.deleteContext(context);
                            contentEl.empty();
                            this.onOpen();
                        })();
                    })
                )
        });
    }

    onClose() {
        const {contentEl} = this;
        contentEl.empty();
    }
}
