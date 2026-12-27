import { SavedContext } from './types';

/** Where saved contexts live. Backed by `data.json`, so this syncs between devices. */
export interface ContextPersistence {
    read(): SavedContext[];
    /**
     * Apply `change` to the latest list on disk and write the result. Returning
     * null writes nothing. Rejects if the list could not be read or written.
     */
    update(change: (contexts: SavedContext[]) => SavedContext[] | null): Promise<void>;
}

export interface ActiveState {
    name: string;
    /** The saved list as it was when this device loaded or last saved it. */
    loaded: string[];
    /**
     * Files of `loaded` that are not open for a reason other than the user
     * closing them: not synced yet, deleted, or not supported on this device.
     * Saving the open tabs must not drop them.
     */
    unopened: string[];
}

/** Which context is loaded right now. Device-local, so this must not sync. */
export interface ActivePointer {
    get(): ActiveState | null;
    set(state: ActiveState | null): void;
}

/** How the open tabs relate to the active context. See docs/adr/0001. */
export type ActiveStatus = 'none' | 'clean' | 'conflict' | 'unrelated' | 'changed';

/** `conflict`: the list on disk is not the expected one. `gone`: the context does not exist. */
export type SaveResult = 'saved' | 'conflict' | 'gone';

const sameList = (a: string[], b: string[]) =>
    a.length === b.length && a.every((path, index) => path === b[index]);

/** `path` after `from` was renamed to `to`, where `from` may be a parent folder. */
export function renamedPath(path: string, from: string, to: string): string {
    return path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
}

export function renameInContexts(contexts: SavedContext[], from: string, to: string): SavedContext[] {
    return contexts.map(context => ({ ...context, items: context.items.map(path => renamedPath(path, from, to)) }));
}

export function renameInState(state: ActiveState, from: string, to: string): ActiveState {
    const rename = (path: string) => renamedPath(path, from, to);
    return { name: state.name, loaded: state.loaded.map(rename), unopened: state.unopened.map(rename) };
}

export interface FileLookup {
    exists(path: string): boolean;
    /** Open in a pop-out window, so missing from the main window but not closed. */
    isInPopout(path: string): boolean;
}

export class ContextStore {
    constructor(
        private readonly persistence: ContextPersistence,
        private readonly pointer: ActivePointer,
        private readonly files: FileLookup
    ) {}

    list(): SavedContext[] {
        return this.persistence.read();
    }

    get(name: string): SavedContext | undefined {
        return this.list().find(context => context.name === name);
    }

    /**
     * Save `items` under `name`, provided the list on disk is still `expected`
     * (null: the context does not exist yet).
     */
    async save(name: string, items: string[], expected: string[] | null): Promise<SaveResult> {
        return this.replace(name, expected, () => items);
    }

    async delete(name: string): Promise<void> {
        await this.persistence.update(contexts => contexts.filter(context => context.name !== name));

        if (this.pointer.get()?.name === name) {
            this.pointer.set(null);
        }
    }

    /** Record that the open tabs now show context `name`, whose saved list is `loaded`. */
    setActive(name: string, loaded: string[], unopened: string[] = []): void {
        this.pointer.set({ name, loaded: [...loaded], unopened: loaded.filter(path => unopened.includes(path)) });
    }

    /**
     * The active context, or undefined if there is none. The pointer is kept if
     * its context is missing, because the list may only be out of date for now.
     */
    getActive(): SavedContext | undefined {
        const state = this.pointer.get();
        return state ? this.get(state.name) : undefined;
    }

    getActiveState(): ActiveState | null {
        return this.getActive() ? this.pointer.get() : null;
    }

    setActiveState(state: ActiveState | null): void {
        this.pointer.set(state);
    }

    /** Whether the user could have closed `path`, so that saving without it drops it. */
    private isClosable(path: string, state: ActiveState): boolean {
        return !state.unopened.includes(path) && this.files.exists(path) && !this.files.isInPopout(path);
    }

