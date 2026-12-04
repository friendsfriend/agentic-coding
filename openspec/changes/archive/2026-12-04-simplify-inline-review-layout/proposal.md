## Why

Live review found that the comment, changes and actions run together and the shortcut bar adds clutter.

## What Changes

- Separate the overall comment from Changes and the tree from actions with one blank row each.
- Remove shortcut help and its dedicated keyboard stop while retaining keyboard access to the actual review controls.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Update the pending inline review layout and focus behavior.

## Impact

Inline developer-review renderer and representative local renderer tests; no protocol or configuration change.
