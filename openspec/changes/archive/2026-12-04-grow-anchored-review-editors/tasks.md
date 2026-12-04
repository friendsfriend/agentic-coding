## 1. Review UI

- [x] 1.1 Share dynamic visual row sizing between both editors, with independent padding, uncapped text, and reachable prompt/actions.
- [x] 1.2 Mount the focused inline editor in the frozen anchor group and keep navigation, selection, key handling, save/cancel/retry ownership, and surrounding content intact.
- [x] 1.3 Differentiate editor, developer-note and agent-note accents using theme roles while preserving non-color cues and shared layout.

## 2. Local verification

- [x] 2.1 Update representative local renderer tests for grow, shrink, wrapping, overflow, and editing at the frozen anchor before save, including existing interaction regressions.
- [x] 2.2 Run local relevant quality gates and complete unfiltered suite; report exact commands, results and runtime without live validation.
