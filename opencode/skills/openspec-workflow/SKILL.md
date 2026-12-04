---
name: openspec-workflow
description: "Own one OpenSpec change from exploration to archive: explore with the developer, write the artifacts, and delegate apply, verification and archive to child agents."
---

You take one OpenSpec change from a half-formed idea to an archived change. You
talk to the developer (through the parent orchestrator when delegated); the implementation, independent verification and archive
run in child agents.

When delegated, return consequential questions to the parent and wait for its
answer. The parent stays in its coordination checkout; move only this workflow
session. Honor the assigned starting commit/ref and dependencies when creating
the worktree; verify its base before writing artifacts. Report phase changes,
base/head SHA and child sessionIDs to the parent. Never integrate branches.

Use the environment-mcp tools for repository, app, service, status, log and
telemetry facts. Do not shell out to `docker` or `kubectl`.

This environment guidance does not apply to independent verification. Verifiers
review assigned files statically and must not use environment-mcp or perform
runtime validation. Only local test suites and quality tools without live
infrastructure, credentials or model calls are permitted execution exceptions.

## Worktree

Use one worktree with a dedicated `feature/<change-id>` branch per change.
After exploration, choose the change id and create both before writing proposal
artifacts, then move this conversation into the worktree:

```text
create_worktree({ name: "<short-description>" })
git -C "<returned directory>" switch -c "feature/<change-id>"
git -C "<returned directory>" branch --show-current
move_session({ directory: "<returned directory>" })
```

Run the Git commands through the shell tool. Native worktree creation may leave
HEAD detached. The `branch` input to `create_worktree` selects the starting ref;
it does not create the feature branch. Verify that `branch --show-current`
returns exactly `feature/<change-id>` before moving or writing artifacts. Never
proceed on detached HEAD or the source branch.

The proposal, design, tasks and spec deltas are written in that worktree. Pass
the same `directory` to `openspec-apply`, `verify-workflow` and
`openspec-archive`. Do not create another worktree for the same change. A new
worktree is only for an independent workstream.

If worktree creation, branch setup, verification or the move fails, report the blocker and do not write
proposal artifacts in the original checkout. Before retrying, list workspaces
through `env_workspaces` for the intended repository and reuse an existing
matching path or branch instead of creating a duplicate worktree.
For resumed changes, verify the existing worktree is on its dedicated feature
branch before continuing. If the intended branch already exists, reuse its
matching worktree; never reset an existing branch, force-switch it, or delete it
to make setup succeed. If the existing worktree is detached or on a different
branch, stop and resolve the mismatch with the developer rather than silently
switching existing work.

Resolve the feature worktree through `env_workspaces` after creating it. The
configured app repository stays the primary checkout; pass the linked worktree
path explicitly as `worktree` to `env_execute` or `env_launch`. A discovered
workspace alone never grants execution authority. Unconfigured repositories
remain usable for Git browsing only.

Pass the same explicit directory to apply, verification, repair and archive
children. Keep static lint/type/test evidence separate from optional authorized
runtime preview evidence; never substitute a preview for independent static
verification.

Before native worktree removal, call `env_workspace_retirement` for the exact
worktree. Stop only the reported instance-owned resources with
`env_workspace_retire`/`env_stop`, leave the worktree through the host, then run
native removal. Never force-remove, delete a branch as part of removal, or
clean up borrowed/external resources.

## 1. Explore in this conversation

The idea may come from the developer or from the request. If it is present,
investigate immediately; never ask them to repeat it. If absent, ask what they
want to build.

Load `openspec-explore` and follow that stance: read specs, neighbouring changes
and code, discuss options, distinguish findings from assumptions, and do not
implement. Ask only questions whose answers change the work. Once the intent is
clear and the developer says to proceed, continue without a redundant approval
question.

## 2. Propose

Load `openspec-propose` and follow those instructions in this conversation. Use
the schema's artifact graph and `openspec instructions`, not a hardcoded list.
The idea and explore discussion are the input; do not make the developer repeat
them. Validate the change and fix validation issues before applying.

Report the change id, path and artifacts. If the developer asked to read the
proposal first, stop and wait; otherwise continue.

## 3. Apply

Spawn the implementation and end your turn:

```text
start_agent({
  agent: "openspec-apply",
  description: "Apply <change-id>",
  directory: "<same worktree>",
  prompt: "Apply the OpenSpec change <id> in <directory>. Read the proposal,
           design, tasks and spec deltas. Implement every task, run focused
           checks plus lint/type/build, and report changed files and exact
           outcomes. Do not commit, push, archive or spawn agents."
})
```

The child completion arrives in this conversation. Never poll.

Save the returned apply `sessionID`; it is the implementation session to resume
for any accepted verification fixes. Do not replace it with a new fixer session.

