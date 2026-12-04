## Why

The standalone terminal application and the five OpenCode plugins currently resolve three older OpenTUI versions. Upgrade the independent runtime to the approved stable release, and develop hosted plugins against the renderer and Solid versions actually shipped by the pinned host.

## What Changes

- Pin standalone OpenTUI Core to 0.9.13.
- Pin hosted Core and Solid adapter to 0.9.9 and Solid to 1.9.17, with synchronized lockfiles and compatibility fixes where needed.
- Preserve existing UI behavior and installation flows; do not upgrade OpenCode or add shared components.

## Capabilities

### New Capabilities

- `opentui-dependency-alignment`: Defines separate dependency targets for standalone and host-loaded terminal consumers.

### Modified Capabilities

None.

## Impact

Six package manifests and lockfiles, narrowly scoped compatibility changes as needed, and local quality checks. Environment files overlap the surfaces covered by `mcp-v1-environment-parity`; its artifacts and feature behavior are out of scope.
