# Launch Image Reuse

## Purpose

Define when deterministic Docker launches may skip preparation and builds by reusing explicitly bound, verified local images.

## Requirements

### Requirement: Explicit deterministic launch image equivalence

The controller SHALL consider reuse only for explicitly configured deterministic Docker launches with immutable output bindings, preparation and build inputs independent of secrets, and builds on the run socket. Compose SHALL have an explicit service binding for every tracked build output; container-run SHALL have an explicit image output binding. A trusted operator-configured, bounded key program in the frozen execution workspace SHALL provide an opaque SHA-256 digest covering all effective inputs. Git HEAD alone SHALL NOT establish equivalence.

#### Scenario: An eligible launch repeats unchanged

- **GIVEN** a prior build completed with the same valid key before and after preparation and builds
- **AND** all exact built IDs were verified locally on the configured Docker runtime and the proof is current within the same authenticated scope, app, target, workspace and runtime
- **WHEN** another launch requests the same build equivalence without a rebuild bypass and the exact IDs are verified again
- **THEN** it skips both prepare and build, binds the recorded immutable ID without pulling, and marks reused artifacts in the receipt

#### Scenario: An unchanged Compose launch starts normally

- **GIVEN** an eligible cached Compose launch with verified immutable IDs covering every tracked build output and one or more services without bindings
- **WHEN** another launch hits that proof
- **THEN** it uses the usual Compose startup and ownership checks, binds each exact app image without pulling or building, and verifies the image ID of each created container for a bound service before reporting successful startup
- **AND** unbound services keep ordinary Compose image and pull behavior and are not represented in the image proof or as reused artifacts
- **AND** per-service environment references are resolved by ordinary startup without entering the key producer or cache

#### Scenario: Equivalence cannot be established

- **WHEN** a launch has no current proof, explicitly requests a rebuild, has an ineligible shape, has a failed or changed key, or any required exact ID cannot be verified
- **THEN** the launch uses ordinary prepare and build behavior
- **AND** failed or unverifiable builds and observably changed inputs SHALL NOT produce a reuse proof

#### Scenario: Configuration or proof changes during verification

- **WHEN** configuration changes during admission or a proof is invalidated or expires before verification finishes
- **THEN** the launch uses ordinary prepare and build behavior
- **AND** a launch admitted against an earlier configuration SHALL NOT publish proof for the new configuration

#### Scenario: A request is replayed

- **WHEN** the same authenticated launch request is replayed
- **THEN** it returns the original operation and receipt without rechecking equivalence or performing new runtime work
