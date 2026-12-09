## Why

An abrupt controller exit leaves its directory lock behind, preventing the next controller from reaching journal recovery. Restart must not require guessing whether another controller still owns the state.

## What Changes

- Hold an OS-backed local state lock for the controller lifetime, released automatically on process exit.
- Preserve exclusion against legacy controllers and refuse ambiguous legacy locks with an actionable offline upgrade path.
- Leave journal recovery, resource ownership and notification semantics unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-environment-controller`: Exclusive state locking across startup, shutdown and abrupt restart.

## Impact

Controller journal persistence, startup diagnostics, upgrade documentation and local tests. No new dependency or service.
