## 1. Inspection resolution

- [x] 1.1 Add optional `inspectionResolvedAt`/`inspectionResolution` operation fields and journal-level preview/resolve methods with exact owned/shared-service checks and confirmation digest.
- [x] 1.2 Expose the authenticated `env_inspection_resolve` capability through the execution session and registry; keep history and grant no execution authority.
- [x] 1.3 Test preview/apply, stale confirmation, remaining owned/shared resources and idempotent resolution.

## 2. Shared-service restart recovery

- [x] 2.1 Add an exact-container `markSharedServiceReady` journal transition and reconcile `uncertain` services before lease acquisition.
- [x] 2.2 Test a restart where exact containers are running, a case where observation is not ready and the hold remains, and a cleanly released record staying released.

## 3. Scoped mutation gates

- [x] 3.1 Add repository/app filters to `ExecutionSession.isBusy` and route Git writes only through the affected repository runtime.
- [x] 3.2 Evaluate configuration write blockers only for affected apps; keep refresh blocked by in-flight admission, not by unrelated owned workloads.
- [x] 3.3 Test cross-repository Git independence and app-scoped configuration busy behavior.

## 4. Observation and cleanup

- [x] 4.1 Return an empty bounded workload observation for an unmanaged workspace.
- [x] 4.2 Update documentation, remove stale operator-surface references and the debug target log.

## 5. Verification

- [x] 5.1 Run `bun run lint`, `bun run type-check` and `bun run test` in `environment-mcp`.
- [x] 5.2 Review the final diff against this change and report any unexercised coverage.
