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

### Requirement: Inline review actions
The expanded action row SHALL display Finish at the left edge and Minimize at the right edge when both fit on one row. The minimized row SHALL display Review at the right edge. The action row SHALL activate Finish on primary mouse release over Finish, excluding selection releases and captured drag releases (including synthetic releases on capture loss and hit-tested releases following a drop). Minimize and Review SHALL activate on primary mouse press. No action SHALL retain mouse press state or require `f`. Each action SHALL also activate on Enter while that action owns focus. Keyboard activation SHALL NOT consume Enter in the composer or draft. Finish SHALL use the native explicit confirmation and draft-safe completion in the current review scope.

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
The inline review SHALL expose exactly one editable overall draft in Summary, without a separate send, save, or add action or a list of multiple overall comments. Separate comment submissions SHALL require a valid frozen line or range anchor. Finish SHALL preserve explicit confirmation and SHALL NOT return accepted while nonblank general feedback is unsaved. On successful confirmed completion, the current overall draft SHALL be consumed once as developer feedback alongside any anchored comments; when it cannot be included, the review SHALL remain unfinished and retain the draft for editing or retry rather than accept.

#### Scenario: Finish with an edited general draft
- **WHEN** the developer edits the overall draft and confirms Finish
- **THEN** successful completion returns failed with the final draft once, not its earlier revisions, together with any anchored feedback.

#### Scenario: Finish is canceled or rejected
- **WHEN** the confirmation is canceled or submission of the draft is rejected
- **THEN** the draft remains editable and a subsequent successful Finish includes only the final version once.

### Requirement: Native-like inline review presentation
While enabled, Finish, Minimize, and Review SHALL use the native footer's muted-to-base pointer hover feedback, with a distinct keyboard focus cue. Review tree rows SHALL use the clickable inline tool's muted-to-base label feedback without suppressing the priority cue, selection, or right-aligned statistics. Pointer hover alone SHALL NOT activate a control, move focus, or change selection.

The general draft SHALL have a prompt-like left accent as its only focus styling change, with no background change on focus. The chrome SHALL NOT become a separate focus stop, add draft text or intercept editing.

#### Scenario: Hovering a review control
- **WHEN** the developer moves the pointer over and then off an enabled action or tree row
- **THEN** the label brightens and returns to its resting style without changing activation, selection, focus, priority cues, or layout.

#### Scenario: Editing the general draft
- **WHEN** the developer sees and focuses the general draft in the expanded review
- **THEN** a left accent frames the editable area and its two blank spacing rows; only the textarea takes input, and multiline content remains editable through its scrolling viewport.

### Requirement: Frozen native unified diff navigation and notes
The dedicated diff modal SHALL present outer breathing room, a header governed by Persistent frozen diff location, with optional colored `+added -deleted` line counts, a blank row, a single scrollable viewport with the unified frozen diff, anchored editor and notes, a blank row, keybind help, and bottom spacing. The filename header and keybind help SHALL each have a left inset. It SHALL preserve code, numbering, EOF markers, priority cues, and substantive mode, rename and other metadata-only changes in readable form, without exposing Git commands, raw diff/index/path/hunk headers or active line position chatter. Agent and developer notes SHALL use the same accent chrome with one blank interior row above and below each note; notes SHALL remain distinguishable by authorship labels and stay anchored in the scroll flow across navigation and resize.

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

### Requirement: Review feedback text fidelity
The plugin SHALL impose no arbitrary text length cap or silent truncation on developer feedback in either editor or its submission and verdict paths. The review SHALL keep editors and notes visually scrollable and report unavoidable transport or safety rejections without losing editable drafts or returning accepted.

#### Scenario: Long feedback
- **WHEN** the developer saves long inline feedback and finishes with a long general draft
- **THEN** the complete text is retained in displayed feedback and the actionable verdict, or an unavoidable rejection is visible and the draft remains available for retry.

### Requirement: Observable review selection and editor focus
The file modal SHALL visibly distinguish its selected review range from ordinary terminal text selection without taking away copy. Bare `c` SHALL open the editor for the active keyboard line or the normalized hunk-local dragged range; while the editor owns focus `c` SHALL insert literal text.

