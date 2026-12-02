# Native reviewer design and prompt research

Research snapshot: **2026-12-01**. This is a source-informed design, not a claim
that the exact prompts or roster have been benchmarked or are universally best.
Only the native definitions under `opencode/` are changed; the other harnesses
in this repository are not part of this policy.

## Decision

One **mandatory holistic generalist** plus **zero or more optional specialists**,
selected by the review orchestrator (`verify-workflow`) for concrete risks in the
change. No fixed panel, no specialist quota, no automatic OpenSpec specialist.

The generalist owns the full feature diff, requirements (including OpenSpec
artifacts), integration and test adequacy. A specialist deepens an evidenced risk
question; it does not take that concern away from the generalist. The orchestrator
records each selection's reason and paths. Generalist-only is a valid review.

All launched reviewers finish before adjudication/repair handoff. The coordinator
checks evidence and merges root-cause duplicates; agreement is not a prerequisite
for accepting a unique finding. The original implementation session repairs
accepted findings. The caller resumes the same coordinator, which resumes the
original generalist and affected specialists with the repair delta and stable
finding ledger. Initial whole-change coverage plus incremental repair/regression
coverage replaces repeated fresh whole-feature reviews; there is no automatic
fresh final reviewer. Scope expansion is explicit, new specialists need a new risk,
and replacements are reserved for failed/unavailable sessions with recorded reasons.
Reviewer continuity preserves their initial findings without accepting implementer
self-certification. Two repair rounds bound the default cycle; automatic progress
does not authorize indefinite repetition, and extensions must be explicitly bounded.
Repeated root-cause failures return for a design decision.

## Source register: actual inspectable prompts

The GitHub links below pin the source snapshot used for this design. We read the
source prompts, not just vendor summaries. These are design examples, not proof
that their exact wording outperforms alternatives.

