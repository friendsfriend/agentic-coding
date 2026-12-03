## Why

Agents need server-versioned guidance for onboarding applications without duplicating infrastructure. The official MCP Skills extension makes that guidance discoverable alongside Environment MCP's existing tools.

## What Changes

- Serve a bundled `environment-authoring` Agent Skill through `io.modelcontextprotocol/skills`, with skills list/get, resource reads and integrity manifests.
- Support direct stdio, authenticated HTTP and the existing stdio bridge without new authoring tool aliases.
- Teach reuse-first application setup, compatible dependency bindings, shared-service ownership, secrets and safe validation.

## Capabilities

### New Capabilities
- `environment-authoring-skills`: Protocol-native discovery and retrieval of standalone, reuse-first environment authoring guidance.

### Modified Capabilities
None.

## Impact

Environment MCP server registration, protocol extension integration, bridge forwarding, bundled skill assets, tests and documentation. No runtime execution authority or ownership behavior changes. SDK extension support must be checked against the published Skills specification.
