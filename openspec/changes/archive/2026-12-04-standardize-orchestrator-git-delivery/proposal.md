## Why

OpenCode orchestration currently pushes feature branches by default and uses merge commits for local integration. Developers need explicit, separate decisions about retaining, integrating and publishing verified work.

## What Changes

- Keep archived OpenSpec feature commits local by default.
- Offer optional verified local squash integration into the branch checked out at launch, without a PR/MR.
- Offer explicit direct-work delivery choices and disclose the complete outgoing commit range before publication.

## Capabilities

### New Capabilities

- `opencode-git-delivery`: Git handoff and publication policy for native OpenCode agents.

### Modified Capabilities

None.

## Impact

OpenCode agent instructions, workflow skill and developer documentation. No dashboard delivery engine, API or configuration changes.
