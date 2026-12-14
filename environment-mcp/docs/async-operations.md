# Async operations, Tasks and Events

Environment MCP returns a durable operation handle as soon as a build, test or
start is admitted. The operation journal, not the client connection, owns the
execution. A disconnect cancels only the request or subscription; it never
cancels admitted work or causes re-execution.

## Protocol provenance

The implementation targets protocol revision `2026-07-28` and negotiates two
official extensions through per-request client capabilities:

| Extension | Identifier | Source |
| --- | --- | --- |
| Tasks | `io.modelcontextprotocol/tasks` | `modelcontextprotocol/ext-tasks`, immutable `2026-07-28` schema |
| Events | `io.modelcontextprotocol/events` | `modelcontextprotocol/ext-events`, Beta specification for `2026-07-28` |

`@modelcontextprotocol/server`/`client` `2.4.0` ships the Tasks wire schemas and
types, but explicitly states that `tasks/get`, `tasks/update`, `tasks/cancel`
and `notifications/tasks` have no typed SDK runtime. It does implement
`server/discover`, custom request handlers with explicit schemas,
`subscriptions/listen` routing for core change notifications, and the modern
per-request envelope. Environment MCP therefore uses narrow local adapters:

- Tasks methods are validated custom request handlers on the SDK server.
- `events/list` is a validated custom request handler.
- `events/stream` is served by the authenticated HTTP route as an SSE response
  of JSON-RPC notifications, because the SDK has no streaming custom-method
  handler.
- A task-augmented `tools/call` result is returned by the authenticated HTTP
  route only after the same capability-registry admission used by ordinary
  calls. No action handler is duplicated in a transport.

The direct read-only stdio mode does not advertise either extension because it
has no execution authority. The `--connect` bridge is a stateless JSON-RPC proxy
over the authenticated shared listener; it constructs no journal, session,
scope or runtime adapter. Skills uses the same `McpServerExtension` attach hook,
and the transparent bridge forwards Skills, Resources, `server/discover` and
Tasks/Events without transport-specific method tables.

## Ordinary asynchronous receipts

The agent-facing `env_wait` action has been removed from the shared registry,
including MCP and UI discovery. Completion workflows must establish the host
event watch before dispatch and read the authoritative result after the event.
Do not replace the removed action with polling or scheduled status checks.
Hosts without event handling must report the integration gap rather than promise
automatic completion. Ordinary receipts and Tasks remain supported result
formats; neither requires a blocking wait tool.

This is a breaking tool-surface change. Rebuild/deploy the server and refresh the
host's MCP discovery so existing sessions stop seeing the removed action. Watches
are host-owned and must still be established in each relevant session; removing
the tool does not create subscriptions automatically.

A client that does not declare Tasks keeps the existing tool-result shape:

1. `env_execute` or `env_launch` returns an immediate `operation` receipt with
   `receipt: null` while work is running.
2. A repeated request with the same `requestId` and content returns the same
   operation identity and never dispatches twice.
3. `env_operation` reads the durable receipt, including bounded live output for
   an issued operation. Agents retrieve completion results after the
   `environment.operation.settled` event, not through blocking waits or polling.
4. Success, execution failure, cancellation intent, readiness source and
   inspection-required uncertainty remain observable in the receipt.

This is the supported route for OpenCode versions whose native Tasks support is
not established. OpenCode 2.4's merged MCP Events work
(`anomalyco/opencode#65271`) supports Events push delivery and event
automations; this repository does not claim native OpenCode Tasks support.

## Negotiated Tasks

When a modern request declares
`extensions["io.modelcontextprotocol/tasks"]`, `env_execute` and `env_launch`
may return `CreateTaskResult` (`resultType: "task"`). The task ID is the durable
operation ID. The server returns it only after the journal record exists.

- `tasks/get` returns `working`, `completed`, `failed` or `cancelled`.
  A build/start failure is a normal completed tool result containing
  `isError: true`, matching the extension's separation from JSON-RPC task
  failures. An operation interrupted by controller restart, with no retained
  terminal result, is reported as `failed` with an explicit interrupted code.
- `tasks/cancel` records cooperative cancellation intent and aborts the current
  in-process run when one exists. It never stops borrowed/shared resources and
  never guarantees a `cancelled` terminal state; work that already finished
  keeps its immutable outcome.
- `tasks/update` is accepted for an owned task and acknowledges an empty result.
  This implementation never enters `input_required`; no input requests are
  manufactured.
