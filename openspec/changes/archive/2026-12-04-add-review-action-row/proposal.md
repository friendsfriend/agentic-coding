## Why

The advertised Finish shortcut fails in the live TUI even though mouse entry to the draft works. Developers need visible controls to finish a review or temporarily give the prompt more room without losing review state.

## What Changes

- Show Finish and Minimize actions, with a compact Restore row when minimized.
- Activate actions via primary mouse press or focused Enter, independent of `f`.
- Keep the existing confirmation and draft submission path; preserve the pending review, draft and selection across minimization.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Inline action row and reversible minimization.

## Impact

Developer review TUI and local renderer tests only. No RPC, diff modal, preview configuration or dependency changes.
