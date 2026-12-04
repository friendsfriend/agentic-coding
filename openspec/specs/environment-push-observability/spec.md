# Environment Push Observability

## Purpose

Define how Environment reports operation outcomes, push subscription health, and workspace-owned workload status.

## Requirements

### Requirement: Bounded trustworthy operation notices
The adapter SHALL emit bounded allowlisted completion and runtime-exit notices containing safe operation identity, trustworthy outcome and available validated exit code/readiness source, plus retrieval guidance using existing tools. It MUST distinguish task/operation completion from failed tool/test results. It MUST NOT copy full receipts, output, logs, exception messages or giant untrusted labels. Existing ownership, identity checks and idempotent routing SHALL remain intact.

#### Scenario: Completed task with failed tool result
- **WHEN** an owned task settles but its authoritative tool/test result failed
- **THEN** the bounded notice distinguishes those outcomes and directs retrieval without copying untrusted result content

#### Scenario: Successful operation and runtime exit
- **WHEN** an owned successful operation settles or its tracked runtime exits unexpectedly
- **THEN** the adapter emits a safe concise notice with available validated outcome fields and no additional cleanup authority

### Requirement: Meaningful direct push health
The adapter SHALL expose connected, reconnecting and failed subscription lifecycle separately from app health and registered automations. It SHALL expose replay gaps and reconciliation/recovery meaning without claiming missing runtime exits were recovered. It MUST preserve authenticated ownership, commit-after-consumption, cancellation and reconnect semantics, mask credentials/raw errors, and avoid agent-turn spam or polling.

#### Scenario: Disconnect and replay gap recovery
- **WHEN** a stream disconnects and reconnects with truncated replay
- **THEN** health reflects reconnecting, gap and recovery state while the cursor advances only after successful consumption/reconciliation

#### Scenario: Consumer or adapter failure
- **WHEN** receipt reconciliation or a terminal adapter dependency fails
- **THEN** health does not falsely report successful tracking and exposes only safe failure state

### Requirement: Read-only Environment health presentation
The Environment UI SHALL show a separate Environment push section using public OpenCode 2.4.3 read-only RPC snapshots and pushed changes. It MUST NOT modify the independent Events sidebar, register environment actions, expose private payloads, poll, or generate synthetic turns for health. Unavailable information SHALL be distinguishable from connected state. Snapshot/event races and disposal SHALL not allow stale state to overwrite newer state.

#### Scenario: Open and close Environment UI during updates
- **WHEN** the Environment UI mounts, receives lifecycle changes and unmounts while reads remain pending
- **THEN** it displays current safe push state without app-health or automation claims and ignores stale/disposed updates

### Requirement: Honest planned-stop verification guidance
Documentation SHALL describe parent-owned repeated disposable-fixture verification with normal stop and no unexpected-exit wake-up. Local tests SHALL retain representative ownership and lifecycle safety coverage without claiming live validation.

#### Scenario: Planned stop verification handoff
- **WHEN** implementation and independent local verification complete
- **THEN** the parent receives the planned-stop procedure and the report clearly separates local evidence from unperformed live checks

### Requirement: Compact current-workspace owned workload sidebar
The Environment plugin SHALL provide its own small bounded theme-aware read-only native session sidebar section, independent of generic Events. It SHALL show safe names and honest statuses only for controller-owned active containers/apps in the open session's repository/worktree, including those started by other sessions there. Inventory MUST derive from existing authorized registry-backed observation boundaries; borrowed/shared services and unrelated host containers MUST be excluded. The renderer MUST NOT scan host Docker, construct runtime/server adapters or duplicate environment action tables. It SHALL expose transport/routing event health distinctly, with accessible labels and compact glyphs not color alone; a header indicator suffices. It MUST NOT equate docker-running with endpoint/application health or transport disconnection with app failure. Unavailable, unknown and stale information SHALL remain honest. Updates SHALL be event-driven with bounded explicit refresh, no polling, mutation controls, restarts or agent turns. Focus/workspace changes and disposal MUST prevent late results or leaked listeners from exposing another workspace's rows.

#### Scenario: Another session owns workload in the current workspace
- **WHEN** the current workspace contains controller-owned active workloads started by another session, borrowed services and unrelated host containers
- **THEN** only the controller-owned active workload names and honest statuses appear with distinct transport-health meaning

#### Scenario: Navigate while inventory read is pending
- **WHEN** the user changes session/worktree before an inventory read or pushed update finishes
- **THEN** prior workspace rows disappear immediately and late results cannot replace the new workspace snapshot

#### Scenario: Transport loss and explicit refresh
- **WHEN** push connectivity fails or the user explicitly refreshes the sidebar
- **THEN** the bounded accessible section shows safe unavailable/stale transport information independently of workload runtime/readiness and performs only authorized read operations

### Requirement: Authoritative owned workload observation
The existing registry-backed read-only observation contract SHALL expose bounded current-workspace controller-owned workload status distinguishing verified running, terminal/exited and unavailable/unknown evidence. It SHALL preserve readiness-source distinctions and include safe operation identity where necessary for attribution to retained runtime exits, without plans or credentials. It MUST NOT equate owning a handle with running. Queries MUST be limited to exact recorded live owned resources, excluding borrowed/shared and arbitrary host resources, and SHALL preserve existing authorized client/controller boundaries while including other sessions' workloads in the same workspace. Unsupported liveness SHALL return unknown; controller restart MUST NOT restore saved-PID/process-handle authority, adoption or cleanup behavior. MCP/UI parity SHALL derive from the existing capability registry. The sidebar SHALL omit terminal workloads from active rows and MAY present a small explicit unknown/unavailable indicator for unverified resources.

#### Scenario: Retained handle after runtime exit
- **WHEN** an owned handle remains recorded after its attributable runtime exit
- **THEN** observation reports terminal/exited evidence instead of verified running and the active sidebar excludes that workload

#### Scenario: Unsupported liveness or restarted controller
- **WHEN** current live ownership cannot verify runtime liveness, including after controller restart
- **THEN** observation reports unknown/unavailable without adopting a saved PID, querying arbitrary host resources or granting execution/cleanup authority

### Requirement: Independent app inventory and actionable observation results
The Environment sidebar SHALL perform an authorized read-only inventory observation when a session workspace becomes available, independently of receiving any push snapshot or status event. It SHALL retain event-driven reconciliation and explicit refresh without polling. The UI SHALL distinguish controller incompatibility requiring an update, unavailable controller connection or observation, unauthorized workspace, and successfully observed but unknown app state, without exposing raw errors, paths, credentials or other sensitive transport details. Push health SHALL remain independent from observation outcomes. The Environment header, refresh and connection glyphs, apps terminology and command-palette text alternatives SHALL remain available as appropriate.

#### Scenario: No initial push snapshot
- **WHEN** the current workspace resolves but inventory push is unavailable or has not delivered a snapshot
- **THEN** the sidebar performs an authorized inventory read and displays the safe observation independently of push health

#### Scenario: Observation failure versus unknown app state
- **WHEN** the controller rejects the known-valid workspace observation contract, denies access to that workspace, cannot be reached, or successfully returns unverified app state
- **THEN** the sidebar presents distinct safe update, workspace access, connection or unknown-state information respectively, without granting new authority or exposing private details
