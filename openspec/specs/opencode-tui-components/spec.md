# OpenCode TUI Components

## Purpose

Define the shared presentation components for hosted OpenCode TUI callers.

## Requirements

### Requirement: Private hosted presentation source
The package SHALL expose the shared components as private source in `opencode/tui-components`, targeting hosted OpenTUI Core and Solid adapter 0.9.9 and Solid 1.9.17 without bundling or starting another renderer. Callers SHALL retain ownership of domain data, actions, Git and RPC. The change SHALL NOT alter `/git`, developer review flows or installers.

#### Scenario: Source imported by a hosted caller
- **WHEN** a caller imports the presentation entry point
- **THEN** it can compose the existing and new components with caller-provided data and callbacks without a Git client, RPC client or installer change.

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

### Requirement: Selectable list
The list SHALL render caller-defined rows with stable caller IDs and a caller-controlled selection, keep the selected row visible within its viewport, and present an empty state when no rows exist. It SHALL emit selection intent on focused Up/Down and activation intent on focused Enter. Mouse gestures SHALL NOT emit selection or activation intent.

#### Scenario: Navigating and activating rows
- **WHEN** a focused list navigates beyond the visible rows and the caller accepts the selection
- **THEN** the selected row scrolls into view and Enter activates that row

#### Scenario: Mouse gestures on list rows
- **WHEN** a user clicks, drags, or releases a mouse button over a list row
- **THEN** the list emits neither selection nor activation intent, without suppressing native text selection or scrolling.

#### Scenario: Empty or unfocused list
- **WHEN** the list is empty or not focused
- **THEN** its keyboard inputs do not emit selection or activation intent
- **AND** an empty list displays an empty state.

### Requirement: Status and detail presentation
The package SHALL render status labels as theme-aware badges and display caller-provided key/value details using caller-selected theme colors without inferring domain meanings.

#### Scenario: Custom status
- **WHEN** a caller supplies a custom status label, its color, and detail pairs
- **THEN** the supplied status and pairs are displayed without interpretation or alteration of their meaning.

### Requirement: Output viewer
The output viewer SHALL present supplied log or output content in a scrollable viewport with optional caller-controlled following of the end. Fetching, streaming, and retention SHALL remain caller responsibilities.

#### Scenario: Output updates
- **WHEN** output grows
- **THEN** the viewport follows the end if follow is enabled, and does not jump to the end solely because content arrived when follow is disabled
- **AND** the viewer does not fetch or retain lines beyond the supplied content.

### Requirement: Action footer and shortcut hints
The package SHALL render caller-defined actions with distinct primary and secondary treatments and display caller-supplied shortcut hints. The footer and hints SHALL NOT dispatch actions, handle activation gestures, register host keybindings, or replace host dialog APIs.

#### Scenario: Caller defines actions
- **WHEN** a caller provides primary and secondary actions and shortcut labels
- **THEN** the footer presents their distinct treatments and hints without dispatching actions on clicks, drags, releases, or shortcut keys
- **AND** the host retains responsibility for action dispatch.

### Requirement: Keyboard Git tree control
GitTree SHALL offer keyboard navigation and visible selection while opted into keyboard focus, including folder expansion and collapse and file activation. Unfocused controls SHALL NOT consume tree navigation.

#### Scenario: Navigate a directory by keyboard
- **WHEN** a caller gives the tree keyboard ownership and a user navigates and collapses or expands a directory
- **THEN** visible rows and selection stay coherent, directory totals still include hidden descendants, and the user can activate a visible file by keyboard.

### Requirement: Native diff hunk cues
In unified view NativeDiff SHALL accept opt-in priority cues visually anchored to the corresponding individual native hunks through supported renderer APIs without replacing or truncating the full native diff. Cues SHALL NOT mark unrelated hunks or carry over to another patch. The existing split view SHALL remain available without cues.

#### Scenario: Prioritize one hunk
- **WHEN** a caller cues one hunk in a multi-hunk unified file and the viewport width changes
- **THEN** the cue visually identifies that hunk only, including after wrapping or resizing, and every hunk remains visible through the native diff.
