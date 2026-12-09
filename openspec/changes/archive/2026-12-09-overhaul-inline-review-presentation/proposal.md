## Why

Long or nested filenames can crowd out review feedback counts before line totals, making changed files harder to triage in a narrow terminal. The overview also uses a warning role for ordinary focus.

Review availability and in-flight actions are not consistently visible, and rejecting a submitted comment after its diff closes leaves no recovery path.

## What Changes

- Prioritize file identity, selection, Git status and distinct review counts over line totals in review tree rows.
- Clarify overview and action hierarchy using supported host roles without changing layout behavior, shortcuts, focus transfer or submission.
- Surface initial read failure and retry, stale data, busy actions and failed saves; distinguish an empty checkout from no pending review.
- Retain rejected submitted line and range feedback for the same active review after dismissal, with explicit recovery rather than automatic retry.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: adaptive review tree metadata and semantic overview focus.

## Impact

Inline developer-review presentation and review-scoped recovery, diff messaging/recovery integration, opt-in shared GitTree presentation, and production renderer story. No pinned diff location, navigation, protocol, prompt, or non-opted-in tree behavior changes.
