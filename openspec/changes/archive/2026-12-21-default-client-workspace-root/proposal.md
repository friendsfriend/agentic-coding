## Why

Operators who want provider onboarding available to every authenticated client must repeat the same workspace configuration for every client. An explicit server default lets one setting cover current and future clients.

## What Changes

- Accept an optional top-level `workspaceRoot` in shared `clients.json`.
- Preserve existing per-client roots as overrides and fail closed when the effective root is unavailable.
- Keep checkout grants exclusive to the creating client.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `provider-app-onboarding`: Define server-wide provisioning policy and override precedence without changing checkout visibility.

## Impact

Shared-server configuration, operator documentation, and provider provisioning integration coverage.
