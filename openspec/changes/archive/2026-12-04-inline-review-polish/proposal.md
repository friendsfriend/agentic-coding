## Why

Inline review controls should respond to the pointer like the surrounding OpenCode transcript, and the general feedback field should read as a prompt rather than an unframed textarea.

## What Changes

- Match native footer hover feedback for Finish, Minimize, and Restore and native transcript tool hover feedback for review tree rows.
- Give general feedback a prompt-like left accent and one blank row on each side vertically.
- Preserve activation, confirmation, focus, and fitting/overflow behavior. Leave diff presentation and the README untouched.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Native-like pointer feedback and general editor presentation in the inline review.

## Impact

Inline developer-review UI and opt-in shared tree presentation, with local TUI harness coverage. No host configuration, dependencies, transport, or diff-modal changes.
