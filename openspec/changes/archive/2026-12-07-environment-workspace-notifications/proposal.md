## Why

Environment outcomes can wake their originating agent but are not visible as a shared workspace feed. Users need a concise sidebar view that keeps unresolved errors visible without replaying old activity as new notifications.

## What Changes

- Add an Environment Notifications section scoped to the current canonical worktree and shared by authorized sessions and hosts on the same controller.
- Expire success and informational entries after ten seconds. Retain admitted errors until explicitly acknowledged by the original authenticated client within the authorized repository and exact canonical worktree, even after receipt pruning, and report overflow rather than silently evicting errors.
- Preserve existing agent wakeups, apps and connection indicators, generic Events, and runtime authority. No preferences, polling, new runtime monitoring or historical backfill.

## Capabilities

### New Capabilities

- `environment-workspace-notifications`: Workspace notification visibility, lifetime and scoped acknowledgment.

### Modified Capabilities

None. Existing read-only workload inventory and transport observability remain separate from notification acknowledgment.

## Impact

Environment controller persistence, existing outcome production and registry-backed observation/acknowledgment; OpenCode Environment sidebar and event-driven refresh.
