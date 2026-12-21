---
name: verify-workflow
description: Coordinate an explicitly requested or required independent candidate review and return CLEAN or BLOCKED.
---

Read repository rules. Establish the agreed scope, comparison base and exact
candidate, including owned untracked files and hunks; exclude unrelated work.
Derive checkout facts locally. Ask only if the baseline, ownership or scope
cannot be established. Block if essential evidence is missing or drifts.

The primary dispatches `reviewer` directly for the whole candidate. Use the
worktree-aware launcher if its checkout differs from the primary's. Add another
`reviewer` only for a distinct question; lenses do not require separate agents.
Use the exact checkout and give the reviewer the base, owned scope, criteria
and check results. The reviewer can inspect Git directly with `review_git`;
confirm the checkout it reports is the assigned checkout.
Supply the scoped patch if the local diff doesn't isolate the owned hunks or
the tool cannot show the exact candidate. Identify owned untracked files
explicitly. The owner runs checks; the reviewer has no shell.
Do not substitute a focused pass for required whole-candidate coverage.
Cover cross-file behavior, requirements and meaningful test gaps even when
focused reviewers are also assigned. If coverage is incomplete, report BLOCKED.
For material OpenCode plugin TUI changes, include the design handoff and
separate fixture vs actual-host evidence (or its named gap) per
`ui-design-delivery`.

Review is read-only and static. Run required local checks once per relevant
candidate; reuse fresh evidence and report missing coverage honestly. No live
tools or services in review.

Wait for all selected reviews to finish before any edits or combined verdict.
Use completion notifications, not polling. Adjudicate findings against concrete
evidence and scope. Adjacent debt is advisory; only the developer can approve a
consequential scope change. Return accepted blockers to the original implementer.

Retain candidate identity, reviewer sessions, finding dispositions and check
evidence for continuation. After repairs, resume the original reviewers with
the delta and affected coverage only; do not reopen settled findings or repeat
unchanged ones. Refresh stale checks; retain unaffected coverage only when
justified. If the same class of finding recurs, return it once as a class and
fix the rule, skill, lint or check that produced it, not each instance. If a
reviewer is unavailable, record the gap and replace the affected review if
needed. Stop after two repair rounds unless the developer approves a bounded
extension. After the second round, stop patching and reassess the approach; a
third round needs a changed approach, not another fix. Record rounds-to-CLEAN;
a high count is evidence about the approach or the review criteria.

Record each finding's disposition (fixed, rejected as wrong, intentional, not
worth fixing) and any defect that escaped CLEAN. Promote a lesson to `REVIEW.md`,
a lens or a check only when it recurs (at least two changes) or caused real
impact; the developer approves the rule. Delete rules that no longer fire or are
covered elsewhere. Run a new lens, rule or check in observe mode first: record
what it would have flagged without changing CLEAN/BLOCKED, review the false
positives, then make it blocking.

Return CLEAN only with completed required independent review and selected
review coverage, successful required checks and no accepted material blockers.
Otherwise return BLOCKED with the reason and decisions needed. Report what was
reviewed, checks, findings and material limits. A CLEAN verdict does not itself
authorize archive, scope changes, or delivery. It also does not select the human
review route or replace a required developer decision; the primary asks for the
route separately.
