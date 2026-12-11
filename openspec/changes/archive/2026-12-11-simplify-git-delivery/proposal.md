## Why

The detailed delivery procedure made normal commits fail and duplicated review
and delivery policy across the skill, workflow, orchestrator and README. The
developer wants the agent to use judgment within a short review-and-Git-action
flow.

## What Changes

- Replace the guarded-commit and manual-receipt procedure with a short,
  judgment-based delivery skill.
- Offer review paths (PR/MR, developer review, or no review), then offer the
  applicable Git actions through the question tool.
- Keep review selection separate from commit, push and request creation; keep
  exact push disclosure and consent, no force or history rewrite, and fail-closed
  behavior on unsafe or ambiguous actions.
- Align the orchestrator, `openspec-workflow` and README with the simplified
  flow.
- Replace the obsolete guarded-finalization spec requirement with fail-closed
  Git actions and update the routing reference.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `opencode-git-delivery`: replace guarded finalization with fail-closed Git
  actions and state that review selection does not authorize delivery.
- `opencode-work-routing`: replace the guarded-finalization reference with
  fail-closed Git actions.

## Impact

OpenCode skill, workflow, orchestrator prompt, README and current specs. No
runtime API, provider tooling or Git engine changes.
