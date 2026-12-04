## MODIFIED Requirements

### Requirement: Frozen native unified diff navigation and notes
The dedicated diff modal SHALL present outer breathing room, a header with only the filename and colored `+added -deleted` line counts, a blank row, a single scrollable viewport with the unified frozen diff, anchored editor and notes, a blank row, keybind help, and bottom spacing. The filename header and keybind help SHALL each have a left inset. It SHALL preserve code, numbering, EOF markers, priority cues, and substantive mode, rename and other metadata-only changes in readable form, without exposing Git commands, raw diff/index/path/hunk headers or active line position chatter. Agent and developer notes SHALL use the same accent chrome with one blank interior row above and below each note; notes SHALL remain distinguishable by authorship labels and stay anchored in the scroll flow across navigation and resize.

The modal SHALL open the shared left-accent comment editor with `c` on the active keyboard line or a mouse drag-selected code range. Before saving, the editor SHALL appear directly at the frozen anchor in the combined diff scroll flow (the normalized end for ranges, as for saved note placement), keeping surrounding lines and existing notes available. Enter outside the editor SHALL NOT start editing. Enter in a focused editor SHALL save nonblank feedback only to the current authorized review, consume the gesture without dismissing the modal and reveal the saved note in place. Failure SHALL retain the draft with visible feedback. Editor cancellation and modal dismissal SHALL preserve the general draft and existing review authority.

A range SHALL include contiguous displayed code rows within one frozen hunk, normalized in patch order irrespective of drag direction, including old, new and context rows. Wrapped screen rows SHALL resolve to their underlying code row. Cross-hunk drag SHALL be rejected visibly. Ranges SHALL retain their full coordinates through validation, rendering and verdict; single-line payloads SHALL remain unchanged, and range writes SHALL use a distinct RPC with no silent downgrade.

#### Scenario: Navigate a frozen patch with inline notes
- **WHEN** a developer views asymmetric edits, metadata-only changes and notes and scrolls or resizes
- **THEN** the prescribed layout, numbering, meaningful metadata, note chrome and anchor associations remain readable without raw patch boilerplate.

#### Scenario: Save inline feedback in the modal
- **WHEN** the developer presses Enter outside editing, opens an editor with `c`, types feedback, and presses Enter
- **THEN** only `c` opens the editor in the diff at the selected anchor, and only editor Enter saves and reveals the note at that anchor without closing the diff.

#### Scenario: Drag across wrapped code
- **WHEN** the developer reverse-drags from a wrapped visual row across mixed code rows and composes
- **THEN** the editor appears at the range endpoint and the note addresses the entire normalized frozen range, and a cross-hunk drag would instead give visible rejection.

#### Scenario: Add anchored feedback without changing review authority
- **WHEN** the developer enters feedback for an active frozen line
- **THEN** the editor identifies that anchor and submits only for the current authorized review, without changing the general draft, Finish behavior or dismissal flow

### Requirement: Review tree feedback and status annotations
The expanded review SHALL distinguish nonzero agent-note counts from nonzero saved developer line or range comment counts on the corresponding file rows with `` for agent notes and `󰻞` for developer comments. Each saved range SHALL count once; drafts and general feedback SHALL NOT count. The review tree SHALL omit the M status indicator and the entire legend, while preserving other status indicators. Annotations SHALL keep the tree usable at narrow widths and SHALL NOT affect non-opted-in tree consumers.

#### Scenario: Save feedback on a changed file
- **WHEN** a file has agent notes and the developer saves a line or range comment
- **THEN** the tree reflects the new developer count without reopening the review, keeps the agent count separate, and leaves other file counts unchanged.

#### Scenario: Read a narrow review tree
- **WHEN** modified and other changed files are displayed at a narrow width
- **THEN** the tree has no legend or M marker, still shows other status indicators, and preserves distinct feedback glyphs and counts within the available width.

### Requirement: Expanded review action surface
The Finish and Minimize row SHALL visually share the expanded review panel background across the existing blank separator between the tree and actions, while retaining its existing spacing, hover feedback, keyboard interaction and safe primary-mouse activation. Finish, Minimize, and compact Review SHALL use bold labels without changing their layout or interaction.

#### Scenario: Interact with expanded review actions
- **WHEN** the expanded review actions are visible
- **THEN** the row sits on the panel surface with unchanged action availability, spacing and interaction behavior.

#### Scenario: Minimize the review
- **WHEN** the compact Review action is shown
- **THEN** its label is bold and existing interaction and layout are unchanged.
