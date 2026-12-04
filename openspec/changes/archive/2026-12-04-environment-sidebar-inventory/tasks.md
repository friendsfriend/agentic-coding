## 1. Inventory

- [x] 1.1 Start workspace inventory independently of push; preserve event reconciliation, explicit refresh, cancellation and ownership boundaries.
- [x] 1.2 Present bounded actionable update, unavailable and unauthorized guidance separately from push and unknown app state, preserving existing sidebar affordances.

## 2. Evidence and acceptance

- [x] 2.1 Add small local functional coverage for no initial SSE, reconciliation/disposal and distinct masked failure/recovery states; preserve existing completion and stop/routing coverage.
- [x] 2.2 Document disposable parent-owned stop/restart acceptance, including exact-scope authorization and no model wake-up from normal stops; do not perform live checks.
- [x] 2.3 Run both packages’ lint, whole-project type-check and unfiltered tests, and strict change validation. Compare reported times with baseline, including the known over-budget core suite.

Independent review returned CLEAN after one bounded repair. Both packages passed lint and type-check. Unfiltered test wall time: core 219 passed, 0 failed in 16.82 s including build (baseline 19.57 s; still over the 12–15 s target), plugin 71 passed, 0 failed in 1.07 s (baseline 1.08 s). Strict change validation passed. No live acceptance was performed.
