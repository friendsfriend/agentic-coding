## ADDED Requirements

### Requirement: Crash-safe exclusive controller state
The controller SHALL acquire exclusive ownership of private local journal state before opening or recovering the journal, and retain ownership until journal shutdown. Abrupt loss of a new-protocol owner SHALL release ownership without operator intervention. Startup MUST fail closed with safe guidance on contention or invalid or ambiguous lock state. It MUST NOT treat lock recovery as authority over any saved runtime resource.

#### Scenario: Live contenders cannot share state
- **WHEN** controllers contend for the same private local journal state
- **THEN** at most one opens the journal at a time, and refusal or release by a previous contender does not disturb the current owner

#### Scenario: Abrupt owner exit releases ownership
- **WHEN** a new-protocol owner exits abruptly and leaves its lock artifacts
- **THEN** the next controller can acquire the same valid state without lock cleanup and run existing journal recovery without adopting saved runtime processes

#### Scenario: Legacy ownership cannot be inferred
- **WHEN** a legacy lock directory or unknown lock artifact occupies the reservation name
- **THEN** the controller does not reclaim or alter it and reports safe next steps, and a live new-protocol controller also excludes attempts using the legacy reservation protocol