#### Scenario: Select a range without changing copy
- **WHEN** a developer drags across rendered code, including wrapped segments, in either direction within one hunk
- **THEN** the selected code range is visibly indicated independently of text copy selection and `c` addresses that range. A cross-hunk drag SHALL display refusal and SHALL NOT open an editor for a different target.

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

### Requirement: Review tree feedback and status annotations
The expanded review SHALL distinguish nonzero agent-note counts from nonzero saved developer line or range comment counts on the corresponding file rows with `` for agent notes and `󰻞` for developer comments. Each saved range SHALL count once; drafts and general feedback SHALL NOT count. The review tree SHALL omit the M status indicator and the entire legend, while preserving other status indicators. At narrow widths, the tree SHALL compress indentation and truncate long labels while preserving recognizable file identity and the selection cue; it SHALL prioritize non-M status and distinct review counts over line totals when space permits. At widths that cannot fit both, it SHALL retain status before counts and omit counts as a group rather than clipping or merging them. Annotations SHALL keep the tree usable at narrow widths and SHALL NOT affect non-opted-in tree consumers.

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

### Requirement: Persistent frozen diff location
The review diff SHALL use its existing fixed header to identify the file and the selected hunk and line when anchorable, or the actual comment target while editing, without changing the review workflow, shortcuts, focus handoff, or theme semantics.

#### Scenario: Long path in a narrow diff
- **WHEN** a long repository path and the active location compete for header space
- **THEN** the header SHALL prioritize the distinguishing basename and active location over directories and optional diff counts
- **AND** when room permits, the header SHALL show the complete path

#### Scenario: Draft remains located
- **WHEN** a reviewer types into an anchored comment editor, including a recovered draft
- **THEN** the header SHALL keep the actual line or range target visible independently of the placeholder and patch scrolling
- **AND** outside the editor, independent paging SHALL NOT label the viewport as the selected location

#### Scenario: No anchorable hunk
- **WHEN** the file has no anchorable hunk
- **THEN** the header SHALL identify the file without inventing a target

### Requirement: Semantic review overview hierarchy
The inline review SHALL distinguish section headings, secondary metadata, and actions using supported host theme roles. Ordinary focus SHALL be visibly distinct without using a warning outcome role. Existing layout, navigation, safe activation and prompt return SHALL remain unchanged.

#### Scenario: Navigate the inline review
- **WHEN** the developer moves focus through the expanded or minimized review
- **THEN** the focused control is distinguishable from idle content without implying a warning, and leaving the review returns to the editable prompt.

### Requirement: Observable review lifecycle
The plugin SHALL distinguish healthy absence of a pending review from a pending review with no checkout changes. A read failure SHALL display an actionable retry cue, and a failed refresh with last-known review data SHALL identify it as stale. Busy actions and failed saves SHALL provide a visible state or next action without stealing focus or changing shortcuts or submission semantics.

#### Scenario: Review data fails to load or refresh
- **WHEN** the pending review read fails initially or while a review is already displayed
- **THEN** the plugin identifies the failure and how to retry, marks any retained view stale, and clears the failure cue after a successful read without disrupting the prompt.

#### Scenario: An action is in flight
- **WHEN** the current review is waiting for an action to settle
- **THEN** the review communicates that it is busy, does not permit duplicate activation, and communicates a failure and next action if the operation fails.

### Requirement: Recover rejected submitted feedback after dismissal
For the same active review, session and location, the plugin SHALL retain rejected submitted line or range comment text together with its frozen file and exact anchor or range after the diff closes. Recovery SHALL be explicit, shall not overwrite newer drafts, and SHALL NOT automatically reopen a dialog, steal focus, replay a write, disturb a later dialog, or leak across review/session/location ownership.

#### Scenario: Write fails after closing the diff
- **WHEN** the developer submits a comment, closes its diff, and the write fails while that review remains active
- **THEN** the review surfaces that feedback is recoverable and the developer can return to the same file and recover the exact text and anchor or range without silently submitting it again.

#### Scenario: Ownership ends before settlement
- **WHEN** the active review, session or location changes before a rejected write settles
- **THEN** the rejection does not expose the submitted text or recovery state to the replacement context.
