## Context

The server adapter wraps env_execute/env_launch and routes owned operation handles through authenticated direct MCP event streams. Completion notices currently serialize receipts. Streams commit cursors after consumer acceptance and reconcile truncated replay. Native no-op automations do not publish deliveries to the plugin event bus and are not a viable bridge.

## Goals / Non-Goals

**Goals:** concise trustworthy notices; safe observable subscription state; preserved routing, ownership, cancellation and cursor semantics; small functional tests.

**Non-Goals:** changing runtime-exit detection, readiness-change events, restart automation, environment action tables, polling, changes to the generic Events sidebar, live child validation, or conflating app health/registered automations with push transport.

## Decisions

1. Pure bounded allowlist formatting, not truncation of serialized receipts. Include a bounded safe operation identity, terminal operation/task state separately from tool/test result, validated exit code/readiness source where available, and existing-tool retrieval instructions. Omit output, logs, exception messages and arbitrary labels. Runtime-exit notices follow the same policy and grant no cleanup authority.
2. Track each existing direct stream's connected/reconnecting/failed lifecycle and replay gap/recovery independently of application readiness. Observe real transitions; preserve commit-after-consumption and retry/cancellation behavior. A gap remains visible through recovery and is not silently equated with complete runtime-exit replay. Fatal adapter/recovery failures must not look connected.
3. Parent approved a richer Environment push section, using minimal read-only public host RPC snapshot and pushed change events. The subsequent same-batch expansion also authorizes a small Environment-owned native session sidebar workload section, not any change to independent Events. Verify exact OpenCode 2.4.3 contracts against extracted public npm packages under `/private/var/folders/x4/rl6cl_z563q1kym63q_30v_m0000gn/T/opencode/environment-plugin-contract/`; add portable contract/dependencies as necessary, never private/sibling host imports. Do not invent a plugin-local environment action registry.
4. Subscribe/read race and component disposal must be handled so stale snapshots/events cannot replace newer state or update disposed UI. Lifecycle reporting must not block event consumption or weaken execution refusal guarantees. Expose only fixed enums and bounded data; mask raw server errors and credentials.
5. Local fake-backed/public-boundary tests establish presentation and routing rules, not live host compatibility. Parent owns the repeated isolated disposable fixture with normal stop and confirms no unexpected-exit wake-up; document procedure without marking it executed by this change.
6. Sidebar inventory is scoped to the open session's canonical repository/worktree, not creating session ownership. Include only controller-owned active workloads from existing authorized registry-backed observation boundaries, including another session's workloads in that workspace; exclude borrowed/shared services and unrelated host containers. No host Docker scan, renderer-created server/runtime or duplicated handler table. Use compact bounded theme-aware rows (safe name and honest runtime/readiness status), accessible text alongside glyphs and a distinct header transport/routing-health indicator rather than redundant per-app badges. Never call docker-running endpoint/application health, nor disconnected transport application failure. Expose unavailable/unknown/stale honestly. Use event-driven updates plus explicit refresh, no polling; focus/worktree changes immediately discard prior rows and stale pending results/listeners. Missing public host/sidebar or authoritative status contracts that materially enlarge scope return to parent.

## Risks / Trade-offs

- Public host API differs from local structural stubs → inspect installed 2.4.3 declaration/implementation contracts and record provenance; stop for consequential unsupported-contract decisions.
- Lost stream/replay frames create false confidence → independent lifecycle/replay indicators, retain gap history/recovery meaning, no fabricated app-health claims.
- UI notification failure affects routing → isolate presentation delivery from critical cursor/receipt consumption.
- Existing full suite exceeds 12–15s target (parent reference 211 tests/82 files/18.06s) → measure baseline and complete final unfiltered suite; explain material changes, no exclusions/retries/shortened product timers.

## Migration Plan

Deploy server and TUI plugin together with portable RPC contract. An unavailable/mismatched server must render health unavailable, not healthy. Rollback restores prior adapter/UI without changing retained operation authority or cursors. No live deployment is authorized for children.

## Approved observation-contract extension

Parent approved extending the EXISTING registry-backed read-only observation contract because retained owned handles alone cannot establish active workloads. Return bounded current-workspace controller-owned workload evidence distinguishing verified running, terminal/exited and unavailable/unknown. Include bounded operation identity where needed to join retained runtime exits without exposing plans or credentials. Query only exact recorded live owned resources; never arbitrary host resources or borrowed/shared services. Scope includes other sessions' workloads in the same repository/worktree within existing authorized client/controller authority. Unsupported liveness is unknown. A controller restart must never restore saved-PID/process-handle authority, adoption or cleanup rights. Preserve readiness source distinction. Derive MCP/UI behavior from the existing capability registry, without a second handler table or renderer runtime access. Sidebar may show an explicit small unknown/unavailable indicator instead of silently treating unknown handles as active; terminal workloads are not active rows.

## Open Questions

None at proposal time. Parent approved the Environment-only display contract.
