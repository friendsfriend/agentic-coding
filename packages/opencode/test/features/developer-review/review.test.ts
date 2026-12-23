import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pendingReviews } from "../../../src/features/developer-review/pending.ts";
import {
	computeReviewStats,
	diffRows,
	rpc,
} from "../../../src/features/developer-review/protocol.ts";
import plugin from "../../../src/features/developer-review/server.ts";
import { capture } from "../../../src/features/developer-review/snapshot.ts";

test("pending RPC distinguishes lookup failure from confirmed absence", async () => {
	let sessionDirectory = "/review";
	let lookupError: unknown;
	let pending!: (input: { sessionID: string }) => Promise<unknown>;
	const context = {
		location: { directory: "/review" },
		session: {
			get: async () => {
				if (lookupError) throw lookupError;
				return { location: { directory: sessionDirectory } };
			},
		},
		rpc: {
			register: async (
				_definition: typeof rpc,
				handlers: { pending: typeof pending },
			) => {
				pending = handlers.pending;
				return { events: { emit: async () => {} }, dispose: async () => {} };
			},
		},
		tool: { transform: async () => ({ dispose: async () => {} }) },
		event: { subscribe: async function* () {} },
	} as unknown as Parameters<typeof plugin.setup>[0];
	const dispose = await plugin.setup(context);
	try {
		expect(await pending({ sessionID: "session" })).toBeNull();
		lookupError = new Error("Session lookup unavailable");
		await expect(pending({ sessionID: "session" })).rejects.toThrow(
			"Session lookup unavailable",
		);
		lookupError = {
			_tag: "SessionNotFoundError",
			sessionID: "session",
			message: "Not found",
		};
		expect(await pending({ sessionID: "session" })).toBeNull();
		lookupError = undefined;
		sessionDirectory = "/elsewhere";
		expect(await pending({ sessionID: "session" })).toBeNull();
	} finally {
		if (typeof dispose === "function") await dispose();
	}
});

