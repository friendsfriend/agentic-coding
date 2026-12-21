## Why

Creating an environment application currently requires a separately prepared and authorized local checkout. Operators need a controlled onboarding path from their configured repository providers.

## What Changes

- Share provider repository discovery, branch selection and confirmed app or library creation between UI and agent callers.
- Permit provisioning only for explicitly enabled clients, within an operator-selected workspace root.
- Publish the app, exact checkout allowlist entry and creating client's durable grant together; preserve local creation.

## Capabilities

### New Capabilities

- `provider-app-onboarding`: Discover and provision an exact provider checkout under a client-scoped policy.

### Modified Capabilities

None.

## Impact

Provider adapters, shared environment configuration and authenticated client scopes, capability registry, and shared terminal UI.
