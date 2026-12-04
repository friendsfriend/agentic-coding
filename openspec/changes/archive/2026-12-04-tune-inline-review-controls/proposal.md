## Why

Live feedback showed that the inline review wastes space on small reviews and that clicking the overall draft does not reliably let the user type.

## What Changes

- Show a Summary panel with direct draft input, and replace the Finish button with a contextual shortcut and bottom key help.
- Fit summary, draft and tree to content up to their respective caps while preserving prompt space, explicit confirmation and the single draft.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Inline presentation, focus, sizing and Finish shortcut.

## Impact

Developer review TUI and renderer tests; no changes to `/git`, diff modal, or verdict protocol.
