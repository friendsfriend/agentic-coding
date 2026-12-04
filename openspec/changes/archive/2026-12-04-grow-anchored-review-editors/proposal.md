## Why

The fixed single content row hides too much of a draft, and the detached inline composer separates feedback from the code it addresses.

## What Changes

- Grow and shrink both composers from one to three visible content rows, independent of decorative padding.
- Place the inline composer at its frozen note anchor in the diff scroll flow.
- Use distinct semantic accents for drafts, developer notes and agent notes without relying on color alone.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: Composer sizing, inline placement and feedback chrome.

## Impact

Developer-review TUI and local component tests; no review protocol or configuration change.
