## Context

Environment MCP already has a durable operation journal, controller-owned execution scopes, operation query/wait tools and a bounded in-memory UI invalidation bus. That bus is not itself a durable MCP Events feed. HTTP builds per-request SDK servers; the stdio bridge currently forwards tools. Official Events and Tasks documentation uses protocol revision 2026-07-28 and per-request extension negotiation. OpenCode's merged PR 65271 supports Events push and event automations; its native Tasks support is not established.

## Goals / Non-Goals

**Goals:** Return quickly for long-running work; durable authoritative results; official negotiated Tasks; push terminal events with authorization, replay and deduplication; usable OpenCode route without assuming Tasks support; parallel independent work with existing conflict guards.

**Non-Goals:** Running live infrastructure, changing OpenCode itself, enabling real automations in user configuration, webhook/poll Events delivery, granting authority through events, inventing task restart/PID adoption, or expanding ownership of shared resources.

## Decisions

- Verify authoritative ext-events/ext-tasks schemas and installed SDK support before implementation. Prefer SDK extension facilities; use small typed adapters if necessary, with documented supported revision. Advertise only implemented methods/modes and preserve legacy clients.
- Reuse durable operation records as authority rather than create a second executor. Admission/frozen plan/idempotency and a durable handle precede response; independent operations can run concurrently subject to current project/resource locks. A disconnect cancels only the subscription/request, not admitted execution.
- For opted-in clients, return conforming Task results and implement task retrieval/cancel/update as required. Map outcomes according to the actual spec: a completed tool call containing isError is distinct from a JSON-RPC task failure. Preserve observable build/start failure status regardless of wrapper mapping.
- Non-Tasks clients retain ordinary tool result shapes with an immediate operation receipt for asynchronous execution. Preserve existing behavior where needed through an explicit registry-defined option rather than silently breaking synchronous consumers; document the OpenCode async route. Do not duplicate action handlers in transports.
- Start completion means startup/readiness settled, not eventual process exit. Report readiness source honestly; container-running is not health. Task cancellation is cooperative and cannot imply stopping borrowed infrastructure or deleting shared resources. Terminal outcomes are immutable.
- Publish a minimal sanitized terminal operation event keyed by durable operation/task identity, repository and client/scope ownership. Use stable IDs and resumable cursors, bounded durable replay, explicit truncation and documented retention. Persist terminal state and replayable event atomically or use an equivalent durable-outbox boundary. Close the completion/subscription race through a pre-operation cursor or replay mechanism; do not rely solely on volatile listeners.
- Push streams must authenticate at subscription and delivery, validate filters, bound buffers/subscribers/history and clean up on disconnect. Reconnect does not repeat execution. Unauthorized task/receipt/event IDs must not leak other principals' resources even within the same repository.
- Extend shared HTTP and stdio bridge to carry discover/extension requests and streaming notifications/heartbeats correctly, without local execution state or bearer leakage. If direct read-only stdio lacks execution authority, do not advertise execution it cannot perform.
- Document an OpenCode event automation workflow using supported host behavior: establish filtered watch/replay boundary, submit async operation, keep working, receive terminal event, fetch authoritative receipt. Avoid agent polling, duplicate wake-up handling or speculative configuration syntax. Host testing is not part of local verification.

## Risks / Trade-offs

- [Parallel Skills changes touch discovery/bridge files] → Isolate extension modules, report overlapping files for deliberate integration; do not edit the other worktree.
- [Restarted in-flight operations cannot safely resume] → Retain existing conservative unknown/interrupted outcome; never reissue/adopt saved PIDs. Surface recoverable authoritative state and document any uncertain outcome, do not fabricate success.
- [Delivery and completion race or duplicate wake-ups] → Stable IDs, durable cursors, atomic terminal publication, clear retention/truncation and idempotent result retrieval.
- [SDK/host revision incompatibility] → Explicit negotiation and tests at JSON-RPC boundaries; stop on unresolved protocol decisions rather than advertise mock support.
- [Unbounded background work] → Retain existing admission/concurrency limits and bound new retained state and subscriptions.

## Migration Plan

Additive extensions and opt-in asynchronous behavior for legacy tool clients. Add durable storage changes compatibly with the existing schema/version policy and document retention/recovery. Do not modify real user state during development. Rollback must not reinterpret in-flight or uncertain work as safely retryable.
