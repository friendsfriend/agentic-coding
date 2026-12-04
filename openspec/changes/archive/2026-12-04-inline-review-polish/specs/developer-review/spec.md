## ADDED Requirements

### Requirement: Native-like inline review presentation
While enabled, Finish, Minimize, and Restore SHALL use the native footer's muted-to-base pointer hover feedback, with a distinct keyboard focus cue. Review tree rows SHALL use the clickable inline tool's muted-to-base label feedback without suppressing the priority cue, selection, or right-aligned statistics. Pointer hover alone SHALL NOT activate a control, move focus, or change selection.

The general draft SHALL have a prompt-like left accent and exactly one blank layout row above and below its editable content, reusing the existing spacing rather than adding to it. The chrome SHALL NOT become a separate focus stop, add draft text, or count against the existing editable-row cap.

#### Scenario: Hovering a review control
- **WHEN** the developer moves the pointer over and then off an enabled action or tree row
- **THEN** the label brightens and returns to its resting style without changing activation, selection, focus, priority cues, or layout.

#### Scenario: Editing the general draft
- **WHEN** the developer sees and focuses the general draft in the expanded review
- **THEN** a left accent frames the editable area and its two blank spacing rows; only the textarea takes input and its content still fits up to three editable rows with continued access to overflow.
