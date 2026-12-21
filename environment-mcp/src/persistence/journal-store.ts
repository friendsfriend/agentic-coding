import { Database } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";
import * as z from "zod/v4";
import {
	OperationRefusal,
	operationRecordSchema,
	scopeRecordSchema,
} from "../domain/operation.ts";
import { operationEventSchema } from "../domain/operation-event.ts";
import { ownedResourceSchema } from "../domain/owned-resource.ts";
import { sharedServiceSchema } from "../domain/shared-service.ts";
import { acquireJournalLock, JournalLockRefusal } from "./journal-lock.ts";

// `decisions` and `acknowledgements` remain readable legacy fields; direct
// execution never writes them.
const documentSchema = z.strictObject({
	scopes: z.record(z.string(), scopeRecordSchema),
	operations: z.record(z.string(), operationRecordSchema),
	scopeRequests: z.record(
		z.string(),
		z.strictObject({ identity: z.string(), scope: z.uuid() }),
	),
	operationRequests: z.record(z.string(), z.uuid()),
	decisions: z.record(
		z.string(),
		z.strictObject({ identity: z.string(), operation: operationRecordSchema }),
	),
	acknowledgements: z
		.record(
			z.string(),
			z.strictObject({
				identity: z.string(),
				operation: operationRecordSchema,
			}),
		)
		.default({}),
	owned: z.record(z.string(), ownedResourceSchema),
	sharedServices: z.record(z.string(), sharedServiceSchema).default({}),
	/** Bounded durable terminal-event outbox. `eventSeq` is monotonic even when
	 * older records have been truncated. */
	eventSeq: z.number().int().min(0).default(0),
	events: z.array(operationEventSchema).max(512).default([]),
});
export type JournalDocument = z.output<typeof documentSchema>;
const initial = (): JournalDocument => ({
	scopes: {},
	operations: {},
	scopeRequests: {},
	operationRequests: {},
	decisions: {},
	acknowledgements: {},
	owned: {},
	sharedServices: {},
	eventSeq: 0,
	events: [],
});
const applicationId = 0x454d4350;
const unavailable = () => new OperationRefusal("journal-unavailable");

/** Adapted from v2's private SQLite boundary, with environment-native records,
 * synchronous transactions and no harness/document service dependencies. */
