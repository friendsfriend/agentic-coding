## Context

The primary prompt couples size and uncertainty to OpenSpec, embeds long Git procedures, and delegates spec work by default. Existing no-OpenSpec/direct-apply specs describe a separate CLI engine, not this policy.

## Goals / Non-Goals

**Goals:** Proportionate routing, short role prompts, scoped candidate review and independent delivery gates.

**Non-Goals:** Tool or installer permission broadening, runtime changes, active-change migration, and any rollout from this pilot.

## Decisions

Keep hard authority/loading triggers in role prompts; use on-demand skill text for exact Git procedures where available without broadening access. Audit old vs new guards including direct/feature/integration ownership, review target identity, graph/lease, guarded local updates and manual reconciliation. Do not assume a moved skill is visible or permitted to every role. Keep the explicitly delegated isolated feature route available without making it a prerequisite for using OpenSpec.

## Risks / Trade-offs

A shorter prompt can obscure a gate or lose provenance across sessions. Independently compare guard semantics, exercise representative routing cases statically, and measure prompt bytes; do not claim live behavior or savings.
