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
While the tool is pending, the session SHALL show a compact block in `session.composer.top` with the changed files, a terse agent summary, overall comment entry and explicit Finish. Enter or click on a file SHALL open its full file diff dialog, where the developer can attach comments to individual diff lines. Priority highlighting SHALL appear only on hunks. Optional short agent annotations SHALL resolve to targeted code and SHALL NOT count as developer feedback.

#### Scenario: Inspect and comment
- **WHEN** the developer activates a listed file in the pending review
- **THEN** the dialog shows all captured hunks for that file and supports adding an anchored developer comment.

### Requirement: Explicit developer verdict
The tool SHALL return accepted only when the developer explicitly finishes without developer comments. With developer comments, it SHALL return failed with actionable overall and anchored findings and instruct the agent to address them. Cancellation, stale actions and review errors SHALL NOT yield accepted. Reviews SHALL be isolated by session and invocation.

Finish SHALL be an explicit TUI action, not an agent tool, and SHALL target the current pending review in its session. The plugin SHALL trust authorized OpenCode clients for review actions without claiming human authentication or a security boundary. A verdict SHALL NOT authorize merge or publication.

#### Scenario: Finish with feedback
- **WHEN** the developer finishes with an overall comment or inline comment
- **THEN** the invoking agent receives failed status and the developer's actionable findings, including the file and diff coordinate for inline comments.

#### Scenario: Finish without feedback
- **WHEN** the developer finishes with no developer comments even if agent annotations are present
- **THEN** the invoking agent receives accepted status.
