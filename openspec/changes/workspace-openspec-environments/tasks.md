## 1. Baseline and workspace context

- [x] 1.1 Inspect package/host contracts and record the complete unfiltered environment-mcp suite baseline, including failures and duration, without live infrastructure.
- [x] 1.2 Implement canonical workspace discovery/resolution and optional change association through registry-derived capabilities; include ordinary checkout and unregistered native worktrees while preserving runtime authorization.
- [x] 1.3 Add representative pure/functional context tests for linked app paths, cwd fallback and unauthorized execution refusal.

## 2. Instance-safe runtime lifecycle

- [x] 2.1 Carry explicit workspace/instance attribution through execution, receipts, owned resources and shared-service leases, preserving conservative legacy/journal compatibility.
- [x] 2.2 Scope status, history, stop, logs and telemetry to instances; preserve unambiguous old selectors and refuse ambiguous ones.
- [x] 2.3 Add one representative concurrent-worktree boundary scenario proving one stop cannot affect another instance and observations remain partitioned.

## 3. Artifact-bound launch

- [x] 3.1 Add validated optional configured launch relationships and named build-output-to-Compose-service bindings, with actionable unsupported-provider/isolation diagnostics.
- [x] 3.2 Record concrete build artifacts and generate private Compose overrides for bound services, prevent pull/rebuild substitution and verify actual container image identity; leave source and unrelated images unchanged.
- [x] 3.3 Implement tracked idempotent prepare/build/run launch, explicit replacement behavior, failure-safe partial cleanup and provenance/readiness receipts; expose via shared capability/UI API.
- [x] 3.4 Test fixed-image Compose launch from two worktrees, failed/mismatched build behavior and replay using minimal fake runtime boundaries; do not claim live provider compatibility.

## 4. Git and environment plugin integration

- [x] 4.1 Resolve live session directory through supported host facilities with reliable configured/process cwd fallback when no workspace/session location is supplied.
- [x] 4.2 Add Changes/Workspaces tabs inside the changed-files panel; list all discovered family workspaces and allow retargeting the full Git browser without moving sessions, with current/browsed badges.
- [x] 4.3 Connect selected authorized workspace to configured apps and launch/instance operations, receipts, logs, telemetry and endpoints; keep unconfigured Session Git fully usable.
- [x] 4.4 Add small observable UI/controller tests for cwd fallback, workspace selection, worktree-root/execution routing and Changes/Workspaces tab switching. Branch/log navigation and rendered layouts remain manually reviewed; they are not claimed as automated coverage.

## 5. Native workflow and retirement

- [x] 5.1 Update native OpenSpec agents/skills to associate/reuse workspaces, pass explicit context, handle partial setup retries and separate static checks from optional preview evidence.
- [x] 5.2 Implement generic retirement safety preflight and host handoff guidance/actions for exact instance cleanup, lease release and departure before native removal; refuse unsafe removal and keep branch deletion separate.
- [x] 5.3 Document final archive diff reconciliation and explicit commit/push/integration boundaries; do not automatically commit, merge or remove this implementation worktree.

## 6. Documentation and gates

- [x] 6.1 Document configuration examples, image binding, launch/instance selectors, Git fallback/workspace tabs, native workflow, migration and honest unsupported provider/isolation limits.
- [x] 6.2 Run environment-mcp lint, whole-package type-check, build and complete unfiltered tests; run plugin quality/build gates and relevant native configuration validation. Report baseline/after timings and all failures, profiling material regressions rather than hiding them.
- [x] 6.3 Validate the OpenSpec change and summarize changed files, behavior, exact checks and remaining evidence limits for independent verification.
