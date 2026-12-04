## MODIFIED Requirements

### Requirement: Inline review actions
The action row SHALL activate Finish on primary mouse release over Finish, excluding selection releases and captured drag releases (including synthetic releases on capture loss and hit-tested releases following a drop). Minimize and Restore SHALL activate on primary mouse press. No action SHALL retain mouse press state or require `f`. Each action SHALL also activate on Enter while that action owns focus. Keyboard activation SHALL NOT consume Enter in the composer or draft. Finish SHALL use the native explicit confirmation and draft-safe completion in the current review scope.

#### Scenario: Activate Finish
- **WHEN** the developer makes a qualifying primary release over visible Finish or presses Enter on focused Finish
- **THEN** the native confirmation opens and the opening gesture does not submit or dismiss it; a subsequent explicit cancel preserves the draft and successful confirmation uses it once.

#### Scenario: Captured drag over Finish
- **WHEN** a captured drag ends or loses capture with the release coordinates inside Finish
- **THEN** neither the captured release nor a hit-tested release following a drop opens the confirmation, and a subsequent qualifying click still opens it, even in the same input batch.

#### Scenario: Minimize and restore
- **WHEN** the developer activates Minimize and later Restore
- **THEN** the expanded review is replaced by a compact Restore row while pending, no verdict is sent, and Restore shows the same draft and file selection without taking input from the prompt.
