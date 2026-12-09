## ADDED Requirements

### Requirement: OpenCode plugin TUI design handoff
Material OpenCode plugin TUI work SHALL discover and load the upstream-specific guidance through `ui-design-delivery` in Explore and Apply. Artifacts and handoffs SHALL record the upstream host pattern, supported semantic theme roles and adaptations, fixture and targeted renderer coverage, and authorized actual-host acceptance or a named gap. The actual-host check SHALL use the exact worktree in a real PTY, exercise relevant narrow and wide conditions and meaningful keys, and record comparable before/after evidence when practical and authorized. Independent static acceptance SHALL assess the handoff and coverage without launching the host or treating renderer evidence as host acceptance.

#### Scenario: Material plugin interaction
- **WHEN** a change introduces or materially changes an OpenCode plugin's terminal interaction or layout
- **THEN** Explore records the selected host pattern and roles, states and coverage plan, Apply follows them and supplies renderer and distinct host evidence or a named gap, and independent static verification checks both the implementation and the handoff

#### Scenario: Other UI and no-ceremony work
- **WHEN** the work is unrelated material UI, non-UI, or a trivial use of an established pattern
- **THEN** the plugin-specific guidance does not apply, unrelated material UI retains the ordinary workflow, and trivial or non-UI work skips the extra design process

### Requirement: Representative local plugin TUI story
The repository SHALL provide a representative fixture-driven story that mounts production plugin UI, keeps effects local, exposes meaningful keyboard states, and uses narrow and wide renderer coverage with focused observable assertions rather than blanket snapshots.

#### Scenario: Repeatable developer review fixture
- **WHEN** a contributor follows the local developer review story entry point
- **THEN** they can exercise the production UI at representative widths and replay meaningful keyboard transitions without a service, credentials, installed plugin changes or shared session
