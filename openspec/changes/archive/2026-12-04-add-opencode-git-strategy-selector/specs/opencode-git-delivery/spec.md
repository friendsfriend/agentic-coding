## ADDED Requirements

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
