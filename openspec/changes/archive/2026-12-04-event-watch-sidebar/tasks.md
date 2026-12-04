## 1. Host contract and baseline

- [x] 1.1 Verify the public OpenCode 2.4.3 automation list, ownership and notification contracts; record live-update support or the manual-refresh fallback without inventing private APIs.
- [x] 1.2 Record the copied baseline diff separately from feature changes, install package dependencies and measure the complete pre-change agent-tree test suite.

## 2. Sidebar implementation

- [x] 2.1 Implement small pure rules for family-owned event watch selection, safe presentation and registered statuses.
- [x] 2.2 Implement read-only synchronization with explicit loading/error/empty states and protection against stale requests, family navigation and disposal.
- [x] 2.3 Mount the theme-aware bounded Event watches section alongside the existing tree, with supported live updates or an explicit keyboard-accessible Refresh control; preserve tree interactions and environment routing.

## 3. Verification and documentation

- [x] 3.1 Add a few functional tests covering family/privacy rules and representative synchronization success, failure, stale response and disposal behavior without live hosts or implementation-mirroring assertions.
- [x] 3.2 Document loading, status meaning, refresh semantics, supported public API/version and manual runtime validation limits.
- [x] 3.3 Run lint, whole-package type-check and the complete unfiltered test suite; report runtime versus baseline and any failures. If environment-mcp is changed, also run all its required quality gates. Record no live-runtime compatibility claims.

Independent verification: CLEAN (coordinator `ses_dc3603c33ffeasV32Vprzg4Hv8`);
generalist PASS with zero findings (`ses_dc35fc8dcffeYx32GujuU78ys6`). The copied
baseline and pre-feature package were saved separately. The verifier ran the
complete unfiltered agent-tree `bun run test` on the same macOS host with Bun
1.4.5 and installed baseline dependencies from the frozen lockfile:

| Package | Passed | Failed | Files | Bun time | Wall time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Copied pre-feature baseline | 8 | 0 | 2 | 12 ms | 0.02 s |
| Feature | 10 | 0 | 3 | 6 ms | 0.01 s |

No slowdown was observed; these single runs were too short to establish a
speedup. Package lint and whole-package type-check passed. The environment-mcp
edits were copied baseline, not part of this feature, so its checks were not
applicable. Live OpenCode rendering, scrolling, palette and mouse interaction,
and transport acceptance were not tested.
