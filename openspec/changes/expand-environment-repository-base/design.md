## Context

The native v2 configuration reader canonicalizes allowlist and project paths. The writer validates the raw document independently; expanding only in the reader would break edits to documents containing tokenized projects.

## Goals / Non-Goals

**Goals:** Resolve both native JSON repository fields consistently while preserving authorization, literal behavior and the on-disk expression during unrelated edits.

**Non-Goals:** General substitution, changes to secret or runtime templating, CLI repository overrides, writer mutation inputs, cluster repository declarations, standalone manifests or metadata-only catalogs.

## Decisions

- Resolve the exact token once, only in the two declared native JSON fields. Lazily reuse the existing `.env` resolver (config `.env` first, process fallback); do not introduce `.env` reads on the literal-only config-reader path.
- Check a referenced base is nonempty, absolute and an existing directory. Require the expanded path to pass absolute and canonical repository checks and the project to match the canonical allowlist. Keep diagnostics for referenced paths field-specific and bounded, without the value or filesystem exception text.
- Apply the same repository identity rule during raw writer validation, without replacing repository strings in the document. Keep the startup authority and refresh constraints intact.

## Risks / Trade-offs

The metadata-only reader intentionally stays literal and does not read `.env`. Refresh and writer validation must not use expansion to widen the established repository authority. No live runtime validation is in scope.
