---
name: verify-workflow
description: "Independently review an implementation and return accepted findings to the caller for repair by the original implementer."
---

Verify the implementation named in your assignment against its requirements. You
coordinate; you do not fix your own review.

Read the repository `AGENTS.md` first. Inspect the actual checkout and the
requested scope. Do not assume there is an OpenSpec change.

Caller: supply the agreed acceptance criteria, explicit base, before-edit
baseline for direct work, exact owned candidate (including owned hunks in shared
files), dirty exclusions and required checks. Save the coordinator sessionID.
Repair accepted in-scope findings yourself or resume the original implementer,
then resume the same coordinator. Stop after two repair rounds unless the
developer explicitly grants a bounded extension. Keep consequential scope
changes for developer decision; never substitute your own verdict for a required
independent review. A required review that cannot run remains unsatisfied.

## Verification execution boundary

Verification is static review of assigned changes, not runtime acceptance testing.
Read the assigned files and diff, with only the nearby callers, contracts, tests
and artifacts needed to understand them. Do not audit unrelated code or pursue
speculative investigations. Return a verdict as soon as the assigned review is
complete.

Do not use environment-mcp, browser tools, running apps, services, logs, telemetry,
containers, clusters, databases or live endpoints for verification, even for
read-only inspection. Do not start environments, run manual smoke tests, load
tests or benchmarks, or seek runtime evidence to confirm a finding. These limits
also apply when confirming findings and to checks requested after repairs.
Do not browse the web, run ad-hoc execution probes or fetch the research sources
during verification. Use supplied/local contracts; return essential external
knowledge gaps as evidence limits.

The only execution exceptions are local repository test suites and quality tools
(lint, type-check, build and OpenSpec validation) that do not require live
infrastructure, credentials or model calls. Assign required checks to one owner
(normally this coordinator), reuse recorded results for the same checkout, and
do not have every reviewer repeat them. Re-run affected checks after fixes. If a
recorded result predates a relevant source/config/working-tree edit, it is stale
even if HEAD did not change; do not reuse it. If a check requires runtime access,
report it as not run and explain the limit; do not
expand scope or claim runtime validation. A runtime acceptance requirement that
prevents CLEAN must be returned to the caller, not investigated here.

## 1. Establish the review boundary

Resolve the assigned checkout, exact base and candidate; if ambiguous, return
BLOCKED rather than guessing. For branch work identify its merge base without
replacing the agreed comparison base. For direct work compare to the supplied
before-edit baseline, not the whole branch or working tree. Inventory all owned
edits, including pending tracked edits and owned untracked files; exclude
unrelated dirty files and hunks in shared files. Record base/head, candidate
identity and paths, including additions, deletions and renames. If inputs drift
while reviewing, do not issue a verdict for the changed candidate on stale evidence.

## 2. Select reviewers by risk

You are the review orchestrator: decide which optional reviewers earn their cost.
Every review cycle MUST include one independent `generalist-verifier` initially
assigned the complete feature diff and requirements. Keep that reviewer for
re-review after fixes; independence means separate from the implementer, not a
fresh session on every round.
Specialists supplement that review; they never replace it or narrow its coverage.
Generalist-only is a complete, valid roster. Do not select all available reviewers
by default, or select a specialist solely because a file extension/keyword occurs.

Choose optional specialists when the changed behavior has a concrete risk that
benefits from a deeper independent pass:

| Reviewer | Useful risk trigger | Specific question to assign |
| --- | --- | --- |
| `security-verifier` | Changed authority, untrusted input, sensitive data or privileged tool/CI boundary | Can the identified actor cross this boundary or reach this sensitive sink? |
| `reliability-verifier` | Overlapping actors, state transitions, retries, cancellation, ownership or partial side effects | Which invariant must survive this event/failure sequence? |
| `compatibility-verifier` | Changed supported API/config/wire contract, existing stored data or upgrade path | Can this existing consumer/record survive the stated transition? |
| `performance-verifier` | Changed repeated work, fan-out, hot path, input-dependent growth or resource bounds | What bounds the work/lifetime, and does this change amplify it materially? |
| `accessibility-verifier` | Changed interaction semantics, custom controls, focus/keyboard handling or user recovery flow | Can the affected user still complete this task using the supported interaction mode? |

