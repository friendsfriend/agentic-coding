## Why

Git can reject guarded finalization even when the approved snapshot has not drifted. The workflow must make that partial outcome actionable without weakening any guard.

## What Changes

- Define an explicit developer-owned manual handoff when guarded automation is unavailable.
- Require reconciliation before treating a manual commit as delivered or offering subsequent delivery actions.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `opencode-git-delivery`: Manual handoff and reconciliation across direct, feature and squash integration paths.

## Impact

Orchestrator and workflow instructions and their delivery specification; no Git backend or runtime API changes.
