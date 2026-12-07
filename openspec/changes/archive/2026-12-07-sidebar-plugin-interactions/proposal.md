## Why

Interactive sidebar labels don't give consistent pointer feedback, and busy sections cannot be folded out of the way.

## What Changes

- Match developer-review's text hover treatment for actionable labels, preserving active and selected states.
- Give Agents, Environment and Notifications independent, expanded-by-default disclosure with bold headers.
- Remove collapsed controls from layout and sidebar input handling without changing existing expanded actions.
- Put the Agents model label on the left of the second row and available runtime metrics on the right.

## Capabilities

### New Capabilities

- `sidebar-plugin-interactions`: Consistent text hover and safe section disclosure across independently installed sidebar contributions.

### Modified Capabilities

None; existing action and navigation contracts remain in effect.

## Impact

Limited to the agent-tree, events and environment OpenCode plugins. No host, configuration, dependency or API change.
