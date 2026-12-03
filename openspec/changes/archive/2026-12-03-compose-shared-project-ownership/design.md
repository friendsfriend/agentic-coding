## Context

v2 normalization currently assigns per-target projects and worktree rewriting adds another suffix. Previously the common project failed because `dispatchFrozen` rejected any project container. All three discovery paths (preflight, success, failure) currently use project-wide IDs. Podman observation also ignores selected services. The controller already arbitrates project mutations and stops/logs/readies exact owned IDs.

The user explicitly chose one Docker group across primary checkouts and linked worktrees, accepting refusal of overlapping instances instead of project-level worktree isolation.

## Goals / Non-Goals

**Goals:** restore grouping while preserving exact live ownership and conservative conflict checks; independent Docker workloads start sequentially in a populated shared project when network reuse is proven non-mutating; errors cannot claim another workload.

**Non-Goals:** concurrent Compose mutations within one project, automatic data migration, adopting existing containers, changing explicit names/ports, live deployment by implementation/review children, new tools, commits or pushes.

**Accepted local-use boundary:** The user explicitly accepted the residual Docker Compose check/start race after C01 was explained, rather than authorizing a new non-reconciling container runtime. The controller serializes its own project mutations, but callers must not run independent Docker/Compose mutations against the same project during MCP launch. Remote reachability does not eliminate this local race. `compose up` is allowed under this operational assumption; the implementation MUST NOT claim protection from concurrent external mutation. Existing preflight, network compatibility, per-invocation tagging, exact cleanup and cancellation safeguards remain required. This is a scoped acceptance of C01's external-caller race, not permission to adopt unrelated containers, skip compatibility checks, tear down a project or weaken MCP-to-MCP arbitration.

## Decisions

1. Restore v2 `environment-mcp` grouping and do not add a worktree suffix to that shared Compose project. Retain worktree source mapping and immutable image handoff. Custom strict-manifest project names should retain existing behavior unless a change is required for safety. Do not equate shared grouping with isolation.
2. Keep provider/socket/project-level mutation arbitration. Returning a transient busy refusal while another mutation holds that namespace is acceptable; once settled, an unrelated service must not prevent launch. This avoids concurrent delta attribution races without adding queues.
3. Use a trustworthy workload service boundary for all pre/post observations. Include dependencies that Compose can implicitly start, or refuse unsupported dependency selection before dispatch. Never simply drop dependencies from ownership discovery while continuing to let Compose create them. Existing v2 normalization includes all services in its captured source. Prefer reusing this boundary and narrow provider observations consistently. If enforcing an explicit service set via `--no-deps`, preserve supported dependency behavior by including its closure or fail safely rather than silently omitting dependencies. Do not invoke project-wide remove-orphans/down for per-app control.
4. An existing workload container, running or stopped, refuses before startup. Unrelated project containers do not. Unknown/malformed observation remains a refusal. Success and nonzero-start receipts, image verification, readiness, telemetry, network attachment and cleanup operate only on attributable workload IDs; project-wide before/after differences alone are insufficient evidence of ownership.
5. Docker and Podman must both enforce service membership. If a provider's Compose `ps` ignores service selection, filter/inspect labels through the runtime adapter and fail closed on ambiguous identities rather than trusting ignored arguments. Do not silently drop unclassifiable candidates.
6. Preserve current per-app/per-workspace live resource authority. A different scope/worktree cannot replace, adopt or stop another instance merely because project grouping is shared. Existing transition fences and exact-ID cleanup remain in force.
7. Docker-first safety policy, explicitly accepted by the user after initial implementation exploration: container filtering alone does not fence shared resource mutation. Before Docker Compose startup, verify that required existing networks match the requested configuration and can be reused without reconciliation. Prefer a private override declaring verified existing networks external by exact name/identity, so Compose cannot replace them; refuse ambiguous/unsupported network options and provider versions whose required semantics cannot be established. Do not rely solely on `--no-recreate`. New networks must not collide with existing identities. Refuse startup into populated shared projects for Podman because supported podman-compose can invoke project-wide down on configuration-hash mismatch. This is an intentional compatibility restriction, not a claim that service-filtered Podman startup is safe. Empty-project Podman behavior may remain supported if safe.

## Risks / Trade-offs

- Shared names/networks/volumes are intentionally no longer isolated by worktree for v2 Compose → overlapping services refuse; document this limitation and keep build-image identity isolation.
- Implicit dependencies could escape a naive service filter → align observation with effective start scope or refuse unsupported cases before any start.
- A failed Compose start could otherwise claim unrelated new project containers → apply the same verified service boundary on failure discovery as on success.
- Provider label/selection differences → lightweight adapter-boundary fixtures and conservative refusal; fake-backed checks are not live Podman compatibility evidence.
- An independent local caller can change selected-service containers after preflight and Compose may activate/reconcile them → user accepts this residual risk; document controller-exclusive project mutation during launches. Per-invocation labels prevent such containers from granting ownership/cleanup authority but cannot undo external-race activation.

## Migration Plan

Keep running apps untouched during implementation and static verification. Existing containers cannot be relabeled in place. A later authorized controlled stop/relaunch must select current owned instances, preserve volumes, review old/new named volume identities (including Azure login caches), and avoid assuming retained volumes automatically become mounted by the new project. No raw database edits, Docker bypass or automatic volume migration. Rollback uses the prior controller only after another controlled transition; never adopt old handles.

## Open Questions

The user authorized the parent to stop/relaunch the three apps after independent review and explicitly selected fresh local demo state: PostgreSQL may initialize fresh data and Azure may prompt for sign-in; leave all old volumes undeleted. Children remain static/local-only.
