## ADDED Requirements

### Requirement: Native repository base references

Native Environment MCP SHALL resolve `${ENVIRONMENT_MCP_BASE_DIR}` only in `config.json` `repositories` entries and `environments.json` `projects[].repository` before absolute path, canonical identity and authorization checks. The configuration directory `.env` SHALL take precedence over process fallback. Resolution MUST NOT recurse or apply to other fields or inputs, and literal paths SHALL retain their existing behavior.

#### Scenario: Native startup with portable repository paths
- **WHEN** the allowlist and a project reference a valid absolute base directory and their paths identify the same authorized repository
- **THEN** the native controller uses that canonical repository identity

#### Scenario: Invalid or unauthorized reference
- **WHEN** a repository field references a missing, empty or invalid base or its expanded repository fails validation or authorization
- **THEN** validation refuses the configuration with a clear diagnostic that does not expose private values

#### Scenario: Edit a document containing a project repository reference
- **WHEN** a native configuration edit retains a stored project repository reference
- **THEN** the writer validates the resolved canonical identity against the authorized repositories and preserves the reference in saved JSON
