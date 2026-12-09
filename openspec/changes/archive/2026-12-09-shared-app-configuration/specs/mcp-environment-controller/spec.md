## ADDED Requirements

### Requirement: One configured app per repository family

Environment MCP SHALL identify configured Git apps by canonical local repository family and require the primary checkout in the app record. Configuration loading and app/target configuration preview and writes SHALL refuse linked-checkout records and same-family duplicates, without merging, rewriting or creating records. Authorized diagnostics SHALL identify offending records and provide bounded, actionable primary-checkout guidance without weakening authorization or public error masking.

#### Scenario: A linked checkout cannot create a second app
- **WHEN** a configuration preview or write proposes a linked checkout as the repository for an app, with or without an existing primary record
- **THEN** it refuses with guidance to use the primary checkout and leaves persisted configuration unchanged.

#### Scenario: Legacy duplicate app records are diagnosed
- **WHEN** existing configuration contains a primary-checkout app and a linked-checkout app belonging to the same family
- **THEN** configuration does not silently select, merge or rewrite the conflicting records, and doctor reports the conflict with actionable record and checkout details.

#### Scenario: A linked session uses the configured app
- **WHEN** a linked session belongs to a family with a valid configured app
- **THEN** configuration selection and editing use that app and its targets; execution uses the existing engine workspace resolution and isolation semantics rather than a worktree-specific app record.

#### Scenario: Explicit alternatives remain available
- **WHEN** a linked session requests a configured explicit target or profile
- **THEN** it uses that alternative in the shared app without creating additional configuration records.

#### Scenario: An unconfigured session remains Git-only
- **WHEN** the plugin creates a synthetic session app for Git browsing
- **THEN** the synthetic entry cannot be used as a configuration record or confer execution authority.
