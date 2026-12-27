# ADR 0001: Check the active context before saving to it

- Status: Accepted
- Date: 2026-12-27
- Issue: [#1 Save current context](https://github.com/ba2slk/obsidian-contexts/issues/1)

## Context

Saving without a name prompt, auto-saving on switch, and per-context hotkeys all need to know which context the user is in. The first version, which was never released, remembers only the name of the last context saved or switched to, per device. It overwrites that context without checking whether the tabs or the saved list have changed in the meantime.

| Situation | Result in that version |
|---|---|
| Replace every tab with unrelated files, then switch (auto-save on) | The context is overwritten with unrelated files |
| Edit a context on one device, then leave it on another that still has the old tabs (auto-save on) | The old list overwrites the newer edit |
| Switch while tabs that were never saved are open | Those tabs are lost |
| Want to see the active context, or work outside any context | It is shown only in the switch modal, and there is no way to leave it |

## Decision

Keep identifying the active context by name, but check that it still matches reality before saving to it.

### States

```mermaid
stateDiagram-v2
    state "No context" as None
    state "In a context" as Active {
        state "Clean" as Clean
        state "Changed" as Changed
        state "Unrelated" as Unrelated
        state "Conflict" as Conflict

        [*] --> Clean
        Clean --> Changed: tabs opened, closed or reordered
        Changed --> Clean: update, or changes undone
        Changed --> Unrelated: most original files replaced
        Unrelated --> Changed: original files reopened
        Changed --> Conflict: saved list changed elsewhere
        Unrelated --> Conflict: saved list changed elsewhere
        Conflict --> Clean: confirmed update, or reload
    }
    state "Switching" as Switching

    [*] --> None
    None --> Active: save under a new name
    None --> Switching: switch
    Active --> Switching: switch or reload
    Switching --> Active: target on success, previous context on failure
    Switching --> None: failure, if there was no context before
    Active --> None: leave, delete, or deleted on another device
```

Each device remembers the context name, the saved list as it was when loaded, and which of those files are not open for a reason other than the user closing them. The four inner states are not stored. They are worked out when needed, taking the first match:

| Order | State | Condition |
|---|---|---|
| 1 | Clean | The open tabs are the files that were opened on load, or already match the saved list |
| 2 | Conflict | The saved list differs from the one that was loaded |
| 3 | Unrelated | None of the files opened on load are still open, or fewer than half are and others were opened |
| 4 | Changed | Anything else |

### Leaving a context

This applies to switching and to `Restore previous tabs` when auto-save is on. When it is off, the snapshot is still taken, but nothing is saved. `Leave current context` never saves.

```mermaid
flowchart TD
    A[Switch requested] --> S[Snapshot the tabs and context state]
    S --> B{State}
    B -->|No context, Clean| D[Switch without saving]
    B -->|Changed| C[Save, then switch]
    B -->|Unrelated, Conflict, no open files| E[Skip saving, show a notice, then switch]
```

### Rules

| Item | Decision | Reason |
|---|---|---|
| `Update current context` | Ask for confirmation in Conflict or Unrelated, and whenever the saved list changed elsewhere, even if Clean | It can overwrite the wrong thing just as auto-save can |
| `Restore previous tabs` | Restore the tabs, including views without a file, and the context state together. Swap the snapshot so that running it again goes back | Restoring only the tabs would make the next auto-save overwrite the wrong context |
| Switching to the active context | Always reload it, without auto-saving first | It picks up edits from other devices, and the tabs can be restored |
| Snapshot | One per device. Tabs that a saved context can bring back do not replace unsaved ones, and neither does a reload that closes nothing | It may be the only copy of those tabs. Later switches must not lose it |
| Files in pop-out windows | Leave the windows alone, and keep their files in the context | They are still open, just not in the main window |
| Files that are missing or cannot be shown | Keep them in the context when saving | They may not have synced yet, may come back, or may need a plugin that this device lacks. Only closing a tab removes a file |
| Overwriting from the save dialog | Give the same warnings as `Update current context` if the name is the active context | It is the same risk |
| Confirmation dialogs | Check again when confirmed, and ask again if the saved list has changed | The user agreed to replace what they were shown |
| `Leave current context` | Keep the tabs and drop the link to the context | Allows work that belongs to no context |
| Showing the active context | The context badge in the status bar, which says `Roaming` when there is none. Desktop only; elsewhere the switch dialog marks the current context | Shows where a save will go before it happens, and makes entering and leaving visible. A line above the editor and marks on the tabs were tried and dropped as unclear or too much |
| Renamed or moved files | Update the path in saved lists and in the remembered list | Otherwise a rename looks like a tab change |

### Reading and writing

- **Every write starts from the file on disk.** If there is none, it starts from memory. `data.json` is read again, the one change is applied to it, and the result is read back. Memory may be older than the file, and Obsidian does not report a failed write.
- **A file that cannot be read is never written.** It is probably half-synced. The lists in memory stay in use, and saving fails with a notice until the file is readable. If it stays damaged, the settings offer to replace it with the lists in memory and keep a copy.
- **Only one operation runs at a time.** This covers switching, restoring, updating, saving and deleting. Renames and deletions of files that arrive meanwhile are applied afterwards. A file that takes more than 15 seconds to open counts as not opened, so that nothing waits forever.
- **A rename stays pending until it is written.** Each later read or write applies it.
- **The snapshot and the active context are stored before the old tabs are closed.** Obsidian does not report a full local storage, so both are read back. If that fails, the switch is undone.

## Alternatives considered

- **Detect the active context from the set of open files.** One changed tab breaks the match, which is exactly when saving matters, and contexts that share files cannot be told apart. Comparing sets is used only to check the remembered context, not to find it.
- **Ask whether to save on every switch.** This defeats the purpose of switching with a hotkey. Skipping the save, showing a notice and allowing a restore is less disruptive.
- **Store the active context in `data.json`.** That file syncs, so devices would overwrite each other's active context.

## Consequences

- Auto-save no longer overwrites a context with unrelated tabs or an outdated list.
- Some switches skip saving, so users must notice the message and restore the tabs if they wanted to keep them. This affects anyone who routinely replaces every tab in a context.
- Each device stores more state, and file renames must be tracked.
- Edits made to the same context on two devices are not merged. Edits to different contexts both survive, unless a sync tool replaces the whole file.
- With auto-save on, following a link in a context of one file replaces that file, so the context is not saved on leaving.
- A file deleted on purpose stays in its contexts until the user saves over them with `Save current context`.

## Out of scope

- Renaming contexts
- Saving sidebars or pane layout