1. **OpenAI Codex review-agent skill**
   ([source](https://github.com/openai/codex/blob/9a8b299471fb645d2c2b6d6191d465bdfe4642e3/codex-rs/skills/src/assets/samples/review-agent/SKILL.md)).
   Read-only, defect-first review; whole diff; real tests/callers; introduced,
   actionable defects; empty result allowed. Main basis for the generalist.
2. **OpenAI Codex review rubric**
   ([source](https://github.com/openai/codex/blob/9a8b299471fb645d2c2b6d6191d465bdfe4642e3/codex-rs/prompts/templates/review/rubric.md)).
   Concrete affected consumers, no unstated assumptions, intentional-change
   checks, concise changed-line citations, distinct issue priorities. We retain
   those mechanics, not an absolute claim that a patch is bug-free or a numeric
   confidence score as a gate.
3. **Anthropic PR-review-toolkit code reviewer**
   ([source](https://github.com/anthropics/claude-plugins-official/blob/d9e78ca5fbf5333a08959c6a0f0ae8cdda83c938/plugins/pr-review-toolkit/agents/code-reviewer.md)).
   Project rules, explicit scope, general bug screening and filtering. Its sample
   confidence scale mixes impact and certainty; our contract separates these and
   requires a demonstrable failure path instead of an arbitrary score threshold.
4. **Anthropic security-review command**
   ([source](https://github.com/anthropics/claude-code-security-review/blob/0c6a49f1fa56a1d472575da86a94dbc1edb78eda/.claude/commands/security-review.md)).
   Trust/data-flow analysis, attacker scenario, exploitability and separate
   false-positive challenge. Its filtering explicitly permits validation by
   reading code, without exploit execution. We do NOT copy its blanket exclusions
   (DoS, prompt injection, memory-safe languages), universal trust in CLI/env
   inputs, or instructions to explore the whole repository and spawn validators.
5. **Every Compound Engineering correctness reviewer**
   ([source](https://github.com/EveryInc/compound-engineering-plugin/blob/fee989473c030702c76a8e3e9df69f06cf49fb85/skills/ce-code-review/references/personas/correctness-reviewer.md)).
   Mental execution, sentinel meanings, reachable consumers, lifecycle writers
   and contradictory state transitions. We keep concrete traces, not broad
   repository investigation without an assigned question.
6. **Every frontend-races reviewer**
   ([source](https://github.com/EveryInc/compound-engineering-plugin/blob/fee989473c030702c76a8e3e9df69f06cf49fb85/skills/ce-code-review/references/personas/frontend-races-reviewer.md)).
   Cleanup, stale work, overlapping interactions and effect exit paths. We
   generalize these invariants to backend jobs/processes as well as frontend
   lifecycles, and require an actual violated invariant rather than treating
   every timer or callback as a race.
7. **Every API-contract reviewer**
   ([source](https://github.com/EveryInc/compound-engineering-plugin/blob/fee989473c030702c76a8e3e9df69f06cf49fb85/skills/ce-code-review/references/personas/api-contract-reviewer.md)).
   Old consumers, return/input shape, error contracts and sentinel overloads. We
   require an existing supported consumer/contract, not hypothetical dependence
   on all observable behavior or compulsory version bumps.
8. **Every data-migration reviewer**
   ([source](https://github.com/EveryInc/compound-engineering-plugin/blob/fee989473c030702c76a8e3e9df69f06cf49fb85/skills/ce-code-review/references/personas/data-migration-reviewer.md)).
   Old data/new readers, deploy windows, mapping correctness and expand/contract.
   We combine this with compatibility because both ask whether existing state
   survives a transition. We do not copy live SQL verification, migration
   execution, destructive Git commands or Rails-specific assumptions.
9. **Every performance reviewer**
   ([source](https://github.com/EveryInc/compound-engineering-plugin/blob/fee989473c030702c76a8e3e9df69f06cf49fb85/skills/ce-code-review/references/personas/performance-reviewer.md)).
   N+1, input-dependent growth, blocking work and real scale versus hypothetical
   micro-optimization. We require code-proven amplification or documented scale,
   not benchmarks. We do not assume performance defects are low-impact or that
   cold paths can never matter.
10. **Anthropic silent-failure hunter**
    ([source](https://github.com/anthropics/claude-plugins-official/blob/d9e78ca5fbf5333a08959c6a0f0ae8cdda83c938/plugins/pr-review-toolkit/agents/silent-failure-hunter.md)).
    Useful prompts about fallback, propagation and errors mistaken for success.
    We reject its universal "zero tolerance"/critical-severity treatment of broad
    catches or missing logging and its project-specific logging prescriptions.
    Reliability findings need an observable broken outcome.

## Supporting evidence and standards

11. **GitHub, More agents, fewer blind spots (2026-11-30)**
    ([article](https://github.blog/ai-and-ml/github-copilot/more-agents-fewer-blind-spots-inside-github-copilot-code-review/)).
    Independent attempts and complementary models can improve review; aggregation
    and diminishing returns matter. Its current ensembles use the same prompt,
    so this does not prove a particular specialist taxonomy or count.
12. **Kodus CodeReviewBench (runs 2026-11-07 to 09)**
    ([method](https://codereviewbench.com/llms.txt),
    [data](https://codereviewbench.com/api/leaderboard.json)).
    Direct generalist versus generalist-plus-nine-lenses comparison: often more
    recall, often less precision and higher cost. Small 30-PR, single-run vendor
    benchmark; not equal inference budget. Supports optional, accountable lenses,
    not automatically launching all of them.
13. **OpenCodeReview (2026-08)**
    ([paper](https://arxiv.org/abs/2608.09290)).
    Bounded dispatch/retrieval and independent falsification motivate our explicit
    assignments and counterevidence step. Multiple interventions change together;
    this is not isolated proof of any one wording choice.
14. **Google Engineering Practices, What to look for in review**
    ([guide](https://google.github.io/eng-practices/review/reviewer/looking-for.html)).
    Holistic design/functionality, real tests, every assigned line and relevant
    context. Supports deeper expertise for concurrency/security/accessibility.
    Durable human-review guidance, not a recent LLM experiment. We do not import
    its optional demos/runtime validation into this static-only workflow.
15. **W3C WCAG 2.2 quick reference**
    ([standard reference](https://www.w3.org/WAI/WCAG22/quickref/)).
    Keyboard operation, focus, programmatic names/roles, errors and status
    messages ground the accessibility lens. Source review cannot certify full
    accessibility; rendered/assistive-technology checks stay evidence limits.
16. **Amazon Builders' Library, Timeouts, retries and backoff (2019)**
    ([article](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)).
    Durable reliability rationale: timeouts do not undo side effects, retries can
    duplicate work or multiply load, ownership and idempotency matter. This is
    technical grounding, not current-model prompt-performance evidence.

## Selected roster and implementation

| Role | Why it merits a separate optional pass | Prompt |
| --- | --- | --- |
| **Generalist (mandatory)** | Whole-change behavior, intent, integration and useful tests cannot be left between silos | `skills/generalist-verifier/SKILL.md` |
| Security | Attacker capability, authority and input-to-sink reasoning | `skills/security-verifier/SKILL.md` |
| Reliability | State owners, independent actors, failure sequences, retries and cleanup | `skills/reliability-verifier/SKILL.md` |
| Compatibility/data | Existing supported consumers and stored shapes across a transition | `skills/compatibility-verifier/SKILL.md` |
| Performance/resources | Work amplification and lifetime/bound analysis | `skills/performance-verifier/SKILL.md` |
| Accessibility/interaction | Keyboard, focus and assistive semantics require a different user perspective | `skills/accessibility-verifier/SKILL.md` |

Examples, not mandatory routing rules:

- Documentation-only behavior correction: generalist only.
- Authentication change: generalist; security if a concrete boundary changes.
- Persisted job-format change with retry/cancellation changes: generalist,
  compatibility and reliability with distinct questions.
- Custom modal/keybinding change: generalist; accessibility for keyboard/focus
  semantics, reliability only if overlapping async work adds a separate risk.

No dedicated style, language, architecture, test-coverage or OpenSpec slot by
default. Their material defects remain in the generalist's remit. Architecture
is not an excuse for preference-only redesign. Tests are assessed through the
product behavior they protect, not missing-line-count coverage. Extra formal
spec review is not necessary just because the artifacts exist.

Existing `code-quality-verifier`, `concurrency-verifier`, `migration-verifier` and
`openspec-verifier` definitions remain for explicit standalone callers, outside
the new automatic roster. They do not satisfy the mandatory generalist gate.
New role names describe responsibility rather than preserving the old taxonomy.

## Prompt engineering decisions

- A shared `static-review` skill supplies scope, allowed execution, finding
  admission, severity and output rules. Each role adds a small procedure/lens.
  Thin agent files load both; no giant persona prompt or repository-specific
  assumptions copied from upstream examples.
- Admission requires **contract -> reachable trigger -> changed failure path ->
  observable impact -> counterevidence check**. This is a synthesis, not a quoted
  standard or an empirically validated scoring formula.
- No theatrical "elite", "zero tolerance" or incentives to find something.
  PASS is valid, including for a specialist selected for a risk that proves safe.
- Conditional failures are admissible when conditions are code-evidenced. Avoid
  both speculative races and a blanket rule excluding all input-dependent bugs.
- Severity and evidence certainty stay separate. No numeric confidence theater,
  fixed finding quota, majority-vote acceptance or forced exhaustion of tool calls.
- Whole-diff generalist coverage; specialists get bounded risk questions. Relevant
  context can cross a directory, but does not expand the finding boundary.
- No runtime investigation or documentation browsing during verification. Only
  explicitly assigned local test/quality commands are execution exceptions.
  Research links explain the design; reviewers do not fetch them on every run.
- PASS/FINDINGS/BLOCKED leaf results are distinct from the coordinator's gate.
  CLEAN needs the mandatory generalist, every selected review and required check
  evidence. It never asserts runtime acceptance or freedom from all defects.

## Validation and remaining uncertainty

The definitions can be checked for valid frontmatter, referenced local agents and
skills, and contradictory routing text without running models or environments.
These are authoring checks, not behavioral validation of an LLM.

No live review pilot or paid/model-backed comparison is part of this change.
Instruction restrictions are not a permission sandbox. Before claiming speed or
quality improvements, compare representative real reviews: time to consolidated
verdict, unique accepted defects per role, rejected findings, repeated work and
material misses. Revisit the roster/prompts as models change. No automatic test
coverage is deleted or replaced by this policy.
