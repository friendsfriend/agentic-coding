# Contract comparison

Pinned sources: see [`SOURCE.md`](SOURCE.md).

## Tasks (`io.modelcontextprotocol/tasks`)

| Upstream contract (`cc9aaac…`, `2026-07-28`) | Local implementation |
| --- | --- |
| Client capability in `params._meta["io.modelcontextprotocol/clientCapabilities"].extensions` | Read by `clientExtensionCapabilities`; task methods return `-32021` unless `io.modelcontextprotocol/tasks` is declared. |
| Server capability in `server/discover` `capabilities.extensions` | `createTasksExtension` registers it only for the modern `2026-07-28` server instance. Legacy Skills advertisement is unchanged. |
| `tools/call` may return flat `CreateTaskResult` with `resultType: "task"` | Intercepted modern `env_execute`/`env_launch` return the flat seed with the durable operation ID as `taskId`. |
| Task statuses `working`, `input_required`, `completed`, `failed`, `cancelled` | `working` for approved/issued, `completed` for completed, `cancelled` for interrupted after cancellation intent, `failed` for restart interruption/rejection. `input_required` is not produced or advertised. |
| `tasks/get` returns `resultType: "complete"` plus a detailed task | `operationTask(..., "complete")` returns the same fields; completed includes the original tool result. |
| `tasks/update` and `tasks/cancel` return empty `resultType: "complete"` acknowledgements | Implemented; update acknowledges only owned tasks and never fabricates input requests. |
| Completed task `result` matches the original `tools/call` result, including `isError: true` tool failures | Completed task result is a 2026 `CallToolResult` with `resultType: "complete"`, `content`, `structuredContent` and optional `isError`. |
| Cancellation is cooperative and may end in another terminal status | `tasks/cancel` records intent and aborts the current owned run; it does not stop borrowed/shared resources or rewrite a terminal outcome. |
| Owner-only access; no `tasks/list`; invalid ID is `-32602` | Unknown or cross-owner IDs return task-not-found; no list method is implemented. |
| `Mcp-Name` routing header equals `taskId` | The bridge synthesizes it; the SDK validates modern standard headers for custom task handlers. |

## Events (`io.modelcontextprotocol/events`)

| Upstream contract (`c77b843…`, Beta) | Local implementation |
| --- | --- |
| Extension capability with optional `listChanged` | Advertised as `{ listChanged: false }` only on the modern era. |
| `events/list` returns `{ resultType: "complete", events }` | One push-only descriptor: `environment.operation.settled`. |
| `delivery` is a non-empty subset of poll/push/webhook | Advertised as `["push"]`; poll and webhook are not implemented or advertised. |
| `inputSchema` validates arguments | `{ repository?, operationId? }`, strict; unauthorized values are `Forbidden`. |
| `payloadSchema` validates `data` | Sanitized operation/task identity, kind, outcome, labels, repository, settle time, result presence, readiness and cancellation/inspection flags. No logs, plans, secrets or output. |
| `events/stream` confirmation is `notifications/events/active` with cursor, truncated, heartbeat grant and subscription ID | Implemented. |
| Events are `notifications/events/event`; heartbeats are `notifications/events/heartbeat` | Implemented with stable event ID and monotonic cursor. |
| `cursor: null` starts from now; cursors replay historically; `maxAgeMs` bounds replay; gaps report `truncated: true` | Implemented against the durable bounded outbox. |
| Push cancellation releases stream resources; heartbeats keep liveness | Request abort/cancel unsubscribes and clears timers; a finite per-stream buffer closes laggards and preserves durable replay. |
| Authorization at subscribe and delivery, cross-principal isolation | Repository plus exact durable scope checks; cross-owner operation filters are refused. |
| `Mcp-Name` equals `params.name` on `events/stream` | Validated; the bridge synthesizes it. |

## Corrections made during repair

- Completed Tasks results now stamp `resultType: "complete"` on the embedded
  `CallToolResult`, matching the modern core result vocabulary.
- Tasks and Events are advertised only on the negotiated modern era. The static
  Skills extension is still advertised on legacy connections, preserving the
  committed Skills behavior.
- Intercepted modern task-admission refusals now carry
  `resultType: "complete"` instead of bypassing the modern result discriminator.
- Event push streams now enforce a finite per-stream byte budget and close slow
  consumers, releasing listeners and timers while leaving durable replay intact.
- Restart retains read/replay authorization for persisted principal/repository
  scopes without restoring execution, shutdown, logs/telemetry or PID authority.

## Deliberate non-claims

- No Tasks `notifications/tasks`, `subscriptions/listen` task IDs, `input_required`, poll or webhook delivery modes.
- No event-granted authority, no durable subscription state owned by the server, and no live OpenCode wake-up claim.
