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
The inline review SHALL expose exactly one editable overall draft in Implementation summary, without a separate send, save, or add action or a list of multiple overall comments. Separate comment submissions SHALL require a valid frozen line anchor. Finish SHALL preserve explicit confirmation and SHALL NOT return accepted while nonblank general feedback is unsaved. On successful confirmed completion, the current overall draft SHALL be consumed once as developer feedback alongside any anchored comments; when it cannot be included, the review SHALL remain unfinished and retain the draft for editing or retry rather than accept.

#### Scenario: Finish with an edited general draft
- **WHEN** the developer edits the overall draft and confirms Finish
- **THEN** successful completion returns failed with the final draft once, not its earlier revisions, together with any anchored feedback.

#### Scenario: Finish is canceled or rejected
- **WHEN** the confirmation is canceled or submission of the draft is rejected
- **THEN** the draft remains editable and a subsequent successful Finish includes only the final version once.
