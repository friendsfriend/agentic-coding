# Test performance and coverage boundaries

Run the complete package suite with `bun run test`; this also discovers the
OpenCode adapter tests in `opencode-plugin/test/`. Do not add a separately run
adapter test count to this total. Build, lint and whole-project type-check remain
required, independent gates.

## December 2026 rule-test conversion

Baseline: main at `383dffb`, Bun 1.4.5 on the local macOS development machine.
The complete unfiltered suite passed **194 tests across 75 files in 42.92 s**.
An earlier review run at a different revision passed 195 tests in 38.79 s;
the shared-Compose safety change intervened, so it is not the comparison base.

First-pass verification: **197 tests across 76 files, 0 failures, 35.54 s**.
The first after run took 33.58 s with the same test count and no failures; a
readiness failure guard in the crash fixture was then tightened before this
final run.
No exclusions, test concurrency changes, retries, timeout increases or shortened
production deadlines were used. This remains above the 12–15 s review budget;
it is not a new accepted performance target.

| File | Before (s) | After (s) |
| --- | ---: | ---: |
| `test/idle-closure-server.test.ts` | 2.943 | Converted below |
| `test/idle-scope.test.ts` | 0.007 | 0.078 |
| `test/launch.test.ts` | 2.663 | 1.220 |
| `test/launch-rules.test.ts` | — | <0.001 |
| `test/runtime-executor.test.ts` | 2.190 | 1.900 |
| `test/runtime-commands.test.ts` | — | 0.001 |
| `test/git-actions.test.ts` (unchanged) | 8.363 | 7.446 |

The changed scenarios account for approximately 4.6 s of reduction. The full
suite improved by 7.38 s (17%), but unchanged files also varied materially. These are
single local runs, not controlled benchmark averages; background machine load was
not controlled. Do not attribute the entire wall-time difference to the changes.
The build is invoked by `bun run test`; the durations above are Bun's test-runner
totals, not a separately measured build/install/lint/type-check wall time.

JUnit reports were saved outside the repository in the session temporary
directory as `environment-test-before-383dffb.xml`,
`environment-test-after.xml` and `environment-test-final.xml`. They contain
per-file and per-case timings.

### Preserved guarantees and explicit trade-offs

- **Idle cleanup:** `idle-scope.test.ts` now advances the reaper's existing
  injected clock and runs a tick. It verifies active-to-closed transition,
  observation without reopening, and successful execution through a fresh scope
  while retaining historical lookup. The standalone HTTP idle-timer scenario was
  removed. Actual `setInterval` scheduling and its wiring to the live HTTP server
  are no longer asserted automatically; review that wiring manually when it
  changes. No production timer or injection seam was added for this conversion.
- **Launch:** `launch-rules.test.ts` tests the production artifact verifier and
  receipt serializer directly. The Git-backed scenario retains two-worktree
  immutable-build isolation, request replay, build failure without dispatch and
  replica-mismatch cleanup. It no longer launches another full workflow just to
  repeat a single-container mismatch, missing image identity or output-size rule.
- **Runtime commands:** production argv builders own provider socket prefixes,
  private build-file references, loopback ports, telemetry mounts and secret-name
  arguments. Direct tests cover these rules and refusal of conflicting inputs.
  One fake-binary build scenario retains Podman selection, image-ID parsing and
  private-directory cleanup. Compose resource safety and Helm/network adapter
  scenarios remain. The removed container argv scenario's direct assertion of
  container-run stdout-to-ID parsing is no longer automatic; review that simple
  adapter plumbing manually when it changes. Pure argv tests and fake binaries
  do not prove live Docker or Podman compatibility.
- **Controller crash:** the process fixture signals readiness through a Unix
  socket; EOF observes application cleanup after the controller exits. No PID-file
  polling, iteration count or sleeping for PID disappearance remains. The fixture
  retains its connection for its whole lifetime; the test does not assert an
  instantaneous OS PID-reaping order.

