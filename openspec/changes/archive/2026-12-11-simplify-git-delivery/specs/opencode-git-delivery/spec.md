## ADDED Requirements

### Requirement: Fail-closed Git actions
When a requested Git action cannot be completed safely, the workflow SHALL stop,
preserve the existing state, and report what remains. It SHALL NOT commit, push,
merge or claim delivery from an unsafe or ambiguous state.

#### Scenario: Unsafe or ambiguous action
- **WHEN** the candidate, destination or repository state is unsafe or ambiguous
- **THEN** the workflow stops and reports the blocker without performing the action or claiming delivery

#### Scenario: Review selection is not delivery authorization
- **WHEN** the developer selects a review path
- **THEN** commit, push, request creation and feature-branch publication each remain separate actions that require their own selection and consent

## MODIFIED Requirements

### Requirement: Opt-in remote review request
For explicitly selected OpenSpec feature delivery, the parent SHALL confirm the exact source commit is the independently verified CLEAN, archived feature commit, including when no push is needed.

The parent SHALL disclose the source branch and exact head, destination repository and base branch, remote, and existing-request handling before explicit authorization to open a PR/MR. It SHALL preserve the workflow's sole ownership of any feature push and the separate exact outgoing push consent. Selecting a review path SHALL NOT itself authorize a push, request creation or feature-branch publication. It SHALL use only existing authorized provider tooling, without implicit pushes, forks, permission changes, remote merges, auto-merge, or fallback writes.

#### Scenario: Developer opts into remote review
- **WHEN** the developer authorizes the disclosed request and the remote source matches the verified local commit with the destination and request state revalidated
- **THEN** the parent reports the URL of an exact existing open request without editing it, or creates one request and reports its URL

#### Scenario: Review delivery cannot safely complete
- **WHEN** the remote state or tooling is ambiguous, required authorization is missing, or a push or create fails or has uncertain results
- **THEN** the parent does not guess, retry automatically, or switch strategy, and reports what remains local, what was confirmed pushed, and whether a request URL is known

## REMOVED Requirements

### Requirement: Fail-closed guarded commit handoff
**Reason**: Replaced by the judgment-based review-and-Git-action flow; the guarded transaction was not implementable and blocked normal commits.
**Migration**: Use "Fail-closed Git actions" and the separate review and Git-action choices. Manual-commit reconciliation is no longer a required procedure.
