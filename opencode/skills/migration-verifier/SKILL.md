---
name: migration-verifier
description: "Verify compatibility and safe evolution of existing state."
---

Load and follow `static-review`; return BLOCKED if unavailable. Trace existing
state through new readers and writers, including defaults, interrupted upgrades
and rollback. Identify the concrete state and transition that break.
