## MODIFIED Requirements

### Requirement: Pending above-prompt review
While a review is pending, the session SHALL mount its main review directly in `session.composer.top` above the prompt, without a launcher or main review modal. It SHALL show borderless, padded panels styled like repository `/git` for Implementation summary (including the overall draft) and a prominent collapsible changes tree. It SHALL show one clearly styled Finish action in a footer outside both panels. Panel space SHALL depend on terminal dimensions, not summary length, draft contents, or tree contents. The inline layout SHALL adapt to constrained terminal space while keeping the prompt reachable and review content accessible.

The tree SHALL right-align colored file and rolled-up directory stats and trailing indicators. On files containing priority hunks, it SHALL place a priority diamond immediately after the filename and apply a subtle row background tint without obscuring selection or focus. Only activation of a file SHALL open the full native unified frozen diff in a review modal; this does not remove explicit action confirmation. The review SHALL support keyboard navigation and commenting on frozen line anchors including context. Within the diff, priority cues and their optional agent annotations SHALL visually identify their containing hunks only and SHALL NOT count as developer feedback.

#### Scenario: Pending inline review
- **WHEN** a review becomes pending in its owning session
- **THEN** the summary with one overall editor and the changes tree are mounted above the prompt in separate borderless panels, with Finish below them outside the panels and no dialog opened.

#### Scenario: Scan changed files
- **WHEN** the developer views ordinary and priority files or expands and collapses directories
- **THEN** stats remain aligned on the right, directories retain aggregate stats, priority files show the adjacent diamond and tint, and focus and selection remain distinguishable without changing panel height.

#### Scenario: Inspect and comment
- **WHEN** the developer activates a file by keyboard or safe primary activation
- **THEN** a dedicated diff modal shows all captured hunks and supports adding an anchored developer comment, including on context, and dismissing it returns to the inline review without discarding the general draft.

#### Scenario: Constrained terminal
- **WHEN** terminal space is constrained or change content exceeds the viewport
- **THEN** the review remains inline, with content and Finish reachable by scrolling or focus navigation and the prompt still reachable.

### Requirement: Draft-safe Finish
The inline review SHALL expose exactly one editable overall draft in Implementation summary, without a separate send, save, or add action or a list of multiple overall comments. Separate comment submissions SHALL require a valid frozen line anchor. Finish SHALL preserve explicit confirmation and SHALL NOT return accepted while nonblank general feedback is unsaved. On successful confirmed completion, the current overall draft SHALL be consumed once as developer feedback alongside any anchored comments; when it cannot be included, the review SHALL remain unfinished and retain the draft for editing or retry rather than accept.

#### Scenario: Finish with an edited general draft
- **WHEN** the developer edits the overall draft and confirms Finish
- **THEN** successful completion returns failed with the final draft once, not its earlier revisions, together with any anchored feedback.

#### Scenario: Finish is canceled or rejected
- **WHEN** the confirmation is canceled or submission of the draft is rejected
- **THEN** the draft remains editable and a subsequent successful Finish includes only the final version once.
