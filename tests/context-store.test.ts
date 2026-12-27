import { describe, it, expect } from 'vitest';
import { ContextStore, ContextPersistence, ActivePointer, ActiveState } from '../src/context-store';
import { SavedContext } from '../src/types';

function makeStore(initial: SavedContext[] = [], active: string | null = null, unopened: string[] = []) {
    let contexts = [...initial];
    let pointer: ActiveState | null = active === null
        ? null
        : { name: active, loaded: initial.find(c => c.name === active)?.items ?? [], unopened };

    const persistence: ContextPersistence = {
        read: () => contexts,
        write: async (next) => { contexts = next; }
    };
    const activePointer: ActivePointer = {
        get: () => pointer,
        set: (state) => { pointer = state; }
    };

    return {
        store: new ContextStore(persistence, activePointer),
        contexts: () => contexts,
        pointer: () => pointer?.name ?? null,
        unopened: () => pointer?.unopened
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

describe('ContextStore active pointer', () => {
    it('resolves the active context by name', () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }], 'A');

        expect(h.store.getActive()).toEqual({ name: 'A', items: ['a.md'] });
    });

    it('returns undefined when no context is active', () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }], null);

        expect(h.store.getActive()).toBeUndefined();
    });

    it('clears a pointer that names a context which no longer exists', () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }], 'deleted-elsewhere');

        expect(h.store.getActive()).toBeUndefined();
        expect(h.pointer()).toBeNull();
    });

    it('clears the pointer when the active context is deleted', async () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }], 'A');

        await h.store.delete('A');

        expect(h.pointer()).toBeNull();
    });

    it('leaves the pointer alone when a different context is deleted', async () => {
        const h = makeStore([
            { name: 'A', items: ['a.md'] },
            { name: 'B', items: ['b.md'] }
        ], 'A');

        await h.store.delete('B');

        expect(h.pointer()).toBe('A');
    });
});

describe('ContextStore.saveCapture', () => {
    it('writes the items and reports success', async () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }], 'A');

        const saved = await h.store.saveCapture('A', ['x.md', 'y.md']);

        expect(saved).toBe(true);
        expect(h.contexts()).toEqual([{ name: 'A', items: ['x.md', 'y.md'] }]);
    });

    it('refuses to overwrite a context with an empty capture', async () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }], 'A');

        const saved = await h.store.saveCapture('A', []);

        expect(saved).toBe(false);
        expect(h.contexts()).toEqual([{ name: 'A', items: ['a.md'] }]);
    });

    it('refuses to write to a context that no longer exists', async () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }], 'A');

        const saved = await h.store.saveCapture('gone', ['x.md']);

        expect(saved).toBe(false);
        expect(h.contexts()).toEqual([{ name: 'A', items: ['a.md'] }]);
    });

    it('keeps files that never opened on this device, in their original place', async () => {
        const h = makeStore([{ name: 'A', items: ['a', 'late', 'b', 'closed'] }], 'A', ['late']);

        await h.store.saveCapture('A', ['a', 'b', 'new']);

        expect(h.contexts()[0].items).toEqual(['a', 'late', 'b', 'new']);
        expect(h.unopened()).toEqual(['late']);
    });

    it('treats a file as closable once it has been open', async () => {
        const h = makeStore([{ name: 'A', items: ['a', 'late'] }], 'A', ['late']);

        await h.store.saveCapture('A', ['a', 'late']);
        await h.store.saveCapture('A', ['a']);

        expect(h.contexts()[0].items).toEqual(['a']);
    });
});

describe('ContextStore.getStatus', () => {
    const load = (unopened: string[] = []) => makeStore([{ name: 'A', items: ['a', 'b'] }], 'A', unopened);

    it('compares the open tabs with the files opened on load', () => {
        expect(load().store.getStatus(['a', 'b'])).toBe('clean');
        expect(load(['b']).store.getStatus(['a'])).toBe('clean');
        expect(load().store.getStatus(['b', 'a'])).toBe('changed');
        expect(load().store.getStatus(['a', 'x'])).toBe('changed');
        expect(load().store.getStatus(['x'])).toBe('unrelated');
        expect(makeStore([{ name: 'A', items: ['a'] }]).store.getStatus(['a'])).toBe('none');
    });

    it('reports a conflict only when both sides changed', async () => {
        const h = load();
        await h.store.upsert('A', ['a', 'c']);

        expect(h.store.changedElsewhere()).toBe(true);
        expect(h.store.getStatus(['a', 'b'])).toBe('clean');
        expect(h.store.getStatus(['a', 'x'])).toBe('conflict');
        expect(h.store.getStatus(['x'])).toBe('conflict');
    });

    it('is clean again after saving, including with unopened files', async () => {
        const h = load(['b']);
        await h.store.saveCapture('A', ['a', 'x']);

        expect(h.contexts()[0].items).toEqual(['a', 'b', 'x']);
        expect(h.store.getStatus(['a', 'x'])).toBe('clean');
    });
});
