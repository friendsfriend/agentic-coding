## Context

The controller already records exact operation, owned-resource and shared-service identities. The missing property is a bounded transition out of a safety hold after a restart or unrelated activity, without restoring execution authority or silently deleting evidence.

Local-only use does not remove agent mistakes, concurrent sessions or crash/restart ambiguity. The design therefore keeps the exact-identity ledger, startup interruption sweep, leases and digest fencing, and changes only the refusal scope and the recovery surface.

## Goals / Non-Goals

**Goals**

- Make `inspectionRequired` resolvable after exact proof that no owned resource and no unreleased shared service remains.
- Re-establish a shared service after restart only from its exact recorded container identities.
- Stop unrelated repositories from blocking Git mutations.
- Stop unrelated owned workloads from blocking configuration writes and refresh.
- Treat an unmanaged workspace observation as empty, not as an authorization error.

**Non-Goals**

- No automatic adoption of saved process handles, operation authority or cleanup authority.
- No weakening of exact-ID cleanup, leases, startup interruption, or repository authorization.
- No change to provider-write idempotency or human approval of exact execution plans.

## Decisions

### Inspection resolution is explicit and resource-proven

The preview returns a SHA-256 confirmation digest bound to the operation id, scope, state, revision and `inspectionRequired`. Apply re-reads the journal in one transaction and refuses on a stale digest, a remaining owned resource, an unreleased shared service owned by or leased to the operation, or an operation outside the authenticated principal. Success sets `inspectionRequired=false`, records `inspectionResolvedAt` and `inspectionResolution="explicit"`, increments the revision and keeps the interrupted state, receipt and terminal event.

This is model-callable only through the authenticated capability registry, but it cannot clear a live resource. It grants no execution authority and is idempotent. The alternative (automatic clearing when the owned list is empty) was rejected because an operation can have external effects that are not in the owned ledger.

### Shared-service restart reconciliation is exact-ready only

Startup keeps the existing `uncertain` quarantine. Before acquiring a lease, the execution service observes each recorded container ID with the runtime's exact inspection path. All identities running and no lease means the record returns to `ready`; anything else stays `uncertain`. A record already marked `released` has no container identity left to observe and stays released across restart. Reconciliation never adopts by name and never restores operation or cleanup authority. A missing-container release path is not automatic; it remains an explicit repair/future change so an engine observation failure cannot be mistaken for absence.

### Git mutations are repository-scoped

`ExecutionSession.isBusy` accepts an optional repository and app filter. The multi-repository session selects the runtime for the requested repository (including linked worktrees sharing the configured common directory) and evaluates only that runtime. If the repository cannot be resolved, it falls back to the aggregate check. Git fetch remains exempt.

### Configuration writes are app-scoped; refresh is admission-scoped

`configurationMutationApps` maps a mutation to the definitions it changes or deletes. App/target creation has no affected owned workload. Update/delete checks owned workloads and in-flight work only for that app. Shared refresh keeps the in-flight admission check because an admission may read the manifest, but no longer blocks merely because an unrelated app owns a running workload. Repository authorization remains immutable for the server lifetime.

### Unmanaged workspace observation is empty

`env_status` with a workspace that is not an authorized repository or linked worktree returns `{ workloads: [], truncated: false, note: "workspace-not-managed" }`. Explicit repository selection remains authorization-checked. The observer never grants authority.

## Risks / Trade-offs

- A model-callable inspection acknowledgement reduces the human-only quarantine property. It is constrained to exact ownership proof and restores no authority; the receipt retains the interruption and resolution record.
- Exact-ready reconciliation could keep a genuinely removed service `uncertain`. That is safer than deleting the record on an unobservable engine failure.
- Dropping the global owned-workload check from refresh means a refresh can publish while apps run. Running plans are frozen and their receipts are authoritative, so the manifest swap cannot mutate them.
- Repository-scoped Git gating could miss a shared build input outside the selected repository. The fallback aggregate check and the existing per-repository pending lock remain.
