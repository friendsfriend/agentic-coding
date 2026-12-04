## MODIFIED Requirements

### Requirement: Pending above-prompt review
While a review is pending, the session SHALL mount its main review directly in `session.composer.top` above the prompt, without a separate launcher or main review modal. It SHALL show borderless padded Summary and collapsible changes panels and a visible action row with Finish and Minimize, without a shortcut help bar or an associated focus stop. The first panel title SHALL be exactly Summary. One blank row SHALL separate the summary text and the direct overall draft input, with no feedback label or saved-comments count. Exactly one blank row SHALL separate the overall draft input from the Changes section, and exactly one blank row SHALL separate the changes tree from the action row. Exactly one blank row SHALL follow the expanded action row.

The summary SHALL fit its wrapped contents up to five visible text rows, with a scrollbar on overflow. The editor SHALL provide one to three visible editable content rows at normal terminal sizes, sized to wrapped content as described under General feedback editor chrome. The tree SHALL fit expanded visible content up to twenty entries, with a scrollbar on overflow. Under space constraints the review SHALL preserve prompt reachability and access to review controls and content.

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

### Requirement: Frozen native unified diff navigation and notes
The dedicated diff modal SHALL present outer breathing room, a header with only the filename and colored `+added -deleted` line counts, a blank row, a single scrollable viewport with the unified frozen diff, anchored editor and notes, a blank row, keybind help, and bottom spacing. It SHALL preserve code, numbering, EOF markers, priority cues, and substantive mode, rename and other metadata-only changes in readable form, without exposing Git commands, raw diff/index/path/hunk headers or active line position chatter. Agent and developer notes SHALL use the same accent chrome with one blank interior row above and below each note; notes SHALL remain distinguishable by authorship labels and stay anchored in the scroll flow across navigation and resize.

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

### Requirement: General feedback editor chrome
The general feedback and diff comment editors SHALL each fit the content to one, two or three visible editable rows at normal terminal sizes, using visual rows including wrapping. Empty and one-row drafts SHALL use one row, two-row drafts SHALL use two, and drafts with three or more visual rows SHALL use three. The chrome SHALL add one separate blank interior row above and below the viewport. Editing, saved developer notes and agent notes SHALL have distinct semantic theme accents in shared left-accent chrome and remain identifiable without color alone. Existing outside spacing SHALL be preserved. The editable viewport SHALL provide scrollable multiline editing without imposing a text cap. The general editor surface color SHALL NOT change with focus. At short terminal heights, the editors and existing actions SHALL remain reachable even if decorative padding must be reduced.

#### Scenario: Compose feedback at different heights
- **WHEN** a developer focuses general feedback or the terminal becomes short
- **THEN** focus does not change the surface background, and the layout adapts so feedback and actions remain reachable.

#### Scenario: Open an empty comment editor
- **WHEN** the developer focuses empty general feedback or opens an empty diff comment editor at normal terminal size
- **THEN** the placeholder and initial caret appear on the middle of exactly three accented rows, with blank interiors immediately above and below.

#### Scenario: Grow, shrink and scroll feedback
- **WHEN** a developer adds or removes explicit or wrapped lines, or resizes the terminal so the draft reflows
- **THEN** the viewport grows and shrinks according to the wrapped row count, preserves the draft and editing focus, and allows scrolling to edit content beyond three rows.
