/**
 * Minimal runtime stand-in for the Obsidian API: just enough to open the
 * plugin's modals, type into them and press their buttons. See ../helpers.ts.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

export class FakeEl {
    children: FakeEl[] = [];
    parent: FakeEl | null = null;
    text = '';
    private listeners: Record<string, ((event: any) => void)[]> = {};

    empty() { this.children = []; }
    createEl(_tag: string, options: { text?: string } = {}) {
        const child = new FakeEl();
        child.text = options.text ?? '';
        child.parent = this;
        this.children.push(child);
        return child;
    }
    createDiv(options?: { text?: string }) { return this.createEl('div', options); }
    createSpan(options?: { text?: string }) { return this.createEl('span', options); }
    visible = true;
    classes = new Set<string>();
    setAttribute() {}
    get textContent(): string { return this.text + this.children.map(child => child.textContent).join(''); }
    addClass(...names: string[]) { names.forEach(name => this.classes.add(name)); }
    removeClass(name: string) { this.classes.delete(name); }
    toggleClass(name: string, on: boolean) { if (on) this.addClass(name); else this.removeClass(name); }
    toggle(visible: boolean) { this.visible = visible; }
    setText(text: string) { this.text = text; }
    addEventListener(type: string, listener: (event: any) => void) {
        (this.listeners[type] ??= []).push(listener);
    }
    onClickEvent(listener: () => void) { this.addEventListener('click', listener); }
    /** Dispatch an event that bubbles up through the parents, as in the DOM. */
    trigger(type: string, event: any = {}) {
        (this.listeners[type] ?? []).forEach(listener => listener(event));
        this.parent?.trigger(type, event);
    }
    /** This element and everything below it. */
    flatten(): FakeEl[] { return [this, ...this.children.flatMap(child => child.flatten())]; }
}

export class Modal {
    /** Modals currently open, newest last. */
    static opened: Modal[] = [];
    contentEl = new FakeEl();

    constructor(public app: any) {}

    open() { Modal.opened.push(this); this.onOpen(); }
    close() { Modal.opened = Modal.opened.filter(modal => modal !== this); this.onClose(); }
    onOpen() {}
    onClose() {}
}

export class SettingRow extends FakeEl {
    name = '';
    onInput?: (value: string) => void;
    onToggle?: (value: boolean) => Promise<void>;
}

export class Setting {
    private row = new SettingRow();

    constructor(container: FakeEl) { container.children.push(this.row); }

    setName(name: string) { this.row.name = name; return this; }
    setDesc() { return this; }
    setHeading() { return this; }
    addButton(build: (button: any) => void) {
        const el = this.row.createEl('button');
        const button = {
            setButtonText: (text: string) => { el.text = text; return button; },
            setCta: () => button,
            setWarning: () => button,
            onClick: (listener: () => void) => { el.addEventListener('click', listener); return button; }
        };
        build(button);
        return this;
    }
    addToggle(build: (toggle: any) => void) {
        const toggle = {
            setValue: () => toggle,
            onChange: (listener: (value: boolean) => Promise<void>) => { this.row.onToggle = listener; return toggle; }
        };
        build(toggle);
        return this;
    }
    addText(build: (text: any) => void) {
        const inputEl = this.row.createEl('input');
        const text = {
            inputEl,
            setPlaceholder: () => text,
            setValue: () => text,
            onChange: (listener: (value: string) => void) => { this.row.onInput = listener; return text; }
        };
        build(text);
        return this;
    }
}

export class Notice {
    static messages: string[] = [];
    constructor(message: string) { Notice.messages.push(message); }
}

export class Plugin {
    commands: any[] = [];
    settingTab: any;

    constructor(public app: any) {}
    addRibbonIcon() { return { remove() {} }; }
    addStatusBarItem() { return new FakeEl(); }
    registerEvent() {}
    addSettingTab(tab: any) { this.settingTab = tab; }
    addCommand(command: any) { this.commands.push(command); }
    removeCommand(id: string) { this.commands = this.commands.filter(command => command.id !== id); }
    async loadData(): Promise<any> { return null; }
    async saveData(_data: any): Promise<void> {}
}

export class PluginSettingTab {
    containerEl = new FakeEl();
    constructor(public app: any, _plugin: any) {}
}
export class TFile { path = ''; name = ''; }
export class TFolder { path = ''; name = ''; parent: TFolder | null = null; children: (TFile | TFolder)[] = []; }
export class WorkspaceWindow {}
export class FileView { file: TFile | null = null; getViewType() { return 'markdown'; } }

export const Platform = { isMobile: false };
export const normalizePath = (path: string) => path;
