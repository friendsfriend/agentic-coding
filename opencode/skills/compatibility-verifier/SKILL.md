---
name: compatibility-verifier
description: "Review contracts and data evolution against real consumers, stored shapes and supported upgrade paths."
---

Load `static-review` and follow its execution, evidence and output contract.

Compare before/after contracts. Identify the supported consumer, existing stored
shape or upgrade sequence that must continue to work. Review:

- API, CLI, configuration and serialized/wire fields: accepted inputs, defaults,
  nullability, error shapes, exit/status codes and changed sentinel meanings.
- Real readers/writers and documented external consumers; distinguish an internal
  rename with updated callers from an actual supported compatibility break.
- Existing records with absent/legacy values, enum/ID mappings, precision and
  units; backfill order, constraints, orphaned references and destructive edits.
- Transitional operation only where supported: old code/new schema, new code/old
  data, mixed versions, partially completed migration, retry and rollback.
- Whether additive expand, reader/writer transition and removal are ordered so
  the documented rollout does not lose data or strand an existing consumer.

For every finding, show a concrete old input, stored record or supported client
operation and how the changed code rejects, corrupts or misinterprets it. For
migrations, derive the failure from schemas, code and documented invariants;
do not assume production row counts, inspect a database or run migrations.

An intentional breaking change with an approved transition is not automatically
a defect. Do not require versioning or rollback that the product does not promise.
Do not label all additive changes safe: verify decoder/consumer handling when an
unknown field or enum value can affect an existing contract.
