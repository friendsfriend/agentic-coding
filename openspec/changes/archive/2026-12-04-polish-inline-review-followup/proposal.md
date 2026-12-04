## Why

The inline review actions and feedback focus look heavier than needed, and the panel needs clearer separation between its content and the prompt.

## What Changes

- Use plain action labels, with Finish on the left and Minimize or Review on the right.
- Restore blank lines around the feedback editor and add one below the actions.
- Use only the left accent to indicate feedback focus.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Refine the inline actions, spacing, and draft focus presentation.

## Impact

Inline review renderer and renderer tests only; no diff presentation, protocol, configuration, or live smoke-test changes.
