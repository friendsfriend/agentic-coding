---
name: opencode-git-delivery
description: Preserve owned Git payloads and authorize, finalize, reconcile or hand off local commits, integration, publication and review requests.
---

This procedure is for the primary agent. It grants no permissions. Load it
before any covered action, including on resume; if unavailable or disallowed,
do not improvise delivery. Keep the original evidence, report what is pending,
and take no downstream action. The opted-in feature workflow uses its own
`openspec-workflow` procedure for its feature branch only.

## Direct delivery

Require successful applicable local checks and any required independent review
of the exact owned candidate before offering direct delivery. Select the human
review route below before any commit or merge.

Offer applicable Git actions when a decision would help. Otherwise, address the
requested action and resolve any missing authorization. No authorization means
no mutation. Recheck the checkout and index against the inventory, refuse
if pre-existing staging is present or ownership cannot be separated safely,
and stage only owned hunks, including in shared files. Review the entire staged
payload before committing; stop if it differs from the intended diff or user
edits/staging cannot be preserved. Publication requires separate exact-payload
consent. Finalize any
local commit using the guarded procedure below.

## Human review route

After checks and required independent review, ask the developer which human
review route to use: local developer review followed by local merge, or a remote
review request (PR/MR). Recommend the remote route for shared repositories and
the local route for small developer tools. Ask explicitly; do not infer the
route from repository size or earlier wording.

The answer authorizes only the selected route and only the exact candidate that
passes it. It does not authorize a changed candidate, a push, a PR/MR, or a
merge of a candidate that did not pass the selected human review route.

### Local developer review and local merge

Run the review in the candidate worktree. The tool captures the session's
working directory and has no directory argument; never call it from a
coordination checkout. If the current session is not in the candidate worktree,
move it there first, or stop and ask the developer to open that checkout.
Verify the reported checkout, base and candidate identity before accepting.

Freeze the exact candidate before review. For a committed feature branch with a
clean worktree, use `developer_review` with `mode: "feature"` and the full
original branch-off commit OID, never a moving ref; record the feature SHA and
tree OID. For a feature with uncommitted work or a direct checkout, stage only
the owned candidate, confirm the worktree matches the index for owned paths, and
use `mode: "direct"` (or `feature` for the feature worktree); record the full
index tree OID including untracked files. Pass a short single-line summary. Add
annotations only with exact captured old/new line coordinates; never guess them.
Do not review a dirty checkout whose content is not represented by a recorded
tree OID.

The route choice is the developer's conditional authorization to merge the exact
tree they accept. The verdict is review evidence, not authority by itself; it
does not authorize a different candidate, a push, a PR/MR or publication.

- `accepted`: the developer reviewed the frozen candidate with no findings.
  Require the recorded candidate tree OID and checkout/base identity unchanged,
  then use the guarded local commit or selected local integration for that same
  tree. Do not ask again for that exact accepted tree; ask again if the candidate
  or target changes.
- `failed` with developer findings: return them to the implementer, fix within
  scope, rerun checks and independent review as needed, then run
  `developer_review` again on the new candidate. A repair is a new candidate and
  needs the human review gate again.
- `failed` without developer findings, `null`, cancellation, an invalid request,
  a capture error or an unavailable tool: stop. Do not invent findings, merge or
  claim the developer reviewed the change. Report the instruction and fix the
  review setup or offer the remote route/manual review.

Use the guarded local commit procedure for a direct candidate, or the selected
local integration procedure for a feature candidate. Keep the reviewed feature
identity (branch-off OID, feature SHA/tree) separate from the integration
receipt (target ref, original target SHA, verified squash tree). Require the
reviewed feature identity unchanged and the integration receipt to match the
separately recorded target and squash tree. If the target advanced after the
recorded original target SHA, stop and rerun the local integration procedure;
state whether that needs a fresh review. Report the local result separately from
any remote publication.

### Remote review request

Follow the existing feature-delivery publication and review-request procedure.
If this is direct work without an isolated feature candidate, stop and ask the
developer whether to isolate it; do not push from the default branch or from an
uncommitted checkout.

## Guarded local commits

Bind approval to the full staged tree OID, exact parent commit and fully qualified
branch ref. Require exclusive control of the checkout and index for staging and
finalization; if that cannot be established, leave the state untouched and stop.
Do not replace an index containing unrelated work or rewrite the worktree to
make it match. For direct work, unrelated unstaged edits must remain untouched.
Before finalization, confirm the index still represents the approved tree, the
checkout still names the intended branch, and no foreign Git operation is active.

