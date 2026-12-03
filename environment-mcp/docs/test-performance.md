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

Final verification: **197 tests across 76 files, 0 failures, 35.54 s**.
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

### Remaining work

`git-actions.test.ts` remains the largest file (7.446 s in the final run).
Review repeated Git fixtures and observations before converting individual rules
to pure tests; keep real Git tests for actual writes, conflicts and ownership
guarantees. Copied-artifact stdio and shared-CLI tests remain intentional public
boundaries, not candidates for deletion solely because of their runtime.
