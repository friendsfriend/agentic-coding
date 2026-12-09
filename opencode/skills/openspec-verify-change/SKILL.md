---
name: openspec-verify-change
description: Check implementation against the artifacts of a selected OpenSpec change.
---

Identify the change and candidate from available context; ask only if ambiguous.
Check the finished work against the requirements, relevant design decisions and
task state. Report concrete discrepancies and evidence gaps, not keyword matches
or unchecked boxes alone. Keep adjacent improvements advisory.

For formal independent certification, the primary uses `verify-workflow` to
dispatch `reviewer` directly with the exact candidate and relevant artifacts.
Do not repeat its review. When used as a reviewer lens, compare the assigned
artifacts and return evidence without launching another review.
For material OpenCode plugin TUI work, check the required design handoff and
separate fixture and host evidence or its named gap; do not launch a host.

Review is static, with only permitted local checks. Do not edit, archive, or
claim independent verification that did not happen.
