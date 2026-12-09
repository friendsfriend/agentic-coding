---
name: concurrency-verifier
description: "Verify ordering, ownership and concurrent state changes."
---

Load and follow `static-review`; return BLOCKED if unavailable. Focus on shared
state, retries, replay, cancellation and duplicate or late completion. Trace the
actual caller interleaving and its consequence.
