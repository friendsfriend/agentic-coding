## Context

Existing consumers render native OpenTUI diffs and own their Git/review actions. The archived alignment change establishes the hosted versions; existing environment primitive consolidation remains separate.

## Goals / Non-Goals

Provide a composable private source entry point for future hosted consumers. Do not migrate any caller, bundle a renderer, add installation wiring or implement a workflow.

## Decisions

- Export Solid TSX and typed props; declare host-compatible peers and use matching versions for local validation. Consume host render context rather than bootstrapping another renderer. Accept theme values from callers rather than importing a feature theme.
- Panel composes caller-provided content, controlled tabs and an optional controlled filter. Direct comment input emits edits and submits the current draft; saving, clearing, and error handling stay with the caller.
- Render patch content through the native diff. Keep line comment selection opt-in, with a reliable way to select an eligible changed line and emit an old/new line anchor. Separate controls are acceptable if native diff rows cannot supply reliable anchors; do not infer a line from wrapped display coordinates.
- Derive the tree and rolled-up totals from supplied repository-relative file entries; allow expansion as presentation state. File markers are caller-provided. Do not invoke Git or interpret markers as actions.

## Risks / Trade-offs

Host integration is not demonstrated by local checks. Validate compilation against the pinned APIs and exercise representative presentation contracts without a live host. Document source consumption and the scope of validation.

## Migration Plan

None; no consumers are modified.
