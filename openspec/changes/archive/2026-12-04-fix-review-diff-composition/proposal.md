## Why

Saving inline feedback closes the diff before the reviewer can see the saved note. Patch boilerplate and limited feedback inputs also interrupt review.

## What Changes

- Save and reveal anchored feedback in place; use `c`, not Enter, to compose from keyboard or a mouse-selected code range.
- Simplify the diff layout, share padded note chrome, and present substantive metadata without raw Git boilerplate.
- Remove arbitrary feedback text caps without weakening review ownership or truncating text.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Diff interaction, presentation, range feedback and text handling.

## Impact

Developer-review TUI, frozen patch model, RPC and verdict; existing line payloads remain supported. Main review presentation otherwise stays unchanged.