## Second pass: Git boundaries and pure rules

The first-pass tree was committed as `bd90fc0` while the second pass was in
progress; its recorded 35.54 s / 197-test run is the comparison baseline. The
complete second-pass suite passed **196 tests across 78 files, 0 failures, in
31.26 s** on the same local setup. The first-pass implementation was not reverted
or restaged as part of this pass.

| File | Before (s) | After (s) |
| --- | ---: | ---: |
| `test/git-actions.test.ts` | 7.446 | 2.883 |
| `test/git-write-rules.test.ts` | — | <0.001 |
| `test/git-presentation.test.ts` | — | 0.001 |
| `test/runtime-executor.test.ts` (unchanged) | 1.900 | 1.935 |
| `test/launch-lease.test.ts` (unchanged) | 2.048 | 2.213 |
| `test/environment.test.ts` (unchanged) | 2.262 | 2.212 |
| `test/shared-server.test.ts` (unchanged) | 1.960 | 1.955 |

Git test time fell by approximately 4.56 s, with negligible new rule-test cost.
The complete suite fell by 4.28 s (12%); unchanged files offset some of that
saving. Relative to the original 42.92 s baseline, total time is down 27%.
Single-run timing and uncontrolled background load still limit the comparison;
the 12–15 s budget has **not** been met. The complete JUnit report is saved beside
the previous reports as `environment-test-git-pass.xml`.

### Preserved guarantees and explicit trade-offs

- Seven real-Git scenarios retain confirmed writes and no write on preview,
  immutable replay/request-conflict refusal, selected-path commit/amend isolation,
  stage/unstage behavior, nothing-staged refusal, dirty checkout/merge refusal,
  dirty/current-worktree removal refusal, current-branch deletion refusal,
  force-with-lease execution and lease-change reconfirmation, missing-lease refusal,
  rebase abort, cherry-pick planning/conflict recovery and merge-commit refusal,
  commit history/details, tracking-branch collision refusal, and private SSH
  askpass lifecycle.
- The Git fixtures now supply a local identity and disable signing and hooks in
  their own disposable repository config. They never alter the user's Git config.
  The tracking-branch fixture creates real local remote-tracking refs directly;
  it no longer pushes a feature branch twice merely to arrange those observations.
- Passphrase-independent confirmation digests, remote-input and staging-path
  validation, representative safe argv contracts, and commit-result byte bounds
  now run directly against the production rules. No Git repository is created to
  prove these deterministic rules, and the large-diff test no longer creates
  thousands of committed lines to test formatting.
- Removed end-to-end permutations are now a **manual review responsibility**:
  fetch/fast-forward pull, ordinary push and tag push, remote add/remove/URL edits,
  branch creation/rename/non-current deletion, creation of a new branch through
  worktree-add, successful merge/rebase, full-worktree and message-only amend,
  commit-all/stage-all, tag metadata/deletion, and stash push/apply/pop/drop. The
  command-builder tests cover representative argument contracts, not every
  removed operation or every validator branch. They do not prove these Git
  mechanics execute correctly or that a real remote accepts them. Recheck the
  corresponding adapter/service plumbing manually when changing it. The retained
  boundary scenarios, not a command-permutation table, protect the safety
  guarantees listed above.

### Remaining work

The Git file is still the largest individual file (2.883 s), followed by
`launch-lease.test.ts` and the copied-artifact stdio scenario at approximately
2.21 s each. Cost is now spread over many files. Review repeated service/fixture
work next, not just test counts. Copied-artifact stdio and shared-CLI tests remain
intentional public boundaries, not candidates for deletion solely because of
their runtime. No production deadline changes, retries, exclusions or concurrent
test execution were introduced in either pass.

## Shared-cost audit after the Git pass

