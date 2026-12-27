import { App, FileView, TFile, ViewState, WorkspaceLeaf } from 'obsidian';

/** An open tab: a file, or a view without one, such as the graph. */
export type Tab = { file: string } | { view: ViewState };

export interface ReplaceResult {
    /** How many tabs were opened. Zero means the previous tabs are still open. */
    opened: number;
    /** Files that are missing from the vault or could not be shown on this device. */
    unopened: string[];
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

/** The tabs open in the main editor area, without empty ones. Sidebars are excluded. */
export function captureTabs(app: App): Tab[] {
    const tabs: Tab[] = [];

    app.workspace.iterateRootLeaves((leaf) => {
        const file = getLeafFilePath(app, leaf);
        if (file) {
            tabs.push({ file });
        } else if (leaf.view.getViewType() !== 'empty') {
            tabs.push({ view: leaf.getViewState() });
        }
    });

    return tabs;
}

export function filePaths(tabs: Tab[]): string[] {
    return tabs.flatMap(tab => 'file' in tab ? [tab.file] : []);
}

export function captureOpenFiles(app: App): string[] {
    return filePaths(captureTabs(app));
}

/**
 * Replace the open tabs with `tabs`. If none can be opened, or opening throws,
 * the previous tabs stay as they were.
 */
export async function replaceTabs(app: App, tabs: Tab[]): Promise<ReplaceResult> {
    const { workspace } = app;
    const unopened: string[] = [];
    const wanted: { path: string | null, target: TFile | ViewState }[] = [];

    for (const tab of tabs) {
        if ('view' in tab) {
            wanted.push({ path: null, target: tab.view });
            continue;
        }
        const file = app.vault.getAbstractFileByPath(tab.file);
        if (file instanceof TFile) {
            wanted.push({ path: tab.file, target: file });
        } else {
            unopened.push(tab.file);
        }
    }

    if (wanted.length === 0) {
        return { opened: 0, unopened };
    }

    const previousLeaves: WorkspaceLeaf[] = [];
    workspace.iterateRootLeaves((leaf) => {
        previousLeaves.push(leaf);
    });
    const previousActive = workspace.getMostRecentLeaf();

    // New tabs open next to the active one, which may be in a pop-out window.
    let last = workspace.getMostRecentLeaf(workspace.rootSplit);
    const newLeaves: WorkspaceLeaf[] = [];
    let reusedLeaf: WorkspaceLeaf | null = null;
    let opened = 0;

    const rollBack = async () => {
        newLeaves.forEach(leaf => leaf.detach());
        await reusedLeaf?.setViewState({ type: 'empty' });
        if (previousActive) {
            workspace.setActiveLeaf(previousActive, { focus: true });
        }
    };

    try {
        for (const { path, target } of wanted) {
            // Keeps the order even if the user has turned off focusing new tabs.
            if (last) {
                workspace.setActiveLeaf(last);
            }

            // If the active tab is empty, Obsidian returns it instead of a new
            // one. It then holds a file, so it must not be closed below.
            const leaf = workspace.getLeaf('tab');
            const isReused = previousLeaves.includes(leaf);
            if (isReused) {
                reusedLeaf = leaf;
            } else {
                newLeaves.push(leaf);
            }

            if (!(target instanceof TFile)) {
                await leaf.setViewState(target);
            } else {
                await leaf.openFile(target);

                // openFile() resolves even if the file failed to load or has a
                // type that this device cannot show.
                if (getLeafFilePath(app, leaf) !== target.path) {
                    if (path !== null) {
                        unopened.push(path);
                    }
                    if (isReused) {
                        await leaf.setViewState({ type: 'empty' });
                        reusedLeaf = null;
                    } else {
                        newLeaves.pop();
                        leaf.detach();
                    }
                    continue;
                }
            }

            last = leaf;
            opened++;
        }
    } catch (error) {
        await rollBack();
        throw error;
    }

    if (opened === 0) {
        await rollBack();
        return { opened, unopened };
    }

    previousLeaves.filter(leaf => leaf !== reusedLeaf).forEach(leaf => leaf.detach());
    if (last) {
        workspace.setActiveLeaf(last, { focus: true });
    }

    return { opened, unopened };
}

export function describeUnopened(count: number): string {
    return count === 1 ? '1 file could not be opened' : `${count} files could not be opened`;
}