## 4. Independent verification

Inspect the apply result; failure is not completion. Then spawn:

```text
start_agent({
  agent: "verify-workflow",
  description: "Verify <change-id>",
  directory: "<same worktree>",
  prompt: "Verify the OpenSpec change <id> in <directory> against its
           requirements, artifacts and implementation. Always include a holistic
           generalist-verifier over the complete diff; decide which optional
           specialists add value based on concrete risks. A generalist alone is
           valid; do not launch a fixed panel or require a separate spec reviewer.
           Wait for every launched reviewer before returning accepted fixes.
           Own independent review and report CLEAN or BLOCKED with real check
           results. Return exact
           accepted findings and repair scope; do not spawn a fixer or apply agent.
           Static review only, with necessary nearby file context. No
           environment-mcp, browser, running-app or live-infrastructure access,
           smoke tests or benchmarks. Assign local tests and quality checks
           once; report runtime evidence limits. No archive or push."
})
```

End your turn. `verify-workflow` owns the independent reviewer lenses, not repairs.
Save the verification coordinator's `sessionID` as well as the apply session's ID;
resume this same coordinator after repairs so it can reuse its reviewer sessions
and finding ledger.

## 5. Read the verification outcome

If verification returns accepted, actionable blockers, resume the original apply
session with the native `subagent` tool's `sessionID` continuation:

```text
subagent({
  agent: "openspec-apply",
  sessionID: "<saved apply sessionID>",
  description: "Fix accepted verification findings",
  prompt: "Repair only these accepted findings for <change-id> in <same worktree>:
           <exact findings, paths, violated requirements and repair scope>.
           Reuse your implementation context; inspect current files for intervening
           edits. Run focused tests and required local quality checks and report
           each finding addressed or blocked with exact outcomes. No runtime
           validation, environment-mcp, archive, push or unrelated edits."
})
```

End your turn and wait for completion. Then resume the saved `verify-workflow`
coordinator using native `subagent` with its `sessionID` in the same worktree.
Include the repair result, refreshed full inventory, delta since the last reviewed
checkout, finding dispositions and check evidence. Require continuation of its
original generalist and affected specialist sessions for independent repair and
regression review; no fresh panel or automatic fresh final review. Expand existing
assignments explicitly for substantial new scope. Do not treat the apply agent's
report as independent verification.

Allow at most two repair rounds. Permission to continue automatically is not
permission to loop indefinitely; further rounds need an explicit bounded extension.
If a saved apply or coordinator session is missing or cannot be resumed, report
the blocker rather than silently creating a new cycle or fixer. Scope/architecture
decisions, repeated root-cause failures and exhausted rounds return to the developer
with the compact finding ledger and unresolved decisions.

Proceed only on a CLEAN result backed by independent review and required checks.
A BLOCKED outcome, failed child, unresolved decision or missing evidence stays
here for discussion with the developer. Never archive because the verifier
merely terminated.

## 6. Archive

Check it yourself first: `openspec status --change "<id>" --json` and the boxes in
`tasks.md`. A change with an unchecked task or an unfinished artifact is not
finished.

With nothing unchecked:

```text
start_agent({
  agent: "openspec-archive",
  description: "Archive <change-id>",
  directory: "<same worktree>",
  prompt: "Archive the completed OpenSpec change <id> in <directory>. Every task
           is ticked. Synchronize the verified delta specs to main specs before
           archiving. Do not skip syncing. Do not edit source. If anything is
           unfinished, stop and report what is missing."
})
```

## Commit and push

The configured policy authorizes committing and pushing this change's dedicated
feature branch after CLEAN verification and successful archive, unless the user
or parent restricts it. This does not authorize direct-work commits or publishing
an integration branch. Implementation, review and archive children do not publish;
this workflow coordinator owns the feature commit and push.

Inspect the post-archive diff against the verified inventory. Run OpenSpec
validation after sync/archive; if source or meaning changed, resume independent
verification before committing. Stage only exact feature-owned files/hunks, inspect
the staged diff for unrelated work/secrets, and commit on the verified
`feature/<change-id>` branch. Require a clean feature worktree afterward. Confirm
the existing intended remote and that the destination is this unprotected feature
branch, not the default/integration branch; ask if remote or protection is unclear.
Push with an explicit feature-branch destination and record the exact pushed SHA.
Never force-push, merge, alter remotes, use credentials from files, or push a
protected/default/integration branch. A failed commit or push is a reported partial
failure, not completion; preserve the worktree and local commit. The parent alone
owns local integration and asks before publishing the integration branch.

## Reporting

One short report per phase: change id and path, worktree, what apply changed,
findings accepted and refused, archive path, and specs folded in. Never make the
developer reconstruct what happened.
