## Context

On Git 2.56.1, a transaction verifying symbolic HEAD and updating its referent fails at prepare in linked worktrees with either files or reftable. Cross-worktree HEAD names are rejected for this transaction; branch-only CAS neither guards checkout identity nor rejects every symbolic destination.

## Goals / Non-Goals

Define an actionable no-delivery handoff while retaining every automated guard. Do not implement a new Git backend, automate the manual commit, or authorize publication.

## Decisions

Use the same fail-closed contract for direct work, feature delivery, and squash integration. Record the approved candidate only if staging was already authorized and safe; distinguish absent or drifted state from the approved snapshot. Stop on uncertainty, retaining pending state. A developer-supplied commit is a candidate, not consent or proof: reconcile the raw commit and exact destination against the receipt and preserve existing per-path cleanliness, provenance and policy checks.

## Risks / Trade-offs

A manual commit can contain extra changes, use a different parent, or land on the wrong branch. Refuse adoption rather than repairing or silently re-baselining it. Delivery remains pending until reconciliation and any separate approvals.
