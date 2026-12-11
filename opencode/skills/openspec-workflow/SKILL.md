---
name: openspec-workflow
description: Own an explicitly selected OpenSpec feature in one isolated worktree through independent review, archive and authorized delivery.
---

Use only for the selected isolated OpenSpec lifecycle, not ordinary OpenSpec
work. The orchestrator owns it directly or assigns native `general` the exact
base, worktree, outcome and authority limits. Keep one writer. The worker owns
implementation and archive and returns consequential questions and review-ready
candidates to the orchestrator; it does not ask the user or spawn reviewers.
Require this skill before acting and on resume. If unavailable, stop without
staging or downstream actions and report the blocker and pending state.

Use Git for local repository and worktree facts. Use environment-mcp for actual
environment operations, never shell Docker or Kubernetes. Environment discovery
is not a prerequisite for local OpenSpec, Git, or static verification work.

## Worktree

Use one worktree with a dedicated `feature/<change-id>` branch per change.
Before either route leaves the launch checkout, the primary records the Git
common directory, launch checkout and full branch ref or detached state for
any later integration. Never substitute the feature or default branch.
The primary confirms the assigned base and dedicated branch before artifacts or
implementation. Native creation can leave HEAD detached; refuse detached HEAD
or the source branch. For direct work move the primary session into the worktree;
for delegated work start `general` in that exact directory and keep the primary
in its coordination checkout. Reuse the recorded checkout and verify it on
resume. Stop on a mismatch or failed setup; do not write elsewhere, reset,
force-switch, or delete an existing branch to make setup succeed.

For authorized environment operations that need workspace discovery, resolve the
feature worktree through `env_workspaces`. The
configured app repository stays the primary checkout; pass the linked worktree
path explicitly as `worktree` to `env_execute` or `env_launch`. A discovered
workspace alone never grants execution authority. Unconfigured repositories
remain usable for local work without environment execution.

Keep rendered and runtime preview evidence separate from static checks.

For authorized removal of a confirmed local-only worktree, leave the worktree
through the host and use native removal. If environment resources may be
associated or ownership is uncertain, first run `env_workspace_retirement`
for that exact worktree; stop on an unavailable or inconclusive preflight.
Stop only reported instance-owned resources using environment-mcp. Never
force-remove, delete the branch, or clean up borrowed or external resources.

## Intent and artifacts

Use `openspec-explore` when the intent needs clarification. Use
`openspec-propose` for schema-driven artifacts and validate before applying.
Honor any requested proposal review. For material UI, use `ui-design-delivery`
and carry the required design handoff into the artifacts.

## Implementation, review and archive

Implement using `openspec-apply-change` in the assigned worktree. Run required
checks and hand the exact owned candidate and evidence to the orchestrator if
delegated. The orchestrator uses `verify-workflow` and dispatches `reviewer`
against that candidate in the same worktree. Wait for independent CLEAN; resume
the original implementer for accepted repairs and follow the review gate for
re-review. No writer edits while reviewers are reading.

On CLEAN, confirm schema artifact and task completion and use
`openspec-archive-change` with authorized delta sync. A worker waits for the
orchestrator to return the candidate-bound verdict and sync authorization.
Immediately before the first sync or archive mutation, compare the current
checkout, owned inventory and contents (including untracked artifacts) to the
CLEAN candidate. Stop on drift or uncertainty and return for review without
changing specs or moving artifacts. If delegated, return the archive and
reconciled post-archive evidence to the orchestrator. Revalidate
OpenSpec and return any source or meaning change for independent re-review.

## Review and delivery

After CLEAN and archive, leave the change uncommitted unless the developer
chooses a Git action. Ask which review path to use: open a PR/MR, run developer
review, or skip human review. The worker does not ask or select the route. Then
offer the applicable Git actions through the question tool and use
`opencode-git-delivery` for the exact candidate. Only the assigned feature owner
may deliver or publish its branch; the parent owns target integration and
request creation. Preserve unrelated work and obtain separate consent before any
push.

## Reporting

Keep the change, worktree, candidate, session IDs and evidence available for
handoffs. Report outcomes, blockers and delivery status; no routine phase
narration is needed.