Construct the commit from the approved tree and sole exact parent (for example,
`git commit-tree <tree> -p <parent>`), not by committing a mutable index. Check
the resulting object's tree and parent, then advance only the intended branch
with an atomic expected-old-parent ref update; require a direct branch ref and
never follow a symbolic branch ref to another destination. Where checkout
identity could change, require a ref transaction that also verifies the symbolic
HEAD target, or stop if it cannot be guarded. Never fall back to an unconditional update or
an ordinary `git commit`. Honor required hooks, signing and repository policy;
if the guarded procedure cannot honor them, stop. If any guard cannot be
established or finalization fails, use the manual handoff below; never retry
against another parent or restore the index over user work.

### Manual handoff and reconciliation

Report **local delivery pending — no delivery completed**, the blocker, exact
repository and checkout path, fully qualified branch ref, intended full parent
OID, full approved staged tree OID if safely recorded, and verification status
and evidence tied to that candidate. Distinguish missing, drifted and uncertain
values from the approved snapshot; do not stage to manufacture a receipt or
substitute the current index for the approved tree. Preserve the pending state.
Explicitly hand back control: any manual commit is a separate developer action,
not a fallback command for an agent or child. Do not offer downstream delivery
while pending.

When the developer says they committed, resolve the candidate full commit OID
from the recorded branch in Git; do not ask them to supply it. Reconcile read-only against the
original approved receipt and evidence, not against a new baseline. In the
same repository and checkout, confirm symbolic HEAD names the exact branch and
that the branch itself is not symbolic and points to the candidate full OID.
Inspect the raw commit (e.g. `git --no-replace-objects cat-file commit <sha>`,
requiring the full OID to identify a commit); require the exact full tree OID
and exactly one parent header equal to the recorded parent. Do not use a diff,
subject, or ancestry test as a substitute. Disable replacement objects for all
HEAD-relative reconciliation checks, including status and cleanliness checks
(`GIT_NO_REPLACE_OBJECTS=1`). Reject foreign Git operations and unmerged entries.
Compare the entire current index tree OID directly to the approved tree OID
(for example, run `git write-tree` with `GIT_INDEX_FILE` pointing to a disposable
index copy and `GIT_OBJECT_DIRECTORY` to a disposable writable object store;
expose the repository's object store only as a read-only alternate via
`GIT_ALTERNATE_OBJECT_DIRECTORIES`). Do not write to the real index or object
store. If isolation or the tree cannot be established, stop; a clean
status is not a substitute. For direct work, compare
remaining unstaged and untracked state to the preserved inventory: only the
expected unrelated edits may remain, unchanged, including within shared files.
For squash integration, require a clean checkout including untracked files and
the recorded uninterrupted squash provenance and combined verification for that
tree. Confirm ownership, required hooks/signing and repository policy; where
compliance cannot be established, do not adopt the commit. Missing evidence or
any mismatch leaves delivery pending: report it without repairing, re-baselining
or offering subsequent delivery. Only a match confirms local delivery; it
does not approve integration, publication or review-request creation.

## Opted-in isolated feature coordination

Ordinary delegation does not require this delivery route. When explicitly
assigning feature delivery, give the delegate the outcome, scope, acceptance
criteria, exact base, worktree ownership and delivery limits. Use configured
models. The primary or an assigned native `general` worker loads
`openspec-workflow` for the opted-in lifecycle. Assigning implementation or
archive does not authorize delivery. Relay developer decisions to the same
worker; it cannot ask the developer directly.

Before delegating, record the repository identity (canonical Git common
directory), launch checkout, and its checked-out branch ref or detached state.
This launch snapshot determines the only candidate for local integration; do
not replace it with a later current or default branch.

Only the assigned delegate owns feature delivery; it never integrates or
publishes the integration branch. Feature publication requires separate
exact-payload consent. Escalate consequential decisions to the developer.

If the feature coordinator reports a manual handoff, record it as pending,
not as a verified local commit. When the developer says they committed, resume
that coordinator to inspect Git and reconcile against its original receipt. Require its
confirmed exact commit and verify the same checkout, direct branch tip and
verified identity before offering feature delivery choices. If the coordinator,
receipt or matching state is unavailable, keep delivery pending.

Never let multiple agents mutate one worktree. Coordinate overlapping work and
don't implicitly integrate dependencies. Resume the assigned session and
worktree rather than duplicating work; use completion notifications, not polling.

## Coordination ledger

