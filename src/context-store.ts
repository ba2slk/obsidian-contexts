import { SavedContext } from './types';

/** Where saved contexts live. Backed by `data.json`, so this syncs between devices. */
export interface ContextPersistence {
    read(): SavedContext[];
    write(contexts: SavedContext[]): Promise<void>;
}

export interface ActiveState {
    name: string;
    /**
     * Files of the context that could not be opened when it was loaded, often
     * because they have not synced to this device yet. The user never closed
     * them, so saving the open tabs must not drop them.
     */
    unopened: string[];
}

/** Which context is loaded right now. Device-local, so this must not sync. */
export interface ActivePointer {
    get(): ActiveState | null;
    set(state: ActiveState | null): void;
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

    setActive(name: string, unopened: string[] = []): void {
        this.pointer.set({ name, unopened });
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
            this.setActive(name, unopened);
        }
        return true;
    }
}
