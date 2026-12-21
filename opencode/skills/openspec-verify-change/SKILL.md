---
name: openspec-verify-change
description: Check implementation against the artifacts of a selected OpenSpec change.
---

Verify that an implementation matches the selected OpenSpec change's artifacts
(specs, tasks, design).

## Locate Change and Artifacts

1. Identify the change and candidate from available context. If materially
   ambiguous, run `openspec list --json` and ask (do not guess).
2. Inspect schema and artifact state:
   ```bash
   openspec status --change "<name>" --json
   openspec instructions apply --change "<name>" --json
   ```
3. Read all available artifacts from `contextFiles` and degrade gracefully when
   optional artifacts are absent (note which checks were skipped and why).

## Verification Dimensions

Check actual behavior and evidence—do not rely on keyword matches or unchecked
task boxes alone:

- **Completeness**: task completion (`- [ ]` vs `- [x]`) and whether every delta
  spec requirement (`### Requirement:`) is implemented.
- **Correctness**: whether the implementation matches requirement intent and
  covers delta spec scenarios (`#### Scenario:`) in code and tests.
- **Coherence**: adherence to key decisions in `design.md` and consistency with
  project patterns.

For material OpenCode plugin TUI work, follow `ui-design-delivery`'s static
acceptance rules (check the required design handoff and separate fixture results
from actual-host evidence or its named gap; do not launch a host).

## Reporting and Boundaries

Report concrete discrepancies and evidence gaps grouped by severity (blockers vs
advisory suggestions) with specific `file:line` references and actionable
recommendations. Keep adjacent improvements advisory; no rigid scorecard
template is required.

For formal independent certification, the primary uses `verify-workflow` to
dispatch `reviewer` directly with the exact candidate and relevant artifacts; do
not repeat its review. When used as a reviewer lens, compare the assigned
artifacts and return evidence without launching another review.

Review is static, with only permitted local checks. Do not edit, archive,
auto-declare readiness when independent review is required, or claim independent
verification that did not happen.
