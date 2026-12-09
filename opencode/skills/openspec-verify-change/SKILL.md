---
name: openspec-verify-change
description: Check implementation against the artifacts of a selected OpenSpec change.
---

Identify the change and candidate from available context; ask only if ambiguous.
Check the finished work against the requirements, relevant design decisions and
task state. Report concrete discrepancies and evidence gaps, not keyword matches
or unchecked boxes alone. Keep adjacent improvements advisory.

When independent certification is required or requested, use `verify-workflow`
with the exact candidate and relevant artifacts. Report its verdict without
repeating its review. Return accepted findings to the implementer.

Review is static, with only permitted local checks. Do not edit, archive, or
claim independent verification that did not happen.
