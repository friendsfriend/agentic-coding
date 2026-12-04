# Event Watch Sidebar

## Purpose

Show registered event watches for the currently open session in the native session sidebar without exposing private automation data or changing automation state.

## Requirements

### Requirement: Session-family event watch visibility
An independently loadable OpenCode TUI plugin in `opencode/plugin/events` SHALL render a read-only Events section in the native session sidebar. It MUST NOT depend on agent-tree or environment-MCP, and agent-tree MUST NOT mount Events. It MUST request automations only for the currently open session ID and display only event-triggered automations whose returned owner `sessionID` exactly equals that ID, regardless of action destination. It SHALL distinguish active registered watches from paused watches. Done watches SHALL be omitted. Existing agent-tree behavior SHALL remain intact.

#### Scenario: Mixed automation ownership
- **WHEN** the open session owns active and paused event watches and the host also returns timers and watches owned by parents, siblings, descendants or unrelated sessions
- **THEN** the section shows only the open session's active and paused event watches with their correct registered statuses

#### Scenario: Independent loading
- **WHEN** Events is loaded without agent-tree or environment-MCP
- **THEN** the Events section operates through public OpenCode APIs
- **AND** loading agent-tree alone does not render Events

### Requirement: Accurate and private watch presentation
The section SHALL show safe agent identity and watch/event/server metadata without rendering action bodies, trigger arguments or event payloads. It MUST NOT describe an active watch as proof of a blocked agent, pending operation or healthy stream. Long values and control characters MUST NOT escape the bounded sidebar presentation.

#### Scenario: Persistent completion routing
- **WHEN** an idle agent owns an active environment completion-routing watch
- **THEN** the section shows the registered watch without changing the agent's execution status or claiming an operation is pending

### Requirement: Supported synchronization and failure visibility
The section SHALL load host-owned watch state on mount and whenever the open session changes through public APIs. It SHALL provide an explicit Refresh control and document snapshot semantics. It MUST NOT poll or open MCP subscriptions. Loading, unavailable and failed reads SHALL be distinguishable from an empty watch list. Old requests MUST NOT overwrite the current session's snapshot or update a disposed component.

#### Scenario: Navigation during a pending read
- **WHEN** the user opens a different session
- **THEN** the section immediately hides the previous session's rows and requests watches only for the new session
- **AND** a late response from the previous request cannot replace the new snapshot

#### Scenario: Failed refresh
- **WHEN** reading watches fails
- **THEN** the section visibly reports unavailable watch information rather than claiming no watches exist

### Requirement: Read-only bounded interaction
The section SHALL use theme-aware styling, a bounded viewport and accessible reachability for any interactive refresh control. Its title SHALL be `Events`, and the Refresh control SHALL share the horizontal header row, consistent with the Agents header. Unmounting SHALL release listeners and requests or ignore their results. Viewing or refreshing MUST NOT create, resume, pause or delete automations or mutate environment completion routing.

#### Scenario: Inspecting registered watches
- **WHEN** the user opens and refreshes the sidebar section
- **THEN** only watch reads occur and all displayed rows remain reachable without expanding the sidebar indefinitely

#### Scenario: Compact header
- **WHEN** the Events section is rendered
- **THEN** Events and Refresh occupy the same header row and Refresh remains available through the keyboard command palette

### Requirement: Standalone installation integration
The repository installer SHALL install the Events package and register its TUI path exactly once while preserving unrelated configuration. Documentation SHALL explain independent loading and migration from the bundled section. The Events package SHALL provide its own lint, type-check and test gates without importing sibling plugin or environment-MCP sources.

#### Scenario: Repository installation
- **WHEN** generated CLI configuration is merged for the repository plugins
- **THEN** Events and Agents have separate plugin entries without duplicates or loss of unrelated entries
