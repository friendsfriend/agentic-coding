---
name: openspec-workflow
description: Own an explicitly selected OpenSpec feature in one isolated worktree through independent review, archive and authorized delivery.
---

This is the opted-in delegated, isolated feature route, not a requirement for
direct OpenSpec work. Load this procedure before acting, including on resume;
if unavailable, do not improvise delivery or reconciliation.

You take one OpenSpec change from a half-formed idea to an archived change. You
talk to the developer through the parent when delegated. Own implementation
and archive directly or delegate them when useful; verification stays independent.

When delegated, return consequential questions to the parent and wait for its
answer. The parent stays in its coordination checkout; move only this workflow
session. Honor the assigned starting commit/ref and dependencies when creating
the worktree; verify its base before writing artifacts. Report phase changes,
base/head SHA and child sessionIDs to the parent. Never integrate branches.

Use Git for local repository and worktree facts. Use environment-mcp for actual
environment operations, never shell Docker or Kubernetes. Environment discovery
is not a prerequisite for local OpenSpec, Git, or static verification work.

This environment guidance does not apply to independent verification. Verifiers
review assigned files statically and must not use environment-mcp or perform
runtime validation. Only local test suites and quality tools without live
infrastructure, credentials or model calls are permitted execution exceptions.

## Worktree

Use one worktree with a dedicated `feature/<change-id>` branch per change.
After exploration, choose the change id and create both before writing proposal
artifacts, then move this conversation into the worktree. Example:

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

Write the artifacts in that worktree and give any delegates the same directory.
Do not create another worktree for the same change. A new
worktree is only for an independent workstream.

If worktree creation, branch setup, verification or the move fails, report the blocker and do not write
proposal artifacts in the original checkout. Before retrying, inspect Git's
worktree inventory and reuse an existing
matching path or branch instead of creating a duplicate worktree.
For resumed changes, verify the existing worktree is on its dedicated feature
branch before continuing. If the intended branch already exists, reuse its
matching worktree; never reset an existing branch, force-switch it, or delete it
to make setup succeed. If the existing worktree is detached or on a different
branch, stop and resolve the mismatch with the developer rather than silently
switching existing work.

For authorized environment operations that need workspace discovery, resolve the
feature worktree through `env_workspaces`. The
configured app repository stays the primary checkout; pass the linked worktree
path explicitly as `worktree` to `env_execute` or `env_launch`. A discovered
workspace alone never grants execution authority. Unconfigured repositories
remain usable for local work without environment execution.

Pass the same explicit directory to apply, verification, repair and archive
children. Keep static lint/type/test evidence separate from optional authorized
runtime preview evidence; never substitute a preview for independent static
verification.

For authorized removal of a confirmed local-only worktree, leave the worktree
through the host and use native removal. If environment resources may be
associated or ownership is uncertain, first run `env_workspace_retirement`
for that exact worktree; stop on an unavailable or inconclusive preflight.
Stop only reported instance-owned resources using environment-mcp. Never
force-remove, delete the branch, or clean up borrowed or external resources.

## 1. Explore in this conversation

The idea may come from the developer or from the request. If it is present,
investigate immediately; never ask them to repeat it. If absent, ask what they
want to build.

Load `openspec-explore` and follow that stance: read specs, neighbouring changes
and code, discuss options, distinguish findings from assumptions, and do not
implement. Ask only questions whose answers change the work. Once the intent is
clear and the developer says to proceed, continue without a redundant approval
question.

For material UI decisions, explicitly load `ui-design-delivery` during Explore
and carry the sourced rationale into the artifacts. Skip non-UI and trivial
established-pattern changes.

## 2. Propose

Load `openspec-propose` and follow those instructions in this conversation. Use
the schema's artifact graph and `openspec instructions`, not a hardcoded list.
The idea and explore discussion are the input; do not make the developer repeat
them. Validate the change and fix validation issues before applying.

Report the change id, path and artifacts. If the developer asked to read the
proposal first, stop and wait; otherwise continue.

## 3. Apply

Implement in the assigned worktree or delegate implementation. If delegating,
give the implementer the change, scope, required checks and ownership limits;
use this example only as needed:

