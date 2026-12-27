import { describe, it, expect } from 'vitest';
import { ContextStore, ContextPersistence, ActivePointer, ActiveState } from '../src/context-store';
import { SavedContext } from '../src/types';

function makeStore(initial: SavedContext[] = [], active: string | null = null, unopened: string[] = []) {
    let contexts = [...initial];
    const missing = new Set<string>();
    let pointer: ActiveState | null = active === null
        ? null
        : { name: active, loaded: initial.find(c => c.name === active)?.items ?? [], unopened };

    const persistence: ContextPersistence = {
        read: () => contexts,
        update: async (change) => { contexts = change(contexts) ?? contexts; }
    };
    const activePointer: ActivePointer = {
        get: () => pointer,
        set: (state) => { pointer = state; }
    };

    return {
        store: new ContextStore(persistence, activePointer, {
            exists: path => !missing.has(path),
            isInPopout: () => false
        }),
        contexts: () => contexts,
        missing,
        pointer: () => pointer?.name ?? null,
        unopened: () => pointer?.unopened
    };
}

describe('ContextStore CRUD', () => {
    it('appends a context with a new name', async () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }]);

        await h.store.save('B', ['b.md'], null);

        expect(h.contexts()).toEqual([
            { name: 'A', items: ['a.md'] },
            { name: 'B', items: ['b.md'] }
        ]);
    });

    it('replaces a context with an existing name instead of duplicating it', async () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }]);

        await h.store.save('A', ['a.md', 'b.md'], ['a.md']);

        expect(h.contexts()).toEqual([{ name: 'A', items: ['a.md', 'b.md'] }]);
    });

    it('keeps a replaced context in its original position', async () => {
        const h = makeStore([
            { name: 'A', items: ['a.md'] },
            { name: 'B', items: ['b.md'] },
            { name: 'C', items: ['c.md'] }
        ]);

        await h.store.save('B', ['z.md'], ['b.md']);

        expect(h.contexts().map(c => c.name)).toEqual(['A', 'B', 'C']);
    });

    it('copies the items array so later mutation of the caller\'s array does not leak in', async () => {
        const h = makeStore();
        const items = ['a.md'];

        await h.store.save('A', items, null);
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

    it('has no active context while it is missing from the list, but keeps the pointer', () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }], 'missing-for-now');

        expect(h.store.getActive()).toBeUndefined();
        expect(h.pointer()).toBe('missing-for-now');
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

describe('ContextStore.save', () => {
    it('refuses to write over a list other than the expected one', async () => {
        const h = makeStore([{ name: 'A', items: ['new'] }]);

        expect(await h.store.save('A', ['x'], ['old'])).toBe('conflict');
        expect(await h.store.save('A', ['x'], null)).toBe('conflict');
        expect(await h.store.save('B', ['x'], ['old'])).toBe('gone');
        expect(h.contexts()).toEqual([{ name: 'A', items: ['new'] }]);
    });
});

describe('ContextStore.saveCapture', () => {
    it('writes the open tabs to the active context', async () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }], 'A');

        expect(await h.store.saveCapture(['x.md', 'y.md'], ['a.md'])).toBe('saved');
        expect(h.contexts()).toEqual([{ name: 'A', items: ['x.md', 'y.md'] }]);
    });

    it('never empties a context or recreates a deleted one', async () => {
        const h = makeStore([{ name: 'A', items: ['a.md'] }], 'A');
        expect(await h.store.saveCapture([], ['a.md'])).toBe('gone');
        expect(h.contexts()).toEqual([{ name: 'A', items: ['a.md'] }]);

        const deleted = makeStore([], 'A');
        expect(await deleted.store.saveCapture(['x.md'], ['a.md'])).toBe('gone');
        expect(deleted.contexts()).toEqual([]);
    });

    it('keeps files that never opened on this device, in their original place', async () => {
        const h = makeStore([{ name: 'A', items: ['a', 'late', 'b', 'closed'] }], 'A', ['late']);

        await h.store.saveCapture(['a', 'b', 'new'], ['a', 'late', 'b', 'closed']);

        expect(h.contexts()[0].items).toEqual(['a', 'late', 'b', 'new']);
        expect(h.unopened()).toEqual(['late']);
    });

    it('treats a file as closable once it has been open', async () => {
        const h = makeStore([{ name: 'A', items: ['a', 'late'] }], 'A', ['late']);

        await h.store.saveCapture(['a', 'late'], ['a', 'late']);
        await h.store.saveCapture(['a'], ['a', 'late']);

        expect(h.contexts()[0].items).toEqual(['a']);
    });

    it('keeps a file that went missing, even after it comes back', async () => {
        const h = makeStore([{ name: 'A', items: ['a', 'b'] }], 'A');
        h.missing.add('b');
        h.store.markMissing();
        h.missing.delete('b');

        expect(h.store.getStatus(['a'])).toBe('clean');
        await h.store.saveCapture(['a', 'x'], ['a', 'b']);

        expect(h.contexts()[0].items).toEqual(['a', 'b', 'x']);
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

    it('takes other tabs as unrelated if every file of the context is missing', () => {
        const h = makeStore([{ name: 'A', items: ['a'] }], 'A');
        h.missing.add('a');

        expect(h.store.getStatus(['x'])).toBe('unrelated');
    });

    it('takes mostly replaced tabs as unrelated, but not mostly closed ones', () => {
        const h = makeStore([{ name: 'A', items: ['a', 'b', 'c'] }], 'A');

        expect(h.store.getStatus(['a', 'x'])).toBe('unrelated');
        expect(h.store.getStatus(['a', 'b', 'x'])).toBe('changed');
        expect(h.store.getStatus(['a'])).toBe('changed');
    });

    it('reports a conflict only when both sides changed', async () => {
        const h = load();
        await h.store.save('A', ['a', 'c'], ['a', 'b']);

        expect(h.store.wouldOverwriteEdit(['a', 'b'])).toBe(true);
        expect(h.store.getStatus(['a', 'c'])).toBe('clean');
        expect(h.store.getStatus(['a', 'b'])).toBe('clean');
        expect(h.store.getStatus(['a', 'x'])).toBe('conflict');
        expect(h.store.getStatus(['x'])).toBe('conflict');
    });

    it('is clean again after saving, including with unopened files', async () => {
        const h = load(['b']);
        await h.store.saveCapture(['a', 'x'], ['a', 'b']);

        expect(h.contexts()[0].items).toEqual(['a', 'b', 'x']);
        expect(h.store.getStatus(['a', 'x'])).toBe('clean');
    });
});
