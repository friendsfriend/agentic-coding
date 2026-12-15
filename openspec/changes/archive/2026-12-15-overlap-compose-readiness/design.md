## Context

Compose launch and direct execution already serialize startup through a controller-wide provider/socket/project queue. Replacement enters that queue before stopping the old workload. The independent instance transition outlives startup and protects the whole receipt and cleanup lifecycle.

## Goals / Non-Goals

- Keep fresh admission, Compose mutation, exact identity claims, pinned image verification and network attachment serialized.
- Allow disjoint startup during container and endpoint readiness. Preserve existing direct-execution failure reporting and exact stop authority.
- External Compose callers and changes to runtime health semantics are out of scope.

## Decisions

- Release the startup reservation at the common Compose dispatch boundary. Launch passes its release callback so a reservation inherited from replacement follows the same lifetime. The instance transition stays held through settlement.
- Reenter the project queue for shared-service registration and do the binding inspection there. A controller-wide pending marker prevents dependents from borrowing the starting service without its lease, including dependents in another project. Keep the marker through failure cleanup.
- Reenter the queue for launch rollback after early release, using an independent bounded cleanup signal. Only the failing issuance's recorded handles are eligible for cleanup; inability to reacquire or confirm cleanup retains inspection state. Pre-release failure retains its original reservation through cleanup.
- Existing individually authorized stops and shared-service last-release cleanup continue to use exact IDs and their existing authority boundaries. They do not dispatch Compose reconciliation.

## Risks / Trade-offs

- Reentry can wait behind another startup. This preserves fresh startup observations without making ordinary readiness hold the queue.
- A dependency evaluated before its shared service has registered may need to wait for that service's launch to settle before retrying. A readiness probe is not a shared lease.
