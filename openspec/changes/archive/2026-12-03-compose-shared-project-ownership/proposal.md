## Why

Assigning each app and worktree a separate Compose project avoided an overly broad startup refusal but broke the user's desired Docker Desktop grouping. The controller must distinguish workload ownership inside one shared project instead of treating the entire project as one app.

## What Changes

- Restore the common `environment-mcp` project for v2 Compose workloads, including linked worktrees as explicitly requested.
- Permit independent Docker service sets in that project when network reuse is verified non-mutating, while refusing pre-existing containers for the requested workload and serializing conflicting project mutations. Refuse populated-project Podman startup until a safe provider path exists.
- Scope successful discovery, failed-start attribution, readiness, logs, replacement and cleanup to the workload's exact owned containers, including supported implicit dependencies without adopting unrelated containers.
- Preserve cross-client and cross-worktree ownership boundaries; overlapping service instances refuse rather than being silently isolated or replaced.
- Document network/volume identity migration and the fact that shared grouping is not worktree resource isolation. Implementation and static verification must not touch running services; the parent is authorized to perform a subsequent controlled stop/relaunch of the backend and both frontends. Do not automatically migrate volumes, commit or push.

## Capabilities

### New Capabilities
- `compose-workload-ownership`: Shared Compose grouping with workload-scoped admission, exact resource attribution and safe lifecycle operations.

### Modified Capabilities
None.

## Impact

Changes are limited to `environment-mcp` configuration normalization, worktree rewriting, runtime adapter observations/start controls, execution lifecycle checks, focused tests and documentation. No new dependencies, MCP tools or application configuration changes are required. Existing containers retain their project labels until an authorized controlled relaunch; saved handles grant no new authority.
