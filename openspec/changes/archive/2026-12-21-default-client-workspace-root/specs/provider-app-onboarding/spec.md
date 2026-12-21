## ADDED Requirements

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