- Another client's task ID, or an unknown ID, is refused as task-not-found
  without disclosing whether the ID exists.

## Events push

The server advertises push-only operation-completion and runtime-exit events.
`environment.operation.settled` describes startup/build/test settlement. Poll and webhook delivery are not advertised
and are not implemented. The event descriptor's `inputSchema` accepts optional
`repository` and `operationId` filters; `payloadSchema` contains only the
operation/task identity, kind, outcome, application/target/action labels,
repository, settle time, readiness when known, and a result-presence flag. It
never contains logs, plans, credentials, output or borrowed-resource identities.

`events/stream` follows the extension's push lifecycle:

1. `notifications/events/active` reports the granted heartbeat interval and the
   position the client may persist. `truncated: true` explicitly reports a
   history gap.
2. `notifications/events/event` carries stable `eventId`, timestamp, sanitized
   `data`, and a cursor.
3. `notifications/events/heartbeat` advances the cursor during quiet periods.
4. Cancelling the HTTP request or closing stdio releases the subscription and
   its buffered resources without touching admitted execution.

Authorization is checked when the subscription is created and again for every
delivered event. A client sees only its own durable scopes, even when several
clients share one repository. Repository or operation filters that point
outside the caller's authority are refused.

Terminal state and its replayable event are written in one journal transaction.
The bounded durable history retains the most recent 512 terminal events.
Cursors remain monotonic across truncation, and a cursor older than retained
history (or older than a requested `maxAgeMs` floor) produces
`truncated: true` rather than a fabricated replay.

## Runtime exits

`environment.runtime.exited` reports a later exit of a process or container that
the current controller actually created. It is not a second completion of the
startup task. The operation retains `runtimeExits` with a stable event/resource
ID, owning operation, app, target, exact workspace, runtime kind, observation time,
exit code when available, `requested` flag and evidence source. The projection
and replay event are committed atomically. Payloads contain no PID, container
identity, socket, logs, telemetry or secrets.

