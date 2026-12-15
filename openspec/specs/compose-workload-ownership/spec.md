# Compose Workload Ownership

## Purpose

Define how the controller groups v2 Compose workloads while limiting admission, discovery, and lifecycle operations to verified workload resources.

## Requirements

### Requirement: Shared v2 Compose grouping
The controller SHALL assign v2 Compose workloads to `environment-mcp` across apps and linked worktrees. It SHALL preserve worktree source selection and immutable launch image identity while reporting shared project grouping as not worktree resource isolation.

#### Scenario: Apps from different workspaces share a group
- **WHEN** a frontend runs from its primary checkout and a backend runs from a linked worktree
- **THEN** both v2 workloads use the same Compose project without a worktree project suffix
- **AND** their sources and recorded build image identities remain tied to their selected workspaces

### Requirement: Workload-scoped admission and discovery
The controller SHALL permit an independent Docker workload inside a populated shared project when shared-network reuse is verified non-mutating, but SHALL refuse pre-existing requested-workload containers or unknown workload absence before startup. Its observed service set MUST cover every service the start can create, including supported implicit dependencies, or the controller SHALL refuse unsupported selection before dispatch. These startup guarantees assume no independent Docker/Compose caller concurrently mutates the project; the user explicitly accepts the external check/start race. The controller SHALL document this boundary and SHALL continue to serialize its own mutations and limit claimed ownership to verified invocation-tagged identities.

#### Scenario: Independent app starts without adopting its sibling
- **WHEN** one app already owns a healthy container and a second Docker app with disjoint services and verified non-mutating network reuse starts in the same project
- **THEN** the second app can complete launch
- **AND** its owned resources, readiness and image verification exclude the first app's containers

#### Scenario: Existing service is not adoption authority
- **WHEN** preflight observes a requested workload service already has a running or stopped container, including one owned by another scope or worktree
- **THEN** launch refuses before invoking Compose startup
- **AND** no pre-existing container is adopted or stopped

#### Scenario: Dependencies are within the ownership boundary
- **WHEN** a selected service can cause Compose to start an additional dependency
- **THEN** the dependency is included in verified observation and ownership, or unsupported selection refuses before startup
- **AND** unrelated project services are never included merely because they share the project

### Requirement: Exact lifecycle ownership under shared grouping
The controller SHALL attribute successful and partially failed starts only to verified workload container identities. Stop, logs, readiness and replacement SHALL use exact live owned resources and SHALL NOT remove or adopt sibling workloads. Unknown post-start identity SHALL retain uncertainty instead of granting unrelated cleanup authority. The controller SHALL retain project mutation arbitration to prevent competing MCP starts from racing discovery. Successful startup SHALL release the project reservation after exact ownership, image verification when applicable, and startup mutations settle, before read-only readiness polling. The instance transition SHALL remain held through readiness and settlement. Post-readiness shared-service registration and launch rollback SHALL reenter project arbitration when the startup reservation has already been released.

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
- **THEN** it retains that reservation until the new workload is verified and startup mutations settle, or until pre-readiness failure and cleanup settle
- **AND** other controller operations may prepare and build but cannot start in that project while the replacement holds the reservation

#### Scenario: A queued start is cancelled
- **WHEN** an issued operation is cancelled or its scope shuts down while waiting for the project reservation
- **THEN** it leaves the queue without invoking Compose startup
- **AND** later operations can proceed when the active reservation is released

#### Scenario: A disjoint workload starts during readiness
- **WHEN** a Compose launch or direct execution is polling readiness after verified startup
- **THEN** a queued disjoint workload can start in the same project before the first operation settles
- **AND** same-instance operations remain fenced and neither workload claims or probes the other's containers

#### Scenario: Readiness fails after project release
- **WHEN** launch readiness fails after releasing the project reservation
- **THEN** rollback reenters arbitration and cleans up only exactly owned resources of the failing launch
- **AND** uncertainty remains visible if cleanup cannot be confirmed

#### Scenario: A dependency is pending shared-service registration
- **WHEN** a dependent tries to dispatch while the controller is starting its shared service and registration has not settled
- **THEN** the dependent cannot start without the shared-service lease
- **AND** retry after successful registration can obtain the lease

### Requirement: Provider-consistent service attribution
Docker and Podman observations SHALL honor the same workload service boundary, including stopped containers. A provider that cannot verify identities SHALL refuse safely instead of treating all project containers as the workload.

#### Scenario: Provider listing includes project siblings
- **WHEN** a provider returns project-wide identities despite requested service selection
- **THEN** verified service membership excludes unrelated containers before ownership decisions
- **AND** unknown membership does not silently prove workload absence

### Requirement: Explicit local-use concurrency limitation
The controller SHALL document that Compose startup is not protected against independent local Docker/Compose mutations after preflight. It SHALL NOT represent loopback-only MCP access as eliminating that race. MCP-to-MCP project fencing and exact ownership SHALL remain enforced.

#### Scenario: Operator uses the shared local project
- **WHEN** an operator launches a Docker workload through MCP
- **THEN** documentation requires avoiding independent mutations of that project until the launch settles
- **AND** an external caller racing that boundary is an explicitly accepted limitation rather than a claimed isolation guarantee

### Requirement: Non-mutating shared resource reuse
Before Docker startup the controller SHALL establish that required existing networks can be reused without reconciliation and are compatible with the requested configuration. It SHALL refuse unsafe or unverified shared resource reuse before dispatch. Podman startup into a populated shared project SHALL refuse before dispatch until an equally safe path is implemented. Unsupported provider versions or network semantics SHALL fail closed.

#### Scenario: Compatible existing Docker network
- **WHEN** a frontend joins the shared project using a compatible existing default network
- **THEN** startup uses that exact network through a non-reconciling path
- **AND** containers already using that network are not replaced or disconnected

#### Scenario: Incompatible or unverified network
- **WHEN** a Docker workload would change a network used by existing apps or its reuse safety cannot be established
- **THEN** startup refuses before invoking Compose up
- **AND** sibling containers and networks are untouched

#### Scenario: Populated Podman project
- **WHEN** a Podman workload attempts startup in a project that already contains containers
- **THEN** the controller refuses before invoking Compose up
- **AND** no project-wide reconciliation or teardown occurs
