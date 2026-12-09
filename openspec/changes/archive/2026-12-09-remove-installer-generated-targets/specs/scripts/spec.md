## ADDED Requirements

### Requirement: Explicit application targets only
The installer SHALL NOT infer application targets or action defaults from package scripts or other repository metadata. Targets for new configurations SHALL only be added through explicit configuration.

#### Scenario: Fresh install registers the checkout without targets
- **WHEN** no Environment MCP `environments.json` exists, even if the package defines build, test, lint, and type-check scripts
- **THEN** the installer SHALL create `environments.json` with one application for the checkout repository, `targets: []`, and `defaults: {}`

#### Scenario: Existing environments file is preserved
- **WHEN** an Environment MCP `environments.json` already exists
- **THEN** the installer SHALL preserve its bytes unchanged, including any previously generated targets and defaults

## REMOVED Requirements

### Requirement: Generated application targets
**Reason**: Inferred generic actions are not explicitly configured and confuse agents.
**Migration**: No migration; existing configurations remain unchanged. Configure desired targets explicitly for new installations.
