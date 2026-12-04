## ADDED Requirements

### Requirement: Observable review selection and editor focus
The file modal SHALL visibly distinguish its selected review range from ordinary terminal text selection without taking away copy. Bare `c` SHALL open the editor for the active keyboard line or the normalized hunk-local dragged range; while the editor owns focus `c` SHALL insert literal text.

#### Scenario: Select a range without changing copy
- **WHEN** a developer drags across rendered code, including wrapped segments, in either direction within one hunk
- **THEN** the selected code range is visibly indicated independently of text copy selection and `c` addresses that range. A cross-hunk drag SHALL display refusal and SHALL NOT open an editor for a different target.

### Requirement: General feedback editor chrome
The general feedback editor SHALL show its accent block with a blank interior row above and below the editable area at normal height, preserving three editable rows and the outside separators. Its surface color SHALL not change with focus, and editing and actions SHALL remain reachable at short heights.

#### Scenario: Compose general feedback at different heights
- **WHEN** a developer focuses general feedback or the terminal becomes short
- **THEN** focus does not change the surface background, and the layout adapts so feedback and actions remain reachable.
