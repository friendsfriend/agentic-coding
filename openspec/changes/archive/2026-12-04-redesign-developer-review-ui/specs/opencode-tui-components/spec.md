## ADDED Requirements

### Requirement: Keyboard Git tree control
GitTree SHALL offer keyboard navigation and visible selection while opted into keyboard focus, including folder expansion and collapse and file activation. Unfocused controls SHALL NOT consume tree navigation.

#### Scenario: Navigate a directory by keyboard
- **WHEN** a caller gives the tree keyboard ownership and a user navigates and collapses or expands a directory
- **THEN** visible rows and selection stay coherent, directory totals still include hidden descendants, and the user can activate a visible file by keyboard.

### Requirement: Native diff hunk cues
In unified view NativeDiff SHALL accept opt-in priority cues visually anchored to the corresponding individual native hunks through supported renderer APIs without replacing or truncating the full native diff. Cues SHALL NOT mark unrelated hunks or carry over to another patch. The existing split view SHALL remain available without cues.

#### Scenario: Prioritize one hunk
- **WHEN** a caller cues one hunk in a multi-hunk unified file and the viewport width changes
- **THEN** the cue visually identifies that hunk only, including after wrapping or resizing, and every hunk remains visible through the native diff.
