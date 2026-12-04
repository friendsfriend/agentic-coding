# Event Watch Sidebar

## Purpose

Show registered event watches for the current session family in the native agent sidebar without exposing private automation data or changing automation state.

## Requirements

### Requirement: Session-family event watch visibility
The plugin SHALL render a read-only Event watches section in the native session sidebar alongside the existing agent tree. It MUST include only event-triggered automations owned by the current root session or its descendants and distinguish active registered watches from paused watches. Done watches SHALL be omitted. Existing agent-tree behavior SHALL remain intact.

#### Scenario: Mixed automation ownership
- **WHEN** a family owns active and paused event watches and the host also lists timers and unrelated-family watches
- **THEN** the section shows only the family's active and paused event watches with their correct registered statuses

### Requirement: Accurate and private watch presentation
The section SHALL show safe agent identity and watch/event/server metadata without rendering action bodies, trigger arguments or event payloads. It MUST NOT describe an active watch as proof of a blocked agent, pending operation or healthy stream. Long values and control characters MUST NOT escape the bounded sidebar presentation.

#### Scenario: Persistent completion routing
- **WHEN** an idle agent owns an active environment completion-routing watch
- **THEN** the section shows the registered watch without changing the agent's execution status or claiming an operation is pending

### Requirement: Supported synchronization and failure visibility
The section SHALL load host-owned watch state on mount and session-family changes through public APIs. It SHALL update from public automation notifications when supported; otherwise it SHALL provide an explicit Refresh control and document snapshot semantics. It MUST NOT poll or open MCP subscriptions. Loading, unavailable and failed reads SHALL be distinguishable from an empty watch list. Old requests MUST NOT overwrite the current family or update a disposed component.

#### Scenario: Navigation during a pending read
- **WHEN** the user changes session families before the previous family's watch read finishes
- **THEN** the previous response cannot populate the new family's section

#### Scenario: Failed refresh
- **WHEN** reading watches fails
- **THEN** the section visibly reports unavailable watch information rather than claiming no watches exist

### Requirement: Read-only bounded interaction
The section SHALL use theme-aware styling, a bounded viewport and accessible reachability for any interactive refresh control. Unmounting SHALL release listeners and requests or ignore their results. Viewing or refreshing MUST NOT create, resume, pause or delete automations or mutate environment completion routing.

#### Scenario: Inspecting registered watches
- **WHEN** the user opens and refreshes the sidebar section
- **THEN** only watch reads occur and all displayed rows remain reachable without expanding the sidebar indefinitely
