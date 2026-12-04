## Why

OpenCode completion turns currently copy full environment receipts into notices, obscuring real outcomes and amplifying untrusted data. Direct MCP push connectivity and replay recovery are invisible, making registered automations easy to mistake for working subscriptions.

## What Changes

- Replace full receipt/runtime-exit notices with bounded allowlisted summaries and existing-tool retrieval guidance.
- Expose direct subscription lifecycle and replay-gap/recovery through read-only public host RPC snapshots and change events.
- Show a distinct Environment push section only in the Environment UI; preserve the independent Events automation list.
- Add a separate compact Environment-owned native session sidebar section for controller-owned active workloads in the open session's current repository/worktree, including resources started by other sessions there; show safe name/status and distinct transport-health glyphs.
- Extend the existing registry-backed read-only observation contract with bounded owned-workload liveness/exit/unknown evidence and safe operation attribution; never infer running from retained ownership or grant new authority.
- Document parent-owned disposable-fixture planned-stop verification; no live changes by implementers or reviewers.

## Capabilities

### New Capabilities
- `environment-push-observability`: Safe concise completion notices and read-only direct push health presentation.

### Modified Capabilities
None. Existing async execution and transport guarantees remain unchanged.

## Impact

Environment OpenCode server adapter, completion routing, MCP event subscriber, Environment UI, package contracts/tests and async-operation documentation. No new environment action or duplicated handler registry, private host imports, readiness-change events, automatic restart, or automation delivery bridge.
