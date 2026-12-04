## MODIFIED Requirements

### Requirement: Draft-safe Finish
The inline review SHALL expose exactly one editable overall draft in Summary, without a separate send, save, or add action or a list of multiple overall comments. Separate comment submissions SHALL require a valid frozen line or range anchor. Finish SHALL preserve explicit confirmation and SHALL NOT return accepted while nonblank general feedback is unsaved. On successful confirmed completion, the current overall draft SHALL be consumed once as developer feedback alongside any anchored comments; when it cannot be included, the review SHALL remain unfinished and retain the draft for editing or retry rather than accept.

#### Scenario: Finish with an edited general draft
- **WHEN** the developer edits the overall draft and confirms Finish
- **THEN** successful completion returns failed with the final draft once, not its earlier revisions, together with any anchored feedback.

#### Scenario: Finish is canceled or rejected
- **WHEN** the confirmation is canceled or submission of the draft is rejected
- **THEN** the draft remains editable and a subsequent successful Finish includes only the final version once.

### Requirement: Frozen native unified diff navigation and notes
The dedicated diff modal SHALL present outer breathing room, a header with only the filename and colored `+added -deleted` line counts, a blank row, a single scrollable viewport with the unified frozen diff and notes, a blank row, keybind help, and bottom spacing. It SHALL preserve code, numbering, EOF markers, priority cues, and substantive mode, rename and other metadata-only changes in readable form, without exposing Git commands, raw diff/index/path/hunk headers or active line position chatter. Agent and developer notes SHALL use the same accent chrome with one blank interior row above and below each note; notes SHALL remain distinguishable by authorship and stay anchored in the scroll flow across navigation and resize.

The modal SHALL open the shared left-accent comment editor with `c` on the active keyboard line or a mouse drag-selected code range. Enter outside the editor SHALL NOT start editing. Enter in a focused editor SHALL save nonblank feedback only to the current authorized review, consume the gesture without dismissing the modal and reveal the saved note in place. Failure SHALL retain the draft with visible feedback. Editor cancellation and modal dismissal SHALL preserve the general draft and existing review authority.

A range SHALL include contiguous displayed code rows within one frozen hunk, normalized in patch order irrespective of drag direction, including old, new and context rows. Wrapped screen rows SHALL resolve to their underlying code row. Cross-hunk drag SHALL be rejected visibly. Ranges SHALL retain their full coordinates through validation, rendering and verdict; single-line payloads SHALL remain unchanged, and range writes SHALL use a distinct RPC with no silent downgrade.

#### Scenario: Navigate a frozen patch with inline notes
- **WHEN** a developer views asymmetric edits, metadata-only changes and notes and scrolls or resizes
- **THEN** the prescribed layout, numbering, meaningful metadata, note chrome and anchor associations remain readable without raw patch boilerplate.

#### Scenario: Save inline feedback in the modal
- **WHEN** the developer presses Enter outside editing, opens an editor with `c`, types feedback, and presses Enter
- **THEN** only `c` opens the editor and only editor Enter saves and reveals the note without closing the diff.

#### Scenario: Drag across wrapped code
- **WHEN** the developer reverse-drags from a wrapped visual row across mixed code rows and composes
- **THEN** the note addresses the entire normalized frozen range, and a cross-hunk drag would instead give visible rejection.

## ADDED Requirements

### Requirement: Review feedback text fidelity
The plugin SHALL impose no arbitrary text length cap or silent truncation on developer feedback in either editor or its submission and verdict paths. The review SHALL keep editors and notes visually scrollable and report unavoidable transport or safety rejections without losing editable drafts or returning accepted.

#### Scenario: Long feedback
- **WHEN** the developer saves long inline feedback and finishes with a long general draft
- **THEN** the complete text is retained in displayed feedback and the actionable verdict, or an unavoidable rejection is visible and the draft remains available for retry.
