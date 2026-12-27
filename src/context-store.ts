import { SavedContext } from './types';

/** Where saved contexts live. Backed by `data.json`, so this syncs between devices. */
export interface ContextPersistence {
    read(): SavedContext[];
    write(contexts: SavedContext[]): Promise<void>;
}

export interface ActiveState {
    name: string;
    /** The saved list as it was when this device loaded or last saved it. */
    loaded: string[];
    /**
     * Files of `loaded` that could not be opened, often because they have not
     * synced to this device yet. The user never closed them, so saving the open
     * tabs must not drop them.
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

const sameList = (a: string[], b: string[]) =>
    a.length === b.length && a.every((path, index) => path === b[index]);

/** `path` after `from` was renamed to `to`, where `from` may be a parent folder. */
export function renamedPath(path: string, from: string, to: string): string {
    return path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
}

export function renameInState(state: ActiveState, from: string, to: string): ActiveState {
    const rename = (path: string) => renamedPath(path, from, to);
    return { name: state.name, loaded: state.loaded.map(rename), unopened: state.unopened.map(rename) };
}

export class ContextStore {
    constructor(
        private readonly persistence: ContextPersistence,
        private readonly pointer: ActivePointer
    ) {}

    list(): SavedContext[] {
        return this.persistence.read();
    }

    get(name: string): SavedContext | undefined {
        return this.list().find(context => context.name === name);
    }

    async upsert(name: string, items: string[]): Promise<void> {
        const contexts = [...this.list()];
        const entry: SavedContext = { name, items: [...items] };
        const index = contexts.findIndex(context => context.name === name);

        if (index === -1) {
            contexts.push(entry);
        } else {
            contexts[index] = entry;
        }

        await this.persistence.write(contexts);
    }

    async delete(name: string): Promise<void> {
        await this.persistence.write(this.list().filter(context => context.name !== name));

        if (this.pointer.get()?.name === name) {
            this.pointer.set(null);
        }
    }

    /** Record that the open tabs now show context `name`, whose saved list is `loaded`. */
    setActive(name: string, loaded: string[], unopened: string[] = []): void {
        this.pointer.set({ name, loaded: [...loaded], unopened: [...unopened] });
    }

    getActiveState(): ActiveState | null {
        return this.getActive() ? this.pointer.get() : null;
    }

    setActiveState(state: ActiveState | null): void {
        this.pointer.set(state);
    }

    /** Whether the active context was saved elsewhere since this device loaded it. */
    changedElsewhere(): boolean {
        const context = this.getActive();
        const state = this.pointer.get();
        return !!context && !!state && !sameList(context.items, state.loaded);
    }

    /** Compare the open tabs with what this device loaded. The first match wins. */
    getStatus(open: string[]): ActiveStatus {
        const state = this.getActiveState();
        if (!state) {
            return 'none';
        }

        const opened = state.loaded.filter(path => !state.unopened.includes(path));
        if (sameList(open, opened)) {
            return 'clean';
        }
        if (this.changedElsewhere()) {
            return 'conflict';
        }
        return opened.some(path => open.includes(path)) ? 'changed' : 'unrelated';
    }

    /** Follow a renamed or moved file or folder in every list. */
    async renamePath(from: string, to: string): Promise<void> {
        const state = this.pointer.get();
        if (state) {
            this.pointer.set(renameInState(state, from, to));
        }

        const contexts = this.list();
        if (contexts.some(context => context.items.some(path => renamedPath(path, from, to) !== path))) {
            await this.persistence.write(contexts.map(context => ({
                ...context,
                items: context.items.map(path => renamedPath(path, from, to))
            })));
        }
    }

    /**
     * The active context, or undefined if there is none. A pointer naming a
     * context that no longer exists — deleted on another device and synced
     * across — is cleared rather than reported as an error.
     */
    getActive(): SavedContext | undefined {
        const state = this.pointer.get();
        if (!state) {
            return undefined;
        }

        const context = this.get(state.name);
        if (!context) {
            this.pointer.set(null);
            return undefined;
        }

        return context;
    }

    /**
     * Write the open tabs to an existing context without asking. Files that were
     * never opened on this device keep their place in the list. Returns false
     * without writing when there is nothing to save, so that closing every tab
     * and switching cannot silently empty a saved context.
     */
    async saveCapture(name: string, items: string[]): Promise<boolean> {
        const context = this.get(name);
        if (items.length === 0 || !context) {
            return false;
        }

        const state = this.pointer.get();
        const unopened = state?.name === name
            ? context.items.filter(path => state.unopened.includes(path) && !items.includes(path))
            : [];

        const merged = [...items];
        context.items.forEach((path, index) => {
            if (unopened.includes(path)) {
                merged.splice(index, 0, path);
            }
        });

        await this.upsert(name, merged);

        if (state?.name === name) {
            this.setActive(name, merged, unopened);
        }
        return true;
    }
}
