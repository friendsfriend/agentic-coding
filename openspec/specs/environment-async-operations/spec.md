# environment-async-operations Specification

## Purpose

Let agents continue useful work while builds, tests and application starts run, by
providing durable asynchronous operations with protocol-native completion push
events and negotiated official Tasks support. Non-Tasks clients receive ordinary
durable receipts; existing execution authority, idempotency, ownership and
synchronous consumer behavior are preserved.

## Requirements

### Requirement: Durable asynchronous execution
The server SHALL provide immediate durable handles for asynchronous builds, tests and starts through the existing capability registry. Admission, authority, frozen plans, content-bound idempotency and existing conflict guards SHALL remain intact. Disconnect SHALL NOT cancel admitted work or cause re-execution. Independent operations SHALL be able to progress without blocking the agent.

#### Scenario: Background build and retry
- **WHEN** an authorized client submits an asynchronous build and repeats its idempotent request while it runs
- **THEN** the server promptly returns the same durable operation identity without duplicate dispatch and exposes its eventual success or failure for authoritative retrieval

### Requirement: Negotiated official Tasks
The server SHALL advertise and implement the official Tasks extension for supported long-running calls and return conforming task handles only to clients declaring support. It SHALL provide required task retrieval, update and cooperative cancellation behavior with owner-scoped access, retained terminal results and immutable terminal states. Clients without Tasks support SHALL have an ordinary tool-result asynchronous receipt path without task-shaped surprises or breaking existing synchronous consumers.

#### Scenario: Task-aware and legacy callers
- **WHEN** opted-in and non-opted-in clients submit supported asynchronous operations
- **THEN** each receives a supported response shape and can retrieve its own authoritative terminal outcome

#### Scenario: Cancellation and ownership
- **WHEN** a caller cancels an owned task or requests another principal's task
- **THEN** cancellation never grants borrowed/shared cleanup authority and cross-owner access is refused without disclosing task contents

### Requirement: Operation completion push events
The server SHALL expose the official Events extension with push delivery for terminal operation outcomes, discoverable schemas, sanitized payloads, stable event IDs and bounded resumable history. Terminal state and event publication SHALL be durably consistent. Success, execution failure and cancellation SHALL be distinguishable. A start operation SHALL complete when startup/readiness settles rather than when the long-lived application exits.

#### Scenario: Success and failure notification
- **WHEN** subscribed build or start operations settle successfully or unsuccessfully
- **THEN** push events identify the terminal outcome and authoritative operation/task handle without secrets or raw untrusted logs

#### Scenario: Fast completion and reconnect
- **WHEN** an operation finishes before a stream is established or a client reconnects with its retained replay position
- **THEN** completion remains retrievable without repeating execution and replay supplies stable IDs or explicitly reports a history gap

### Requirement: Authorized bounded transport support
Task and event requests SHALL preserve authenticated client/scope boundaries through HTTP and the stdio bridge. Event authorization SHALL be checked at subscription and delivery, invalid filters SHALL be refused, and subscriptions/buffers/history SHALL be bounded and released on disconnect. The bridge SHALL NOT create execution state or reveal credentials. Unsupported delivery modes SHALL NOT be advertised.

#### Scenario: Cross-client subscription and bridge lifecycle
- **WHEN** a bridge client subscribes to owned operations then disconnects, or attempts access to another principal's operations
- **THEN** owned events are forwarded only while authorized, stream resources are released without cancelling execution, and cross-owner requests are refused

### Requirement: Honest OpenCode wake-up workflow
Documentation SHALL explain push event automation registration, a race-safe subscription/submission order, parallel work, terminal event handling and authoritative result retrieval using verified host contracts. It SHALL state protocol requirements, uncertain Tasks support and verification limits. Implementation SHALL NOT modify real host automation configuration or claim end-to-end wake-up without evidence.

#### Scenario: OpenCode without native Tasks
- **WHEN** an OpenCode agent uses the documented async operation and event watch route
- **THEN** no native Tasks support or agent polling loop is required, and completion data directs the host-triggered turn to the authoritative operation receipt
