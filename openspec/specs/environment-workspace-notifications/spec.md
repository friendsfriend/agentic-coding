# Environment workspace notifications

## Purpose

Describe how the Environment sidebar presents and acknowledges notifications for the current worktree.

## Requirements

### Requirement: Current-workspace notification observation
The Environment sidebar SHALL show a Notifications section for the current canonical worktree only, shared across authorized sessions and hosts on the same controller. Separate controllers SHALL remain independent. The feed SHALL use concise allowlisted summaries of existing outcomes, classify errors from actual terminal results and unexpected owned-app exits, and leave receipt details to existing authorized on-demand inspection. It MUST NOT expose raw payloads or grant new receipt or runtime authority. Existing apps, glyphs, connection health, agent wakeup behavior and independent generic Events SHALL remain unchanged.

#### Scenario: Workspace changes
- **WHEN** the open session switches to a different worktree
- **THEN** the prior rows clear and late updates cannot expose them in the new workspace

#### Scenario: Task completed with a failed result
- **WHEN** a terminal operation has a failed result despite completing at the task layer
- **THEN** the sidebar presents a concise error, not success

### Requirement: Live expiry and durable errors
Success and informational entries SHALL expire ten seconds from occurrence with an event-driven local timer. Errors admitted to the bounded controller ledger SHALL remain until explicitly acknowledged, including across reconnect and controller reopen. Replay MUST NOT create new entries or renew an expiry, and reconnect MUST NOT backfill missed transients. If capacity prevents retention, the feed SHALL show a safe overflow warning and SHALL NOT evict admitted unacknowledged errors, block execution, or alter agent wakeups. No polling or new monitoring SHALL be introduced.

#### Scenario: Reconnect after missed activity
- **WHEN** an observer reconnects after losing its feed connection
- **THEN** existing durable unacknowledged errors are restored but missed transients are not shown as new

#### Scenario: Capacity exhausted
- **WHEN** another error cannot be retained at capacity
- **THEN** admitted unacknowledged errors remain and a clear overflow warning is shown independently of wakeups

### Requirement: Explicit scoped acknowledgment
The controller SHALL expose explicit acknowledgment through the shared capability registry. Identical authority SHALL apply to both the sidebar and agent: the error must match the original authenticated client, authorized repository and exact canonical worktree recorded from authoritative controller state at admission. This authorization SHALL survive restart and detailed receipt pruning. Sessions sharing that client credential MAY acknowledge across historical journal scopes within that exact worktree; journal scope UUIDs are provenance only, not authentication. Acknowledgment MUST NOT grant access to another client's notices, another worktree, expired receipt details or cleanup. The sidebar SHALL offer acknowledgment only when the controller establishes it is allowed, explain that rows owned by another client are read-only, and indicate when authorized receipt details have expired. Acknowledgment SHALL synchronize across authorized observers and dismiss only the notice; receipt inspection or event handling alone MUST NOT dismiss it.

#### Scenario: Shared feed and client authority
- **WHEN** sessions using different authenticated clients observe an error in the same authorized worktree
- **THEN** only sessions using the original client credential can acknowledge it, even across historical journal scopes; a forged request from another client or worktree is refused and successful acknowledgment removes the row for both observers

#### Scenario: Detailed receipt pruned
- **WHEN** an admitted error outlives its detailed receipt and the original authenticated client returns to the exact authorized worktree
- **THEN** the sidebar indicates details have expired and that client can explicitly acknowledge the notice without recovering receipt access or runtime authority
