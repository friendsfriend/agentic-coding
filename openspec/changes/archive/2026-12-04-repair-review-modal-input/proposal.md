## Why

Bare `c` was reported inert in the live file modal independently of drag. The current local keymap double does not establish host dispatch, and native text selection is not evidence of a selected review range.

## What Changes

- Trace host key registration, dispatch and focus and repair identified problems using only public interfaces.
- Show a normalized hunk-local review range for mouse drag, preserving copy behavior, and refuse cross-hunk ranges visibly.
- Restore internal breathing room to the general feedback chrome without sacrificing editable rows or short-terminal access.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Observable file modal input and general feedback presentation.

## Impact

Developer-review TUI and local fixtures only. No live execution, configuration changes or publication.