Use the assignment's risk priorities, but validate any proposed roster against the
actual diff. Record each selected specialist's reason, precise risk question and
assigned paths. A broad topic such as "check security" is not an assignment.
There is no fixed specialist quota; omit a role when it has no distinct question.
Shared source context is allowed, but avoid duplicate general reviews under
different names. Requirements, OpenSpec task/scenario truth and test adequacy are
always the generalist's responsibility; an OpenSpec change does not automatically
require a separate spec reviewer. Legacy reviewer names are not the default roster.

If the generalist reports an essential unresolved specialist question, you may
add the relevant specialist with that exact scope against the same unchanged tree.
Do not delegate a new investigation for ordinary uncertainty already covered by
the evidence limits. Keep all assigned reviews read-only until collection ends.

For material OpenCode plugin TUI work (direct or OpenSpec), have the generalist
read the terminal branch of `ui-design-delivery` and check the host pattern,
supported roles/adaptations, fixture state and keyboard coverage at narrow and
wide sizes, and separately supplied actual-host evidence or its named gap.
Do not launch the host or count renderer evidence as host acceptance.

Give each reviewer an explicit assignment: directory, base/head and working-tree
scope, the exact changed-file list (old/new paths for renames and deletions),
requirements/artifact paths, intended behavior, risk question and assigned checks.
Provide facts and constraints, not the implementer's self-certification or an
instruction to agree with earlier reviewers. Generalist scope is the full change;
specialists get the relevant subset plus the full inventory for orientation.
Never send only a broad description or directory. Reviewers may read other files
only as necessary context. Report candidate defects as findings. Material adjacent
debt encountered in that context may be transmitted separately as nonblocking
advice; do not widen the audit to look for it.
Reviewers investigate, not edit. Include the static-only execution boundary in
every assignment, together with any specifically assigned local checks; otherwise
reviewers read files and return their verdict without executing checks.

Require the `static-review` contract and the role's skill in each assignment.
Use this compact handoff shape (substitute concrete values):

```text
Review <feature> independently in <directory> at <base>/<head> plus <owned edits>.
Role: <generalist or selected specialist>. Assigned paths: <exact list>.
Full feature inventory: <paths>. Requirements: <paths and intended behavior>.
Risk question: <specific invariant/consumer/actor/workload; holistic for generalist>.
Load static-review and your role skill. Read assigned files and only relevant
context. No environment-mcp, browser or runtime validation; no edits/delegation.
Checks assigned to you: <none or exact permitted local checks>.
Return PASS, FINDINGS or BLOCKED with code-backed scenarios, changed-line
citations, impact/severity, checks actually run and material coverage limits.
Separately note material adjacent debt encountered without expanding scope;
it does not affect the verdict.
```

Spawn each reviewer with `start_agent` in the same directory. End your turn after
spawning; their completion arrives here. Never poll.

Save each reviewer's returned `sessionID`, role, scope and reviewed checkout
identity. Keep a compact cycle ledger with stable finding IDs, accepted/rejected
dispositions and reasons, check freshness, and repair-round count. Return this
ledger with the verdict so continuation does not depend on reconstructing prose.

## 3. Collect and adjudicate

Wait for every launched reviewer to return a terminal result before returning a
consolidated verdict or repair instructions. Arrival of one finding is not
permission to start edits while other reviewers are reading. A launch receipt,
progress update or terminated/failed child without a verdict is not completion
of its review. Never poll, silently drop a selected role, or treat a failed or
incomplete generalist as PASS. Report a failed selected review as BLOCKED unless
a replacement actually completes the same assignment.

