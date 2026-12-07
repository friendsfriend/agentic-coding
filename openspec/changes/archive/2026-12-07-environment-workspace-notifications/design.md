## Context

The controller owns durable operation receipts and existing live outcome production. OpenCode independently routes completion and crash wakeups and observes workspaces via the capability transport.

## Goals / Non-Goals

Share concise outcome notices across authorized observers of a canonical worktree on one controller. Do not change synthetic delivery, readiness monitoring, runtime authority, generic Events or configuration.

## Decisions

- Record at the existing controller outcome boundary, never from stream replay or receipt reads. Use stable operation/resource identities, classify using actual terminal result (not journal completion alone), and use allowlisted summaries with on-demand receipt inspection under existing scope. Requested stops must never be presented as crashes or create wakeups. No connection health notices in the feed.
- Controller-owned bounded persistence retains admitted unacknowledged errors. Separate transient lifetime from error retention; no unacknowledged error eviction. Surface safe overflow when capacity prevents retention, including across reconnect for affected authorized workspaces; define its reset behavior. Ledger failure must not block execution or affect wakeups.
- Derive list and explicit acknowledgment from the shared capability registry. Capture original client identity from authoritative controller records at admission, and persist it with the authorized repository and exact canonical worktree binding. Compare these against actual authenticated client/workspace authority for both UI and agent; never derive authority from caller input or journal scope UUID. Sessions sharing the credential can acknowledge each other's notices in that worktree, across historical scopes. A receipt need not survive for acknowledgment; distinguish expired details without bypassing receipt authorization, restoring access, or granting cleanup authority. Expose controller-derived actionability without exposing private ownership identifiers.
- Use scoped event-driven invalidation and reconciliation, including changes from another client. Recover durable errors from snapshots without creating fresh transient entries from history. Live transients carry an absolute expiry measured from creation, never renewed by refresh. Use a local expiry timer, no polling. Prevent late responses or subscriptions from replacing another workspace's state, and handle snapshot/subscribe races without showing old transient history as new.

## Risks / Trade-offs

Separate controllers do not sync. Capacity loss must be visible, not repaired by replay. Workspace sharing alone grants neither acknowledgment nor receipt access. Tests are offline and do not establish live host compatibility or normal-stop acceptance.
