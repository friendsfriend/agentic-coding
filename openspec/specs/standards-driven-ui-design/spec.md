# Standards-driven UI design

## Purpose

Define how OpenSpec guides material UI design and distinguishes rendered acceptance from static verification.

## Requirements

### Requirement: Standards-guided UI handoffs
OpenSpec material UI exploration and implementation SHALL explicitly use the distributed `ui-design-delivery` skill. The agent SHALL find applicable official product design guidance first, and use official Google Material 3 guidance at `m3.material.io` as the fallback for composition or adaptive interaction. Existing product or host components and tokens SHALL remain the visual authority. Change artifacts SHALL capture sources, pattern fit, local adaptations, relevant states and reasons for deviations. Only consequential product decisions SHALL be escalated; the developer need not curate sources.

#### Scenario: New adaptive interaction
- **WHEN** a change introduces a material UI interaction not covered by the designated design system
- **THEN** Explore records the relevant official fallback guidance and local adaptation and Apply uses that rationale without adopting a library or restyling the host

#### Scenario: No material UI design decision
- **WHEN** work is non-UI or trivially follows an established pattern
- **THEN** the extra design process is skipped

### Requirement: Separate rendered acceptance and static verification
Substantial UI delivery SHALL use an authorized exact-worktree preview in Browse at wide and narrow sizes with meaningful interaction, or an actual host TUI preview or capture. The delivery agent SHALL report the evidence and any unavailable or unexercised coverage separately from independent static verification. Browser mockups SHALL NOT substitute for host TUI or exact-worktree evidence. Verification SHALL remain static with generalist and optional accessibility review and the existing bounded repair loop; preview SHALL NOT broaden permissions or use live services.

#### Scenario: Preview cannot be exercised
- **WHEN** authorized preview access or the actual host surface is unavailable
- **THEN** the delivery report identifies the missing coverage and does not infer rendered acceptance from static checks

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
