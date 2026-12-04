# OpenTUI Dependency Alignment

## Purpose

Keep standalone and hosted OpenTUI dependencies aligned to their respective runtime targets.

## Requirements

### Requirement: Standalone and hosted OpenTUI dependency targets
The standalone environment terminal UI SHALL pin OpenTUI Core 0.9.13. The environment, agent-tree, developer-review, events, and vim OpenCode plugins SHALL align their OpenTUI Core and Solid adapter to 0.9.9 and Solid to 1.9.17 for the unchanged OpenCode 2.4.3 host. Their tracked lockfiles SHALL resolve the declared versions.

#### Scenario: Install the standalone environment package
- **WHEN** dependencies are installed from the standalone package's frozen lockfile
- **THEN** its OpenTUI Core resolves to 0.9.13 independently of OpenCode.

#### Scenario: Install a hosted plugin
- **WHEN** dependencies are installed from any of the five plugin lockfiles
- **THEN** their OpenTUI dependencies and Solid resolve to the pinned host versions without requiring a host upgrade or changing the existing plugin loading path.