```text
start_agent({
  agent: "openspec-apply",
  description: "Apply <change-id>",
  directory: "<same worktree>",
  prompt: "Apply the OpenSpec change <id> in <directory>. Read the proposal,
           design, tasks and spec deltas. Implement every task, run focused
           checks plus lint/type/build. For material UI work, explicitly load
           ui-design-delivery, follow the approved rationale, and report
           authorized exact-worktree rendered evidence or gaps separately from
           static checks. Skip this for non-UI or trivial established-pattern
           work. Report changed files and exact outcomes. Do not commit, push,
           archive or spawn agents."
})
```

The child completion arrives in this conversation. Never poll.

If delegated, retain the implementer's session for accepted repairs. Otherwise
repair your own work and return it for independent re-review.

## 4. Independent verification

After implementation, assign independent verification of the exact candidate.
Use this example only as needed:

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
Save the verification coordinator's `sessionID` and any apply session ID;
resume this same coordinator after repairs so it can reuse its reviewer sessions
and finding ledger.

## 5. Read the verification outcome

If verification returns accepted blockers, the original implementer repairs
them. For delegated implementation, resume that session; example:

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

If a repair was delegated, await completion. Then resume the saved `verify-workflow`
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

Confirm schema artifact and task completion. Use `openspec-archive-change`
directly or delegate archive in the same worktree. Sync the verified delta specs
before archiving; do not edit source during archive.

If delegating, an example assignment is:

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

## Local-first feature delivery

Commit this change on its dedicated feature branch after CLEAN verification and
successful archive, unless the developer or parent restricts Git mutation. Leave
the commit local by default. This does not authorize direct-work commits,
integration, or publishing an integration branch. Implementation, review and
archive children do not publish; this coordinator owns feature delivery. Do not
integrate or open a PR/MR. Return the exact verified local commit, branch,
worktree and session identity to the parent for any requested delivery. If the
parent resumes this session for review delivery, reconcile the original worktree
and require its approved exact SHA, named remote, fully qualified destination
ref, credential-free effective push destination, and canonical provider/project
identity. Independently resolve the actual effective push destination (including
URL rewrites) and prove its provider/project identity. Match all approved values
before disclosing the outgoing payload or requesting push consent, and again
immediately before pushing. If any value differs or cannot be verified, stop
without pushing and return to the parent for fresh review disclosure and
authorization; separate push consent cannot override that mismatch. Review
selection or request authorization is not push consent: obtain the developer's
separate exact outgoing approval under the safeguards below. If the session or
evidence cannot safely be resumed, stop. Return the confirmed remote result or
failure/uncertainty to the parent; only the parent handles request creation.

Inspect the post-archive diff against the verified inventory. Run OpenSpec
validation after sync/archive; if source or meaning changed, resume independent
verification before committing. Require exclusive control of the checkout and
index; stage only exact feature-owned files/hunks and inspect the entire staged
diff for unrelated work/secrets. Bind approval to the staged tree OID, exact
parent and fully qualified `refs/heads/feature/<change-id>` ref. Refuse if user
edits or staging cannot be safely preserved, the checkout or index differs from
the approved state, or a foreign Git operation is active.

Construct the commit from that exact tree and sole parent (for example with
`git commit-tree`), verify the resulting object, and update only the intended
branch with an atomic expected-old-parent ref update, never dereferencing a
symbolic branch ref to update another destination. Where checkout identity
could change, require the ref transaction to verify symbolic HEAD as well, or
stop. Honor required hooks, signing and repository policy or stop if this cannot
be done safely. Do not use a mutable-index commit or an unconditional ref update
as a fallback, and do not overwrite the real index or worktree after failure.
Require a clean feature worktree afterward; report the exact branch and local
SHA even when publication was not requested.

If a guard cannot be established or guarded finalization fails, stop and report
**local feature delivery pending — no delivery completed** to the parent and
developer. Preserve the worktree and index; do not retry against a different
parent or stage to create a receipt. Report the blocker, repository and exact
worktree, fully qualified feature ref, intended full parent OID, full approved
staged tree OID when safely recorded, and verification status and evidence
bound to that candidate, including the verified archive. Label missing, drifted
or uncertain state explicitly; do not substitute today's index. Hand back
control explicitly: only the developer may choose to make a separate manual
commit. No agent may make it as a fallback, and no
integration, publication or review delivery may proceed while pending.

