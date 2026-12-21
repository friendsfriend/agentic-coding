# Provider app onboarding

## Purpose

Create an application or library from a configured repository provider through the shared UI and agent capabilities, with checkout provisioning limited to the authorized client.

## Requirements

### Requirement: Provider source and branch selection

The shared UI and agent capabilities SHALL use configured provider identities, accept provider remote URLs or namespaced repository names, and support provider-scoped name search including bare GitLab names. They SHALL require explicit repository selection for ambiguous discovery and offer the provider default branch plus selectable alternatives.

#### Scenario: Bare GitLab search matches multiple namespaces

- **WHEN** the same repository name occurs in multiple namespaces on the selected provider
- **THEN** the caller sees the distinct namespaced results and no result is automatically chosen

### Requirement: Confirmed client-scoped onboarding

The authenticated creating client SHALL require explicit operator provisioning policy. Confirmation SHALL authorize only the selected app or library, exact verified checkout and selected branch under the configured workspace root. The system SHALL durably publish the app, global allowlist entry and separate grant for that client atomically, and SHALL NOT broaden any other client binding.

#### Scenario: Successful onboarding

- **WHEN** an enabled client confirms a current preview for a verified provider checkout
- **THEN** the app and exact checkout are available to that client immediately and after restart, with no change to other client grants

#### Scenario: Preparation or verification fails

- **WHEN** the clone fails, the checkout differs from the confirmed source or branch, or publication cannot be completed
- **THEN** no app or new grant becomes visible, existing checkouts stay unchanged, and the error does not reveal credentials

#### Scenario: Existing local create

- **WHEN** a caller uses the existing local creation flow
- **THEN** its existing authorization and confirmation requirements still apply

### Requirement: Server-wide provider provisioning root

Shared mode SHALL accept an optional top-level `workspaceRoot` in version 1 `clients.json` as explicit provisioning policy for all current and future authenticated clients without a `provisioning.workspaceRoot` override. The effective root SHALL pass existing root verification before provisioning is enabled and at confirmation. Default eligibility SHALL NOT change configured provider restrictions, confirmation, or client-specific checkout grants and visibility.

#### Scenario: An authenticated client inherits the server default

- **WHEN** an authenticated client has no override and the operator configured a valid top-level root
- **THEN** the client can preview provisioning under that root, and a successful confirmation grants the exact checkout only to the creating client

#### Scenario: Per-client root takes precedence

- **WHEN** a client has a per-client root
- **THEN** that root is used in preference to the server default, and provisioning is unavailable if the override fails verification

#### Scenario: No valid effective root

- **WHEN** neither root is configured or the selected default fails verification
- **THEN** provisioning is unavailable to that client
