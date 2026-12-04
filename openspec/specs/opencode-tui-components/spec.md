# OpenCode TUI Components

## Purpose

Define the shared presentation components for hosted OpenCode TUI callers.

## Requirements

### Requirement: Private hosted presentation source
The package SHALL expose all four components as private source in `opencode/tui-components`, targeting hosted OpenTUI Core and Solid adapter 0.9.9 and Solid 1.9.17 without bundling or starting another renderer. Callers SHALL retain ownership of domain data, actions, Git and RPC. The change SHALL NOT alter `/git`, developer review flows or installers.

#### Scenario: Source imported by a hosted caller
- **WHEN** a caller imports the presentation entry point
- **THEN** it can compose the four components with caller-provided data and callbacks without a Git client, RPC client or installer change.

### Requirement: Panel shell
The panel shell SHALL render a header, tabs with caller-controlled active state and a slot for content. It SHALL render a controlled filter only when configured and report edits and tab choices to the caller.

#### Scenario: Caller configures filtering
- **WHEN** the caller supplies filter state and selects a tab or edits the filter through the shell
- **THEN** the shell presents the supplied state and reports the appropriate intent without filtering the caller's data itself.

### Requirement: Native diff and opt-in commenting
The diff component SHALL render a supplied patch with the native OpenTUI diff renderer and provide no comment interaction by default. When explicitly enabled it SHALL let the user choose an eligible changed line and report its side and one-based source or target line number without submitting a comment itself.

#### Scenario: Viewing and targeting changed lines
- **WHEN** a caller supplies a patch containing additions and deletions
- **THEN** the diff is view-only by default
- **AND** when enabled, targeting an addition or deletion reports the correct new or old line, respectively.

### Requirement: Collapsible Git tree
The tree SHALL present caller-supplied repository-relative files in a collapsible directory hierarchy, rendering distinctly colored addition and deletion counts on files and rolled-up counts on directories. It SHALL support an optional caller-provided marker per file and report file selection intent without performing a Git operation.

#### Scenario: Directory is collapsed
- **WHEN** a directory containing files or nested directories is collapsed
- **THEN** its descendants are hidden and its displayed totals still reflect all descendant files.

### Requirement: Direct comment input
The input SHALL present a caller-owned draft and emit edits and explicit submission through callbacks without persisting, clearing or submitting to a backend on its own.

#### Scenario: Caller receives a submission
- **WHEN** a user submits the displayed draft
- **THEN** the component reports the draft and leaves its value unchanged unless the caller changes it.
