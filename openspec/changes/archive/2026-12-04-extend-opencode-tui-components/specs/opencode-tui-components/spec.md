## MODIFIED Requirements

### Requirement: Private hosted presentation source
The package SHALL expose the shared components as private source in `opencode/tui-components`, targeting hosted OpenTUI Core and Solid adapter 0.9.9 and Solid 1.9.17 without bundling or starting another renderer. Callers SHALL retain ownership of domain data, actions, Git and RPC. The change SHALL NOT alter `/git`, developer review flows or installers.

#### Scenario: Source imported by a hosted caller
- **WHEN** a caller imports the presentation entry point
- **THEN** it can compose the existing and new components with caller-provided data and callbacks without a Git client, RPC client or installer change.

## ADDED Requirements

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
