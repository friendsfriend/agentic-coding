## MODIFIED Requirements

### Requirement: Exact lifecycle ownership under shared grouping
The controller SHALL attribute successful and partially failed starts only to verified workload container identities. Stop, logs, readiness and replacement SHALL use exact live owned resources and SHALL NOT remove or adopt sibling workloads. Unknown post-start identity SHALL retain uncertainty instead of granting unrelated cleanup authority. The controller SHALL retain project mutation arbitration to prevent competing MCP starts from racing discovery.

#### Scenario: Failed startup cannot claim sibling containers
- **WHEN** a start fails after creating part of its workload while unrelated containers exist in the project
- **THEN** only attributable newly created workload containers enter its receipt and owned ledger
- **AND** cleanup leaves siblings untouched

#### Scenario: Replacement and stop are confined to the instance
- **WHEN** an owning client replaces or stops one app in a project shared with another app
- **THEN** only that instance's owned containers are stopped
- **AND** the sibling remains owned and running

#### Scenario: Independent Compose starts share one startup queue
- **WHEN** independent apps launch in the same provider/socket/project namespace
- **THEN** their preparation and builds can overlap
- **AND** ready-to-start operations, including direct execution, queue in arrival order before fresh startup safety checks and startup dispatch
- **AND** existing same-instance and foreign workload conflicts still refuse

#### Scenario: An owned Compose replacement keeps the vacated workload fenced
- **WHEN** an owned Compose replacement takes the project reservation and stops its previous workload
- **THEN** it retains that reservation until startup and cleanup settle or the replacement exits early
- **AND** other controller operations may prepare and build but cannot start in that project while the replacement holds the reservation

#### Scenario: A queued start is cancelled
- **WHEN** an issued operation is cancelled or its scope shuts down while waiting for the project reservation
- **THEN** it leaves the queue without invoking Compose startup
- **AND** later operations can proceed when the active reservation is released
