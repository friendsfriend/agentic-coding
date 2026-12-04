## ADDED Requirements

### Requirement: Independent app inventory and actionable observation results
The Environment sidebar SHALL perform an authorized read-only inventory observation when a session workspace becomes available, independently of receiving any push snapshot or status event. It SHALL retain event-driven reconciliation and explicit refresh without polling. The UI SHALL distinguish controller incompatibility requiring an update, unavailable controller connection or observation, unauthorized workspace, and successfully observed but unknown app state, without exposing raw errors, paths, credentials or other sensitive transport details. Push health SHALL remain independent from observation outcomes. The Environment header, refresh and connection glyphs, apps terminology and command-palette text alternatives SHALL remain available as appropriate.

#### Scenario: No initial push snapshot
- **WHEN** the current workspace resolves but inventory push is unavailable or has not delivered a snapshot
- **THEN** the sidebar performs an authorized inventory read and displays the safe observation independently of push health

#### Scenario: Observation failure versus unknown app state
- **WHEN** the controller rejects the known-valid workspace observation contract, denies access to that workspace, cannot be reached, or successfully returns unverified app state
- **THEN** the sidebar presents distinct safe update, workspace access, connection or unknown-state information respectively, without granting new authority or exposing private details
