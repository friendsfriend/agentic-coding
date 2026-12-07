## Context

Confirmed mutations have a bound-execution guard and reach a shared idle gate via the write service. Explicit HTTP refresh also has an active-invocation guard. Shared idle considers durable open journal work, in-memory runs/transitions, and owned resources for each execution binding.

## Goals / Non-Goals

Explain real blockers at the rejecting gate without changing admission, concurrency, confirmation semantics, ownership or cleanup. No live validation, PoC setup, or configuration-write exceptions.

## Decisions

Use typed, fixed blocker categories derived from the same checks that make the refusal decision. Preserve exact gate predicates and their placement. Report applicable categories without counts, identities, paths or raw status objects; callers can inspect already-authorized state via existing status and operation tools. Provide safe guidance for hidden activity (wait or coordinate with the controller operator), never instructions to stop an unspecified workload. Serialize actionable text through the real MCP tool-result path; retain the stable code and error envelope.

## Risks / Trade-offs

The diagnostic is a point-in-time explanation, not a promise a retry will succeed. Categories intentionally omit identities even when some might be visible through other APIs. Existing fixture infrastructure should be reused without live configuration or services.

Confirmed writes that reach a busy shared refresh gate retain rollback and outward `configuration-refresh-invalid`, with safe blocker guidance. Other refresh failures keep their existing reporting.
