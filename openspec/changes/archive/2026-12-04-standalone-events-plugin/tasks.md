## 1. Extract and align

- [x] 1.1 Create independent events package with public TUI entrypoint, manifest, frozen lockfile and quality configuration; move renderer, reader and existing functional tests out of agent-tree.
- [x] 1.2 Remove Events mounting/imports from agent-tree and give Events independent plugin and command IDs, with no sibling source/runtime dependencies.
- [x] 1.3 Rename header to Events and place Refresh on its header row using Agents styling, preserving palette access and snapshot semantics.
- [x] 1.4 Query only the open session, validate exact ownership, clear prior rows on navigation, and test exclusion of related sessions and late responses.

## 2. Integrate and verify

- [x] 2.1 Update repository installer/config generation and lightweight functional tests to install/load Events once; include package in workflow checks without editing actual user config.
- [x] 2.2 Update package and repository documentation for independent loading and migration; retain runtime-validation limits.
- [x] 2.3 Run both packages lint/type gates and relevant installer checks. Record full unfiltered test totals/timings for both packages (independent verifier may own suite execution), preserve existing behavior and validate OpenSpec.

## Independent verification evidence

- Coordinator `ses_dbfcdc00bffe0UbdF7KJVCugKJ` reported CLEAN after repair re-review by the original generalist `ses_dbfcd785dffe4EBhalBpAONR4n`: EVT-01 closed, zero open findings (round 1 of 2).
- Unfiltered Agents suite: 8 passed, 0 failed, 2 files, 0.039 s (reused from unchanged inputs).
- Unfiltered Events suite: 2 passed, 0 failed, 1 file, 0.018 s (reused from unchanged inputs).
- Fresh unfiltered Environment MCP suite: 209 passed, 0 failed, 81 files; 17.285 s wall time including build, 17.21 s for Bun tests. This exceeds the 12–15 s target. No clean, valid baseline is available, so the current cost cannot be attributed to this change as a regression.
- Lint and whole-package type checks passed for all three packages. Stow checks, Bash syntax checks, strict OpenSpec validation, and `git diff --check` passed.
- Live OpenCode loading, rendering, and automation-list transport were not tested.
