## MODIFIED Requirements

### Requirement: Pending above-prompt review
While a review is pending, the session SHALL mount its main review directly in `session.composer.top` above the prompt, without a launcher or main review modal. The review SHALL present separate bordered and padded sections for agent implementation summary, a prominent collapsible changes tree, and directly editable general feedback with one clearly styled Finish action. The tree SHALL display colored file and rolled-up directory stats and signal files containing priority hunks. The inline layout SHALL adapt to constrained terminal space while keeping the prompt reachable and review content accessible. Only activation of a file SHALL open the full native unified frozen diff in a review modal; this does not remove explicit action confirmation. The review SHALL support keyboard navigation and commenting on frozen line anchors including context. Within the diff, priority cues and their optional agent annotations SHALL visually identify their containing hunks only and SHALL NOT count as developer feedback.

#### Scenario: Pending inline review
- **WHEN** a review becomes pending in its owning session
- **THEN** the summary, change tree and feedback are mounted above the prompt without opening a dialog, and directory rows can be expanded or collapsed while retaining their aggregate stats.

#### Scenario: Inspect and comment
- **WHEN** the developer activates a file by keyboard or safe primary activation
- **THEN** a dedicated diff modal shows all captured hunks and supports adding an anchored developer comment, including on context, and dismissing it returns to the inline review without discarding the general draft.

#### Scenario: Constrained terminal
- **WHEN** terminal space is constrained or change content exceeds the viewport
- **THEN** the review remains inline, with content reachable by scrolling or focus navigation and the prompt still reachable.
