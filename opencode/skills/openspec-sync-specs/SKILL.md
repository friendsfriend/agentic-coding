---
name: openspec-sync-specs
description: Apply an authorized OpenSpec change's spec deltas to the main specs without archiving.
---

Apply delta specs from a selected OpenSpec change to the main specs using
agent-driven intelligent merging, while leaving the change active.

## Steps

1. **Identify the target change** from the request and context. If materially
   ambiguous, run `openspec list --json` and ask rather than guessing.
2. **Locate delta specs** under `openspec/changes/<name>/specs/<capability>/spec.md`.
   If no delta specs exist, report that no sync is needed and stop.
3. **Read both the delta spec and the corresponding main spec** at
   `openspec/specs/<capability>/spec.md` (if it exists) before editing.
4. **Merge by requirement**:
   - `## ADDED Requirements`: add if missing; if already present, update to
     match the delta without duplicating it.
   - `## MODIFIED Requirements`: apply partial or full updates (such as adding
     or updating scenarios or requirement text) while preserving unmentioned
     content and scenarios.
   - `## REMOVED Requirements`: remove the matching requirement block.
   - `## RENAMED Requirements`: rename `FROM` to `TO`.
   - **New capability**: create `openspec/specs/<capability>/spec.md` with
     `Purpose` and `Requirements` sections.

## Guardrails

- Stop on unresolved conflicts or material ambiguity.
- Keep the sync idempotent (re-running produces the same result).
- Report affected capabilities, applied changes, and any blockers concisely.
- Leave the change active; do not archive it here.