Maintain a compact durable ledger in the repository's Git common directory at
`opencode/orchestrator/<parent-session-id>.md` (resolve `git rev-parse
--git-common-dir` relative to the checkout). This is local coordination metadata,
not a committed project artifact. Only this parent writes its ledger. Record:
repository and launch checkout/branch or detached state, integration decision,
each change's intent/id, dependencies,
base SHA, worktree/branch, workflow sessionID, phase/blockers, verification/check
evidence, archived path, exact feature SHA, original target SHA, resulting squash
commit SHA, and separate integration, publication and review request statuses
(including the request URL when confirmed). Update it at
phase boundaries and include its path in handoffs. Never store secrets. Treat
entries as hints: on resume reconcile actual Git/worktree/artifact state before
acting. If no stable session id or writable ledger is available, report that
limit and keep an explicit conversation ledger; never invent completion state.

## Integrate, serially

Only the selected local squash strategy enters this path. Require explicit
opt-in; detached launch, unavailable target or repository policy prohibiting
integration blocks the operation. Locate and confirm the target worktree,
repository and branch; require a clean index and worktree (including untracked
files) and no pending Git
operation. Never stash, overwrite or discard unrelated work to make it clean.

Integrate one independently CLEAN, archived feature at a time. Inspect the final
diff and check evidence and confirm the exact feature SHA, not a moving branch
tip. Record and confirm the pre-integration target SHA before running
`git merge --squash <feature-sha>` to stage the pending result without a commit.
Only accept a candidate produced by an uninterrupted, successful squash under
exclusive control from the clean target. Record its full index tree OID at once,
bound to the repository, checkout, target ref, original target SHA and feature SHA.
On conflict or interruption before that receipt, stop and hand back the pending
state; never adopt a manually resolved or unknown index, even if it looks clean
later. On resume refuse missing or mismatched provenance, unmerged entries, or
any foreign Git operation. Never reset or discard pending work.

Materialize the recorded tree in a disposable, isolated checkout, with history
context rooted at the original target when required. Verify that its contents
match the exact tree; do not copy dirty files, index state or local overrides
from the target. Run combined focused tests and required quality gates, including
OpenSpec validation, there, not in the mutable target checkout. Protect tracked
inputs from mutation and isolate generated outputs; if a gate cannot preserve
the exact inputs for later gates, rematerialize the snapshot before proceeding.
Use `verify-workflow` there against the original target SHA and full candidate tree
diff when warranted, with the bounded repair/re-review policy. Bind evidence to
the tree OID; if checks or review alter the inputs, discard invalid evidence and
require a proven new candidate and fresh verification. Do not execute live services.

Before finalizing, recheck provenance, target identity, original SHA, the entire
index tree and absence of unexpected worktree changes or pending operations.
If any final recheck fails, including drift or a foreign Git operation, or if
verification failed, stop and use the same explicit manual handoff above.
Retain the original receipt and report drift or uncertainty separately from
the approved snapshot, with no delivery completed. Do not adopt a manual
result or offer downstream actions unless all original reconciliation and
verification requirements can be established. Otherwise, when all final
rechecks and verification pass, use the guarded local commit procedure for the verified tree and sole original
target parent, then record the resulting SHA. The parent owns automated local
finalization and any manual handoff and reconciliation for the target. Record a
failed finalization as pending in the ledger, retaining the verified feature SHA
and target receipt; record a manual result only after the checks above pass.

Ask separately before publishing the target branch. Feature publication or local
integration approval never authorizes target publication.
Do not remove worktrees/branches automatically; follow the workflow retirement
safety contract if cleanup is requested. Report local integration and remote
publication separately, and keep partial failures visible.

## Open a remote review request

For the explicitly selected OpenSpec feature delivery route, confirm the
exact source commit is the independently verified CLEAN, archived feature
commit before proceeding, even if the source is already published.

The parent alone owns request creation. Before seeking concrete authorization, identify
one existing remote and an explicit, distinct source and base branch in the
same provider project. Resolve effective Git fetch and push URLs (including
rewrites); refuse multiple or mismatched destinations and prove the authorized
tool is bound to the same provider host and project. For GitLab, confirm the
configured MCP host and corroborate it with `get_project` (canonical web URL,
full path and numeric ID); a matching project path alone is not proof. Use the
confirmed numeric project ID for request operations. Never expose URL credentials.
Do not guess a base from a default or substitute a fork or another transport
when the supported tooling, destination or state cannot be established.

Before asking for explicit request authorization, disclose the source branch
and exact verified head SHA, remote and its destination, provider host/project,
base branch, whether a push is needed, and the result of the existing-request
lookup below and how it will be handled. Check live branch refs
on that destination, not tracking refs. The base must exist; a missing or
behind source requires separately authorized publication. A conflicting source
or unknown ref state is not permission to overwrite it.

