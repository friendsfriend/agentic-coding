## MODIFIED Requirements

### Requirement: Separate Git delivery
Routing, implementation and review SHALL NOT grant Git delivery authority or weaken existing ownership, provenance, authorization, fail-closed Git actions or pending-handoff requirements.

#### Scenario: A verified candidate lacks delivery authorization
- **WHEN** local checks and independent review are complete but required delivery authority or guards are missing
- **THEN** the agent does not finalize delivery and follows any applicable pending-handoff policy
