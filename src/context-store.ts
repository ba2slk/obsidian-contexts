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
    }
}