A temporary preload instrumented the complete, unfiltered test process without
changing production code, test selection, concurrency, retries or deadlines.
The usable profiled run passed **196 tests across 78 files, 0 failures, in
31.10 s**. An earlier diagnostic run also passed but took 37.53 s; its exit-hook
report was not emitted by Bun's test runner, so the collector was changed to an
`afterAll` hook. These diagnostic runs are not new accepted timing baselines.

| Observed work in the parent test process | Calls | Accumulated time |
| --- | ---: | ---: |
| Synchronous `git rev-parse` | 2,456 | 16.875 s |
| Asynchronous `git rev-parse` | 160 | 1.185 s |
| Stdio transport `close()` | 3 | 2.006 s |
| Synchronous Git init / commit / config / add | 40 / 39 / 48 / 28 | 2.131 s total |
| SQLite `COMMIT` | 1,436 | 0.571 s |

Synchronous subprocess and SQLite call durations block the test process and are
useful cost attribution. Async subprocess and transport durations can overlap
with each other and other work: do not sum this table as a wall-time budget or
interpret subprocess lifetime as CPU time. Child Bun processes are not preloaded;
their internal work is outside these counters. The SQLite measurement covers
commit calls, not every schema, serialization, identity check or query cost.

The diagnostic code and aggregates are outside the repository in the session
temporary directory (`test-cost-profile.mjs`, `test-cost-profile.json`, and
`environment-test-profile.xml`). No credentials, models or external runtimes
were used. A focused execution scenario additionally observed 80 synchronous
`rev-parse` calls taking 0.590 s, versus 21 commits taking 0.006 s.

### Recommended next changes

1. **Reduce repeated instance normalization, not safety checks.**
   `normalizeInstance` in `services/execution-service.ts` delegates to
   `resolveWorktreeContext` even for already-known app directories. A successful
   resolution performs four synchronous Git processes: candidate top-level,
   configured common directory, candidate common directory and configured prefix.
   It is repeatedly invoked by transition keys, admission metadata, per-owned-record
   instance selection, retained observations and stop handling. Normalize a
   selector once per synchronous operation, reuse already-established instance
   directories, and deduplicate equal workspaces within a selection. Avoid a
   permanent path cache: directory replacement, worktree registration and
   configuration refresh must not inherit stale authority. Keep new admission
   and external selector validation fresh.
2. **Batch related Git metadata reads.** `gitPathContext` launches separate root
   and prefix queries; worktree resolution launches separate queries even when
   the configured and candidate directory are equal. Combine compatible
   `rev-parse` requests per directory and pass a resolved context down the current
   operation. Preserve app-subdirectory handling, canonical common-directory
   equality and failure behavior; do not infer family membership from a path
   prefix. The 16.875 s category includes these reads, so this is not a second,
   additive savings estimate.
3. **Fix normal stdio EOF shutdown instead of bypassing its grace period.**
   The installed SDK's `StdioClientTransport.close()` first ends stdin, then waits
   up to two seconds before SIGTERM. The direct CLI resolves its shutdown promise
   from SIGINT/SIGTERM but not explicitly from transport closure. The measured
   aggregate close time is 2.006 s. Review EOF completion and listener disposal in
   `src/cli.ts`; keep the copied-artifact boundary and verify clean exit. Do not
   shorten the SDK deadline or kill the fixture early just to hide the wait.
4. **Simplify common fixture bootstrap after the larger work.** Thirty-two test
   files initialize real Git repositories, with 48 separate name/email config
   commands remaining in fixture setup. A small disposable-repository helper can provide local fixture
   identity without those subprocesses. Preserve separate repositories and state
   directories per scenario; do not share mutable Git repositories or journal
   scopes. This is a smaller opportunity than repeated normalization.

Do not disable SQLite synchronous durability or replace all journals with a large
in-memory simulation: the measured commit time does not justify that coverage
and ownership trade-off. The shared Git cost is large enough to investigate
before removing more functional scenarios. No specific post-change runtime is
claimed until a complete after run is measured.

## Third pass: shared Git normalization and stdio lifecycle

