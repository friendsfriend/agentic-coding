---
name: verify-workflow
description: Coordinate an explicitly requested or required independent candidate review and return CLEAN or BLOCKED.
---

Read repository rules. Establish the agreed scope, comparison base and exact
candidate, including owned untracked files and hunks; exclude unrelated work.
Derive checkout facts locally. Ask only if the baseline, ownership or scope
cannot be established. Block if essential evidence is missing or drifts.

Use one independent generalist for the whole candidate. Add specialists only
for distinct questions. Give reviewers the candidate, criteria, assigned scope,
relevant evidence and check ownership; apply `static-review` and the role's lens.
For material OpenCode plugin TUI changes, include the required design handoff
and distinguish fixture results from supplied actual-host evidence or its gap.

Review is read-only and static. Only assigned local tests and quality tools
without live infrastructure, credentials or model calls may execute. No runtime
probes, browsing, environment tools or services. Run required checks once per
relevant candidate; reuse fresh evidence and report missing coverage honestly.

Wait for all selected reviews to finish before any edits or combined verdict.
Use completion notifications, not polling. Adjudicate findings against concrete
evidence and scope. Adjacent debt is advisory; only the developer can approve a
consequential scope change. Return accepted blockers to the original implementer.

Retain candidate identity, reviewer sessions, finding dispositions and check
evidence for continuation. After repairs, resume the original reviewers with
the delta and affected coverage; refresh stale checks. Retain unaffected
coverage only when justified. If a reviewer is unavailable, record the gap and
replace the affected review if needed. Stop after two repair rounds unless the
developer approves a bounded extension.

Return CLEAN only with completed required independent review and selected
review coverage, successful required checks and no accepted material blockers.
Otherwise return BLOCKED with the reason and decisions needed. Report what was
reviewed, checks, findings and material limits. Do not edit, archive or deliver.
