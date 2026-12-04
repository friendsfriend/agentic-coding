## MODIFIED Requirements

### Requirement: Native-like inline review presentation
While enabled, Finish, Minimize, and Review SHALL use the native footer's muted-to-base pointer hover feedback, with a distinct keyboard focus cue. Review tree rows SHALL use the clickable inline tool's muted-to-base label feedback without suppressing the priority cue, selection, or right-aligned statistics. Pointer hover alone SHALL NOT activate a control, move focus, or change selection.

The general draft SHALL have a prompt-like left accent as its only focus styling change, with no background change on focus. The chrome SHALL NOT become a separate focus stop, add draft text or intercept editing.

#### Scenario: Hovering a review control
- **WHEN** the developer moves the pointer over and then off an enabled action or tree row
- **THEN** the label brightens and returns to its resting style without changing activation, selection, focus, priority cues, or layout.

#### Scenario: Editing the general draft
- **WHEN** the developer sees and focuses the general draft in the expanded review
- **THEN** a left accent frames the editable area and its two blank spacing rows; only the textarea takes input, and multiline content remains editable through its scrolling viewport.

### Requirement: General feedback editor chrome
The general feedback and diff comment editors SHALL each display exactly three accented rows at normal terminal sizes: one blank interior row, one editable row, and one blank interior row. Existing outside spacing SHALL be preserved. The editable row SHALL provide scrollable multiline editing without imposing a text cap. The general editor surface color SHALL NOT change with focus. At short terminal heights, the editors and existing actions SHALL remain reachable even if decorative padding must be reduced.

#### Scenario: Compose feedback at different heights
- **WHEN** a developer focuses general feedback or the terminal becomes short
- **THEN** focus does not change the surface background, and the layout adapts so feedback and actions remain reachable.

#### Scenario: Open an empty comment editor
- **WHEN** the developer focuses empty general feedback or opens an empty diff comment editor at normal terminal size
- **THEN** the placeholder and initial caret appear on the middle of exactly three accented rows, with blank interiors immediately above and below.
