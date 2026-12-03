# environment-authoring-skills Specification

## Purpose

Provide server-versioned, reuse-first guidance for onboarding applications through the official MCP Skills extension, discoverable and retrievable alongside Environment MCP's existing tools without granting new execution authority or altering ownership semantics.

## Requirements

### Requirement: Protocol-native skill discovery

The server SHALL implement the official `io.modelcontextprotocol/skills` extension using resources and server/discover capability declaration, skills/list and skills/get. It SHALL return complete entries, unchanged frontmatter, complete file manifests, and required result/cache metadata. It SHALL NOT substitute custom skill tools or advertise unsupported optional directory reading.

#### Scenario: Discovery and direct lookup
- **WHEN** an extension-aware client discovers and lists skills or directly gets the authoring skill URI
- **THEN** it receives the `environment-authoring` entry with matching metadata and complete resource manifest without needing an earlier list call

### Requirement: Integrity-bound standalone resources

The server SHALL serve valid Agent Skill Markdown and every supporting file through resources/read from bundled content. Manifest sizes and SHA-256 digests SHALL match exact served bytes. Unknown skill and file URIs SHALL fail with JSON-RPC -32602 without arbitrary filesystem access.

#### Scenario: Read a copied build
- **WHEN** a client loads the skill and referenced files from a built artifact outside the source checkout
- **THEN** all bytes match the listed sizes/digests and frontmatter, and an unknown URI is refused

### Requirement: Transport parity and authorization

Direct stdio, authenticated HTTP and the existing stdio bridge SHALL support skill discovery and reads. HTTP authorization and bridge credential privacy SHALL remain intact. Skill retrieval SHALL NOT create runtime state, launch resources or grant execution authority.

#### Scenario: Authorized bridge retrieval
- **WHEN** an authorized client discovers and reads the skill through the bridge
- **THEN** it receives the same skill and resource content as direct transport without exposing credentials

#### Scenario: Unauthorized HTTP request
- **WHEN** an unauthenticated caller requests skill metadata or resources over HTTP
- **THEN** the existing authentication boundary refuses the request

### Requirement: Reuse-first application authoring guidance

The skill SHALL instruct agents to inspect authorized existing application and infrastructure inventories before creating setup, assess compatibility and prefer supported shared dependencies over duplication. It SHALL explain supported binding/network/lease mechanisms, secrets, preview/revision/confirmation authoring, validation, readiness evidence and limitations using actual server contracts. Creating new infrastructure SHALL require an explained incompatibility or unmet need. It SHALL forbid stopping, reconfiguring or deleting shared/external services merely for application setup, and SHALL distinguish controller-owned shared lifecycle from borrowed services. Cross-server reuse SHALL require explicitly available authorized connections without implying automatic federation.

#### Scenario: Onboard an application using an existing database
- **WHEN** an agent loads authoring guidance for an application needing a database
- **THEN** instructions prioritize inventory and compatibility checks, reference existing infrastructure with supported mechanisms, preserve ownership and cleanup boundaries, and require authorized validation with honest readiness reporting
