import { SavedContext } from './types';

/** Where saved contexts live. Backed by `data.json`, so this syncs between devices. */
export interface ContextPersistence {
    read(): SavedContext[];
    write(contexts: SavedContext[]): Promise<void>;
}

/** Which context is loaded right now. Device-local, so this must not sync. */
export interface ActivePointer {
    get(): string | null;
    set(name: string | null): void;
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

        if (this.pointer.get() === name) {
            this.pointer.set(null);
        }
    }

    getActiveName(): string | null {
        return this.pointer.get();
    }

    setActive(name: string | null): void {
        this.pointer.set(name);
    }

    /**
     * The active context, or undefined if there is none. A pointer naming a
     * context that no longer exists — deleted on another device and synced
     * across — is cleared rather than reported as an error.
     */
    getActive(): SavedContext | undefined {
        const name = this.pointer.get();
        if (name === null) {
            return undefined;
        }

        const context = this.get(name);
        if (!context) {
            this.pointer.set(null);
            return undefined;
        }

        return context;
    }

    /**
     * Write a capture to an existing context on the user's behalf. Returns false
     * without writing when there is nothing to save, so that closing every tab
     * and switching cannot silently empty a saved context.
     */
    async autoSave(name: string, items: string[]): Promise<boolean> {
        if (items.length === 0 || !this.get(name)) {
            return false;
        }

        await this.upsert(name, items);
        return true;
    }
}
