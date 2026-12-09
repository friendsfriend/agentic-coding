## Why

Environment errors persist but give little help deciding what to inspect next, and the sidebar does not open the receipt it identifies.

## What Changes

- Give retained errors concise, evidence-based guidance and a separate read-only details action.
- Give the existing agent completion message matching observational guidance without adding wakeups.
- Do not add remediation, monitoring, polling, acknowledgment side effects or receipt authority.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `environment-workspace-notifications`: Explain failures and open existing authorized operation details.

## Impact

Environment controller notification projection and OpenCode Environment adapter; no new capability or generic Events change.
