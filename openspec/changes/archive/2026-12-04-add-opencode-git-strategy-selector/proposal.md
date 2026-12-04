## Why

OpenCode developers need a clear delivery choice after verification without confusing strategy selection with authorization to publish.

## What Changes

- Use the native single-select question for feature and direct-work delivery; retain a safe text fallback.
- Offer an explicit PR/MR strategy when the provider and destination are known, without authorizing a push or remote merge.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `opencode-git-delivery`: Native strategy selection and guarded remote review requests.

## Impact

Native OpenCode orchestrator and workflow guidance; no custom UI, tools, or permission changes.
