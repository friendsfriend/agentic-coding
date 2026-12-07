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

### Requirement: Native Git strategy selection
The parent SHALL present the Git delivery choices through a single-select built-in OpenCode question where available, with an explicit text fallback when unavailable. The parent SHALL not act on a canceled, absent, or ambiguous response. The selector SHALL preserve the direct-work choices of leaving changes uncommitted, committing locally, and committing and pushing under existing consent rules.

#### Scenario: Verified local feature becomes eligible for delivery
- **WHEN** a CLEAN and archived feature has an exact verified local commit
- **THEN** the parent offers leaving it as is, local squash into the launch branch when eligible, and opening a PR/MR only when supported and unambiguous, with no mutation by default.

#### Scenario: Native question unavailable
- **WHEN** the current client cannot present the native selector
- **THEN** the parent lists the applicable choices in text and waits for unambiguous explicit selection before any mutation.

### Requirement: Opt-in remote review request
The parent SHALL disclose the source branch and exact head, destination repository and base branch, remote, and existing-request handling before explicit authorization to open a PR/MR. It SHALL preserve the workflow's sole ownership of any feature push and the separate exact outgoing push consent. It SHALL use only existing authorized provider tooling, without implicit pushes, forks, permission changes, remote merges, auto-merge, or fallback writes.

#### Scenario: Developer opts into remote review
- **WHEN** the developer authorizes the disclosed request and the remote source matches the verified local commit with the destination and request state revalidated
- **THEN** the parent reports the URL of an exact existing open request without editing it, or creates one request and reports its URL.

#### Scenario: Review delivery cannot safely complete
- **WHEN** the remote state or tooling is ambiguous, required authorization is missing, or a push or create fails or has uncertain results
- **THEN** the parent does not guess, retry automatically, or switch strategy, and reports what remains local, what was confirmed pushed, and whether a request URL is known.

### Requirement: Fail-closed guarded commit handoff
For direct work, verified feature delivery and local squash integration, when automated guarded finalization is unavailable or cannot safely proceed, the workflow SHALL stop without committing, retrying against another parent, or taking downstream delivery actions. It SHALL preserve pending changes and SHALL NOT stage anything that existing authorization, ownership and safety rules prohibit.

#### Scenario: Guarded finalization cannot proceed
- **WHEN** a guard cannot be established or guarded finalization fails
- **THEN** the workflow reports the blocker, exact repository checkout and fully qualified branch, intended parent, exact staged tree when safely known, verification status bound to the verified candidate, and that no delivery was completed; missing, drifted or uncertain information is explicitly labeled. Any manual commit is a separate developer action, not an automated fallback or implied approval.

#### Scenario: Developer reports a matching manual commit
- **WHEN** the developer reports a manual commit and the original approved snapshot, verification evidence and checkout identity can be reconciled
- **THEN** the workflow verifies the exact commit SHA, full tree and sole parent, the intended direct ref and checkout identity, and the applicable cleanliness, ownership and repository policy before recognizing local delivery or offering next steps, without granting integration or publication consent.

#### Scenario: Manual result cannot be reconciled
- **WHEN** evidence is missing or the manual commit, ref, checkout or applicable index or worktree state differs from the approved handoff
- **THEN** the workflow reports the mismatch and does not adopt it, repair the developer’s state, or offer downstream delivery based on it.
