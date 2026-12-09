## Context

The v2 reader compares real paths against the allowlist; the write service checks ids and references but does not check Git family identity. Workspace discovery already reads Git family and checkout information separately from execution authority. The plugin also supports synthetic Git-only session apps.

## Goals / Non-Goals

**Goals:** One configuration record per repository family, consistent validation and bounded remediation guidance, worktree inheritance without a schema change.

**Non-Goals:** No layout redesign, runtime identity or execution algorithm changes, automatic migration, new authorization, or live deployment.

## Decisions

- Use local Git family metadata, not remote URL, branch, directory naming conventions or list order of configured records. Apply the same family rule across reading and write/preview validation; retain existing realpath/allowlist gates and compatibility for non-Git repositories. Deduplicate aliases by canonical identity; refuse linked inputs with the primary checkout in authorized diagnostics rather than silently rewriting.
- Invalid legacy records must not be candidates for execution or configuration preview. Report offending identifiers and canonical primary checkout where appropriate; preserve existing masking for unauthorized callers. Keep correction possible without adopting ambiguous records or mutating them automatically.
- Resolve configured app selection from the session's family, and use the existing execution workspace separately. Do not seed an editable repository field with a linked path or allow a synthetic Git-only session app to become persisted. Use established form/error patterns.
- Preserve explicit targets/profiles and current inferred or explicit engine workspace behavior, including repository-relative source rewrite, naming/isolation and artifact identity.

## Risks / Trade-offs

Git resolution must not introduce repeated per-target work or unbounded failures. Existing invalid data needs deliberate operator reconciliation: back up the actual Environment MCP configuration, name the primary checkout in the retained record, explicitly move any desired distinct settings into its targets/profiles, update references and remove the rejected records. Rollback is reverting the software and restoring a verified operator backup if the operator made edits; no automatic data changes occur. The named historical `~/.config/agentic-coding-v2` rollback directory is reported absent and is not a backup to rely on or recreate. Do not touch live configuration in this change.

## Known accepted limitation

- **SAC-03a (P2), navigation only — repaired and independently verified:** The outer workspace selection now uses the same session generation as the Git lookup before updating the workspace index, Git tab, or “Browsing …” message. Leaving or opening a newer session invalidates the old continuation. This does not change execution authority.
- **Unresolved suite-budget miss:** The exact base ran in 20.93 s and the independently reviewed candidate in 26.35 s, both excluding build. `configuration-write.test.ts` grew from about 50 ms to 819 ms; its two added cases took 534 ms and 149 ms in the candidate (the latter took about 120 ms in the preceding run). The base already exceeded the repository's 12–15 s working target. Separate runs under varying host load do not establish a material whole-suite regression attributable to the feature, but the budget miss remains unresolved.
- **Decision (2026-12-09):** The developer previously accepted delivery with the navigation limitation and unresolved budget miss. Independent re-review returned CLEAN for fingerprint `37d4f529c94e7a334acfcf396078c351949402573f6f59efecd468393cd3a77a`, superseding the previous BLOCKED verdict. The suite-budget miss remains unresolved.
