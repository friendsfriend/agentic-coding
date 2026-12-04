## MODIFIED Requirements

### Requirement: Pending above-prompt review
While a review is pending, the session SHALL mount its main review directly in `session.composer.top` above the prompt, without a separate launcher or main review modal. It SHALL show borderless padded Summary and collapsible changes panels and a visible action row with Finish and Minimize, without a shortcut help bar or an associated focus stop. The first panel title SHALL be exactly Summary. One blank row SHALL separate the summary text and the direct overall draft input, with no feedback label or saved-comments count. Exactly one blank row SHALL separate the overall draft input from the Changes section, and exactly one blank row SHALL separate the changes tree from the action row. Exactly one blank row SHALL follow the expanded action row.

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

### Requirement: Inline review actions
The expanded action row SHALL display plain Finish at the left edge and plain Minimize at the right edge when both fit on one row. The minimized row SHALL display plain Review at the right edge. The action row SHALL activate Finish on primary mouse release over Finish, excluding selection releases and captured drag releases (including synthetic releases on capture loss and hit-tested releases following a drop). Minimize and Review SHALL activate on primary mouse press. No action SHALL retain mouse press state or require `f`. Each action SHALL also activate on Enter while that action owns focus. Keyboard activation SHALL NOT consume Enter in the composer or draft. Finish SHALL use the native explicit confirmation and draft-safe completion in the current review scope.

#### Scenario: Activate Finish
- **WHEN** the developer makes a qualifying primary release over visible Finish or presses Enter on focused Finish
- **THEN** the native confirmation opens and the opening gesture does not submit or dismiss it; a subsequent explicit cancel preserves the draft and successful confirmation uses it once.

#### Scenario: Captured drag over Finish
- **WHEN** a captured drag ends or loses capture with the release coordinates inside Finish
- **THEN** neither the captured release nor a hit-tested release following a drop opens the confirmation, and a subsequent qualifying click still opens it, even in the same input batch.

#### Scenario: Minimize and restore
- **WHEN** the developer activates Minimize and later Review
- **THEN** the expanded review is replaced by a compact right-aligned Review row while pending, no verdict is sent, and Review shows the same draft and file selection without taking input from the prompt.

### Requirement: Native-like inline review presentation
While enabled, Finish, Minimize, and Review SHALL use the native footer's muted-to-base pointer hover feedback, with a distinct keyboard focus cue. Review tree rows SHALL use the clickable inline tool's muted-to-base label feedback without suppressing the priority cue, selection, or right-aligned statistics. Pointer hover alone SHALL NOT activate a control, move focus, or change selection.

The general draft SHALL have a prompt-like left accent as its only focus styling change, with no background change on focus. The chrome SHALL NOT become a separate focus stop, add draft text, or count against the existing editable-row cap.

#### Scenario: Hovering a review control
- **WHEN** the developer moves the pointer over and then off an enabled action or tree row
- **THEN** the label brightens and returns to its resting style without changing activation, selection, focus, priority cues, or layout.

#### Scenario: Editing the general draft
- **WHEN** the developer sees and focuses the general draft in the expanded review
- **THEN** a left accent indicates focus without a background change; only the textarea takes input and its content still fits up to three editable rows with continued access to overflow.