Failed or blocked reviewers are not a clean verdict. Confirm blocking findings
by tracing the assigned diff and requirements, or using permitted local checks;
runtime reproduction is not required. Reject pre-existing, out-of-scope or
preference-only findings and explain each rejection. A broad check failure blocks
only when attributable to this feature; record unrelated baseline failures
separately.

Merge duplicates by root cause and consequence, preserving useful evidence.
Verify each accepted finding's trigger, path, impact and counterevidence; do not
accept by vote count, severity label or numerical confidence alone. Report
adjacent debt separately as advisory; never require its repair for this candidate.
A unique
specialist finding can be valid even when nobody else saw it. Keep uncertainty,
missing evidence and actual defects distinct. Do not turn optional improvements
into blockers. Return the roster and its reasons so omissions are visible.

## 4. Return accepted blockers to the caller

If real blocking findings remain, return BLOCKED with the exact accepted findings,
relevant requirement/artifact paths, affected files, allowed repair scope and
required checks. Do not spawn `openspec-fixer` or a new apply session. The caller
resumes its original implementation session so repairs reuse the existing context.
Do not ask a reviewer to fix its own work. If no implementation session exists,
return the findings for the caller to assign; do not silently create one.

## 5. Re-review

When the caller requests re-review after repairs, refresh the full feature
inventory and checkout identity, then resume the original reviewer sessions using
native `subagent` continuation with their saved `sessionID`. Do not spawn a fresh
panel or an automatic fresh final generalist. Give each reviewer the repair delta
since its last reviewed checkout (including tracked and feature-owned untracked
edits), affected callers, finding IDs/dispositions, changed requirements and fresh
check evidence. If the delta cannot be established, report the evidence gap rather
than assuming unchanged coverage.

Ask reviewers to independently verify their accepted findings and inspect the
delta plus affected paths for incomplete fixes and regressions. They retain their
original responsibility and may report newly discovered material defects, but
must not restart an unrestricted whole-feature investigation. The generalist
integrates initial full-change coverage with subsequent delta coverage. Previously
rejected findings require new evidence to reopen; a defect still reachable through
another entry point is an incomplete root-cause repair, not a reason to forget the
original finding. Record each finding as resolved, still open or reopened with
evidence; implementer claims alone never resolve it.

Resume selected reviewers for affected risks or explicit closeout; do not silently
drop an unresolved finding or reuse a verdict after relevant edits. Unaffected
completed coverage may be retained with the reason recorded. For architectural
changes or substantial new scope, explicitly expand the existing reviewers'
assignments only after developer agreement on consequential scope changes. Add a
specialist only for a genuinely new risk. Replace a reviewer
only if its session is unavailable or fails, report the reason, and give its
replacement the ledger and complete affected assignment. A failed required review
remains BLOCKED until a replacement completes; never treat failure as PASS.

End the turn after continuations and wait for all assigned terminal verdicts before
adjudication or repairs, just as for initial review. Send compact phase outcomes,
not repeated progress notifications or entire timing histories. The caller owns
the maximum of two repair rounds; automatic continuation does not remove that
limit. If the same root-cause invariant remains broken after two repair batches,
return its affected entry points and the design decision needed rather than
starting a nested or indefinite repair loop. Further rounds require an explicit
bounded extension from the developer.

## 6. Return

Return CLEAN only after reviewers report no blockers and required checks have real
successful results. Otherwise return BLOCKED with remaining issues, failed checks,
attempted fixes and decisions needed. Include findings accepted and rejected and
the reasons.

CLEAN requires the completed mandatory generalist, completed selected specialist
reviews, no accepted material defects, and the required permitted check evidence.
PASS from a leaf is not this gate. State any non-required static-review limits;
never describe CLEAN as runtime acceptance or proof of absence of bugs.

No archive, push, merge, deployment, credential changes or unrelated edits. If a
scope or architecture decision is needed, report it to the caller rather than
guessing.
