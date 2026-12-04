## Context

The opt-in plugin already captures patches and frozen line coordinates and has a confirmation/RPC lifecycle. Shared presentation runs as source in the pinned host.

## Goals / Non-Goals

Keep one review surface, exact frozen targeting and draft-safe completion. Do not edit `/git`, upgrade host dependencies, or change server trust or snapshot capture.

## Decisions

- Use same-checkout shared source imports to avoid a second runtime and preserve the absolute-path opt-in install. Keep review state and RPC in the plugin.
- Use an opt-in focused keyboard GitTree, with visible selection and safe primary-click handling. Coordinate tree, diff targeting, input and Finish focus at the dialog; do not bind review actions over text editing.
- Use public native `DiffRenderable` APIs for unified-only hunk cues; verify the cue lands on its own hunk after layout, wrapping, resizing and file changes. Preserve existing uncued split behavior. Keep full native rendering; do not inject fake patch rows or rely on renderer internals. Stop and escalate if exact native placement cannot be demonstrated locally. Keep annotation text associated with the frozen hunk, distinct from developer feedback.
- Use supported keyboard selection over frozen anchors, including context. Do not restore coordinate-based diff mouse gestures.
- Finish routes through existing confirmation. Ensure the exact current general draft is included (or block completion on save failure); guard edits/in-flight state so the confirmed payload cannot silently diverge. Leave cancellation and stale review protections intact.

## Risks / Trade-offs

- Focus or resize can disrupt navigation → use explicit ownership and native local renderer checks, not assumptions about a live host.
- Draft loss can accept a review → exercise draft-only Finish and failure behavior independently.