When the developer says they committed, resolve the candidate full commit OID
from the recorded feature ref without asking for a SHA. Reconcile read-only with the original approved
receipt. In the recorded repository and exact feature checkout, require symbolic
HEAD to name the recorded fully qualified branch and the branch to be a direct
ref at that full commit OID. Inspect the raw object without replacement refs
(e.g. `git --no-replace-objects cat-file commit <sha>` after confirming the full
OID identifies a commit): match its full tree OID and require exactly one parent
header equal to the recorded parent. A matching diff or ancestry is insufficient.
Disable replacement objects for all HEAD-relative reconciliation checks,
including status and cleanliness checks (`GIT_NO_REPLACE_OBJECTS=1`). Reject
unmerged entries and compare the entire current index tree OID directly to the
approved tree OID (for example, run `git write-tree` with `GIT_INDEX_FILE` pointing
to a disposable index copy and `GIT_OBJECT_DIRECTORY` to a disposable writable
object store; expose the repository's object store only as a read-only alternate
via `GIT_ALTERNATE_OBJECT_DIRECTORIES`). Do not write to the real index or object
store. If isolation or the tree cannot be established, stop; a clean status is
not a substitute. Require a clean worktree
including untracked files, no foreign Git operation, preserved feature ownership
and archive provenance, verification
bound to the exact candidate, and established hooks/signing and policy
compliance. If anything is missing, uncertain or different, report the mismatch
and keep delivery pending; do not repair or re-baseline it. Only on a match
return confirmed local delivery and the exact SHA, branch, worktree and session
to the parent. This is not consent to integrate, publish or create a request;
all existing approval and publication rules still apply.

Only consider pushing when the developer explicitly requests feature publication.
Confirm the branch and exact source SHA, existing intended remote, actual push
destination and exact ref. The destination must be this unprotected feature
branch, not the default/integration branch; stop if the destination or protection
is unclear. Verify the current remote destination tip or explicit absence, not
just a possibly stale tracking ref. Pin the exact source commit OID and baseline
commit OID (or verified absence). Use the same complete, unmodified real Git
commit graph for the initial outgoing list, final list revalidation and
independent ancestry proof. Disable replacement objects and exclude grafts for
every traversal; stop if the graph is uncertain or incomplete (for example,
relevant history is shallow or objects are missing). List every commit reachable
from the pinned source but not from the pinned baseline; for verified absence
list the source's entire reachable history. Disclose the branch, remote/destination ref,
baseline, exact outgoing SHAs and subjects, and explicitly flag pre-existing or
unrelated outgoing commits. Obtain explicit developer consent for that exact
payload, through the parent when delegated. Revalidate source, destination,
baseline and range immediately before pushing, recomputing and comparing the
full list from the same approved OIDs or absence under those same graph
constraints. Stop on ambiguity, stale evidence or change, refresh the disclosure
and obtain fresh consent. Use the approved SHA
and explicit destination ref; ensure push configuration cannot add tags, refs or
destinations outside the approved payload. Independently prove the approved
baseline OID is an ancestor of the approved source OID in that same graph (or
that this is a ref creation from verified absence).
Require compare-and-swap on the remote update itself against the exact approved
tip or absence, for example `--force-with-lease=<destination-ref>:<approved-old-oid>`
(empty expected value for absence). Use that lease only with the independent
fast-forward proof and exact approved source OID, never to permit a history
rewrite. If either guard is unavailable, stop; a rejected lease requires new
evidence and consent. Record the exact pushed SHA.
Never use unqualified force, fall back to an unguarded push, merge, alter remotes,
use credentials from files, or push a protected/default/integration branch.
A failed commit leaves local delivery pending as described above. A failed
approved push is a reported partial failure, not publication; preserve the
worktree and confirmed local commit. The parent alone
owns local integration and asks before publishing the integration branch.

## Reporting

One short report per phase: change id and path, exact worktree, branch and
base/head SHA, child sessionIDs, what apply changed, checks, findings accepted
and refused, archive path, specs folded in and publication status. Never make
the developer reconstruct what happened.
