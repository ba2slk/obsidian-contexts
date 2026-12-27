# Obsidian Contexts

**Contexts** allows you to save your open tabs as a "context" and switch between them seamlessly.

Contexts supports **all file types** including **PDFs, Canvases, Images, and Markdown notes**. It also works well **across desktop and mobile**.

![contexts-v1 1 0-demo-basics](https://github.com/user-attachments/assets/6c069691-8321-4bc2-abde-26750d48556c)

## Key Features

- **Universal Support:** Save and restore groups of tabs containing Markdown, PDF, Canvas, and Images.
- **Cross-Device Friendly:** Context data contains only the relative file paths in your Vault. This design avoids the `workspace.json` inconsistency issue in Core Workspaces, particularly when syncing a vault across devices. Tab groups created on one device load consistently on the other without conflict. (_Note: layout arrangement is not preserved._)
- **Safe Switching:** Switches contexts smoothly without leaving empty panes or glitches.
- **Save & Overwrite:** Easily save your current layout. Includes protection against accidental overwrites.
- **Quick Update:** Re-save the context you are already in with `Contexts: Update current context` — no naming, and no dialog unless the update looks risky.
- **Auto-Save on Switch:** Optionally save the outgoing context before switching away, so you return to where you left off. It skips saving, and tells you, if most of the context's files were replaced by others or the context was changed elsewhere. Off by default; enable it in settings.
- **Undo a Switch:** `Contexts: Restore previous tabs` brings back the tabs your last switch replaced, even if they were never saved. Unsaved tabs are kept until you restore them or replace other unsaved tabs.
- **Context Badge:** See in the status bar which context you are in. Click it to switch or leave.
- **Per-Context Hotkeys:** Every saved context gets its own `Switch to "…"` command, so you can bind a key to the contexts you use most.
- **Management UI:**
    - View and delete saved contexts.
    - **Manually create contexts** using a built-in **File picker**.
- **Minimalist:** Toggle the ribbon icon on/off via settings.

## How to Use

### 1. Saving a Context
1. Click the **Save** icon in the ribbon (or use the command `Contexts: Save current context`).
2. Enter a name for your context (e.g., "Research Mode", "Project Alpha").
3. Press Enter. Your current open tabs are now saved!

### 2. Switching Contexts
1. Use the command `Contexts: switch context`.
2. Select a context from the list and click **Switch**.
3. Your current tabs will close, and the saved context will load instantly.

Switching to the context you are already in reloads its saved tabs. If you switched by mistake, run `Contexts: Restore previous tabs`.

### 3. Updating the Current Context
1. Run the command `Contexts: Update current context`.
2. Your open tabs overwrite the context you are currently in. It asks first only if the context was changed elsewhere, or if most of its files were replaced by others.

Files that are missing or could not be opened on this device, for example because they have not synced yet, stay in the context. To drop them, save over the context with `Contexts: Save current context`.

If you have not saved or switched to a context yet, this opens the normal save dialog instead.

On desktop, the **context badge** in the status bar shows the name of the context you are in, or `Roaming` outside any context. Click it to switch or leave. To keep your tabs but work outside any context, choose **Leave** there or run `Contexts: Leave current context`.

To have this happen automatically when you switch away from a context, enable **Auto-save on switch** in **Settings** > **Contexts**.

### 4. Hotkeys for Individual Contexts
Every saved context gets a `Contexts: Switch to "<name>"` command. Bind a key to it in **Settings** > **Hotkeys** to jump straight there without opening the switch modal.

### 5. Managing Contexts
![contexts-v1 1 0-demo-management](https://github.com/user-attachments/assets/012020af-5690-4a43-8392-5b46cf76da54)

1. Go to **Settings** > **Contexts** (or open **Command Palette** and select '**Contexts: Manage contexts**').
2. Click **Manage contexts**.
3. In this modal, you can:
    - **Manually create** a new context by selecting files from the **File picker**.
    - **Delete** unwanted contexts.

## Installation

> **Requires Obsidian 1.8.7 or later.**

### Using BRAT
1. Open **Settings** > **Community plugins**.
2. Click **Browse** and install `BRAT`.
3. Go to its own settings and find **Beta plugin list**.
4. Click **Add beta plugin** and fill in the blank with `https://github.com/ba2slk/obsidian-contexts`.
5. `BRAT` will automatically track and download the latest version of **Contexts** for you, as long as you keep it enabled.

### Manual Installation
1. Download the `main.js`, `manifest.json`, and `styles.css` from the latest release: https://github.com/ba2slk/obsidian-contexts/releases
2. Create a folder named `contexts` inside your vault's plugin folder: `.obsidian/plugins/`.
3. Move the downloaded files into that folder.
4. Reload Obsidian and enable the plugin in settings.

## Contributing

Contributions are welcome! If you have ideas for improvements or bugs to report, please open an issue or submit a pull request.

## License

MIT License