async function fixture() {
	const previousNoSystem = process.env.GIT_CONFIG_NOSYSTEM;
	const previousGlobal = process.env.GIT_CONFIG_GLOBAL;
	process.env.GIT_CONFIG_NOSYSTEM = "1";
	process.env.GIT_CONFIG_GLOBAL = "/dev/null";
	const cwd = await mkdtemp(join(tmpdir(), "review-fixture-"));
	const git = (...args: string[]) =>
		execFileSync(
			"git",
			[
				"-c",
				"core.hooksPath=/dev/null",
				"-c",
				"user.name=Review Fixture",
				"-c",
				"user.email=review@example.invalid",
				"-c",
				"commit.gpgsign=false",
				...args,
			],
			{
				cwd,
				encoding: "utf8",
				env: {
					PATH: process.env.PATH,
					GIT_CONFIG_NOSYSTEM: "1",
					GIT_CONFIG_GLOBAL: "/dev/null",
				},
			},
		).trim();
	const put = (path: string, value: string) =>
		writeFile(join(cwd, path), value);
	git("init", "-q");
	await put("tracked.txt", "base\n");
	await put(".gitignore", "ignored.txt\n");
	git("add", ".");
	git("commit", "-qm", "base");
	return {
		cwd,
		git,
		put,
		close: async () => {
			if (previousNoSystem === undefined)
				delete process.env.GIT_CONFIG_NOSYSTEM;
			else process.env.GIT_CONFIG_NOSYSTEM = previousNoSystem;
			if (previousGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
			else process.env.GIT_CONFIG_GLOBAL = previousGlobal;
			await rm(cwd, { force: true, recursive: true });
		},
	};
}

test("captures feature branch-off and dirty direct checkout without changing the index", async () => {
	const { cwd, git, put, close } = await fixture();
	try {
		const original = git("rev-parse", "HEAD");
		await put("committed.txt", "feature\n");
		git("add", ".");
		git("commit", "-qm", "feature");
		const head = git("rev-parse", "HEAD");
		await put("tracked.txt", "staged only\n");
		await put("staged.txt", "staged addition\n");
		git("add", ".");
		await put("tracked.txt", "working copy\n");
		await put("untracked.txt", "new\n");
		await put("ignored.txt", "ignored\n");
		const index = await readFile(join(cwd, ".git", "index"));
		const signal = new AbortController().signal;
		const direct = await capture(cwd, "direct", undefined, signal);
		const feature = await capture(cwd, "feature", original, signal);
		await put("tracked.txt", "later edits\n");
		expect(direct.baseline).toBe(head);
		expect(direct.files.map((file) => file.path)).toEqual([
			"staged.txt",
			"tracked.txt",
			"untracked.txt",
		]);
		expect(feature.baseline).toBe(original);
		expect(feature.files.map((file) => file.path)).toEqual([
			"committed.txt",
			"staged.txt",
			"tracked.txt",
			"untracked.txt",
		]);
		expect(
			feature.files.find((file) => file.path === "tracked.txt")?.patch,
		).toContain("-base\n+working copy\n");
		expect(await readFile(join(cwd, ".git", "index"))).toEqual(index);
		await expect(capture(cwd, "feature", "HEAD", signal)).rejects.toThrow(
			"exact full original branch-off commit SHA",
		);
		await writeFile(join(cwd, "binary"), Uint8Array.of(0, 3));
		await expect(capture(cwd, "direct", undefined, signal)).rejects.toThrow(
			"unsupported diff",
		);
	} finally {
		await close();
	}
});

test("waits for Finish, isolates reviews, and only counts developer comments", async () => {
	const { cwd, git, put, close } = await fixture();
	let changed = Promise.withResolvers<string>();
	const state = pendingReviews((id) => changed.resolve(id));
	try {
		const separator = `context\n${"separator\n".repeat(10)}`;
		await put("tracked.txt", `base\n${separator}before\n`);
		git("commit", "-qam", "add context");
		await put("tracked.txt", `updated\n${separator}after\n`);
		const input = {
			mode: "direct" as const,
			summary: "Update text",
			annotations: [
				{
					anchor: { path: "tracked.txt", newLine: 1 },
					text: "Priority context",
				},
			],
		};
		const controller = new AbortController();
		const updates: string[] = [];
		const first = state.run("owner", cwd, input, controller.signal, undefined, {
			messageID: "msg_1",
			onUpdate: (summary) =>
				updates.push(`${summary.status}:${summary.stats.files}`),
		});
		expect(await Promise.race([first, changed.promise])).toBe("owner");
		const review = state.get("owner");
		if (!review) throw new Error("No pending review");
		expect(review.scope).toBe("Uncommitted checkout changes");
		expect(review.messageID).toBe("msg_1");
		expect(state.history("owner")[0]?.status).toBe("pending");
		expect(state.history("owner")[0]?.stats.annotations).toBe(1);
		expect(state.get("other")).toBeNull();
		expect(state.finish("other", review.id).error).toBeDefined();
		expect(state.finish("owner", review.id)).toEqual({});
		expect(await first).toEqual({ status: "accepted" });
		expect(state.history("owner")[0]?.status).toBe("accepted");
		expect(state.getReview("owner", review.id)?.id).toBe(review.id);
		expect(updates).toEqual(["pending:1", "accepted:1"]);

		changed = Promise.withResolvers<string>();
		const prRun = state.run("owner", cwd, input, controller.signal);
		expect(await Promise.race([prRun, changed.promise])).toBe("owner");
		const prReview = state.get("owner");
		if (!prReview) throw new Error("No PR review");
		expect(state.finishAndCreatePR("owner", prReview.id)).toEqual({});
		expect(await prRun).toEqual({
			status: "accepted",
			action: "create_pr",
			instruction:
				"The developer approved this review and requested opening a pull request / merge request remotely (follow the repository's Git delivery and publication confirmation rules).",
		});
		expect(
			computeReviewStats(
				[
					{
						path: "doc.md",
						patch: [
							"diff --git a/doc.md b/doc.md",
							"--- a/doc.md",
							"+++ b/doc.md",
							"@@ -1,1 +1,1 @@",
							"---- old separator",
							"++++ new separator",
						].join("\n"),
					},
				],
				[],
				[],
			),
		).toEqual({
			files: 1,
			additions: 1,
			deletions: 1,
			annotations: 0,
			comments: 0,
		});
		state.forget("owner");
		expect(state.history("owner")).toEqual([]);
		expect(state.getReview("owner", review.id)).toBeNull();

		changed = Promise.withResolvers<string>();
		const second = state.run("owner", cwd, input, controller.signal);
		expect(await Promise.race([second, changed.promise])).toBe("owner");
		const next = state.get("owner");
		if (!next) throw new Error("No replacement review");
		expect(state.finish("owner", review.id).error).toBeDefined();
		const line = diffRows(next.files[0].path, next.files[0].patch).find(
			(row) => row.text === "-base",
		);
		expect(line?.anchor).toEqual({ path: "tracked.txt", oldLine: 1 });
		const overall = { text: " Explain why the text is changing. ".repeat(100) };
		expect(state.comment("owner", next.id, overall).error).toBeDefined();
		expect(
			state.comment("owner", next.id, {
				anchor: { path: "tracked.txt", newLine: 999 },
				text: "Invalid",
			}).error,
		).toBeDefined();
		expect(state.finish("owner", next.id, "unsafe\u001b").error).toBeDefined();
		expect(state.get("owner")?.comments).toEqual([]);
		const anchored = {
			anchor: line?.anchor,
			text: "Keep the original wording.",
		};
		expect(state.comment("owner", next.id, anchored)).toEqual({});
		const start = { path: "tracked.txt", oldLine: 1 };
		const end = { path: "tracked.txt", oldLine: 2, newLine: 2 };
		const text = " Keep both sides and the context. ".repeat(100);
		const rangeNote = { range: { start, end }, text };
		expect(
			state.comment("owner", next.id, {
				range: { start, end: { path: start.path, newLine: 13 } },
				text,
			}).error,
		).toBeDefined();
		const payload = {
			sessionID: "owner",
			reviewID: next.id,
			comment: anchored,
		};
		expect(
			await rpc.methods.comment.input["~standard"].validate(payload),
		).toEqual({ value: payload });
		expect(
			state.comment("owner", next.id, {
				range: { start: end, end: start },
				text,
			}),
		).toEqual({});
		const readback = state.get("owner");
		expect(readback?.comments).toEqual([anchored, rangeNote]);
		expect(
			await rpc.methods.pending.output["~standard"].validate(readback),
		).toEqual({ value: readback });
		expect(state.finish("owner", next.id, overall.text)).toEqual({});
		expect(await second).toEqual({
			status: "failed",
			instruction: expect.stringContaining("Address the developer findings"),
			findings: [anchored, rangeNote, overall],
		});

		changed = Promise.withResolvers<string>();
		const third = state.run("owner", cwd, input, controller.signal);
		expect(await Promise.race([third, changed.promise])).toBe("owner");
		const cancelled = state.get("owner");
		if (!cancelled) throw new Error("No cancellable review");
		const context = diffRows(
			cancelled.files[0].path,
			cancelled.files[0].patch,
		).find((row) => row.text === " context");
		expect(context?.anchor).toEqual({
			path: "tracked.txt",
			oldLine: 2,
			newLine: 2,
		});
		expect(
			state.comment("owner", cancelled.id, {
				anchor: context?.anchor,
				text: "Keep the context.",
			}),
		).toEqual({});
		controller.abort();
		expect(await third).toMatchObject({ status: "failed" });
		expect(state.finish("owner", cancelled.id).error).toBeDefined();
	} finally {
		state.close();
		await close();
	}
});

test("shows staged executable mode and both sides of a symlink type change", async () => {
	const { cwd, git, close } = await fixture();
	try {
		git("config", "core.fileMode", "false");
		git("update-index", "--chmod=+x", ".gitignore");
		await rm(join(cwd, "tracked.txt"));
		await symlink(".gitignore", join(cwd, "tracked.txt"));
		const snapshot = await capture(
			cwd,
			"direct",
			undefined,
			new AbortController().signal,
		);
		expect(snapshot.files.map((file) => file.path)).toEqual([
			".gitignore",
			"tracked.txt",
		]);
		expect(snapshot.files[0].patch).toContain(
			"old mode 100644\nnew mode 100755",
		);
		const patch = snapshot.files[1].patch;
		expect(patch).toContain("deleted file mode 100644");
		expect(patch).toContain("new file mode 120000");
		expect(
			diffRows("tracked.txt", patch)
				.filter((row) => row.anchor)
				.map((row) => [row.text, row.anchor]),
		).toEqual([
			["-base", { path: "tracked.txt", oldLine: 1 }],
			["+.gitignore", { path: "tracked.txt", newLine: 1 }],
		]);
	} finally {
		await close();
	}
});

test("session move/delete cancels before an in-flight location lookup resumes", async () => {
	const lookup = Promise.withResolvers<boolean>();
	const started = Promise.withResolvers<void>();
	const changes: string[] = [];
	const state = pendingReviews((id) => changes.push(id));
	const verdict = state.run(
		"owner",
		"/unused",
		{ mode: "direct", summary: "Review" },
		new AbortController().signal,
		() => {
			started.resolve();
			return lookup.promise;
		},
	);
	await started.promise;
	state.cancel("owner"); // The server forwards either session lifecycle event here.
	lookup.resolve(true); // The stale lookup still reports the old location.
	expect(await verdict).toEqual({
		status: "failed",
		instruction: "Review cancelled.",
	});
	expect(state.get("owner")).toBeNull();
	expect(changes).toEqual([]);
});

test("pendingMeta and getFilePatch expose file summaries separately from single-file patches", async () => {
	const { cwd, put, close } = await fixture();
	const ready = Promise.withResolvers<string>();
	const state = pendingReviews((sessionID) => ready.resolve(sessionID));
	try {
		await put("tracked.txt", "updated\n");
		await put("added.txt", "hello\nworld\n");
		const verdict = state.run(
			"owner",
			cwd,
			{ mode: "direct", summary: "Lazy diff test" },
			new AbortController().signal,
		);
		expect(await Promise.race([verdict, ready.promise])).toBe("owner");

		const meta = state.getMeta("owner");
		expect(meta).not.toBeNull();
		if (!meta) throw new Error("Expected pending review metadata");
		expect(meta.files).toHaveLength(2);
		for (const file of meta.files) {
			expect("patch" in file).toBe(false);
		}
		const addedMeta = meta.files.find((f) => f.path === "added.txt");
		expect(addedMeta).toMatchObject({
			path: "added.txt",
			indicator: "A",
			additions: 2,
			deletions: 0,
		});

		const addedPatch = state.getFilePatch("owner", meta.id, "added.txt");
		expect(addedPatch?.path).toBe("added.txt");
		expect(addedPatch?.patch).toContain("+hello");
		expect(state.getFilePatch("owner", meta.id, "missing.txt")).toBeNull();

		expect(state.finish("owner", meta.id)).toEqual({});
		expect(await verdict).toEqual({ status: "accepted" });

		// Archived review metadata and single-file patches remain accessible.
		const archivedMeta = state.getReviewMeta("owner", meta.id);
		expect(archivedMeta?.status).toBe("accepted");
		expect(archivedMeta?.files).toHaveLength(2);
		expect(
			state.getFilePatch("owner", meta.id, "tracked.txt")?.patch,
		).toContain("+updated");
	} finally {
		state.close();
		await close();
	}
});
