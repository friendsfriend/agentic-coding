## Why

Long paths can hide the filename, and the hunk landmark and editor placeholder can vanish while composing a review comment. Reviewers should keep their bearings without leaving the draft.

## What Changes

- Keep a width-aware filename and selected or editing target in the existing fixed diff header.
- Preserve the review workflow, shortcuts, focus handoff, and host theme semantics.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Persistent file and target context in the frozen diff dialog.

## Impact

Developer review plugin diff header and existing production renderer story. No protocol, dependency, or host configuration changes.