Use read-only provider lookups to reconcile open requests involving the source
branch. On GitHub, use a host-pinned `gh api --hostname <host> --paginate` GET
of `repos/<owner>/<repo>/pulls?state=open` and inspect repository identities,
branches, head SHA, state and URL. On GitLab, use `list_merge_requests` for the
bound project with `state: "opened"`, follow `pageInfo.endCursor` via `after`
until complete, and use `get_merge_request` when compact results do not prove
source/target project IDs, branches, head SHA, state and URL. In both cases,
reuse one exact open match by reporting its URL without editing it; stop on
conflicts, multiple matches or incomplete evidence. No match is actionable
only after a complete lookup.

Selecting review does not authorize either a push or request creation. Obtain
explicit request authorization for the disclosed plan before arranging any
prerequisite publication. If the source needs publication, resume the same
feature workflow with the approved exact SHA, named remote, fully qualified
destination ref, credential-free effective push destination (after URL
rewrites), and canonical provider/project identity (provider, host and full
project path, with the confirmed numeric project ID for GitLab). Carry these
values from the approved disclosure, not from a fresh resolution that might
silently replace them. Only that workflow may push, under the separate exact
outgoing consent, graph and lease rules below. If it reports a mismatch or
cannot verify the binding, stop and require fresh review disclosure and
authorization before any new push handoff. If it cannot safely resume or
publication fails or is uncertain, stop; the parent must not push or create a
request in its place. If no push is needed, do not request one.

After explicit request authorization and any separately approved push,
revalidate the local feature SHA, remote
binding, remote source SHA (must equal verified head), base branch/tip and
request state immediately before reuse or creation. Except for the expected
source advancement from the confirmed approved push, stop on drift or uncertainty;
refresh disclosure and obtain fresh authorization before proceeding with changed
evidence. With no existing match, create at most one request:

- GitHub: `gh pr create --repo <host>/<owner>/<repo> --base <base> --head <source> --title <title> --body <body>`. Use the explicit same-project branch as `--head` to skip implicit push/fork; no interactive fallback.
- GitLab: `save_merge_request` with the bound `project_id`, `source_branch`,
  `target_branch`, `title` and optionally `description`. Omit
  `merge_request_iid` and `target_project_id` for same-project creation. Do not
  put quick actions in the description or pass update or merge controls.

Never edit, reopen, merge, set auto-merge, fork, change permissions or attempt
fallback writes. The create tools accept branch names, not an atomic SHA guard.
Confirm the resulting URL and request identity/head by read-only verification;
report observed drift, never repair it with another write. If a push or create
fails or gives an uncertain result, do not retry automatically; reconcile only
with read-only checks. Record and report separately the retained local result,
what was confirmed pushed (or already remote), and the request URL/status if
known, including partial or uncertain outcomes.

## Informed publication consent

For every push (direct, feature or integration), confirm the local branch and
exact source SHA, existing intended remote, actual push destination and exact
destination ref. Verify the current remote destination tip (or explicitly
verified absence), not just a possibly stale tracking ref. Pin the exact source
commit OID and baseline commit OID (or verified absence). Use the same complete,
unmodified real Git commit graph for the initial outgoing list, final list
revalidation and independent ancestry proof. Disable replacement objects and
exclude grafts for every traversal; stop if the graph is uncertain or incomplete
(for example, relevant history is shallow or objects are missing). List every
commit reachable from the pinned source but not from the pinned baseline; for
verified absence list the source's entire reachable history.
Show the branch, remote/destination ref, baseline and exact outgoing SHAs and
subjects, explicitly flagging commits that predate or fall outside this delivery.
Obtain explicit developer consent for that exact payload, including any
pre-existing outgoing history. Revalidate source, destination, baseline and
range immediately before pushing, recomputing and comparing the full list from
the same approved OIDs or absence under those same graph constraints. If evidence is stale, ambiguous, or changed,
stop, refresh the disclosure and obtain fresh consent. Use the approved SHA and
explicit destination ref; ensure push configuration cannot add tags, refs or
destinations outside the approved payload. Independently prove that the approved
baseline OID is an ancestor of the approved source OID in that same graph (or
that this is a ref creation from verified absence).
Require the remote update itself to compare-and-swap against that exact old tip
or absence, not merely a preflight query. In Git this can be an explicit
`--force-with-lease=<destination-ref>:<approved-old-oid>` (empty expected value
for approved absence), used only after the independent fast-forward proof and
with the exact approved source OID. Never use a lease to permit a history rewrite,
use unqualified force, or fall back to an unguarded push. If either guard cannot
be established, stop. A rejected lease requires new evidence and consent. Report
publication separately from the retained local result.

