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
staging, re-baselining or downstream actions. Report the blocker and any
**local feature delivery pending — no delivery completed** with its original
repository, exact worktree, full ref, intended parent, approved tree and
candidate-bound verification and archive evidence; label uncertain fields.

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

After CLEAN and archive, the orchestrator asks the developer for the human review
route: local developer review followed by local merge, or a remote review
request (PR/MR). Recommend remote for shared repositories and local for small
developer tools. The worker does not ask or select the route. The local route
uses `opencode-git-delivery` and `developer_review` against the recorded
branch-off OID and must run in the candidate worktree/session; the tool captures
that directory and has no directory argument. The route choice is the conditional
authorization; an accepted verdict is the review gate for the exact recorded
tree, never publication. A `failed` review with findings returns them to the
implementer; a cancellation, capture error, invalid request or unavailable tool
stops and is reported, not treated as findings.

## Local-first feature delivery

Leave the change uncommitted unless the developer authorizes exact feature
delivery after CLEAN verification and successful archive. The human review route
decision selects local merge or remote review request; it does not authorize a
changed candidate. Load
`opencode-git-delivery` before delivery, including on resume; if unavailable,
use the fail-closed receipt rule above. Only the assigned feature
owner may deliver its branch. Do not integrate or open a PR/MR as a worker.
Return any verified local commit, branch,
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

Keep the change, worktree, candidate, session IDs and evidence available for
handoffs. Report outcomes, blockers and delivery status; no routine phase
narration is needed.