export function openJournalStore(
	directory: string,
	repositories: readonly string[],
) {
	let db: Database | undefined;
	let lock: ReturnType<typeof acquireJournalLock> | undefined;
	try {
		const root = fs.lstatSync(directory, { throwIfNoEntry: false });
		if (
			process.platform === "win32" ||
			!path.isAbsolute(directory) ||
			!root?.isDirectory() ||
			fs.realpathSync(directory) !== directory ||
			(root.mode & 0o077) !== 0 ||
			root.uid !== process.getuid?.()
		)
			throw new JournalLockRefusal("invalid");
		if (!repositories.length || repositories.length > 64) throw unavailable();
		for (const repository of repositories) {
			const relative = path.relative(fs.realpathSync(repository), directory);
			if (
				relative === "" ||
				(!relative.startsWith(`..${path.sep}`) &&
					relative !== ".." &&
					!path.isAbsolute(relative))
			)
				throw unavailable();
		}
		const assertDirectory = () => {
			const current = fs.lstatSync(directory);
			if (
				fs.realpathSync(directory) !== directory ||
				!current.isDirectory() ||
				current.dev !== root.dev ||
				current.ino !== root.ino ||
				(current.mode & 0o077) !== 0 ||
				current.uid !== root.uid
			)
				throw new JournalLockRefusal("invalid");
		};
		lock = acquireJournalLock(directory, root.uid, assertDirectory);
		lock.assertCurrent();
		const file = path.join(directory, "environment.sqlite");
		let created = false;
		try {
			fs.closeSync(fs.openSync(file, "wx", 0o600));
			created = true;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
		const before = fs.lstatSync(file);
		if (
			!before.isFile() ||
			before.nlink !== 1 ||
			(before.mode & 0o077) !== 0 ||
			before.uid !== root.uid
		)
			throw unavailable();
		db = new Database(file, { create: false, strict: true });
		const after = fs.lstatSync(file);
		if (before.dev !== after.dev || before.ino !== after.ino)
			throw unavailable();
		db.exec(
			"PRAGMA synchronous = FULL; PRAGMA busy_timeout = 0; BEGIN IMMEDIATE;",
		);
		try {
			if (created) {
				db.exec(
					`CREATE TABLE journal (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL); PRAGMA application_id = ${applicationId}; PRAGMA user_version = 1;`,
				);
				db.query("INSERT INTO journal (id, value) VALUES (1, ?)").run(
					JSON.stringify(initial()),
				);
			} else if (
				db.query<{ application_id: number }, []>("PRAGMA application_id").get()
					?.application_id !== applicationId ||
				db.query<{ user_version: number }, []>("PRAGMA user_version").get()
					?.user_version !== 1
			)
				throw unavailable();
			db.exec("COMMIT");
		} catch (error) {
			db.exec("ROLLBACK");
			throw error;
		}
		const database = db;
		const heldLock = lock;
		let closed = false;
		const dataVersionQuery = database.query<{ data_version: number }, []>(
			"PRAGMA data_version",
		);
		const selectQuery = database.query<{ value: string }, []>(
			"SELECT value FROM journal WHERE id = 1",
		);
		const updateQuery = database.query(
			"UPDATE journal SET value = ? WHERE id = 1",
		);
		let writeRevision = 0;
		let cached:
			| {
					dataVersion: number;
					writeRevision: number;
					document: JournalDocument;
			  }
			| undefined;
		const assertCurrent = () => {
			if (closed) throw unavailable();
			heldLock.assertCurrent();
			const currentFile = fs.lstatSync(file);
			if (
				!currentFile.isFile() ||
				currentFile.nlink !== 1 ||
				currentFile.dev !== before.dev ||
				currentFile.ino !== before.ino ||
				(currentFile.mode & 0o077) !== 0 ||
				currentFile.uid !== root.uid
			)
				throw unavailable();
		};
		const readFresh = () => {
			const row = selectQuery.get();
			if (!row) throw unavailable();
			return documentSchema.parse(JSON.parse(row.value));
		};
		const read = () => {
			assertCurrent();
			const dataVersion = dataVersionQuery.get()?.data_version;
			if (
				cached &&
				dataVersion !== undefined &&
				cached.dataVersion === dataVersion &&
				cached.writeRevision === writeRevision
			)
				return cached.document;
			const document = readFresh();
			cached =
				dataVersion !== undefined
					? { dataVersion, writeRevision, document }
					: undefined;
			return document;
		};
		read();
		return {
			read,
			transaction<T>(action: (document: JournalDocument) => T): T {
				assertCurrent();
				database.exec("BEGIN IMMEDIATE");
				try {
					assertCurrent();
					const dataVersion = dataVersionQuery.get()?.data_version;
					const document =
						cached &&
						dataVersion !== undefined &&
						cached.dataVersion === dataVersion &&
						cached.writeRevision === writeRevision
							? structuredClone(cached.document)
							: readFresh();
					const result = action(document);
					if (result && typeof result === "object" && "then" in result)
						throw unavailable();
					assertCurrent();
					const validated = documentSchema.parse(document);
					updateQuery.run(JSON.stringify(validated));
					database.exec("COMMIT");
					writeRevision++;
					const nextVersion = dataVersionQuery.get()?.data_version;
					cached =
						nextVersion !== undefined
							? { dataVersion: nextVersion, writeRevision, document: validated }
							: undefined;
					return result;
				} catch (error) {
					database.exec("ROLLBACK");
					cached = undefined;
					throw error;
				}
			},
			close() {
				if (closed) return;
				closed = true;
				cached = undefined;
				database.close(true);
				heldLock.release();
			},
		};
	} catch (error) {
		let settled = true;
		try {
			db?.close(true);
		} catch {
			settled = false;
		}
		try {
			if (settled) lock?.release();
		} catch {
			/* Retain uncertain or replaced lock for inspection. */
		}
		throw error instanceof JournalLockRefusal ? error : unavailable();
	}
}

export type JournalStore = ReturnType<typeof openJournalStore>;
