---
name: openspec-archive-change
description: Archive a completed OpenSpec change when archive is requested or assigned.
---

Identify the target from the request and context; ask if materially ambiguous.
Confirm schema artifact and task completion and any required review. If there
are delta specs, assess and summarize the planned sync before mutation. Sync
only with caller authorization, using `openspec-sync-specs`; missing authority
or a failed sync blocks archive.

Move the whole change, including its metadata, to
`openspec/changes/archive/YYYY-MM-DD-<name>/`. Stop on a destination collision.
Report the destination and sync outcome. Before claiming integration readiness,
reconcile the final diff against the verified owned inventory and report drift.
Archiving does not authorize commit, push, merge or worktree removal.
