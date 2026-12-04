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
Finish SHALL preserve explicit confirmation and SHALL NOT return accepted while nonblank general feedback is unsaved. On successful confirmed completion, the current general comment SHALL be included as developer feedback; when it cannot be saved or included, the review SHALL remain unfinished rather than accept.

#### Scenario: Finish with an edited general draft
- **WHEN** the developer enters general feedback without separately saving it and confirms Finish
- **THEN** successful completion returns failed with that feedback, and a failure to include it cannot produce acceptance.
