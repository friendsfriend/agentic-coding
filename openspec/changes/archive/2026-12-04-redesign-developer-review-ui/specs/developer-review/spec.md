## MODIFIED Requirements

### Requirement: Pending above-prompt review
While the tool is pending, the session SHALL show a compact entry in `session.composer.top` opening one review dialog by keyboard or safe primary activation. The dialog SHALL show the agent implementation summary, a navigable changes tree with colored file and rolled-up directory stats and the selected file's full native frozen diff, and directly editable general feedback with one clearly styled Finish action. The review SHALL support keyboard navigation and commenting on frozen line anchors including context. Priority cues and their optional agent annotations SHALL visually identify their containing hunks only and SHALL NOT count as developer feedback.

#### Scenario: Inspect and comment
- **WHEN** the developer opens the review and navigates to a file
- **THEN** the same review dialog shows all captured hunks and supports adding an anchored developer comment, including on context.

## ADDED Requirements

### Requirement: Draft-safe Finish
Finish SHALL preserve explicit confirmation and SHALL NOT return accepted while nonblank general feedback is unsaved. On successful confirmed completion, the current general comment SHALL be included as developer feedback; when it cannot be saved or included, the review SHALL remain unfinished rather than accept.

#### Scenario: Finish with an edited general draft
- **WHEN** the developer enters general feedback without separately saving it and confirms Finish
- **THEN** successful completion returns failed with that feedback, and a failure to include it cannot produce acceptance.
