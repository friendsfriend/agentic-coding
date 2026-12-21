# OpenCode Git Delivery

## Purpose

Define how OpenCode delivers verified changes locally and obtains consent before publishing them.
## Requirements
### Requirement: Local-first OpenSpec feature delivery
The assigned owner SHALL commit a CLEAN, archived change on its dedicated feature branch only with developer authorization for the exact candidate. It SHALL leave the commit local unless the developer explicitly authorizes publication.

#### Scenario: Verified feature completes without commit authorization
- **WHEN** a verified workflow archives its change without local commit authorization
- **THEN** it leaves the changes uncommitted and does not stage, push, integrate, or open a PR/MR.

#### Scenario: Verified feature completes without publication approval
- **WHEN** a verified workflow completes authorized local delivery with no publication consent
- **THEN** it reports the local branch and exact commit and does not push, integrate, or open a PR/MR.

### Requirement: Optional verified local squash integration
The parent SHALL offer optional local squash integration to the branch captured at launch for the repository, without assuming a target on detached HEAD. It SHALL integrate exact verified and archived feature commits serially only into a clean target, verify the combined pending result and commit locally only after checks succeed. Target publication SHALL require explicit authorization.

#### Scenario: Developer opts into local integration
- **WHEN** the developer accepts integration into the captured branch and its checkout is clean
- **THEN** the parent records the target SHA, stages the squash of the exact feature SHA, verifies the combined result including required checks and independent review where warranted, and commits locally only if the target and verified contents remain unchanged.

#### Scenario: Unsafe or unavailable target
- **WHEN** launch was detached, the target cannot be proven clean and unchanged, or combined verification fails
- **THEN** the parent does not guess a branch or finalize the integration, reports any pending state, and does not discard unrelated work.

### Requirement: Direct-work delivery choices
After appropriate checks, the parent MAY offer applicable actions when a decision would help. It SHALL not commit automatically and SHALL commit only task-owned hunks without altering unrelated user work.

#### Scenario: A direct task shares files with user edits
- **WHEN** checks pass and the developer selects a commit option
- **THEN** the parent stages only owned hunks, verifies the staged payload, and refuses if it cannot safely exclude and preserve unrelated edits and staging.

### Requirement: Informed publication consent
Before pushing any branch, the responsible agent SHALL disclose the branch, remote destination and exact outgoing commits, clearly flag pre-existing outgoing commits, and obtain explicit consent for that payload. Unclear destinations, stale evidence or changed payloads SHALL block publication pending resolution and authorization.

Exact publication consent MAY be included in the selected plan when the exact payload is known. Otherwise the plan SHALL mark publication as conditional and the agent SHALL obtain the outstanding consent after disclosure and before publication.

#### Scenario: A branch already has unpublished unrelated commits
- **WHEN** a requested push would include commits predating the authorized delivery
- **THEN** the agent identifies those commits separately in the full outgoing range and does not publish them without explicit consent for that exact payload.

### Requirement: Unambiguous Git authorization
The parent SHALL not treat a canceled, absent, or ambiguous response as authorization. After required checks and independent review, the parent SHALL offer one single-select question of complete, context-specific plans. Every menu SHALL account for local developer review, PR/MR review and no human review, explaining any unavailable path. Each option SHALL name the review path, authorized actions, destinations and stopping point.

#### Scenario: Developer requests a specific action
- **WHEN** the developer requests an applicable action
- **THEN** the parent includes it in applicable complete plans without inferring a review path or bypassing the plan question or exact-payload guards.

### Requirement: Opt-in remote review request
For explicitly selected OpenSpec feature delivery, the parent SHALL confirm the exact source commit is the independently verified CLEAN, archived feature commit, including when no push is needed.

The parent SHALL disclose the source branch and exact head, destination repository and base branch, remote, and existing-request handling before explicit authorization to open a PR/MR. It SHALL preserve the workflow's sole ownership of any feature push and exact outgoing push consent. A review label alone SHALL NOT authorize any Git action. The PR/MR review plan SHALL end at the request without integration. It SHALL use only existing authorized provider tooling, without implicit pushes, forks, permission changes, remote merges, auto-merge, or fallback writes.

#### Scenario: Developer opts into remote review
- **WHEN** the developer authorizes the disclosed request and the remote source matches the verified local commit with the destination and request state revalidated
- **THEN** the parent reports the URL of an exact existing open request without editing it, or creates one request and reports its URL

#### Scenario: Review delivery cannot safely complete
- **WHEN** the remote state or tooling is ambiguous, required authorization is missing, or a push or create fails or has uncertain results
- **THEN** the parent does not guess, retry automatically, or switch strategy, and reports what remains local, what was confirmed pushed, and whether a request URL is known

### Requirement: Fail-closed Git actions
When a requested Git action cannot be completed safely, the workflow SHALL stop,
preserve the existing state, and report what remains. It SHALL NOT commit, push,
merge or claim delivery from an unsafe or ambiguous state.

#### Scenario: Unsafe or ambiguous action
- **WHEN** the candidate, destination or repository state is unsafe or ambiguous
- **THEN** the workflow stops and reports the blocker without performing the action or claiming delivery

### Requirement: Local review gates Git mutation
When a plan includes local developer review, delivery SHALL perform no Git mutations before `accepted` for the exact candidate. Read-only inspection is allowed.

#### Scenario: Local review does not accept the candidate
- **WHEN** the review fails, is canceled, or otherwise does not return `accepted`
- **THEN** delivery stops without staging, committing, merging, pushing, or otherwise changing the checkout or index
- **AND** after an in-scope repair the same plan may resume only after required checks and renewed acceptance, subject to all publication guards
