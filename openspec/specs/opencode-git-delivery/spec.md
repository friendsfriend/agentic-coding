# OpenCode Git Delivery

## Purpose

Define how OpenCode delivers verified changes locally and obtains consent before publishing them.

## Requirements

### Requirement: Local-first OpenSpec feature delivery
The workflow SHALL commit a CLEAN, archived change on its dedicated feature branch and leave it local unless the developer explicitly requests feature publication.

#### Scenario: Verified feature completes without publication approval
- **WHEN** a verified workflow archives its change with no explicit push request
- **THEN** it reports the local branch and exact commit and does not push, integrate, or open a PR/MR.

### Requirement: Optional verified local squash integration
The parent SHALL offer optional local squash integration to the branch captured at launch for the repository, without assuming a target on detached HEAD. It SHALL integrate exact verified and archived feature commits serially only into a clean target, verify the combined pending result and commit locally only after checks succeed. Target publication SHALL require separate explicit authorization.

#### Scenario: Developer opts into local integration
- **WHEN** the developer accepts integration into the captured branch and its checkout is clean
- **THEN** the parent records the target SHA, stages the squash of the exact feature SHA, verifies the combined result including required checks and independent review where warranted, and commits locally only if the target and verified contents remain unchanged.

#### Scenario: Unsafe or unavailable target
- **WHEN** launch was detached, the target cannot be proven clean and unchanged, or combined verification fails
- **THEN** the parent does not guess a branch or finalize the integration, reports any pending state, and does not discard unrelated work.

### Requirement: Direct-work delivery choices
After appropriate checks, the parent SHALL offer leaving changes uncommitted, committing locally or committing and pushing. It SHALL not commit automatically and SHALL commit only task-owned hunks without altering unrelated user work.

#### Scenario: A direct task shares files with user edits
- **WHEN** checks pass and the developer selects a commit option
- **THEN** the parent stages only owned hunks, verifies the staged payload, and refuses if it cannot safely exclude and preserve unrelated edits and staging.

### Requirement: Informed publication consent
Before pushing any branch, the responsible agent SHALL disclose the branch, remote destination and exact outgoing commits, clearly flag pre-existing outgoing commits, and obtain explicit consent for that payload. Unclear destinations, stale evidence or changed payloads SHALL block publication pending resolution and authorization.

#### Scenario: A branch already has unpublished unrelated commits
- **WHEN** a requested push would include commits predating the authorized delivery
- **THEN** the agent identifies those commits separately in the full outgoing range and does not publish them without explicit consent for that exact payload.
