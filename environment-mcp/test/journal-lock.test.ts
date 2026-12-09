import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { JournalLockRefusal } from "../src/persistence/journal-lock.ts";
import { openJournalStore } from "../src/persistence/journal-store.ts";

function fixture() {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "journal-lock-")),
	);
	const state = path.join(root, "state");
	const repository = path.join(root, "repo");
	fs.mkdirSync(state, { mode: 0o700 });
	fs.mkdirSync(repository);
	return {
		root,
		state,
		repository,
		marker: path.join(state, "controller.lock"),
	};
}

function refusal(action: () => unknown, reason: JournalLockRefusal["reason"]) {
	expect(action).toThrow(
		expect.objectContaining({ code: "journal-unavailable", reason }),
	);
}

test("ambiguous legacy and unknown reservations are not removed or opened as journals", () => {
	const { root, state, repository, marker } = fixture();
	try {
		fs.mkdirSync(marker);
		refusal(() => openJournalStore(state, [repository]), "legacy");
		expect(fs.lstatSync(marker).isDirectory()).toBe(true);
		fs.rmdirSync(marker);
		fs.symlinkSync("unknown", marker);
		refusal(() => openJournalStore(state, [repository]), "invalid");
		expect(fs.readlinkSync(marker)).toBe("unknown");
		expect(fs.existsSync(path.join(state, "environment.sqlite"))).toBe(false);
		fs.unlinkSync(marker);
		const journal = openJournalStore(state, [repository]);
		try {
			// Simulate unexpected replacement, keeping the original inode alive
			// so the filesystem cannot reuse it for the replacement symlink.
			fs.renameSync(marker, `${marker}.original`);
			fs.symlinkSync(fs.readlinkSync(`${marker}.original`), marker);
			refusal(() => journal.close(), "invalid");
			expect(fs.lstatSync(marker).isSymbolicLink()).toBe(true);
		} finally {
			journal.close();
		}
		openJournalStore(state, [repository]).close();
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("live owner excludes legacy and new contenders; abrupt exit permits immediate reopening", async () => {
	const { root, state, repository, marker } = fixture();
	const journalImport = `import { openJournalStore } from ${JSON.stringify(fileURLToPath(new URL("../src/persistence/journal-store.ts", import.meta.url)))};`;
	const child = Bun.spawn(
		[
			process.execPath,
			"--eval",
			`${journalImport}
		 const journal = openJournalStore(process.argv[1], [process.argv[2]]);
		 journal.transaction(doc => { doc.eventSeq = 1; });
		 console.log("ready");
		 setInterval(() => {}, 1000);`,
			state,
			repository,
		],
		{ stdout: "pipe", stderr: "inherit" },
	);
	try {
		const reader = child.stdout.getReader();
		expect(new TextDecoder().decode((await reader.read()).value)).toBe(
			"ready\n",
		);
		reader.releaseLock();
		const guard = path.join(state, fs.readlinkSync(marker));
		const original = fs.lstatSync(guard, { bigint: true });
		refusal(() => openJournalStore(state, [repository]), "busy");
		expect(() => fs.mkdirSync(marker)).toThrow(
			expect.objectContaining({ code: "EEXIST" }),
		);
		child.kill("SIGKILL");
		await child.exited;
		expect(child.signalCode).toBe("SIGKILL");
		expect(fs.lstatSync(marker).isSymbolicLink()).toBe(true);
		const journal = openJournalStore(state, [repository]);
		try {
			expect(journal.read().eventSeq).toBe(1);
			refusal(() => openJournalStore(state, [repository]), "busy");
			const contender = Bun.spawnSync(
				[
					process.execPath,
					"--eval",
					`${journalImport}
					 import assert from "node:assert/strict";
					 assert.throws(() => openJournalStore(process.argv[1], [process.argv[2]]), {
						 code: "journal-unavailable", reason: "busy",
					 });`,
					state,
					repository,
				],
				{ stderr: "inherit" },
			);
			expect(contender.exitCode).toBe(0);
			expect(journal.read().eventSeq).toBe(1);
		} finally {
			journal.close();
		}
		expect(fs.lstatSync(guard, { bigint: true }).ino).toBe(original.ino);
		fs.mkdirSync(marker); // Clean downgrade needs no lock cleanup.
	} finally {
		child.kill("SIGKILL");
		await child.exited;
		fs.rmSync(root, { recursive: true, force: true });
	}
});
