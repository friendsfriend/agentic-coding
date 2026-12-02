## Context

Native OpenSpec creates one native worktree before authoring artifacts and reuses it for apply, independent static verification, repairs and archive. Environment execution validates linked-worktree Git identity and rewrites some runtime names, but Compose service image references remain fixed. Repository/app-oriented ownership and app-keyed telemetry do not provide an end-to-end instance contract. Plugin Session Git uses options/process cwd and cannot run configured targets.

## Goals / Non-Goals

**Goals:** Connect workspace identity, artifact provenance, instance controls and Git browsing; make configured build-and-start straightforward; preserve standalone portability, registry parity and owned-only cleanup; preserve cwd Git without requiring workspace metadata.

**Non-Goals:** A second workflow engine, sibling application imports, automatic commits/push/merge, arbitrary runtime commands, automatic dependency installation, universal Compose isolation, live verification by independent reviewers or adoption of saved resource handles.

## Decisions

### Context is explicit and local to the caller

Resolve repository families through canonical Git common-directory and worktree identity, app paths through repository-relative paths. Expose bounded workspace discovery/resolution through the existing capability registry. Associate optional change/session metadata without treating it as execution authority or a duplicate task database. No controller-global active workspace. A Git request with no explicit workspace resolves the current session directory when available, otherwise configured cwd/process cwd. It works for ordinary checkouts and unregistered repositories without creating workspace records. Execution additionally requires configured repository authorization.

### Workspaces is a Changes-panel tab

Add Changes and Workspaces tabs within the existing changed-files panel, preserving the branches and log panels. Workspaces lists discoverable linked worktrees for the current repository family, including the primary checkout and unregistered native worktrees; include available associated metadata and explicit selected/current badges. Selecting a workspace retargets Git browsing and authorized app context, not the agent session. Display mismatches. Resolve the host session location using supported host API where available; do not assume process cwd follows session moves. Keep an honest fallback for unavailable host functionality.

### Runtime instances, not app-global controls

Each runtime instance is identified within workspace/app/run-target context; retain immutable operation linkage and exact live ownership. Carry instance/workspace identity through status/history, logs, telemetry, stop, leases and UI projections. Old calls remain valid when unambiguous; ambiguous controls refuse instead of stopping multiple workspaces. In-flight operations never retarget after session/UI changes. Persisted metadata never restores live cleanup authority.

### Bind build outputs explicitly

Add optional configured named build outputs and Compose service image bindings, plus a configured launch relationship over existing prepare/build/run targets. Do not blanket-replace image strings. Build receipt records concrete image identity; launch freezes the selected build output and generates a private Compose override mapping only declared consuming services to operation/workspace-specific image references. Disable pull/rebuild substitution for bound services and verify actual created container image identity. A mismatch or unavailable artifact fails without falling back to the original image. External/third-party images are untouched; original Compose files are unchanged. Existing container-run binding follows the same provenance principle.

Support separate Docker build-to-Compose launch first-class and Compose-native build where an explicit configured binding can be honored by the provider. Unsupported provider/build combinations refuse before dispatch and are documented, not advertised as working. Never infer unsafe equivalent support from command syntax alone.

### Launch is a tracked environment operation

Optional configured preparation, build and run steps share a launch receipt. Build failure prevents run; only recorded outputs feed the run. Replayed request IDs are content-bound/idempotent. Running instances require an explicit replace/restart intent. Readiness reports its source and actual endpoint. Show artifact/source provenance without claiming HEAD captures dirty source; track source changes conservatively or report provenance unknown. Assess fixed ports, explicit container/volume names, external resources and paths; refuse conflicts rather than imply namespacing solves isolation. Port allocation is opt-in and supported only for declared runtime endpoint/publication forms; no arbitrary Compose string rewriting. Partial cleanup uses only launch-owned handles and retains uncertainty.

### Native workflow remains the orchestrator

Update native skills/agents to resolve/associate the once-created worktree, pass explicit workspace and directory to children and runtime calls, resume existing associations, and report static checks separately from optional authorized preview evidence. Archive/sync remains in the feature worktree, followed by final diff reconciliation. Keep commits/push/integration explicit. Retirement preflight checks dirty files, active execution/resources and retention/integration uncertainty; stop instance-owned resources, release leases and leave the worktree before native removal. No force removal or implicit branch deletion. Controller reports generic safety facts; host adapter owns session navigation/native removal.

## Risks / Trade-offs

- Provider Compose differences → capability checks, conservative refusal and explicit fake-backed/live evidence limits.
- Legacy calls with concurrent instances → preserve unambiguous behavior, refuse ambiguity; never silently broaden cleanup.
- Structural plugin host contract → inspect supported installed/public API before adding calls; fallback cwd browsing must always work.
- Large cross-layer surface → implement coherent tasks with pure decision tests and a few representative boundary scenarios; full unfiltered suite baseline and after-run required.
- Existing unarchived controller delta → do not alter its artifacts; this additive spec and implementation preserve its current behavior.

## Migration Plan

Configuration fields and capability selectors are additive. Existing direct target execution remains available. New launch bindings are opt-in; do not infer them silently. Validate/read old journal data conservatively with absent workspace/artifact fields treated as legacy unknown, never ownership. Document configuration examples and unsupported isolation forms. Rollback uses previous config/code only after owned previews are stopped; do not downgrade incompatible private state silently.

## Open Questions

No product decision blocks implementation. Exact names of additive fields and capability methods should follow discovered local patterns. Host/provider features unavailable in the checked contract must be reported as limitations, not invented or hidden behind success.
