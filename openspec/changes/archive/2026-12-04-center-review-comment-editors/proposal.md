## Why

Live review showed that the general editor occupies five accented rows and the diff editor starts input on the first row. Both should use the same compact, centered layout.

## What Changes

- At normal size, show exactly three accented rows: blank interior, editable row with initial placeholder and caret, blank interior.
- Preserve outside separators, multiline editing and overflow access, short-terminal access, and diff save/range behavior.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Define the three-row presentation for both feedback editors.

## Impact

Developer review TUI, rendered tests and specification only; no protocol or configuration changes.
