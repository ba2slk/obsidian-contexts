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
        Changed --> Unrelated: none of the original files left open
        Unrelated --> Changed: an original file is reopened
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

Each device remembers the context name, the saved list as it was when loaded, and which of those files could not be opened. The four inner states are not stored. They are worked out when needed, taking the first match:

| Order | State | Condition |
|---|---|---|
| 1 | Clean | The open tabs are the files that were opened on load |
| 2 | Conflict | The saved list differs from the one that was loaded |
| 3 | Unrelated | None of the files opened on load are still open |
| 4 | Changed | Anything else |

### Leaving a context

This applies when auto-save is on. When it is off, the snapshot is still taken, but nothing is saved.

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
| `Restore previous tabs` | Restore the tabs and the context state together, and swap the snapshot so that running it again goes back | Restoring only the tabs would make the next auto-save overwrite the wrong context |
| Switching to the active context | Always reload it, without auto-saving first | It picks up edits from other devices, and the tabs can be restored |
| `Leave current context` | Keep the tabs and drop the link to the context | Allows work that belongs to no context |
| Showing the active context | Status bar, desktop only | Shows where a save will go before it happens |
| Renamed or moved files | Update the path in saved lists and in the remembered list | Otherwise a rename looks like a tab change |

## Alternatives considered

- **Detect the active context from the set of open files.** One changed tab breaks the match, which is exactly when saving matters, and contexts that share files cannot be told apart. Comparing sets is used only to check the remembered context, not to find it.
- **Ask whether to save on every switch.** This defeats the purpose of switching with a hotkey. Skipping the save, showing a notice and allowing a restore is less disruptive.
- **Store the active context in `data.json`.** That file syncs, so devices would overwrite each other's active context.

## Consequences

- Auto-save no longer overwrites a context with unrelated tabs or an outdated list.
- Some switches skip saving, so users must notice the message and restore the tabs if they wanted to keep them. This affects anyone who routinely replaces every tab in a context.
- Each device stores more state, and file renames must be tracked.
- Edits made to the same context on two devices are not merged.

## Out of scope

- Renaming contexts
- Saving sidebars or pane layout
