# Sidebar Plugin Interactions

## Purpose

Define hover feedback, disclosure behavior, and Agents row layout for sidebar plugins.

## Requirements

### Requirement: Actionable sidebar text provides hover feedback
Enabled sidebar text actions in Agents, Events, Environment and Notifications SHALL provide a reversible foreground hover treatment consistent with developer-review buttons. Hover MUST NOT trigger actions, masquerade as selection or current-session state, or change existing pointer or keyboard activation behavior.

#### Scenario: Hover enters and leaves an enabled action
- **WHEN** the pointer enters and then leaves an agent row or filter, Events Refresh, or an enabled Environment or Notifications action other than a disclosure header
- **THEN** the action shows the foreground hover treatment and restores its normal appearance on leave, with selection and current-session contrast preserved throughout

### Requirement: Sidebar disclosure preserves focus ownership
Agents, Environment and Notifications SHALL start expanded and have independently clickable bold headers displaying `▼` while expanded and `▶` while collapsed. Headers SHALL use the native heading foreground at rest and on hover. Collapsed section bodies SHALL occupy no layout space and SHALL NOT expose sidebar interactions. Existing independent palette actions and underlying observation SHALL remain available as before.

#### Scenario: Toggle an individual section
- **WHEN** a user clicks an expanded header and then clicks it again
- **THEN** only that section folds to its header and reopens with its normal controls and current data, without gaps left by its hidden content

#### Scenario: Collapse the focused Agents section
- **WHEN** the Agents section owns focus or its navigation mode and is collapsed
- **THEN** it releases its owned focus and mode safely, cannot intercept navigation or activation while collapsed, and does not disturb unrelated focus or modes

### Requirement: Agents row aligns model and runtime metrics
The second line of an agent row SHALL left-align the model name under the agent name and right-align available active runtime and tok/s. Unavailable fields and their suffixes SHALL remain omitted. Existing model reveal, selection, hover and pointer activation SHALL remain intact.

#### Scenario: Agent has a model and available runtime metrics
- **WHEN** the second line of an agent row shows its model and runtime metrics
- **THEN** the model is on the left and the available metrics are on the right, without displaying placeholders or suffixes for unavailable metrics
