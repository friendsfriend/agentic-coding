## ADDED Requirements

### Requirement: Explain configuration busy refusals safely
When a configuration mutation or refresh is refused as busy, MCP SHALL retain the `configuration-busy` code and error semantics and explain the applicable blocker categories at the rejecting gate, distinguishing owned workloads, active or unresolved execution work, and concurrent tool invocations where applicable. The explanation SHALL provide safe next steps without disclosing hidden scope identities, paths, secrets or counts. Existing global idle and ownership policies SHALL remain unchanged.

#### Scenario: Confirmed mutation is blocked by an owned workload
- **WHEN** a caller submits a confirmed write while the applicable idle gate sees an owned workload
- **THEN** the MCP refusal identifies the owned-workload category, provides scope-safe guidance, and does not apply the mutation or stop the workload.

#### Scenario: Another scope has unresolved work
- **WHEN** the controller refuses configuration refresh because of unresolved work in a hidden scope
- **THEN** the MCP refusal identifies active or unresolved work without exposing hidden identities, paths, secrets or counts.

#### Scenario: Another invocation blocks refresh
- **WHEN** explicit refresh is refused by its concurrent-invocation guard
- **THEN** the MCP refusal explains concurrent tool activity and advises retrying when it settles.

### Requirement: Explain busy-driven configuration rollback
When a confirmed write is rolled back because shared refresh is busy, MCP SHALL keep the existing `configuration-refresh-invalid` error code and explain the rollback and actual busy blocker categories under the same disclosure restrictions. Unrelated refresh failures SHALL retain their existing reporting.

#### Scenario: Hidden controller activity causes rollback
- **WHEN** a confirmed write reaches the shared refresh gate and hidden activity blocks refresh
- **THEN** the original configuration is restored and MCP returns `configuration-refresh-invalid` with a safe explanation of the rollback and applicable blocker categories.
