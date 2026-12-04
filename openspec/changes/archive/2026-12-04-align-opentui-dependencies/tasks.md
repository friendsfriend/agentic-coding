## 1. Dependency alignment

- [x] 1.1 Pin standalone Core to 0.9.13; regenerate its lockfile without unrelated updates and fix only necessary API incompatibilities.
- [x] 1.2 Pin the five hosted plugins to Core and Solid adapter 0.9.9 and Solid 1.9.17; regenerate each lockfile without unrelated updates or changes to OpenCode package pins.
- [x] 1.3 Resolve necessary compatibility issues without changing existing interactions or renderer resource ownership.

## 2. Local validation

- [x] 2.1 Verify all six frozen installs and their resolved versions, run lint and whole-package type checks, and run the standalone build.
- [x] 2.2 Run each complete local suite with runtime/failure totals; document any baseline failures and distinguish local checks from unperformed live OpenCode validation.

Independent verification: all six unfiltered suites exited 0 (308 passed, 0 failed; 19.82 s total command wall time). The standalone command including its build took 17.20 s, above the approximate 12–15 s target; no comparable base timing was available. No live OpenCode validation was performed.
