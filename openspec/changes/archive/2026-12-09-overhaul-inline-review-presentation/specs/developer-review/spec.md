## MODIFIED Requirements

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

## ADDED Requirements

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
