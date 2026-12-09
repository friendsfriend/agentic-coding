## Why

Generic targets inferred from package scripts confuse agents by presenting commands that were never explicitly configured for the checkout.

## What Changes

- Keep registering the checkout app on fresh install, but omit all inferred targets and action defaults.
- Leave existing environment configuration files unchanged, including previously generated targets.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `scripts`: Replace generated installer targets with explicit target configuration only.

## Impact

Environment MCP installer, installer tests and installation documentation. No schema, execution or migration changes.
