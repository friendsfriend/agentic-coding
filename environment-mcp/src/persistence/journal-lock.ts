import { Database, SQLiteError } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";
import { OperationRefusal } from "../domain/operation.ts";

const guidance = {
	busy: "Controller state is in use; stop the other controller cleanly before retrying. Do not remove lock files.",
	legacy:
		"A legacy controller lock remains; rule out all controller ownership and prevent concurrent launches before quarantining it offline. Otherwise leave it untouched.",
	invalid:
		"Controller lock state is unsafe or unavailable; verify private local state and inspect lock artifacts offline. Do not remove lock files while a controller may be running.",
};

export class JournalLockRefusal extends OperationRefusal {
	constructor(readonly reason: keyof typeof guidance) {
		super("journal-unavailable");
	}

	get guidance() {
		return guidance[this.reason];
	}
}

const guardName = "controller.guard.sqlite";
const same = (a: fs.BigIntStats, b: fs.BigIntStats) =>
	a.dev === b.dev && a.ino === b.ino;
const stat = (file: string) =>
	fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
const invalid = () => new JournalLockRefusal("invalid");

export function acquireJournalLock(
	directory: string,
	uid: number,
	assertDirectory: () => void,
) {
	const file = path.join(directory, guardName);
	const marker = path.join(directory, "controller.lock");
	const validateGuard = (guard?: fs.BigIntStats) => {
		if (
			!guard?.isFile() ||
			guard.nlink !== 1n ||
			guard.uid !== BigInt(uid) ||
			(guard.mode & 0o022n) !== 0n ||
			guard.size !== 0n
		)
			throw invalid();
		return guard;
	};
	let db: Database | undefined;
	try {
		assertDirectory();
		// This database is never written to. Unexpected SQLite companions must
		// not be opened or recovered by SQLite as part of acquiring ownership.
		for (const suffix of ["-journal", "-wal", "-shm"])
			if (stat(file + suffix)) throw invalid();
		const existing = stat(file);
		const before = existing && validateGuard(existing);
		// Only SQLite opens the guard inode: closing a raw descriptor could
		// drop another connection's process-scoped POSIX locks.
		db = new Database(file, { create: !before });
		db.exec("PRAGMA busy_timeout = 0;");
		// SQLite can create a disk rollback journal on BEGIN IMMEDIATE even
		// without a write. Memory mode keeps the ordinary database-file locks
		// without leaving a second artifact that could need crash recovery.
		if (
			db
				.query<{ journal_mode: string }, []>("PRAGMA journal_mode = MEMORY")
				.get()?.journal_mode !== "memory"
		)
			throw invalid();
		db.exec("BEGIN IMMEDIATE;");
		const connection = db;
		assertDirectory();
		const held = validateGuard(stat(file));
		if (before && !same(before, held)) throw invalid();
		let reservation = stat(marker);
		if (!reservation) {
			try {
				fs.symlinkSync(guardName, marker);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			}
			reservation = stat(marker);
		}
		if (reservation?.isDirectory()) throw new JournalLockRefusal("legacy");
		if (
			!reservation?.isSymbolicLink() ||
			reservation.uid !== BigInt(uid) ||
			fs.readlinkSync(marker) !== guardName
		)
			throw invalid();
		const original = reservation;
		const assertCurrent = () => {
			assertDirectory();
			const current = stat(marker);
			if (
				!same(held, validateGuard(stat(file))) ||
				!current?.isSymbolicLink() ||
				current.uid !== original.uid ||
				!same(original, current) ||
				current.ctimeNs !== original.ctimeNs ||
				fs.readlinkSync(marker) !== guardName
			)
				throw invalid();
		};
		return {
			assertCurrent,
			release() {
				try {
					assertCurrent();
					fs.unlinkSync(marker);
				} finally {
					connection.close(true);
				}
			},
		};
	} catch (error) {
		try {
			db?.close(true);
		} catch {
			throw invalid();
		}
		if (error instanceof JournalLockRefusal) throw error;
		if (error instanceof SQLiteError && error.code === "SQLITE_BUSY")
			throw new JournalLockRefusal("busy");
		throw invalid();
	}
}
