## MODIFIED Requirements

### Requirement: Pending above-prompt review
While a review is pending, the session SHALL mount its main review directly in `session.composer.top` above the prompt, without a separate launcher or main review modal. It SHALL show borderless padded Summary and collapsible changes panels and a visible action row with Finish and Minimize, without a shortcut help bar or an associated focus stop. The first panel title SHALL be exactly Summary. One blank row SHALL separate the summary text and the direct overall draft input, with no feedback label or saved-comments count. Exactly one blank row SHALL separate the overall draft input from the Changes section, and exactly one blank row SHALL separate the changes tree from the action row.

The summary SHALL fit its wrapped contents up to five visible text rows, with a scrollbar on overflow. The editor SHALL fit its wrapped contents up to three visible rows and allow continued editing and access to overflow. The tree SHALL fit expanded visible content up to twenty entries, with a scrollbar on overflow. Under space constraints the review SHALL preserve prompt reachability and access to review controls and content.

The tree SHALL right-align colored file and rolled-up directory stats and trailing indicators. On files containing priority hunks, it SHALL place a priority diamond immediately after the filename and apply a subtle row background tint without obscuring selection or focus. Only activation of a file SHALL open the full native unified frozen diff in a review modal; this does not remove explicit action confirmation. The review SHALL support keyboard navigation and commenting on frozen line anchors including context. Within the diff, priority cues and their optional agent annotations SHALL visually identify their containing hunks only and SHALL NOT count as developer feedback.

#### Scenario: Pending inline review
- **WHEN** a review becomes pending in its owning session
- **THEN** Summary, one overall editor, the changes tree, and action row appear above the prompt and no dialog opens.

#### Scenario: Draft focus
- **WHEN** the developer clicks the draft or enters it via keyboard navigation
- **THEN** the draft is focused and immediately ready for typing, not just text selection; `f` remains literal in the draft and composer.

#### Scenario: Scan changed files
- **WHEN** the developer expands or collapses directories or views ordinary and priority files
- **THEN** the tree fits visible entries up to its cap, stats remain aligned on the right, directories retain aggregate stats, and priority cues do not obscure focus or selection.

#### Scenario: Inspect and comment
- **WHEN** the developer activates a file by keyboard or safe primary activation
- **THEN** a dedicated diff modal shows all captured hunks and supports adding an anchored developer comment, including on context, and dismissing it returns to the inline review without discarding the general draft.

#### Scenario: Constrained terminal
- **WHEN** terminal space is constrained or wrapped content exceeds the relevant cap
- **THEN** the review remains inline, overflow stays accessible and focus can return to the prompt.
