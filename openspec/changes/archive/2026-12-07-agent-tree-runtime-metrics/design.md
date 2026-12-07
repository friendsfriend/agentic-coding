## Context

The installed CLI and pinned plugin/client are OpenCode 2.4.3. The existing TUI uses the host's cached session/messages and event listener. The pinned client declares assistant-message keyed `session.step.started` (model), `session.step.first-token`, `session.step.streamed`, and `session.step.ended` (usage); confirm producer and TUI delivery semantics from supported host source before choosing boundaries. These declarations do not provide incremental output token counts.

## Goals / Non-Goals

**Goals:** Show observable active time, the latest measured generation rate, and the correctly associated model without extra polling.

**Non-Goals:** Live token estimation, persistence, provider benchmarks, config changes, or any live model/service validation.

## Decisions

- Measure active time over observed running intervals only, including tool work during execution but not idle gaps. Do not claim unobserved history; make the observation scope explicit. Reuse a shared local clock while visible running rows need a refresh, without fetching.
- Pair first-token and verified stream-end timing with final output usage for the same assistant step and model. Use the post-first-token window, not overall turn duration; do not substitute step-end if it includes waiting for tools. Reject missing or unusable samples rather than estimating from character counts or usage alone. Keep only bounded current/latest state per family member.
- Display the evidenced effective model during an observed step. After settlement, prefer an observed explicit selection over a conflicting effective model: model capture can precede async preparation, so timestamps do not prove whether a conflicting selection took effect. Without an observed explicit selection, keep the latest effective model, falling back to the configured model if none is observed. Show a rate only when the sample and displayed model identities match, even if that means omitting a valid sample from a different effective model. Resolve the name from the host model catalog, with model ID fallback.
- Keep the whole two-line entry one interaction target. Compute scroll position in terminal rows, accounting for both lines and clipping compactly without growing the viewport.

## Risks / Trade-offs

- A sidebar mounted mid-run may lack timing evidence → use placeholders rather than reconstructing timing from unrelated message fields.
- Stream and usage events can be absent or unusable → latest measured is a sample, not live provider telemetry; document it in the package README.

## Migration Plan

No migration; the existing sidebar slot is unchanged.

## Open Questions

### OpenCode 2.4.3 host contract and blocker

Verified against the `v2.4.3` tag (`4e517ca4987fd57daffef1b47dd16c31c165b114`), without running a host or model:

- `packages/core/src/session/runner/publish-llm-event.ts` publishes `started` with the model ref, then `first-token` on the first output-start marker (text, reasoning, or tool input/call), not an individual token delta. `packages/core/src/session/runner/step.ts` publishes `streamed` when the provider stream exits, before awaiting local tool fibers. It publishes `ended` with final usage after tool settlement, on successful step completion. These share `sessionID` and `assistantMessageID`; the timestamp to use for a stream boundary is the event envelope's `created`, not delivery time or the `started` payload's request-dispatch timestamp.
- `packages/tui/src/plugin/api.tsx` exposes `host.data`; `packages/tui/src/context/data.tsx` passes the client's event channel to `createData`. `packages/tui/src/context/client.tsx` forwards events by type, and `packages/client/src/solid/data.ts` exposes `config.event.on` and folds these step events into assistant timestamps and usage. Its execution event reducer tracks running/idle, and `data.location.model` is the cached model resource. `packages/schema/src/model.ts` defines `Model.Ref` as provider ID, model ID and optional variant, and `Model.Info` carries the display name.
- `packages/core/src/session/usage.ts` records `tokens.output` as visible output (reasoning is separate); missing visible output is normalized to zero. No incremental token counts are present in these step events.
- **Approved stream-window scope:** the response-body boundary excludes the post-stream join, but does not isolate model computation. `packages/ai/src/protocols/utils/responses-hosted-tools.ts` can emit both the hosted call and result from a single `response.output_item.done`; the runner publishes that call as durable `session.tool.called` with `executed: true`. Do not subtract their timestamps. Instead require a positively observed text start, first-token and stream-end, a normal stop or length finish with positive visible output usage, and uninterrupted consecutive durable session sequence numbers from step start through end. `packages/schema/src/session-event.ts` places step, text start and tool call events on the session aggregate; `packages/core/src/bus.ts` allocates its sequence consecutively. The TUI uses the unfiltered feed (`packages/client/src/solid/connection.ts`, `packages/server/src/event-feed.ts`), which fails the subscription on overflow and begins each replacement with `server.connected`. Reject steps with any tool marker, gaps or a reconnect; this establishes absence of a host-reported tool event in the observed window, not absence of opaque provider-side latency. This is a latest observed stream-window sample for eligible steps, not raw generation speed.
