## Why

Independent apps should be able to launch together in the shared Compose project. The controller currently reserves that project before preparing the launch, so an unrelated build can make another app's launch fail as busy.

## What Changes

- Allow independent launch preparations and builds to overlap.
- Queue Compose startup by provider, socket and project, including starts from direct execution.
- Preserve instance exclusion, exact ownership, foreign workload refusals and cancellation.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `compose-workload-ownership`: Serialize startup without refusing independent operations solely because the namespace is busy.

## Impact

Controller execution and launch scheduling, Compose arbitration tests, and shared-project documentation. No configuration or public request schema change.
