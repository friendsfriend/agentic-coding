## 1. Protocol and bundled skill

- [x] 1.1 Verify the published Skills extension contract and installed SDK support; select/document a compliant integration and protocol compatibility boundary.
- [x] 1.2 Author and bundle the reuse-first environment-authoring SKILL.md and supporting references grounded in actual tools/schemas, preserving shared/external ownership and cross-server authority boundaries.
- [x] 1.3 Implement discovery declaration, skills/list, skills/get and allowlisted resources/read with complete manifests, integrity metadata, required cache/result fields and correct unknown-URI errors.

## 2. Integration and verification

- [x] 2.1 Preserve skill behavior through authenticated HTTP and stdio bridge without new action aliases, credential leakage or runtime state construction.
- [x] 2.2 Add small functional protocol tests for discovery/get/read integrity and refusal, copied-artifact independence, and representative authorized/unauthorized HTTP/bridge behavior, extending existing scenarios where possible.
- [x] 2.3 Document skill URI, transport support, reuse-first workflow, protocol revision/host support limits and provenance of adapted extension material.
- [x] 2.4 Run lint, whole-package type-check and complete unfiltered package tests/build; report failures and total runtime honestly, comparing the known prior 185-test ~33-second baseline with caveats about load.
