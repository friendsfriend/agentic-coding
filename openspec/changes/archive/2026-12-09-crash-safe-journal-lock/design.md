## Context

`openJournalStore` reserves private controller state before journal initialization and recovery; shared-server shutdown closes the journal after joining cleanup. The legacy `mkdir` reservation remains after death and carries no owner evidence.

## Goals / Non-Goals

**Goals:** Nonwaiting exclusion for the whole journal lifetime, automatic reacquisition after process death, mixed-version exclusion, and fail-closed diagnosis.

**Non-Goals:** No saved-process discovery or authority changes, journal document/schema migration, new dependencies, leases, or cross-host shared state.

## Decisions

- Use a dedicated SQLite guard file in the canonical private state directory. A dedicated `bun:sqlite` connection holds `BEGIN IMMEDIATE` with zero busy timeout, performs no writes, and stays open independently of journal commits. Use SQLite's normal local filesystem locking on supported Unix hosts; do not open/close raw file descriptors on the guard inode (POSIX process-level lock semantics). Validate the guard path and identity, never delete or replace its inode, and fail closed for unsafe/unknown artifacts or lock errors. The private directory is the access boundary for this content-free guard; require a user-owned regular single-link guard not writable by group/others.
- After taking the guard, reserve the *legacy* `controller.lock` name with an atomic symlink to the fixed guard basename. The symlink is a protocol marker, not an alias to open for locking. Existing identical markers can be reused only while holding the guard and after validation. Old controllers cannot `mkdir` over the marker; a legacy `mkdir` that wins the atomic name race blocks the new controller. Never remove or reinterpret a legacy directory, even if empty. PID-only staleness checks, unlink-and-recreate locks and wall-clock leases do not establish safe exclusion.
- Check the original guard and marker identities along with existing state/journal checks. After the journal closes, remove only the original protocol marker while still holding the guard, then close the guard connection. No subsequent path deletion is allowed; the persistent guard file is not ownership. Ambiguous marker changes fail closed, and a crash before/after marker installation or removal needs no new-protocol lock cleanup. Preserve the prior journal-unavailable refusal code; expose safe startup guidance for contention, legacy and invalid lock state without exposing raw errors or sensitive paths.

## Risks / Trade-offs

- Use connection-local `journal_mode=MEMORY` on the guard only. On Bun 1.4.5/macOS, a no-write `BEGIN IMMEDIATE` on the newly created empty guard with the default mode created a 512-byte rollback journal; memory mode retained `SQLITE_BUSY` contention without the extra on-disk artifact. The guard remains empty; the controller journal's SQLite settings are unchanged.
- Local private state must use a filesystem providing normal SQLite locking; sharing it across remote hosts or manipulating lock files while a controller may run is unsupported. A process suspended but alive keeps ownership. This change does not repair independently damaged journal data.
- Clean downgrade remains possible because shutdown removes the marker. A crash marker deliberately blocks old binaries; recover using the new version and stop it cleanly before downgrade.

## Migration Plan

Cleanly stop the old controller before upgrade. If a legacy directory remains, refuse startup and preserve it. Only an operator who has independently ruled out all controller ownership and prevented concurrent launches may quarantine that exact legacy lock offline; otherwise leave the state untouched. No automatic legacy directory clearance or journal rewrite.

## Open Questions

None within the local-filesystem deployment contract.
