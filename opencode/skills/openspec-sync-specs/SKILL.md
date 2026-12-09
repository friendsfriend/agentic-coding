---
name: openspec-sync-specs
description: Apply an authorized OpenSpec change's spec deltas to the main specs without archiving.
---

Identify the target from the request and context; ask if materially ambiguous.
Read its delta specs and corresponding main specs before editing. If there are
no deltas, report that no sync is needed.

Apply additions, modifications, removals and renames by requirement. Preserve
unmentioned content, including scenarios in partial modifications. An existing
addition may be updated to match the delta; do not duplicate it. For a new
capability, create the main spec with Purpose and Requirements sections.
Stop on unresolved conflicts and make the sync idempotent. Report affected
capabilities and any blockers. Leave the change active.
