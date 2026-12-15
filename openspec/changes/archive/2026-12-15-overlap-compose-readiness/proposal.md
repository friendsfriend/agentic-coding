## Why

A Compose start holds the shared project queue while polling its own containers and endpoints. Slow readiness delays otherwise independent workloads after startup and ownership verification have already finished.

## What Changes

- Release the shared reservation before workload readiness polling, while preserving serialized startup, exact ownership, immutable image verification and replacement fencing.
- Serialize post-readiness shared-service registration and launch rollback with project startup.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `compose-workload-ownership`: independent starts can proceed while another workload is polling readiness.

## Impact

Environment MCP launch and direct Compose execution, shared project arbitration, and fake-backed concurrency coverage.
