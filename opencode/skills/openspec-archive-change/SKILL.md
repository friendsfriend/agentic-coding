---
name: openspec-archive-change
description: Archive a completed OpenSpec change when archive is requested or assigned.
---

Archive a completed OpenSpec change when archive is explicitly requested or
assigned.

## Steps

1. **Identify the target change** from the request and context. If materially
   ambiguous, run `openspec list --json` and ask rather than guessing.
2. **Confirm completion and review**:
   - Check artifact status with `openspec status --change "<name>" --json`.
   - Check task completion (`- [ ]` vs `- [x]`) in the tasks file when present.
   - Confirm any required review gate has passed.
3. **Assess and optionally sync delta specs**:
   - Check `openspec/changes/<name>/specs/` against
     `openspec/specs/<capability>/spec.md`.
   - If delta specs exist, summarize the planned additions, modifications,
     removals, and renames before any mutation.
   - Sync only with caller authorization, using `openspec-sync-specs`. Missing
     authority or a failed sync blocks archive.
4. **Move the change to archive**:
   - Ensure `openspec/changes/archive` exists (`mkdir -p openspec/changes/archive`).
   - Target `openspec/changes/archive/YYYY-MM-DD-<name>/`. Stop on a destination
     collision rather than overwriting.
   - Move the whole change directory (`mv openspec/changes/<name> openspec/changes/archive/YYYY-MM-DD-<name>`),
     preserving `.openspec.yaml` and all metadata.
5. **Reconcile and report**:
   - Before claiming integration readiness, reconcile the final diff against the
     verified owned inventory and report any drift.
   - Report the archive destination, schema, sync outcome, and any warnings or
     blockers concisely.

Archiving does not authorize commit, push, merge, or worktree removal.
