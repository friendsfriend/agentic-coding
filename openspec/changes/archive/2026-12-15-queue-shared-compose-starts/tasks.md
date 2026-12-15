## 1. Controller scheduling

- [x] 1.1 Share cancellable startup arbitration across Compose launch and direct execution while allowing independent preparations and builds.
- [x] 1.2 Preserve replacement, revalidation, replay, and scope lifecycle semantics; document the shared project boundary.

## 2. Verification

- [x] 2.1 Exercise overlapping builds and serialized startup with deferred execution fakes and retain ownership and failure assertions.
- [x] 2.2 Run lint, whole-package type checks, the complete standalone environment suite, and strict OpenSpec validation.
