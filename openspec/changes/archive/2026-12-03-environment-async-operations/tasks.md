## 1. Protocol and execution lifecycle

- [x] 1.1 Verify published Tasks/Events schemas, installed SDK and OpenCode push automation compatibility; document protocol version and select compliant adapters without assuming native OpenCode Tasks support.
- [x] 1.2 Implement immediate durable async operation admission through the existing capability registry, preserving idempotency, locks, ownership and legacy synchronous behavior.
- [x] 1.3 Add negotiated Tasks discovery/results/get/update/cancel with retained outcomes, owner checks, cooperative cancellation and honest interrupted-operation recovery.
- [x] 1.4 Add durable terminal event publication/replay with stable IDs, bounded history, truncation and race-safe result/event consistency.

## 2. Push transport and client route

- [x] 2.1 Implement official Events discovery and push streaming with schema/filter validation, heartbeat/cursor lifecycle, authorization at subscribe/delivery and bounded subscription resources.
- [x] 2.2 Carry extensions, task results and push notifications through authenticated HTTP and the stateless stdio bridge without credential leakage or execution cancellation on disconnect.
- [x] 2.3 Document verified OpenCode event automation workflow for async receipts, pre-subscription/replay, parallel work, terminal wake-up and result lookup; record protocol provenance and unsupported/unverified host behavior.

## 3. Functional verification

- [x] 3.1 Add small public-boundary tests for async success/failure/idempotency and negotiated/legacy result shapes using disposable external-boundary fakes.
- [x] 3.2 Cover fast completion/replay, cross-owner task/event refusal, cancellation ownership and stream disconnect cleanup without sleeps or live infrastructure; extend existing boundary scenarios rather than duplicate fixtures.
- [x] 3.3 Run lint, whole-package type-check, build and complete unfiltered package suite; report runtime/failures and compare prior 185-test ~33-second result with worktree/load caveats. Validate OpenSpec and task truth.

Validation note: `bun run lint` and `bun run type-check` pass; build passes.
After integrating the committed Skills baseline (`e53b751`) and repairing the
accepted async findings, the complete unfiltered package suite ran 194 tests
with 194 pass and 0 fail in 35.99 s (36.43 s in the JUnit timing run). This
includes the five earlier public-boundary tests plus the new launch-cancellation,
restart-retention, stream-budget and history-capacity regressions, with Skills
discovery/read proven through direct stdio, authenticated HTTP and the final
transparent bridge. The prior review gate was 190 pass at 35.96 s (41.37 s under
reviewer load); a prior integrated run measured 36.78 s under load; the
pre-integration baseline was 185 tests at roughly 33 s. Worktree/load variation
and the added regression coverage account for the small runtime difference.
An initial run before installing `opencode-plugin`'s declared `solid-js`
devDependency had 3 environment failures; `bun install --no-save` (ignored
`node_modules` only) resolved them.

Repair-round evidence:
- V-01: `test/launch-cancellation.test.ts` cancels a launch during gated
  revalidation, proves no dispatch and a subsequent launch proceeds.
- V-02: `test/async-restart.test.ts` proves completed and interrupted operations,
  Tasks results and event replay survive restart for the owner while a
  same-repository other client is refused.
- V-03: `test/event-stream.test.ts` proves a bounded slow-consumer stream closes
  and releases its subscription.
- V-04: `test/async-operations.test.ts` proves a modern task-declared admission
  refusal decodes through the installed client decoder and a legacy call keeps
  the ordinary receipt.
- V-06: `test/multi-repository-history.test.ts` proves a historical binding is
  removed from lookup/enumeration after live 64-scope capacity pruning and that
  surviving retained history remains retrievable.
- E-01/V-05: pinned upstream tasks/events snapshots, source commit IDs and
  SHA-256 digests are in `docs/upstream/SOURCE.md`; the reviewed shape mapping is
  in `docs/upstream/CONTRACT.md`, and the OpenCode host automation contract is
  documented in `docs/async-operations.md`.
