## Why

Agents should continue useful work while builds, tests and application starts run. Durable asynchronous operations plus protocol-native completion push events let OpenCode resume the agent on success or failure instead of requiring a blocking call or agent polling loop.

## What Changes

- Add official MCP Events push discovery/subscriptions for authorized operation terminal outcomes, including replay positions and bounded recovery.
- Add official MCP Tasks support for clients that explicitly negotiate it; never send task-shaped results to clients without support.
- Expose immediate durable operation receipts through existing tools for clients such as OpenCode whose Tasks support is not confirmed, and fetch authoritative results after completion events.
- Preserve execution admission, idempotency, ownership, cancellation safety and authenticated transport/bridge behavior.
- Document OpenCode event automation setup and actual host/SDK compatibility without claiming untested end-to-end wake-up.

## Capabilities

### New Capabilities
- `environment-async-operations`: Durable asynchronous build/test/start execution with official Tasks integration and authorized Events push completion delivery.

### Modified Capabilities
None. Existing execution authority rules remain unchanged.

## Impact

Environment MCP execution/journal lifecycle, MCP protocol registration, shared HTTP transport, stdio bridge, capability registry, local functional tests and documentation. No infrastructure execution or host configuration changes are authorized by this implementation task. The separate environment-authoring-skills change is in progress and must remain composable.
