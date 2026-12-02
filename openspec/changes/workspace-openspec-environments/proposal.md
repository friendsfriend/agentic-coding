## Why

Native OpenSpec already uses one worktree per change, but session Git, environment execution and runtime ownership do not share workspace context. Worktree build tags also do not update fixed Compose image references, allowing a preview to run the wrong code.

## What Changes

- Resolve explicit workspaces and current-directory Git context without requiring a registered workspace; add a Workspaces tab alongside Changes listing available workspaces.
- Connect authorized worktrees to configured apps without granting execution authority to arbitrary Session Git repositories.
- Partition app instances, controls, logs and telemetry by workspace and retain exact original resource ownership.
- Bind declared build outputs to Compose services through generated launch overrides, never rewriting checked-in Compose files or shared image tags.
- Provide configured prepare/build/run launch operations with artifact-linked receipts and explicit readiness and isolation limitations.
- Connect native OpenSpec worktree/session handoffs, workflow evidence and conservative retirement through existing capabilities rather than another workflow engine.

## Capabilities

### New Capabilities

- `change-workspace-environments`: Workspace resolution, instance-safe execution, artifact-bound launch, Git workspace browsing and native OpenSpec lifecycle integration.

### Modified Capabilities

None. This additive capability preserves existing standalone execution and native workflow contracts; existing controller delta work remains independent.

## Impact

Standalone environment-mcp domain, configuration, execution, journal projections and capability registry; shared UI API and OpenCode plugin Git/target/operation views; native OpenSpec agents and skills; focused functional tests and documentation. No dependency on sibling applications, hidden approval gate, automatic push/merge, live infrastructure operation or saved-handle adoption is introduced.
