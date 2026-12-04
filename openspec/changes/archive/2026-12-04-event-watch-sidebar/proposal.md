## Why

Agents can register MCP event watches, but the session sidebar does not reveal these background triggers. Showing host-owned watches beside the agent tree makes asynchronous environment work visible without confusing subscriptions with agent execution status.

## What Changes

- Add a read-only Event watches section to the existing agent-tree TUI plugin.
- Show event-triggered automations owned by the current session family, their event/server metadata and registered status.
- Synchronize through the public OpenCode client and host events, with explicit loading/error states and lifecycle cleanup.
- Preserve existing agent-tree behavior and environment completion routing; do not create subscriptions, poll operation results or expose action bodies and event payloads.

## Capabilities

### New Capabilities
- `event-watch-sidebar`: Session-family-scoped visibility of registered MCP event watches in the native sidebar.

### Modified Capabilities
None.

## Impact

The agent-tree plugin, its documentation and functional tests. OpenCode 2.4.3's experimental automation client is available in installed public declarations; its notification contract must be verified before implementation. Existing uncommitted agent-tree and environment-completion changes were copied into this feature worktree as the baseline and must be preserved. No environment server behavior or runtime infrastructure changes are intended.
