## 1. Shipped policy

- [x] 1.1 Shorten materially changed role prompts and decouple ownership, specs, isolation, review and delivery. Align shipped docs and opted-in paths without changing tool access.
- [x] 1.2 Preserve all existing Git guards and provenance; verify on-demand instructions are loadable before any gated action and fail closed otherwise.

## 2. Evidence

- [x] 2.1 Validate static routing and review cases (small, substantial clear/uncertain, spec mandated or useful, isolated without specs, candidate vs adjacent finding, unavailable or unauthorized delivery). Record required local checks and prompt byte counts; no live models/services.

### Static walkthrough

| Input | Expected path traced through shipped policy |
| --- | --- |
| Small, clear and low-risk | Primary owns the edit; applicable checks still run. No default spec, isolation, helper or review panel. |
| Substantial and clear | Primary can own the implementation with a short acceptance brief; size alone does not select specs or delegation. |
| Substantial with a consequential uncertainty | Ask the developer before deciding; neither asking nor resolving it selects delegation or OpenSpec automatically. |
| Repository mandates OpenSpec, or a durable contract benefits from it | Use OpenSpec without requiring a child; missing tooling does not waive a required process. Initialization needs approval. |
| Isolation warranted with no spec requirement | The primary can work in isolation without entering the delegated feature route; only one writer owns the worktree. |
| High-risk candidate defect plus adjacent debt (DW-02) | The generalist returns the candidate defect as a finding and may transmit material debt encountered in necessary context as separate nonblocking advice; no broader audit or repair requirement. |
| Parent or feature workflow cannot load its delivery skill, including on resume (DW-01) | Stop. Report blocker and pending status with the original repository, exact checkout/worktree, full ref, parent and approved tree OIDs, and candidate-bound verification evidence (including archive for feature). Label missing, drifted or uncertain evidence; no staging, re-baselining or downstream action. |
| Checked candidate but absent consent or failed guard | No delivery; retain original evidence and follow the applicable pending-handoff procedure. |

Against `b5bc2b71cf34ade7b322547be00d1e8f7b7b9f9c`, compared the extracted parent procedures and delegated feature-delivery section verbatim: staged ownership, launch target and ledger, local tree/parent/ref guards, squash provenance, reconciliation, exact outgoing graph/lease and review-request identity are retained. Both delivery roles require their procedure before acting, including on resume. Disposable-home linking resolved the three skill names to their worktree files; actual host loading and model adherence were not exercised.

Checks passed: `openspec validate decouple-opencode-workflow --strict`, `git diff --check`, `bash scripts/test-stow.sh`, and `bun test environment-mcp/test/install-config.test.ts` (10 passed). `bun run lint` and `bun run type-check` passed in `environment-mcp` and `opencode/plugin/{agent-tree,events,vim}` using existing local dependencies with matching package and lock files. No full test suite or live validation.

| Changed role prompt (UTF-8 file bytes, including frontmatter) | Before | After |
| --- | ---: | ---: |
| `orchestrator` | 23,212 | 2,082 |
| `openspec-workflow` | 1,198 | 979 |
| `verify-workflow` | 3,895 | 512 |
| **Total** | **28,305** | **3,573** |

DW-01/DW-02 repair: refreshed the static walkthrough, strict OpenSpec validation
and diff check. Package lint/type evidence above is unchanged by the prompt-only repair.
