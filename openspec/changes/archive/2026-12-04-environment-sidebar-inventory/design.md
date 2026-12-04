## Context

`watchWorkloads` currently reads only after the inventory SSE snapshot or status invalidation. The HTTP capability proxy exposes structured refusal codes; the old strict controller rejects the known-valid workspace input. Worktree discovery reports this feature workspace unauthorized, so local verification cannot establish live success.

## Goals / Non-Goals

**Goals:** Independent first observation, safe guidance, and parent-owned disposable acceptance.

**Non-Goals:** New polling, application-health claims, readiness/progress events, dependency monitoring, preferences, generic Events changes, or any change to authority or notice routing.

## Decisions

- Start the read as part of watcher initialization; independently attach SSE. Keep the existing coalescing, reconnect reconciliation and workspace/disposal fencing. Do not retry reads on a timer or fall back to unscoped status.
- Map only recognized structured controller responses for the known-valid request to incompatible/update or workspace unauthorized. A successful response lacking the expected observation schema is incompatible; unexpected errors get safe unavailable guidance. Never show raw controller errors. Successful observations can independently contain unknown app state, which is not an error.
- Keep the Environment header, refresh glyph and colored push glyph with palette alternatives. A readable snapshot without push is not a failed read; distinguish lack of live updates from app state.
- Extend the existing planned-stop procedure for fresh start after stop and second normal stop, using exact owned identities and two isolated sessions. Parent performs live checks only with separately confirmed scope; no controller restart or adoption.

## Risks / Trade-offs

SSE can invalidate an in-flight initial read; reconcile after the invalidation rather than allowing obsolete results to win. Unknown error codes are deliberately not echoed or diagnosed as upgrade requirements.
