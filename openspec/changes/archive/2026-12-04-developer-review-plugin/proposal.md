## Why

Agents need an explicit developer review gate before treating code changes as accepted. The developer should be able to inspect changes and provide actionable feedback without leaving the OpenCode TUI.

## What Changes

- Add an agent-invoked review tool and a compact pending review above the prompt, with a change summary, file list, and overall feedback.
- Open a full file diff dialog by keyboard or mouse; support inline comments and hunk-only priority cues.
- Freeze the review against an exact feature branch-off commit or the current HEAD for direct checkout work. Label scope without implying authorship.
- Return acceptance only after explicit finish without developer feedback; otherwise return actionable findings for the agent to address.

## Capabilities

### New Capabilities

- `developer-review`: OpenCode V2 TUI developer review and agent feedback gate.

### Modified Capabilities

None.

## Impact

An opt-in server and TUI plugin under `opencode/plugin/`, plus local tests and setup instructions. No OpenCode upstream changes or default configuration changes.
