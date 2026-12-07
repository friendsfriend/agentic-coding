## ADDED Requirements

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
