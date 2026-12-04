## ADDED Requirements

### Requirement: Review tree feedback and status annotations
The expanded review SHALL distinguish nonzero agent-note counts from nonzero saved developer line or range comment counts on the corresponding file rows with separate glyphs. Each saved range SHALL count once; drafts and general feedback SHALL NOT count. The tree area SHALL explain its glyphs and trailing Git statuses, including M for modified relative to the frozen baseline, outside the keybind help bar. Annotations SHALL keep the tree usable at narrow widths and SHALL NOT affect non-opted-in tree consumers.

#### Scenario: Save feedback on a changed file
- **WHEN** a file has agent notes and the developer saves a line or range comment
- **THEN** the tree reflects the new developer count without reopening the review, keeps the agent count separate, and leaves other file counts unchanged.

#### Scenario: Read a status marker
- **WHEN** the developer sees M at the end of a file row
- **THEN** the review tree legend identifies it as modified relative to the frozen comparison.

### Requirement: Expanded review action surface
The Finish and Minimize row SHALL visually share the expanded review panel background while retaining its existing spacing, hover feedback, keyboard interaction and safe primary-mouse activation.

#### Scenario: Interact with expanded review actions
- **WHEN** the expanded review actions are visible
- **THEN** the row sits on the panel surface with unchanged action availability, spacing and interaction behavior.
