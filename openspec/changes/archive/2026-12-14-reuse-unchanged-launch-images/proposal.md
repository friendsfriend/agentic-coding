## Why

Repeated launches currently rerun preparation and Docker builds even when their effective inputs are unchanged. Operators with deterministic build inputs should be able to skip that work while retaining exact image binding and normal launch ownership.

## What Changes

- Add operator opt-in through `launch.reuse.program`, a trusted equivalence-key producer, and a per-request `rebuild` bypass.
- Verify cached immutable image IDs against the configured Docker runtime before using them. Eligible Compose launches explicitly bind every tracked build output; unbound services retain ordinary startup behavior. Eligible container launches bind the explicit container image. Misses and unverifiable evidence use the existing preparation and build path.
- Report reuse in the launch receipt without changing replay behavior.

## Capabilities

### New Capabilities

- `launch-image-reuse`: Deterministic opt-in reuse of locally verified launch images.

### Modified Capabilities

None.

## Impact

Changes the environment-mcp launch configuration, intent and receipt. No live configuration, dependency, service management, or scheduling changes are required.