Processes are observed through the current live child handle (`process-exit`).
Docker/Podman containers use a read-only CLI `wait` against their exact immutable
owned ID (`container-wait`), with at most one observer per owned resource (the
controller's owned-resource limit is 256). Observer cancellation kills only the
wait client, not the container. Compose-created owned containers are included;
borrowed/shared services, images, networks and Helm workloads are not watched.
Each owned resource contributes at most one exit record, with up to 32 exit
records per operation and the existing shared 512-event replay budget.

Only successful startup receipts establish these observers. Missing observer
capabilities, disconnected engines, CLI failures, controller shutdown and restart
do not establish an exit. Saved PIDs/containers are never adopted for monitoring.
Startup readiness remains historical evidence, not ongoing application health.
No event is a guarantee of continued availability if no exit has been observed.

Before a planned stop, the controller records stop intent in its live observer
state. Any exit observed during that stop is requested; already released records
are suppressed. Intent remains attached to a retained resource after an uncertain
stop. Graceful controller shutdown cancels observers without manufacturing crash
events. Exit observation never releases ownership or grants cleanup authority.

The OpenCode adapter establishes two authenticated standard MCP push streams before execution,
retains routing for successful process/container/Compose/launch operations after
their initial completion, and retrieves `env_operation` on runtime events. It
uses the authoritative exit record, not the incoming event's requested flag, to
suppress planned stops. Unexpected exits queue one stable-ID notice to the
originating session advising state/log inspection, never automatic restart.
Reload recovery performs one receipt reconciliation; no agent polling loop is
introduced. Retained runtime routing is bounded to 128 operations per session;
reaching the limit refuses further execution rather than silently dropping an
active watch. Session deletion removes routing; unloading the location adapter
closes both subscriptions while retaining their durable cursors. The adapter
does not rely on the native automation event bus: OpenCode 2.4.3 automations
consume their own `mcp.follow` stream without publishing plugin-bus events.

This adds optional operation fields and a new durable event variant. Existing
journals load in the new version without restoring runtime authority. Older
binaries with strict schemas cannot read journals containing these new records;
do not roll back a populated journal without a reviewed backup/upgrade plan.

Functional checks cover a process crash after startup, planned-stop suppression,
container-exit publication, durable runtime observations after journal reopen,
event-name/client-scope filtering, host session routing and duplicate/reload
handling. Fake-backed container checks do not prove live engine compatibility.

#### Direct-push live verification (2026-12-04)

The deployed controller advertises both event types. After replacing the broken
automation-to-plugin-bus handoff with direct MCP push, operation
`43aab550-c5ef-4123-a927-e5bb3c5c0a44` was dispatched from the original session
without further adapter edits. Its completion notice resumed that session with
the authoritative receipt: **958 tests across 70 files passed in 64.95 s**, exit
code 0, no timeout. No wait tool, polling or reload recovery was used for this
fresh completion. This was an offline test command, not application health proof.

The earlier original-session operation `258f33b2-32cd-412a-9728-cd7cc76d7dfa`
passed in 61.33 s; the disposable-session operation
`826484cd-3446-4a29-956c-c29fd4a55ad8` passed in 41.95 s and its own session
reported its completion notice. Those notices were recovered during the adapter
repair, so they are not a fresh two-session live-delivery proof for the final
transport. The disposable session was deleted and a subsequent automation list
confirmed that no legacy adapter-created no-op automations remained.

Fresh two-session delivery and host-restart recovery were subsequently checked:
the original session's operation `8debbac5-a997-45e3-b013-6cbdf4400c7a` passed
958 tests across 70 files in 52.84 s. A disposable session admitted operation
`9879b57e-9b5b-4439-9b8b-904b565c0abd` before the explicitly authorized shared
OpenCode host restart. After restart that session received its own completion:
958 tests across 70 files in 69.29 s, exit 0, no timeout. It explicitly reported
that no different operation notice reached it. The original session received
its own notice, not the disposable operation's raw completion. The disposable
session was deleted afterward. Neither operation was repeated during recovery.

Real container crash notification was then verified using an explicitly
authorized, isolated temporary controller and host adapter connection. The
shared controller refused configuration writes with `configuration-busy` because
an existing application container was owned there; neither that container nor
the shared configuration was changed to force the test through.

The disposable Compose fixture used the approved public `python:3.13-alpine`
image, no credentials or host mounts, no dependency services, and a loopback-only
HTTP endpoint. It borrowed Docker's ordinary bridge without creating a test
network or volume. Startup operation `24084fa6-121b-4466-bc30-8edb1e1176de`
reported `ready` from the declared `endpoint` probe. A separate configured shell
target sent a POST to the fixture's self-exit endpoint through Environment MCP;
its command completed with output `exiting-23`.

The originating session then received `environment.runtime.exited` for the
startup operation, with event ID
`runtime-exit:94a37b61-2dd7-476d-a54e-a54ca9e8728c`, exit code **23**,
`requested: false` and evidence source `container-wait`. An explicit subsequent
`env_operation` read confirmed the same retained `runtimeExits` record while the
successful startup receipt remained unchanged. `env_logs` confirmed the health
GET and self-exit POST. This exercised live Docker/Compose container-exit
detection, standard push delivery and host-adapter session wake-up; no Docker
kill command, polling loop or automatic restart was involved.

Cleanup used the isolated controller's `env_stop`, which returned `remaining: 0`;
`env_status` then confirmed `owned: []`. The temporary host plugin/connection,
controller process, token, state and configuration were removed. Final host
inventories contained only the original Environment MCP connection/adapter.
The downloaded public image remains in the engine cache; no image-wide deletion
was attempted because it is not exclusive cleanup authority. Live Podman,
multi-container exit sequences, controller-restart runtime monitoring and
planned-stop suppression are not established by this single Docker crash check.

A final shared-controller ownership read no longer listed the pre-existing
frontend container that had blocked configuration writes earlier. This check
issued cleanup only for the isolated fixture's exact container, not that frontend
container; the reason for the shared ownership change was not investigated.
Consequently this record does not claim that unrelated live state remained
unchanged throughout the verification window.

The package checks passed lint, both
type-checks and 211 tests across 82 files (0 failures, 18.06 s). This remains above
the 12–15 s suite target; concurrent application tests and unrelated checkout
changes limit timing comparisons, and no new performance baseline is claimed.

## Pinned contract evidence

The reviewable upstream snapshots are vendored under `docs/upstream/` with the
exact commit IDs, paths and SHA-256 digests recorded in
[`docs/upstream/SOURCE.md`](upstream/SOURCE.md):

- Tasks: `modelcontextprotocol/ext-tasks` commit
  `cc9aaac1047a9440b07486e38f37060bbebeef4c`, immutable
  `schema/2026-07-28/` and `specification/2026-07-28/tasks.md`.
- Events: `modelcontextprotocol/ext-events` commit
  `c77b84395eff0ae32f53b0516c2214fe276ed050`,
  `specification/beta/events/events.mdx`.

The installed SDK `2.4.0` Tasks exports are deprecated `2025-11-25`
interoperability vocabulary, not a modern Tasks runtime. The local adapters were
checked against the pinned snapshots. In particular, task and intercepted
admission results carry the modern `resultType` discriminator, and Tasks/Events
are advertised only on the negotiated `2026-07-28` era; the static Skills
extension keeps its legacy-era advertisement behavior.

## Race-safe OpenCode-style workflow

The host must establish its watch boundary before submitting work when it needs
every event:

1. Open an `events/stream` subscription for `environment.operation.settled`
   with `cursor: null` (or the last persisted cursor) and, where useful, the
   current repository filter.
2. Read `notifications/events/active` and retain its cursor.
3. Submit `env_execute`/`env_launch` with an idempotent `requestId`. On a
   non-Tasks host, keep the ordinary `operation` receipt. On a Tasks host,
   retain the returned `taskId`.
4. Continue unrelated work. Do not poll in an agent loop.
5. When the terminal event arrives, use its operation/task ID to call
   `env_operation` or `tasks/get` for the authoritative receipt and bounded
   output. Event receipt is not execution authority.
6. On reconnect, pass the last retained cursor and a bounded `maxAgeMs`. If the
   stream reports `truncated: true`, fetch authoritative state instead of
   assuming the gap was empty.

If the subscription was never established before a fast operation finished, the
completion is still authoritative through `env_operation`/`tasks/get`; the
server does not replay from `cursor: null`, because the extension defines that
as "start from now".

## OpenCode Environment push and workloads

The OpenCode adapter queues a bounded summary in the originating session, not
the receipt. `task completed` means the operation settled; `Tool result:
failed` can still mean a test or command failed. Treat exit and startup
readiness fields as observations with their stated source. Fetch the complete
result or retained runtime exit with `env_operation` and the notice's
`operationId`; use `env_logs` for available runtime logs. A notice confers no
cleanup or restart authority.

The **Environment push** section shows separate direct MCP completion and
runtime-exit streams. `Connected` means the stream accepted its active boundary;
`Reconnecting` means that boundary is absent; `Failed` means tracking or
consumption failed. A consumer failure can recover on successful replay. The
cursor moves only after consumption and persistence. A replay gap stays visible
through reconciliation. `Gap reconciled` means retained receipts were checked,
not that every missing runtime exit could be recovered. `Unavailable` means
the host/UI could not obtain the read-only snapshot. None of these states
describes application health or the independent **Events** automation list.

The native session sidebar's **Environment workloads** section reads
`env_status` with `{ workspace: <session directory>, appFamily: true }`. The
controller resolves the Git family to configured apps and selects only scopes
already authorized for the caller. It returns up to eight exact owned
resources across launch worktrees, including resources admitted by another
session or subagent within that authorization boundary. Each row identifies
its recorded launch worktree for grouping. Omitting `appFamily` preserves the
workspace-only observation and does not return worktree labels. Shared and borrowed resources
are excluded. A live process handle or an exact recorded container inspection
can establish running; engine health is not endpoint/application health. An
exit observation supersedes startup evidence. Unsupported or unavailable
verification, including a saved process record after controller restart,
remains unknown. No saved PID is probed or adopted. Exited rows are omitted;
unknown and truncated inventories are labeled. Status invalidations refresh the
snapshot without polling; **Refresh Environment workloads** in the command
palette (or the sidebar's **Refresh workloads** control) performs one read.
On inventory stream loss, the last observation is labeled stale independently
from both application state and the direct MCP push indicator.

### Workspace notifications

The shared controller projects new operation outcomes and unexpected owned exits
into the canonical Git worktree feed. Requested exits are not crashes. The
feed shows only an app identifier and a fixed outcome description; it does not
copy logs, runtime identifiers, credentials or receipt contents. Worktree
authorization is checked by the controller against the client's configured
Git repository families. Linked worktrees remain separate, even when they share
a branch; different controllers do not synchronize.

`env_notifications` lists retained errors for the selected worktree and reports
whether the authenticated client can acknowledge each error. Both MCP and the
sidebar use `env_acknowledge_notification` with the same authority: the original
configured client identity and repository that owned the operation, and the
notice's canonical worktree. That durable ownership binding survives controller
reopen and journal scope pruning. Sessions sharing that credential can acknowledge
across historical scopes; scope UUIDs are receipt provenance, not authentication.
The sidebar labels expired receipts without
restoring access. Foreign observers cannot use a notice to inspect a receipt or
control a runtime. Acknowledgment only removes the notice.

The state directory retains up to 128 unacknowledged errors, without eviction.
If full, the controller remembers lossy worktrees in up to 128 overflow markers.
Beyond that it displays a controller-wide warning without exposing worktree
identities. Overflow warnings survive reopen and clear when the last retained
error is acknowledged. Lost notices are not reconstructed. A storage failure
surfaces a warning and disables acknowledgment until the ledger can be reopened
successfully; it does not fail an operation or alter its push delivery.

The private worktree feed invalidates snapshots after changes and reconnects.
If a snapshot fails, stale rows cannot be acknowledged; use **Refresh Environment
notifications** to retry without waiting for another event. Operations lacking
original checkout attribution do not produce notices. An attributable operation
newly interrupted at controller startup can produce a durable failure notice.
It does not replay live notices. Successes and cancellations reach only active
subscribers and expire ten seconds from occurrence, using the original expiry
even across refresh. The sidebar also bounds live rows and indicates overflow
without evicting active rows. No new workload monitoring or polling is used.
Automated checks use offline fixtures. The separate pinned live runs below
establish the listed native-sidebar and direct-MCP behaviors, plus one bounded
session-bound planned-stop scenario.

#### Pinned live notification acceptance (recorded 2026-12-08)

The explicitly authorized run used source commit
`8501253d043951983051176d41ab586952f86ed0`, tree
`f397e4157e0d35704a7592434a3c98f6cb299261`, extracted into a disposable
snapshot. The controller and both OpenCode plugin entrypoints used that snapshot;
all 2,319 tracked blobs and modes matched before and after the run. These results
apply to that pinned source, not automatically to subsequent changes.

A private OpenCode 2.4.3 host and Environment controller used isolated settings,
state and credentials, a disposable Git repository and linked worktree, and shell
fixtures. Before dispatch, the host reported zero credentials and zero available
providers. No model calls, image pulls or shared-service changes occurred.

| Check | Observed result |
| --- | --- |
| Success expiry and isolation | Operation `445a21d9-fdb9-451d-b05a-6e5f2d8e1a68` appeared only in the originating native sidebar. Refresh at +4.83 s did not reset expiry; the row was visible at +9.55 s and absent at +10.56 s, measured from settlement. |
| Persistent error | Error `8e361d03-ab16-4086-ba54-1264b47a636e` survived refresh and TUI reconnect and remained absent from the linked worktree. |
| Acknowledgment authority | A second client could observe the error read-only. Wrong-client and wrong-worktree acknowledgment attempts returned `operation-unavailable` and left it intact. |
| User and agent-tool acknowledgment routes | The origin's native TUI command removed the first error; an explicit origin-authenticated MCP call removed error `0a0a433b-5f24-47fd-a9ee-efa5dfb15571`. Both removals reached the sidebar, with both receipts unchanged. This verifies the tool route, not a model choosing to invoke it. |
| Two intentional owned-process stops | Starts `25b06fd0-1e6f-40d2-bf4b-ac8bcfafca6a` and `fb382906-6e26-47a8-9dfd-5629c7d6308b` each reached ready and owned distinct processes. Each exact stop returned `remaining: 0`; MCP inventory and native app rows cleared without a crash notification. |

Neither stopped operation retained a runtime-exit record, and the connected MCP
watch saw no exit event. There is therefore no `requested: true` record to cite.
The starts used direct authenticated MCP, not OpenCode's session-bound transformed
tool path. That run did not verify host agent wake-up suppression: no supported
model-free invocation of that path was established, and silence is not a pass.
The separately authorized model-backed check below supplies the host-routing
positive control for one later start/stop cycle.
This run also did not exercise controller restart or receipt pruning.

Cleanup was confirmed through Environment MCP: zero owned resources and empty
workload views in both fixture worktrees. Private TUIs, host and controller were
closed, and the exact fixture and source snapshot were removed. Existing sessions,
shared configuration, services, and repository files were not changed by the run.

#### Actionable failure native-UI acceptance (2026-12-09)

The private Environment controller and both plugin entrypoints used feature
commit `e95111ba3472f0694d7cf8eaf6f70fbe7c4d938e`, tree
`e07c8765e8d860e3035632b5545bb7acbe292262`, with parent
`0273b0d6c3b136fac62c58a039ed1aa5d561b747`. All 2,327 tracked blobs and modes
matched the pinned snapshot before and after acceptance. Native hosts ran
OpenCode **2.4.5** with zero credentials and zero available providers; no model
calls occurred. This evidence applies to the pinned feature, not automatically
to subsequent UI changes.

| Check | Observed result |
| --- | --- |
| Evidence-based failure guidance | The native sidebar showed `acceptance-app: Test failed`, the structured nonzero exit, and guidance to inspect the receipt and available logs. Fixture output saying `authentication failed` was neither echoed nor used to diagnose an authorization failure. |
| One on-demand receipt read | **Open operation details** displayed receipt `076e3a1c-252f-4790-b256-65632db7b9b1`, target `fail-test`, action `test`, and its output. Controller diagnostics recorded exactly one `env_operation` call across opening, viewing and closing, and zero acknowledgment calls. The error remained visible after closing. |
| Explicit acknowledgment | The native **Acknowledge** command removed the row from origin and observer sidebars. The receipt remained readable at revision 3 with a failed result and exit code 23. |
| Foreign-client privacy | The observer sidebar showed a generic failure, unknown cause and a neutral details-unavailable label, without receipt-derived diagnosis, payload or open/acknowledge controls. Its authenticated MCP receipt read returned `operation-unavailable`. |
| Linked-worktree isolation | The linked worktree showed no notification; an acknowledgment attempt there returned `operation-unavailable`. |

**Not exercised:** receipt expiry or access disappearing after the Open action
was rendered. The foreign observer verified the unavailable native state, not a
late refused read from an already-rendered action. These cases remain unverified
by this live run.

Authenticated Environment MCP confirmed zero owned resources for both clients
and empty workload views in both worktrees. Private TUIs, hosts and controller
were closed, and the exact temporary root was removed. No production files,
Git refs or shared services were changed during acceptance.

#### Recovery and stale-detail acceptance (2026-12-09)

Private OpenCode **2.4.5** hosts exercised controller restart, reconnect and
worktree identity against committed snapshot
`812ec023414600dd6b164f92c2547ba790a82260`, tree
`87771efd7a77cb44acac7f7002d3fa2f54c3ce44`. Native checks established:

- Graceful controller restart restored app inventory (an empty workload set) and
  exactly one retained error in both sidebars.
- TUI reconnect did not replay an expired success; live expiry occurred 10.026
  seconds after settlement.
- Origin acknowledgment cleared both native feeds; the observer remained
  read-only without receipt expansion.
- Restoring the same worktree recovered observation. A replacement checkout at
  the same path did not inherit the original operation's notification.

The initial run found that an explicitly failed refresh disabled acknowledgment
but left receipt opening available from a cached row. The three-file fix guards
both the visible action and its handler, closes details on observed invalidation,
and fences pending results. It preserves existing receipt-read authority and
explicit acknowledgment. Independent review was CLEAN; plugin lint, whole-package
type-check and 78 tests passed (5.54 seconds).

The live retest used base `3d3f2544adc9b53391daedaba0c7f47919861378` plus exactly
the reviewed changes in `WorkloadSidebar.tsx`, `notification-sidebar.ts` and
`notification-sidebar.test.ts`: diff hash
`da2488eae525c45ada0b4f8d8e811ed2e00603db`, candidate tree
`0704dc1f335d40491430486b06a7f37fc366d3eb`. All 2,346 tracked blobs and modes
matched before and after; source manifest SHA-256 was
`78b58063a7532dde1ad96945cbdd5288cbb82cd940592873275d9747bda72c8e`.
Explicit refresh while the worktree was missing removed Open from both sidebar
and palette, with no stale receipt reads or acknowledgments. Restoring the same
checkout and refreshing restored the action.

**Idle invalidation also passed at the existing 15-second SSE keepalive
boundary**, without a manual refresh or feed publication after removal:

| Boundary | Observed time (UTC) |
| --- | --- |
| Notification stream ready | 09:43:20.776–.777 |
| Existing keepalive | 09:43:35.811 |
| Original worktree moved away with receipt open | 09:43:35.821 |
| Same stream reached upstream EOF, with no intervening frames | 09:43:50.774 |
| Native dialog closed and stale actions disappeared | 09:43:50.804 |

EOF arrived 14.953 seconds after removal; native invalidation followed 30 ms
later. The stale palette offered no Open action, and pressing Enter added no
receipt read. After same-identity restoration and explicit refresh, receipt
`3112427d-6ea8-4ff3-8293-841cde1e350a` reopened at 09:43:51.425. Diagnostics
recorded one read before removal, zero additional reads while stale, one after
restoration and zero acknowledgments; the error remained retained.

An earlier 12-second idle observation ended before this boundary and did not
establish a failure of automatic invalidation. This evidence supports
heartbeat-driven, best-effort detection, not immediate filesystem detection.
No new watcher, polling loop or shorter keepalive was added. In-flight delayed
receipt responses and previously captured palette callbacks were not exercised
live. Graceful interruption settled its command before reopening; startup
recovery of an unsettled journal entry and saved-PID non-adoption were not proved
by these runs. The separate session-bound stop check below remains distinct.

Authenticated MCP confirmed zero owned resources before cleanup. Private TUIs,
hosts, relay and controllers were closed; exact temporary fixtures, source
snapshots and ephemeral host credentials were removed. No provider credentials,
model calls, shared-service changes or parent checkout edits occurred during
acceptance.

#### Session-bound planned-stop acceptance (2026-12-08)

A separately authorized private OpenCode **2.4.5** host used the explicitly
selected model `opencode-go/deepseek-v4.1-flash` (reported as DeepSeek V4.1 Flash
1017). The controller and plugin ran from commit
`90809c8357dd7cad121acde51b677184f576756e`, tree
`e00235d0be409a8519c52974236a7ec52430729d`. All 2,319 tracked blobs and modes
matched the pinned source before and after the test.

**PASS for one live session-bound cycle and its bounded observation window.**
Session `ses_daa6dfe65ffe2ijv0aRA2jYZai` invoked the fixture tool through Code
Mode, admitting operation `b996f10f-ce8c-481a-aa8e-e7698ea457e9`. Unlike a direct
MCP start, this established the completion adapter's originating-session routing:

| Boundary | Observed time (UTC) |
| --- | --- |
| Operation settled ready | 12:12:53.415 |
| Matching startup notice enqueued by adapter | 12:12:53.436 |
| Startup notice delivered by host | 12:12:54.981 |
| Agent execution, including startup handling, succeeded | 12:12:56.099 |
| Exact owned process released through authenticated Environment MCP | 12:12:56.125 |

Through three subsequent runtime-stream heartbeats and final receipt,
notification-feed and inbox reads (**2.723 seconds**), there was no observed
stream gap, crash record, unexpected-exit notice or new host execution. The host
recorded four completed model steps in one execution and zero post-stop steps in
that window. It recorded two Code Mode calls referencing fixture `env_execute`
discovery, but only one fixture operation was admitted. Provider-side request
counts were unavailable. No runtime-exit record was retained, so this check does
not provide a `requested: true` record.

This is not an unlimited no-wake-up guarantee, a second session-bound cycle, or
proof for container engines or later source/host versions. Environment MCP
confirmed empty ownership before the private host and controller were stopped.
The exact temporary root, including its ephemeral login store, was removed.
Shared configuration, sessions and repository files were untouched.

### OpenCode 2.4.3 public contract provenance

Implementation checked the extracted npm `@opencode/plugin`, `@opencode/client`
and `@opencode/core` 2.4.3 distributions. The server uses the public
`Plugin.Context.rpc.register` promise contract (`dist/promise/rpc.d.ts`), its
registration's `events.emit` and `dispose`, and a portable
`@opencode/schema/rpc` definition. The core RPC implementation registers by
location and emits `rpc.<id>.<event>` with that location. The public TUI
`Plugin.Context` (`dist/tui/context.d.ts`) supplies `client` and the reactive
`sidebar.content` slot input `{ sessionID }`. Session directory comes from
`data.session.get` or `client.session.get`, with public `session.moved`
invalidation. The public promise client's typed RPC helper reads the snapshot;
the public shared event stream exposes `server.connected` before the snapshot
read and then delivers location-scoped change notifications. The typed RPC
event helper filters out `server.connected`, so the UI uses the shared stream
directly for this ordering boundary. No private host modules are imported.

### Parent-owned session-bound planned-stop regression procedure

The pinned runs above cover two direct-MCP normal stops and one model-backed
session-bound cycle with a startup positive control and bounded no-wake-up
observation. The broader two-session procedure below was not completed in full;
its second session-bound cycle remains unverified. Direct MCP starts cannot
establish host routing. Repeating this procedure requires a supported model-free
dispatch path, or separate explicit approval for expected live-provider/model
calls; the recorded approval is not standing authorization for future runs.

After independent local verification, the parent must separately confirm
authorization for the exact configured repository, disposable worktree, app,
run target, two isolated idle host sessions, and both start and stop actions.
Use workspace discovery to confirm the repository association and worktree
authorization; browsing or a visible row does not grant execution authority.
If the exact scope or ownership cannot be confirmed, record the blocker and
do not proceed.

1. Confirm push connectivity. In the first session, start the explicitly owned
   run target with the configured repository and explicit worktree and a unique
   request ID. Record the operation receipt, owned instance identity and startup
   notice. Confirm the sidebar attributes the row to that workspace and not the
   other session's worktree.
2. Normally stop that exact owned instance via `env_stop` with app, repository
   and worktree. Verify ownership is released, the row disappears, and any
   retained exit is classified as requested. Inspect both session inboxes and
   execution history: no unexpected-exit notice or model wake-up should come
   from the normal stop.
3. Use the second isolated session to make a fresh start in the authorized target
   worktree with a new request ID, not an adoption or replacement. Record the
   new receipt and verify the row and startup notice for the new run. Stop its
   exact owned instance normally and repeat the same ownership, sidebar and
   inbox checks, including no stop-triggered model wake-up in either session.

Record the outcomes and any blocked steps. Do not restart the controller,
adopt existing resources, or use broad cleanup. Local fake-backed tests do
not establish this live behavior.

## OpenCode host automation contract

The following host operations were verified from the OpenCode harness tool
schemas available during implementation on 2026-12-03. They are host APIs, not
MCP configuration syntax invented by this repository:

- `opencode.list_mcp_events({ server })` lists events for a connected MCP
  server as `{ server, event, description?, args?, data? }`. Use the returned
  event name rather than guessing one.
- `automation.create({ name, trigger, action })` accepts an event trigger of
  `{ type: "event", server, event, args? }`. Its actions are `prompt`, `code`
  or `shell`; event watches must be created from a local session, not by a
  session ID over HTTP.
- `automation.resume` documents that an event watch requests replay from its
  saved cursor.

An actionable host setup is therefore:

1. Connect the environment server (for example the `environment-mcp` stdio
   bridge entry) and call `opencode.list_mcp_events` for that server.
2. Select `environment.operation.settled`. Register an automation whose trigger
   is `{ type: "event", server: "<configured server name>", event:
   "environment.operation.settled" }`. A pre-operation watch should use no
   `operationId` filter (or a repository filter); an operation ID does not exist
   until admission. The host owns the subscription and cursor.
3. Treat the host event's stable `id` as the deduplication key within that
   watch. `data.operationId` and `data.taskId` are the same durable identity;
   `data.outcome`, readiness and cancellation flags summarize the terminal
   state. The event cursor, not an agent polling loop, is the replay position.
4. On each wake-up, call `env_operation` or `tasks/get` with the event's
   operation/task ID. Only that response is the authoritative receipt; the
   event itself grants no execution or cleanup authority.
5. If the watch resumes with `truncated: true`, fetch the authoritative
   operation state instead of assuming the gap was empty.

The server implementation does not create host automations itself. Host watches
remain explicitly configured by the user or agent.

### Live host verification (2026-12-03)

An explicitly authorized check exercised the connected `environment-mcp` server
and the installed host's event automation runtime:

1. Created a temporary prompt automation for `environment.operation.settled`,
   filtered to the authorized `grid-allocation-frontend` repository, before
   dispatching its existing offline `test-shell` target.
2. `env_execute` returned an ordinary asynchronous operation receipt for
   `cffe1b79-c898-4985-b199-86208fd69b20` without waiting for the tests.
3. The completion event woke the original session through the host's prompt
   action. The agent then fetched `env_operation`, confirming `completed`, exit
   code 0, no timeout, and **958 tests across 70 files passed in 63.98 s**.
4. Deleted the temporary automation after receipt retrieval. No application
   service, database or container was started for this check.

This verifies the live watch → dispatch → prompt wake-up → authoritative receipt
path with ordinary operation receipts, not native host Tasks support, replay
after a host restart, or ongoing health monitoring. An earlier code-action watch
reached the automation runtime but failed host result validation with
`SchemaError(Expected Automation.CodeResult | null)`; that temporary watch was
also deleted. Code-action result handling remains unverified.
