import { App, FileView, TFile, WorkspaceLeaf } from 'obsidian';
import { SavedContext } from './types';

export interface ApplyResult {
    /** How many files were opened. Zero means nothing was applied. */
    opened: number;
    /** Paths in the context that no longer resolve to a file. */
    missing: string[];
}

function getLeafFilePath(app: App, leaf: WorkspaceLeaf): string | null {
    const view = leaf.view;
    if (view instanceof FileView) {
        return view.file?.path ?? null;
    }

    // Since Obsidian 1.7.2, tabs not yet shown after startup hold a
    // DeferredView instead of a FileView. Read the path from the view state
    // rather than calling loadIfDeferred(), which would load every tab.
    if (leaf.isDeferred) {
        const path = leaf.getViewState().state?.file;
        if (typeof path === 'string' && app.vault.getAbstractFileByPath(path) instanceof TFile) {
            return path;
        }
    }

    return null;
}

/**
 * Paths of the files open in the main editor area. Sidebar leaves are
 * deliberately excluded — contexts store editor tabs only.
 */
export function captureOpenFiles(app: App): string[] {
    const paths: string[] = [];

    app.workspace.iterateRootLeaves((leaf) => {
        const path = getLeafFilePath(app, leaf);
        if (path) {
            paths.push(path);
        }
    });

    return paths;
}

/**
 * Replace the open tabs with the files of `context`. If a file fails to open,
 * the tabs opened so far are removed again and the error is rethrown.
 */
export async function applyContext(app: App, context: SavedContext): Promise<ApplyResult> {
    const filesToOpen: TFile[] = [];
    const missing: string[] = [];

    for (const path of context.items) {
        const file = app.vault.getAbstractFileByPath(path);
        if (file instanceof TFile) {
            filesToOpen.push(file);
        } else {
            missing.push(path);
        }
    }

    if (filesToOpen.length === 0) {
        return { opened: 0, missing };
    }

    const previousLeaves: WorkspaceLeaf[] = [];
    app.workspace.iterateRootLeaves((leaf) => {
        previousLeaves.push(leaf);
    });
    const previousActive = app.workspace.getMostRecentLeaf();

    // A lone empty tab is reused rather than closed.
    const emptyLeaf = previousLeaves.length === 1 && previousLeaves[0].view.getViewType() === 'empty'
        ? previousLeaves[0]
        : null;
    const newLeaves: WorkspaceLeaf[] = [];

    try {
        for (const [index, file] of filesToOpen.entries()) {
            let leaf = emptyLeaf;
            if (index > 0 || !leaf) {
                leaf = app.workspace.getLeaf('tab');
                newLeaves.push(leaf);
            }
            await leaf.openFile(file);
        }
    } catch (error) {
        newLeaves.forEach(leaf => leaf.detach());
        await emptyLeaf?.setViewState({ type: 'empty' });
        if (previousActive) {
            app.workspace.setActiveLeaf(previousActive, { focus: true });
        }
        throw error;
    }

    previousLeaves.filter(leaf => leaf !== emptyLeaf).forEach(leaf => leaf.detach());

    return { opened: filesToOpen.length, missing };
}

export function describeMissing(count: number): string {
    return count === 1 ? '1 file no longer exists' : `${count} files no longer exist`;
}
