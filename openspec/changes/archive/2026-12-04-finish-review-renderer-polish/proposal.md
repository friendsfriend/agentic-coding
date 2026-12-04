## Why

Live review exposed distracting panel seams and redundant tree chrome. Improve readability without changing review behavior.

## What Changes

- Paint the blank separator as part of the expanded panel without collapsing it.
- Remove the review-tree modified marker and its entire legend; retain other statuses and display distinct feedback glyphs.
- Inset the diff filename header and keybind footer, and bold review action labels.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Review-specific renderer presentation.

## Impact

Developer review TUI and its local renderer tests; no configuration, API or workflow changes.