    /**
     * Remember which files of the active context are missing from the vault.
     * Obsidian closes their tabs, which must not look like the user closing them
     * once the files come back.
     */
    markMissing(): void {
        const state = this.pointer.get();
        if (!state) {
            return;
        }

        const unopened = state.loaded.filter(path => state.unopened.includes(path) || !this.files.exists(path));
        if (!sameList(unopened, state.unopened)) {
            this.pointer.set({ ...state, unopened });
        }
    }

    /** Once a file has been open here, closing it is the user's choice again. */
    markOpened(path: string): void {
        const state = this.pointer.get();
        if (state?.unopened.includes(path)) {
            this.pointer.set({ ...state, unopened: state.unopened.filter(other => other !== path) });
        }
    }

    /** Whether the open tabs show exactly the files of `list` that this device can open. */
    private shows(open: string[], list: string[], state: ActiveState): boolean {
        return sameList(open, list.filter(path =>
            open.includes(path) || this.isClosable(path, state)));
    }

    /** Whether loading the active context again would bring back exactly the open tabs. */
    isSaved(open: string[]): boolean {
        const context = this.getActive();
        const state = this.pointer.get();
        return !!context && !!state && this.shows(open, context.items, state);
    }

    /** Whether saving `open` would overwrite an edit that this device has not loaded. */
    wouldOverwriteEdit(open: string[]): boolean {
        const context = this.getActive();
        const state = this.pointer.get();
        return !!context && !!state
            && !sameList(context.items, state.loaded)
            && !this.isSaved(open);
    }

    /** Compare the open tabs with what this device loaded. The first match wins. */
    getStatus(open: string[]): ActiveStatus {
        const context = this.getActive();
        const state = this.pointer.get();
        if (!context || !state) {
            return 'none';
        }

        if (this.shows(open, state.loaded, state) || this.isSaved(open)) {
            return 'clean';
        }
        if (this.wouldOverwriteEdit(open)) {
            return 'conflict';
        }

        // Closing tabs is normal use. Closing most of them and opening others
        // looks like different work that happens to share a file.
        const opened = state.loaded.filter(path => open.includes(path) || this.isClosable(path, state));
        const left = opened.filter(path => open.includes(path)).length;
        const added = open.some(path => !state.loaded.includes(path));
        return left === 0 || (added && left * 2 < opened.length) ? 'unrelated' : 'changed';
    }

    /**
     * Write the open tabs to the active context, provided its list on disk is
     * still `expected`. Files the user did not close keep their place.
     */
    async saveCapture(open: string[], expected: string[]): Promise<SaveResult> {
        const state = this.pointer.get();
        if (!state || open.length === 0) {
            return 'gone';
        }

        let merged: string[] = [];
        const result = await this.replace(state.name, expected, current => {
            merged = [...open];
            current.forEach((path, index) => {
                if (!merged.includes(path) && !this.isClosable(path, state)) {
                    merged.splice(index, 0, path);
                }
            });
            return merged;
        });

        if (result === 'saved') {
            this.setActive(state.name, merged, merged.filter(path =>
                state.unopened.includes(path) ? !open.includes(path) : !this.files.exists(path)));
        }
        return result;
    }

    /** Follow a renamed or moved file or folder in what this device remembers. */
    renameInActive(from: string, to: string): void {
        const state = this.pointer.get();
        if (state) {
            this.pointer.set(renameInState(state, from, to));
        }
    }

    private async replace(
        name: string,
        expected: string[] | null,
        build: (current: string[]) => string[]
    ): Promise<SaveResult> {
        let result: SaveResult = 'saved';

        await this.persistence.update(contexts => {
            const current = contexts.find(context => context.name === name);
            if (!current && expected) {
                result = 'gone';
                return null;
            }
            if (current && !(expected && sameList(current.items, expected))) {
                result = 'conflict';
                return null;
            }

            const items = [...build(current?.items ?? [])];
            if (!current) {
                return [...contexts, { name, items }];
            }
            return sameList(items, current.items)
                ? null
                : contexts.map(context => context === current ? { ...context, items } : context);
        });

        return result;
    }
}
