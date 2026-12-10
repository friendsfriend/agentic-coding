## Why

Local-only controller restarts and multi-repository operation leave safety holds without a safe exit. `inspectionRequired` permanently blocks stop, retirement and capacity pruning; every restart marks shared services `uncertain` with no supported recovery; and Git/configuration mutations are refused because of unrelated in-flight work or owned workloads. Unmanaged workspace observation also produces noisy authorization refusals.

The controller should keep exact ownership and crash safety while making each gate recoverable and scoped to the repository, app or target it actually protects.

## What Changes

- Add an authenticated inspection-resolution capability that clears `inspectionRequired` only after exact ownership proves no owned resource and no unreleased shared service remains. It preserves operation history and grants no execution authority.
- Reconcile an interrupted shared service to `ready` only when every exact recorded container identity is observed running; otherwise retain `uncertain`.
- Scope the Git busy gate to the affected repository or worktree.
- Evaluate configuration write blockers only for the app whose definition is changed or deleted; allow refresh while unrelated owned workloads run, while keeping in-flight admission and repository-authorization checks.
- Return an empty bounded observation for an unmanaged workspace instead of an authorization refusal.
- Update tests and documentation; remove stale operator-surface references and the debug target log.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-environment-controller`: exact inspection resolution, shared-service restart reconciliation, repository-scoped Git gate, scoped configuration busy policy and unmanaged-workspace observation.

## Impact

Environment MCP journal/operation state, execution gates, capability registry, workspace observation, tests and documentation. No new external service or credential surface. Existing interrupted operations remain readable; resolution is explicit and idempotent.
