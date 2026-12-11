# OpenCode Work Routing

## Purpose

Define how shipped OpenCode policy routes work, scopes evidence and review, and keeps Git delivery separately authorized.
## Requirements
### Requirement: Independent work routing decisions
Shipped OpenCode policy SHALL allow the primary agent to own clear or uncertain substantial work end to end without delegation or OpenSpec unless applicable instructions require otherwise. It SHALL use a short acceptance brief when useful, resolve consequential uncertainty with the developer, and treat OpenSpec, isolation and useful delegation as independent choices.

#### Scenario: Substantial work with no spec requirement
- **WHEN** substantial work has no mandatory spec process
- **THEN** the primary agent may clarify and implement it directly with proportionate acceptance criteria and explicit isolation as warranted

#### Scenario: Work merits a durable spec
- **WHEN** a durable contract benefits from OpenSpec or repository rules require it
- **THEN** the primary agent may perform the OpenSpec work without handing implementation to a child unless applicable rules require delegation

### Requirement: Proportionate scoped evidence
The primary agent SHALL review the finished candidate against agreed scope and required checks. It MAY delegate focused review questions. Repository-mandated reviews, including independence when required, SHALL remain in force. Out-of-scope findings SHALL be advisory; consequential scope changes SHALL require developer decision.

#### Scenario: A delegated feature needs independent review
- **WHEN** the assigned worker submits an isolated feature candidate for review
- **THEN** the primary dispatches a separate read-only reviewer against the exact candidate and returns the independent result to the worker before archive. Focused review lenses do not require distinct agent definitions.

#### Scenario: Independent review discovers adjacent debt
- **WHEN** the reviewer identifies an unrelated improvement alongside a candidate defect
- **THEN** review assesses the candidate defect against scope and reports the unrelated improvement separately without requiring its repair

### Requirement: Separate Git delivery
Routing, implementation and review SHALL NOT grant Git delivery authority or weaken existing ownership, provenance, authorization, fail-closed Git actions or pending-handoff requirements.

#### Scenario: A verified candidate lacks delivery authorization
- **WHEN** local checks and independent review are complete but required delivery authority or guards are missing
- **THEN** the agent does not finalize delivery and follows any applicable pending-handoff policy
