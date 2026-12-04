## 1. Inline controls

- [x] 1.1 Make Summary and the single draft directly editable by mouse and keyboard; retain focus return and remove draft labels/count.
- [x] 1.2 Replace the Finish button with accurate bottom key help and scoped `f`, preserving confirmation and editable draft on cancel.
- [x] 1.3 Size wrapped summary, wrapped editor and expanded tree by content and caps; preserve overflow and reachability in short terminals.

## 2. Verification

- [x] 2.1 Update representative renderer tests for click/text, keyboard focus, literal `f` and confirmation, small versus overflowing content and narrow/short prompt reachability.
- [x] 2.2 Run local complete affected suites, lint, type check and source compilation. Do not run live smoke tests.

## 3. Preview follow-up

- [x] 3.1 Raise the tree cap to twenty and ensure primary click actually focuses the draft for immediate typing; test the renderer behavior and the cap.
- [x] 3.2 Use settled layout measurements for the footer resize focus handoff; test changed wrapping that still overflows and retain the genuine-fit check.
- [x] 3.3 Rerun local affected checks and strict change validation, distinguishing local evidence from live preview.
- [x] 3.4 Verify physical `f` reaches confirmation from review navigation and remains literal in both text fields in the renderer.
