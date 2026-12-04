# Developer Review

## Purpose

Let developers inspect a frozen checkout diff and provide an explicit, session-scoped review verdict.

## Requirements

### Requirement: Frozen review scope
The tool SHALL capture the session's checkout as an immutable review snapshot, including staged, unstaged and non-ignored untracked changes. Feature mode SHALL compare against the exact original branch-off SHA from authoritative metadata or explicit input, refusing a missing or invalid baseline. Direct mode SHALL compare against HEAD at capture, support dirty checkouts, and label results as uncommitted checkout changes. Neither mode SHALL imply agent authorship.

#### Scenario: Explicit feature baseline
- **WHEN** a feature branch has advanced since branching and the review tool receives its original branch-off SHA
- **THEN** the review shows the full diff since that SHA, and subsequent checkout changes do not change the displayed diff or comment anchors.

#### Scenario: Dirty direct checkout
- **WHEN** direct checkout review is requested with staged, unstaged and untracked changes
- **THEN** the review shows the resulting checkout changes against captured HEAD and identifies them as uncommitted checkout changes.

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

### Requirement: Explicit developer verdict
The tool SHALL return accepted only when the developer explicitly finishes without developer comments. With developer comments, it SHALL return failed with actionable overall and anchored findings and instruct the agent to address them. Cancellation, stale actions and review errors SHALL NOT yield accepted. Reviews SHALL be isolated by session and invocation.

Finish SHALL be an explicit TUI action, not an agent tool, and SHALL target the current pending review in its session. The plugin SHALL trust authorized OpenCode clients for review actions without claiming human authentication or a security boundary. A verdict SHALL NOT authorize merge or publication.

#### Scenario: Finish with feedback
- **WHEN** the developer finishes with an overall comment or inline comment
- **THEN** the invoking agent receives failed status and the developer's actionable findings, including the file and diff coordinate for inline comments.

#### Scenario: Finish without feedback
- **WHEN** the developer finishes with no developer comments even if agent annotations are present
- **THEN** the invoking agent receives accepted status.

### Requirement: Draft-safe Finish
The inline review SHALL expose exactly one editable overall draft in Summary, without a separate send, save, or add action or a list of multiple overall comments. Separate comment submissions SHALL require a valid frozen line anchor. Finish SHALL preserve explicit confirmation and SHALL NOT return accepted while nonblank general feedback is unsaved. On successful confirmed completion, the current overall draft SHALL be consumed once as developer feedback alongside any anchored comments; when it cannot be included, the review SHALL remain unfinished and retain the draft for editing or retry rather than accept.

#### Scenario: Finish with an edited general draft
- **WHEN** the developer edits the overall draft and confirms Finish
- **THEN** successful completion returns failed with the final draft once, not its earlier revisions, together with any anchored feedback.

#### Scenario: Finish is canceled or rejected
- **WHEN** the confirmation is canceled or submission of the draft is rejected
- **THEN** the draft remains editable and a subsequent successful Finish includes only the final version once.

### Requirement: Native-like inline review presentation
While enabled, Finish, Minimize, and Review SHALL use the native footer's muted-to-base pointer hover feedback, with a distinct keyboard focus cue. Review tree rows SHALL use the clickable inline tool's muted-to-base label feedback without suppressing the priority cue, selection, or right-aligned statistics. Pointer hover alone SHALL NOT activate a control, move focus, or change selection.

The general draft SHALL have a prompt-like left accent as its only focus styling change, with no background change on focus. The chrome SHALL NOT become a separate focus stop, add draft text, or count against the existing editable-row cap.

#### Scenario: Hovering a review control
- **WHEN** the developer moves the pointer over and then off an enabled action or tree row
- **THEN** the label brightens and returns to its resting style without changing activation, selection, focus, priority cues, or layout.

#### Scenario: Editing the general draft
- **WHEN** the developer sees and focuses the general draft in the expanded review
- **THEN** a left accent frames the editable area and its two blank spacing rows; only the textarea takes input and its content still fits up to three editable rows with continued access to overflow.

### Requirement: Frozen native unified diff navigation and notes
The dedicated diff modal SHALL present the frozen patch in native unified form with visible file path and position, original hunk landmarks and source numbering, without dropping patch metadata, source rows or EOF markers. It SHALL show readable agent notes and saved developer line comments directly at their exact frozen anchors, and distinguish the active line from priority cues. Keyboard navigation, scrolling and resizing SHALL preserve the association between each row and its notes. Anchored comment entry SHALL use the shared left-accent editor presentation and preserve existing review authority, dismissal and draft behavior.

#### Scenario: Navigate a frozen patch with inline notes
- **WHEN** a developer opens and navigates a file diff with asymmetric edits and anchored notes, then resizes the terminal
- **THEN** the patch, original numbering, selection and priority cues remain distinguishable and every note remains attached to its exact frozen row in the scroll flow

#### Scenario: Add anchored feedback without changing review authority
- **WHEN** the developer enters feedback for an active frozen line
- **THEN** the editor identifies that anchor and submits only for the current authorized review, without changing the general draft, Finish behavior or dismissal flow
