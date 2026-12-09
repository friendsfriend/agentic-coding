## Why

Native Environment MCP configuration currently hardcodes machine-specific repository locations. Operators need to share those configurations without sharing the local base path or changing repository authorization.

## What Changes

- Resolve `${ENVIRONMENT_MCP_BASE_DIR}` in the native repository allowlist and project repository fields using existing config-directory `.env` precedence.
- Preserve the expression when editing configuration while validating the resolved repository against the canonical allowlist.
- Keep all other consumers and configuration fields literal with respect to this feature.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-environment-controller`: Native repository path expansion and authoring compatibility.

## Impact

Standalone Environment MCP configuration loading, configuration writes, tests and operator documentation. No dependency or live configuration changes.
