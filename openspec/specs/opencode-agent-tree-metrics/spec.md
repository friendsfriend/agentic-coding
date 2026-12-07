# OpenCode Agent Tree Metrics

## Purpose
Show observed runtime metrics in the native OpenCode agent-tree sidebar while preserving navigation.

## Requirements

### Requirement: Observed running duration
The native OpenCode agent-tree sidebar SHALL show a second line per agent containing observed active duration, latest measured generation rate, and model. Duration SHALL exclude idle gaps and SHALL NOT imply knowledge of unobserved execution history.

#### Scenario: Running, idle, and resumed
- **WHEN** the sidebar observes a session running, then idle, then running again
- **THEN** elapsed active time SHALL advance only during observed running intervals.

### Requirement: Model-associated measured generation
The sidebar SHALL show latest sampled output tokens/s only from final output usage and the observed first-token-to-stream-end window for the same eligible model step. Eligibility requires a complete host-observed text-stream event sequence with usable timing and usage and no host-reported tool activity; tool-affected or uncertain steps SHALL NOT produce a sample. The metric SHALL exclude post-stream tool settlement and SHALL NOT claim to isolate model computation from opaque provider latency. It SHALL identify the rate as a latest sample rather than live throughput and SHALL display placeholders when evidence is unavailable. The model SHALL use its available display name with model ID fallback; an old sample SHALL NOT be presented as belonging to a different model.

#### Scenario: Completed generation followed by a model switch
- **WHEN** valid timing and usage arrive for a step and the agent later switches models
- **THEN** the rate SHALL update when measurable and SHALL NOT be attributed to the new model.

#### Scenario: Missing observations
- **WHEN** generation timing or final output usage is missing
- **THEN** the sidebar SHALL NOT fabricate a new rate.

#### Scenario: Explicit selection conflicts with the effective model
- **WHEN** an observed step uses a different model from the observed explicit selection, whether the selection occurred during preparation or the request resolved to a different model
- **THEN** the sidebar SHALL show the evidenced effective model while the step is active and return to the explicitly selected model on settlement. It SHALL show `—` when no eligible sample matches the displayed model, even if the other model produced a valid sample.

#### Scenario: No explicit selection observed
- **WHEN** the host resolves a model different from the configured model and no explicit selection has been observed
- **THEN** the sidebar SHALL retain the resolved model and its eligible sample after settlement.

### Requirement: Bounded two-line navigation
The sidebar SHALL preserve existing filters, ancestry, click and keyboard navigation with bounded scrolling measured in terminal lines. The metrics SHALL use bounded observation without new polling or per-agent fetch amplification.

#### Scenario: Moving selection in an overflowing tree
- **WHEN** keyboard navigation moves to an entry outside the viewport
- **THEN** scrolling SHALL reveal both lines of the selected entry without losing the existing session target.
