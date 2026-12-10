## ADDED Requirements

### Requirement: Exact inspection resolution

The controller SHALL expose an authenticated capability that previews and resolves an interrupted operation's `inspectionRequired` hold. Resolution SHALL require the exact operation identity and a confirmation digest bound to the operation's current scope, state, revision and inspection flag. It SHALL be refused while any owned resource or unreleased shared service remains attributed to the operation. Success SHALL preserve the operation, receipt and terminal history, record the resolution, increment the revision, and SHALL NOT restore execution or cleanup authority or make the interrupted operation retryable. Repeating a resolved request SHALL be idempotent.

#### Scenario: Resolve after exact cleanup

- **WHEN** an interrupted issued operation has no owned resource and no unreleased shared service and the caller supplies the current confirmation digest
- **THEN** `inspectionRequired` becomes false, the interruption and resolution remain recorded, and no execution authority is restored

#### Scenario: Refuse while attributed resources remain

- **WHEN** the operation still owns a resource or owns or leases an unreleased shared service
- **THEN** resolution is refused without deleting the operation, receipt or inspection hold

#### Scenario: Stale confirmation

- **WHEN** the caller supplies a confirmation digest that does not match the current operation revision and inspection state
- **THEN** resolution is refused without mutation

### Requirement: Exact shared-service restart reconciliation

After a controller restart, a shared-service record MAY return from `uncertain` to `ready` only when every exact recorded container identity is observed running and no lease exists. Reconciliation SHALL NOT adopt a container by name, SHALL NOT restore operation or cleanup authority, and SHALL leave the record `uncertain` when any identity or observation is unavailable. A record already marked `released` SHALL remain released across restart; it SHALL NOT be re-quarantined without a container identity to observe.

#### Scenario: Recorded shared service still running

- **WHEN** every exact container identity recorded for an `uncertain` shared service is observed running and no lease exists
- **THEN** the record returns to `ready` and may be leased again

#### Scenario: Identity or observation is unavailable

- **WHEN** a recorded container is not observed running or the engine observation is unavailable
- **THEN** the record remains `uncertain` and lease acquisition continues to refuse

#### Scenario: Released service restarts

- **WHEN** a shared service was cleanly released before the controller restarted
- **THEN** the record remains `released` and is not re-quarantined as `uncertain`

### Requirement: Repository-scoped Git mutation gate

A Git mutation SHALL be refused because of active controller work only when that work can affect the selected repository or worktree. In-flight work in an unrelated repository SHALL NOT block the mutation. Fetch SHALL remain exempt.

#### Scenario: Unrelated repository is busy

- **WHEN** a build or execution is in flight in repository A and a caller requests a Git write in repository B
- **THEN** the repository B mutation proceeds without an `operation-in-progress` refusal

### Requirement: Bounded unmanaged workspace observation

`env_status` with a workspace that is not an authorized repository or linked worktree SHALL return an empty bounded workload observation instead of an authorization refusal. The observation SHALL NOT grant execution authority or disclose another scope. Explicit repository selection SHALL remain authorization-checked.

#### Scenario: Unmanaged workspace

- **WHEN** a client observes a workspace outside its authorized repository family
- **THEN** it receives an empty workload list and truncation flag rather than `repository-unauthorized` or `worktree-unsupported`

## MODIFIED Requirements

### Requirement: Human-only exact-plan approval

Before enabling execution, the system SHALL expose an authenticated operator interface to inspect and decide the exact frozen plan with digest/revision fencing. MCP tool permission, model-generated intent and code-review approval SHALL NOT authorize environment execution. Human approval and revocation controls SHALL NOT be model-callable tools. Inspection acknowledgement MAY be model-callable only through the exact, resource-proven resolution requirement above, which grants no execution authority.

#### Scenario: Pending approval

- **WHEN** an agent requests a configured environment action
- **THEN** no configured command or runtime mutation executes until the operator approves its exact current plan

### Requirement: Explain configuration busy refusals safely

When a configuration mutation or refresh is refused as busy, MCP SHALL retain the `configuration-busy` code and error semantics and explain the applicable blocker categories at the rejecting gate, distinguishing owned workloads, active or unresolved execution work, and concurrent tool invocations where applicable. The explanation SHALL provide safe next steps without disclosing hidden scope identities, paths, secrets or counts. A confirmed mutation SHALL evaluate owned workloads only for the app whose definition it changes or deletes; creating an app or target SHALL NOT be blocked by unrelated owned workloads. A refresh SHALL remain available while unrelated owned workloads run when repository authorization is unchanged and no admission is in flight.

#### Scenario: Confirmed mutation is blocked by an affected owned workload

- **WHEN** a caller submits a confirmed mutation that updates or deletes an app with an owned workload
- **THEN** the MCP refusal identifies the owned-workload category, provides scope-safe guidance, and does not apply the mutation or stop the workload

#### Scenario: Unrelated app is running

- **WHEN** a caller creates an app or target, or updates an app with no owned workload, while another app owns a workload
- **THEN** the write proceeds through the normal confirmation and refresh path

#### Scenario: Another scope has unresolved work

- **WHEN** the controller refuses configuration refresh because of unresolved work in a hidden scope
- **THEN** the MCP refusal identifies active or unresolved work without exposing hidden identities, paths, secrets or counts

#### Scenario: Another invocation blocks refresh

- **WHEN** explicit refresh is refused by its concurrent-invocation guard
- **THEN** the MCP refusal explains concurrent tool activity and advises retrying when it settles
