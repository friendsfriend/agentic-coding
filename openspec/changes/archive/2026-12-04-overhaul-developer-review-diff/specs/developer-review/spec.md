## ADDED Requirements

### Requirement: Frozen native unified diff navigation and notes
The dedicated diff modal SHALL present the frozen patch in native unified form with visible file path and position, original hunk landmarks and source numbering, without dropping patch metadata, source rows or EOF markers. It SHALL show readable agent notes and saved developer line comments directly at their exact frozen anchors, and distinguish the active line from priority cues. Keyboard navigation, scrolling and resizing SHALL preserve the association between each row and its notes. Anchored comment entry SHALL use the shared left-accent editor presentation and preserve existing review authority, dismissal and draft behavior.

#### Scenario: Navigate a frozen patch with inline notes
- **WHEN** a developer opens and navigates a file diff with asymmetric edits and anchored notes, then resizes the terminal
- **THEN** the patch, original numbering, selection and priority cues remain distinguishable and every note remains attached to its exact frozen row in the scroll flow

#### Scenario: Add anchored feedback without changing review authority
- **WHEN** the developer enters feedback for an active frozen line
- **THEN** the editor identifies that anchor and submits only for the current authorized review, without changing the general draft, Finish behavior or dismissal flow
