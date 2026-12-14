## Context

Launch already records immutable Docker build IDs and binds them to the run. The controller can treat reuse as an optimization before prepare without changing admission, dependency checks, replacement, run readiness, or cleanup.

## Goals / Non-Goals

Skip preparation and builds together when a trusted equivalence producer and Docker both establish a hit, including for Compose targets with an explicit service binding for every tracked build output. Keep ordinary launch authoritative on a miss. Reuse does not change service management, scheduling, credential handling, installation, or live app configuration.

## Decisions

- An operator-configured absolute executable, `launch.reuse.program`, runs without arguments or configured environment variables, in the frozen execution workspace. It has a three-second timeout and emits one lowercase `sha256:` digest on stdout, optionally followed by a newline. Output is never included in receipts, diagnostics, or logs. It is trusted operator code; the controller does not infer a key from Git or decide if the program covers all build inputs.
- The program must be read-only, cheap and non-secret. Its digest must cover all inputs affecting preparation and images, including dirty and untracked files, external inputs, toolchains and immutable base images. Prepare must have no necessary side effects on the run beyond its contribution to the images. Operators must keep inputs stable during each launch; pre/post checks detect observable changes and cannot detect a change reverted between samples. Builds with declared secrets or prepare secret references are ineligible; operator opt-in also asserts no implicit secret dependency or hidden mutable input.
- Support Docker Compose with an explicit service binding for each tracked build output and Docker container-run with an explicit output binding and no configured run environment. Both require all builds on the run socket and optional command preparation without secret references. Runner process environment references are ineligible because they may change how Docker is invoked; Compose per-service references remain eligible because they affect only the service's run environment. Ineligible shapes still launch normally. Only exact IDs proven by read-only Docker inspect may be cached or reused. Compose retains its existing global no-build flag and app-only no-pull image overrides, including preflight, ownership and post-start image verification for bound services. Unbound services retain their normal image and pull behavior, and their image IDs are outside the proof. Per-service references never enter the key producer or cache. Container-run explicitly disables pulling when reusing an ID. An image deleted after verification can still cause normal run failure; no retry is attempted after run starts.
- Keep bounded controller-memory proofs keyed by authenticated principal/scope, app, target, checkout, workspace and socket. Clear them on config refresh; expiry and restart cause misses. Record only non-secret digests and immutable IDs. `rebuild: true` bypasses and invalidates the slot, but a newly proven build can refill it.
- Receipt artifact provenance marks reuse without changing build steps, timing fields or replay identity for legacy requests. An explicit rebuild has distinct request identity. Target duplication omits the operator-specific opt-in.

## Risks / Trade-offs

Trusting an operator's equivalence claim is necessary to support heterogeneous preparation and Docker inputs; incorrect or side-effecting producers are outside this contract. The controller observes rather than snapshots source. Local fake-backed tests do not establish live Compose, Docker, or app-specific integration compatibility.