The shared-cost changes retained the full test selection. The final ordinary
`bun run test` run passed **196 tests across 78 files, 0 failures, in 16.33 s**,
versus 31.26 s after the Git test conversion (48% lower wall time). The
normalization-only intermediate run took 18.38 s; normal EOF shutdown was fixed
before final verification. Relative to the original 42.92 s baseline, the final
run is approximately 62% faster. The 12–15 s working target remains unmet.

| File | After Git test conversion (s) | Third pass (s) |
| --- | ---: | ---: |
| `test/execution.test.ts` | 0.750 | 0.123 |
| `test/launch-lease.test.ts` | 2.213 | 0.268 |
| `test/compose-project-arbitration.test.ts` | 1.611 | 0.169 |
| `test/cross-client-ownership.test.ts` | 1.010 | 0.482 |
| `test/worktree-instances.test.ts` | 1.163 | 0.314 |
| `test/workspace-instance-selectors.test.ts` | 0.521 | 0.422 |
| `test/environment.test.ts` | 2.212 | 0.525 |
| `test/git-actions.test.ts` | 2.883 | 2.629 |

The same temporary diagnostic collector passed all 196 tests in 15.49 s after
the changes, versus 31.10 s before. These are profiled runs, not replacements
for the ordinary suite result. The common-cost counters corroborate the source
of improvement:

| Parent-process counter | Before | After |
| --- | ---: | ---: |
| Synchronous `git rev-parse` | 2,456 calls / 16.875 s | 551 calls / 3.077 s |
| Stdio transport `close()` | 3 calls / 2.006 s | 3 calls / 0.006 s |
| SQLite `COMMIT` | 1,436 calls / 0.571 s | 1,436 calls / 0.494 s |

Production changes:

- A still-canonical configured app directory is already an instance key; ordinary
  controls no longer rediscover it as if it were a new linked worktree. This
  comparison does not grant execution or cleanup authority: admission still
  resolves externally selected worktrees and the journal still validates scope
  identity. Configuration lookup and the canonical-path check remain fresh.
- Worktree metadata is queried together per directory. Resolving the configured
  root against itself needs one query; a linked root needs one candidate query
  and one configured-directory query, rather than four separate Git processes.
  Git status context also reads top-level and prefix in one query.
- Owned handles and leases share a per-selection/per-stop-preflight normalization
  map. The map is local to that synchronous selection and is not consulted after
  an await or retained across requests. No controller-wide path cache was added.
- The direct stdio CLI finishes its shutdown promise on stdin EOF/close as well
  as signals, including stdin already closed at startup. The SDK's two-second
  fallback deadline was not changed or bypassed with early fixture termination.
  Listener removal stays paired with registration.

Existing scenarios were extended, not removed: app-subdirectory changed paths
remain relative to the app, a formerly valid linked directory replaced by an
independent Git repository is refused on a new admission, and the copied CLI
exits with code zero and no stdout/stderr when stdin closes. Ownership, ambiguous
instance refusal, root-to-app selector mapping and conflict cases still run in
the complete suite. No new test-only production seam, shortened deadline,
retry, suite exclusion, concurrency change or durability relaxation was added.

The ordinary and diagnostic JUnit reports are saved outside the repository as
`environment-test-common-cost-final.xml` and
`environment-test-common-cost-profile.xml`. Original aggregate counters were
preserved in `test-cost-profile-before-normalization.json`; the current
`test-cost-profile.json` contains the after counters.

There were concurrent edits to protocol/capability and skill files during this
pass, including an independently resolved helper type error. Those edits were
not reverted or folded into this performance implementation. Machine load was
also uncontrolled, so do not attribute every per-file timing change to this
patch. The subprocess count reduction is stronger evidence than a single
wall-time ratio. Fixture bootstrap and the remaining 551 synchronous metadata
queries are smaller follow-up opportunities; keep fresh authorization checks
and distinct disposable fixtures rather than weakening safety to meet a number.
