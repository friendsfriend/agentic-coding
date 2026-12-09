## 1. Journal ownership

- [x] 1.1 Implement guarded acquisition, legacy interlock, identity checks, and lifetime-safe release, without changing journal recovery or runtime authority.
- [x] 1.2 Add safe startup diagnosis and document local state support and offline legacy upgrade/rollback.

## 2. Offline acceptance

- [x] 2.1 Test legacy ambiguity and one disposable journal-boundary process scenario for live contention, process death and immediate reopening without clearance; preserve existing graceful cleanup coverage.
- [x] 2.2 Measure full controller and plugin suites against baseline and run lint, whole-package type checks, build and strict OpenSpec validation.
