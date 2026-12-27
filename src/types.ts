export interface SavedContext {
    name: string;
    items: string[]; // file routes
}

export interface ContextsPluginSettings {
    savedContexts: SavedContext[];
    showRibbonIcon: boolean;
    autoSaveOnSwitch: boolean;
    highlightActiveContext: boolean;
}

export const DEFAULT_SETTINGS: ContextsPluginSettings = {
    savedContexts: [],
    showRibbonIcon: true,
    autoSaveOnSwitch: false,
    highlightActiveContext: true
}