## Why

The frozen diff separates comment targets from code and reduces agent notes to hunk cues, making their exact lines hard to find.

## What Changes

- Show the frozen file path and position, hunk landmarks, active line and distinct review cues in the native unified diff.
- Place readable notes beside their exact frozen rows and use shared left-accent editor chrome for anchored feedback.
- Preserve the existing review, authority and modal return flow.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Exact anchored presentation and interaction in the frozen diff modal.

## Impact

Diff-specific developer review TUI modules and tests only; no protocol, composer layout, Finish, dependency or configuration changes.
