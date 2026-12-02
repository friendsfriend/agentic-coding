## ADDED Requirements

### Requirement: Optional workspace and current-directory Git context
The Git panel SHALL work without a registered or explicit workspace, defaulting to the current session working directory when available and otherwise the configured/current process working directory. Workspace resolution SHALL distinguish canonical repository family, linked worktree and app-relative directories. Git browsing MUST NOT grant runtime authorization.

#### Scenario: Orchestrator without a workspace
- **WHEN** an orchestrator opens Git without workspace metadata
- **THEN** Git displays the current working-directory repository without requiring registration or creating a worktree

#### Scenario: Unconfigured repository
- **WHEN** Git opens a repository outside configured execution authority
- **THEN** Git browsing remains available and configured environment execution is unavailable with an explanatory state

### Requirement: Workspaces tab in Changes panel
The changed-files panel SHALL expose Changes and Workspaces tabs. Workspaces SHALL list discoverable workspaces in the repository family including the primary checkout and unregistered linked worktrees. Selecting a workspace SHALL update the browsed Git and authorized app context without moving any agent session. The UI SHALL distinguish current session and browsed workspace and preserve existing branches/log interaction.

#### Scenario: Browse another change
- **WHEN** the user selects another worktree in the Workspaces tab
- **THEN** changes, branches and history reflect that worktree, the session remains in its original directory, and any mismatch is visible

### Requirement: Instance-scoped lifecycle and observations
Runtime status, receipts, stop, logs, telemetry and shared-service leases SHALL retain workspace/app/instance attribution. Controls SHALL operate on exact owned live resources only. Legacy selectors SHALL remain supported when unambiguous and SHALL refuse ambiguous cross-workspace selection. Session moves and UI changes MUST NOT retarget issued operations. Persisted identifiers MUST NOT restore live ownership.

#### Scenario: Concurrent previews
- **WHEN** two linked worktrees run the same app and one instance is stopped
- **THEN** only that instance's owned resources and leases are released and the other instance's logs, telemetry and runtime remain independently accessible

### Requirement: Artifact-bound Compose launch
Configured build outputs SHALL be explicitly bound to consuming Compose services. Launch SHALL override fixed service image references with the selected recorded build artifact without editing source Compose files, retagging shared image names, rewriting unrelated images or permitting pull/rebuild substitution. Actual created container image identity SHALL be checked against the selected artifact. Missing, mismatched or unsupported bindings SHALL fail without fallback.

#### Scenario: Fixed image names in two worktrees
- **WHEN** two worktrees build the same configured image name and launch Compose services with that fixed image name
- **THEN** each service uses its own recorded build output, not the shared original tag, and original Compose files are unchanged

#### Scenario: Artifact mismatch
- **WHEN** the runtime cannot honor the selected build artifact
- **THEN** launch fails with a bounded explanatory receipt and never reports a successful preview using another image

### Requirement: Configured launch and honest isolation
The system SHALL offer a registry-derived launch action using explicitly configured optional preparation, build and run relationships with content-bound replay and step receipts. Build failure SHALL prevent run. Existing instance replacement SHALL require explicit intent. Readiness SHALL identify its observation source and actual endpoints. Isolation limitations including fixed port collisions and explicit shared resource names SHALL be surfaced or refused rather than reported as isolated. Unsupported provider launch forms SHALL refuse before dispatch.

#### Scenario: Build fails
- **WHEN** a configured launch build fails
- **THEN** no run step starts and the receipt preserves the failed build outcome

#### Scenario: Launch replay and readiness
- **WHEN** the same launch request is replayed
- **THEN** the same operation is returned without duplicate runtime creation, with artifact provenance and declared readiness evidence available

### Requirement: Native OpenSpec workspace lifecycle
Native OpenSpec workflows SHALL use one native worktree per change, associate and pass its context to apply/verify/repair/archive, and distinguish independent static verification from optional authorized runtime evidence. Resuming or retrying partial setup SHALL NOT create duplicate worktrees. Archive SHALL be followed by final diff reconciliation before claiming integration readiness. Commit, push, merge and removal SHALL remain explicit.

#### Scenario: Apply and verify one change
- **WHEN** an OpenSpec change proceeds through apply, repair, verification and archive
- **THEN** all phases reference the same directory/workspace and runtime evidence is not substituted for independent static review

### Requirement: Conservative workspace retirement
Workspace retirement SHALL preflight dirty/untracked changes, active work, owned resources and commit retention/integration uncertainty. Removal SHALL require successful exact-owned cleanup and safe session departure through native host operations. Borrowed services, external volumes and unrelated instances MUST NOT be stopped or deleted. Failed cleanup SHALL block removal; branch deletion SHALL remain separate.

#### Scenario: Unsafe retirement
- **WHEN** retirement encounters dirty files, active execution or a failed resource stop
- **THEN** removal is blocked with the remaining blockers and no force removal or unrelated cleanup occurs

### Requirement: Shared capability authority and compatibility
Every environment action SHALL be declared in the existing capability registry and consumed through the shared UI API. The standalone package SHALL remain independent of sibling hosts. New configuration and selectors SHALL be additive and old saved metadata SHALL remain non-authoritative. Documentation SHALL state unsupported provider/isolation behavior and distinguish fake-backed tests from live compatibility.

#### Scenario: MCP and plugin use the same action
- **WHEN** an agent or plugin invokes workspace launch or instance control
- **THEN** both use the same registered schema, service rules and bounded receipts without a plugin-local runtime handler
