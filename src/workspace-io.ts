import { App, TFile, WorkspaceLeaf } from 'obsidian';
import { SavedContext } from './types';

export interface ApplyResult {
    /** How many files were opened. Zero means nothing was applied. */
    opened: number;
    /** Paths in the context that no longer resolve to a file. */
    missing: string[];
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
