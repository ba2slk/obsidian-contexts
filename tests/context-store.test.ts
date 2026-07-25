import { describe, it, expect } from 'vitest';
import { ContextStore, ContextPersistence, ActivePointer } from '../src/context-store';
import { SavedContext } from '../src/types';

function makeStore(initial: SavedContext[] = [], active: string | null = null) {
    let contexts = [...initial];
    let pointer = active;

    const persistence: ContextPersistence = {
        read: () => contexts,
        write: async (next) => { contexts = next; }
    };
    const activePointer: ActivePointer = {
        get: () => pointer,
        set: (name) => { pointer = name; }
    };

    return {
        store: new ContextStore(persistence, activePointer),
        contexts: () => contexts,
        pointer: () => pointer
    };
}

describe('ContextStore CRUD', () => {
    it('appends a context with a new name', async () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }]);

        await h.store.upsert('B', ['b.md']);

        expect(h.contexts()).toEqual([
            { name: 'A', items: ['a.md'] },
            { name: 'B', items: ['b.md'] }
        ]);
    });

    it('replaces a context with an existing name instead of duplicating it', async () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }]);

        await h.store.upsert('A', ['a.md', 'b.md']);

        expect(h.contexts()).toEqual([{ name: 'A', items: ['a.md', 'b.md'] }]);
    });

    it('keeps a replaced context in its original position', async () => {
        const h = makeStore([
            { name: 'A', items: ['a.md'] },
            { name: 'B', items: ['b.md'] },
            { name: 'C', items: ['c.md'] }
        ]);

        await h.store.upsert('B', ['z.md']);

        expect(h.contexts().map(c => c.name)).toEqual(['A', 'B', 'C']);
    });

    it('copies the items array so later mutation of the caller\'s array does not leak in', async () => {
        const h = makeStore();
        const items = ['a.md'];

        await h.store.upsert('A', items);
        items.push('b.md');

        expect(h.contexts()[0].items).toEqual(['a.md']);
    });

    it('removes a context by name', async () => {
        const h = makeStore([
            { name: 'A', items: ['a.md'] },
            { name: 'B', items: ['b.md'] }
        ]);

        await h.store.delete('A');

        expect(h.contexts()).toEqual([{ name: 'B', items: ['b.md'] }]);
    });

    it('returns a context by name and undefined for an unknown name', () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }]);

        expect(h.store.get('A')).toEqual({ name: 'A', items: ['a.md'] });
        expect(h.store.get('nope')).toBeUndefined();
    });
});
