## 1. Grouping and workload boundary

- [x] 1.1 Restore shared v2 Compose project naming across primary and linked worktrees while preserving worktree source/image binding and unrelated manifest behavior.
- [x] 1.2 Implement a trustworthy workload service boundary for Docker and Podman observations and startup, covering supported implicit dependencies or refusing unsupported selection before dispatch.
- [x] 1.3 Implement Docker pre-dispatch compatible network checks and non-reconciling reuse; fail closed on unsupported network/provider semantics and populated-project Podman startup.

## 2. Lifecycle safety

- [x] 2.1 Update preflight, success and failed-start discovery to accept unrelated project siblings without adopting them; preserve unknown-identity refusal and project transition fencing.
- [x] 2.2 Verify replacement, stop, logs, readiness and image verification remain exact-instance scoped and correct any affected lifecycle assumptions.

## 3. Focused regression tests and documentation

- [x] 3.1 Extend minimal functional scenarios for disjoint shared-project launches, overlapping service refusal, partial-failure attribution and sibling-safe stop/replacement; preserve the representative concurrency fence test.
- [x] 3.2 Add lightweight adapter/rule coverage for provider service attribution and dependency selection, and adjust worktree/configuration tests for intentional shared grouping. Avoid exhaustive integration fixtures or live runtimes.
- [x] 3.3 Update documentation for grouping, loss of project-level worktree isolation, migration/volume identities and evidence limits. Keep existing journal-capacity fix intact.
- [x] 3.4 Run package lint, whole-project type-check and complete unfiltered tests; record runtime/failures and baseline comparison without relaxing suite settings. Mark tasks only when supported by evidence. Independent final verification: lint (184 files), whole-project type-check and CLI/UI builds passed; full unfiltered suite 194 passed, 0 failed across 75 files in 49.49s (49.558s wall). Previous same-count run passed in 35.92s; earlier 188-test baseline was 36.15s. Timing analysis: wall time increased 13.57s, CPU time increased 1.18s (24.44s to 25.62s), utilization fell from 67% to 51%, and CLI/UI build time fell from 39ms to 31ms. This is consistent with increased waiting or reduced CPU availability, but the cause is unproven: saved outputs contain no per-file/per-case timings and no host-load measurements. Do not claim a profiled or resolved performance regression. No suite settings were relaxed. Independent verdict CLEAN; C01 is the user's explicitly accepted external-caller race, C02–C10 resolved. The user deferred further runtime verification; the controlled relaunch was only partially performed and is not evidence that all three apps are ready.
