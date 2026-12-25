import { expect, test } from "bun:test";
import { pendingDesignReviews } from "../../../src/features/design-review/pending";
import type { DesignSummary } from "../../../src/features/design-review/protocol";

const SOURCE = [
	"screen Home", // 1
	"  box Greeting", // 2
	"    title Welcome back", // 3
	"    text Pick a workspace", // 4
	"  box Actions", // 5
	"    button {primary} New project", // 6
	"    item {success} Synced · just now", // 7
].join("\n");

function launch(
	state: ReturnType<typeof pendingDesignReviews>,
	sessionID: string,
	input: { summary: string; source: string },
	options?: {
		isLocal?: () => Promise<boolean>;
		messageID?: string;
	},
) {
	const ready = Promise.withResolvers<DesignSummary>();
	let sawPending = false;
	const controller = new AbortController();
	const verdict = state.run(
		sessionID,
		input,
		controller.signal,
		options?.isLocal ?? (async () => true),
		{
			messageID: options?.messageID ?? "message-1",
			onUpdate: (summary) => {
				if (!sawPending && summary.status === "pending") {
					sawPending = true;
					ready.resolve(summary);
				}
			},
		},
	);
	return { verdict, pending: ready.promise, controller };
}

test("pending reviews validate the outline before reserving a session", async () => {
	const state = pendingDesignReviews(() => {});
	const signal = new AbortController().signal;
	const invalidOutline = await state.run(
		"session-1",
		{ summary: "A design", source: "bogus line" },
		signal,
		async () => true,
	);
	expect(invalidOutline.status).toBe("failed");
	if (invalidOutline.status === "failed") {
		expect(invalidOutline.instruction).toContain("Fix the `ui` outline");
		expect(invalidOutline.issues?.[0]?.line).toBe(1);
		expect(invalidOutline.issues?.[0]?.msg).toContain("unknown part `bogus`");
	}
	expect(state.get("session-1")).toBeNull();
	expect(state.history("session-1")).toEqual([]);

	const invalidSummary = await state.run(
		"session-1",
		{ summary: "   ", source: SOURCE },
		signal,
		async () => true,
	);
	expect(invalidSummary.status).toBe("failed");
	if (invalidSummary.status === "failed") {
		expect(invalidSummary.instruction).toContain("non-empty Markdown summary");
	}
	expect(state.get("session-1")).toBeNull();
	state.close();
});

test("accepting a design returns the filtered outline and records removed elements", async () => {
	let changes = 0;
	const state = pendingDesignReviews(() => {
		changes += 1;
	});
	const { verdict, pending } = launch(state, "session-2", {
		summary: "A home screen with a greeting and actions.",
		source: SOURCE,
	});
	const summary = await pending;
	expect(summary).toMatchObject({
		messageID: "message-1",
		status: "pending",
		stats: { screens: 1, elements: 7 },
	});
	const live = state.get("session-2");
	expect(live).toMatchObject({
		id: summary.id,
		status: "pending",
		summary: "A home screen with a greeting and actions.",
		source: SOURCE,
		removed: [],
		comment: "",
	});
	expect(state.history("session-2").map((entry) => entry.status)).toEqual([
		"pending",
	]);
	expect(state.getReview("session-2", summary.id)?.id).toBe(summary.id);

	expect(
		state.finish("session-2", summary.id, "accept", "keep this note", []),
	).toEqual({
		error: "Clear the comment before accepting the design, or request changes.",
	});
	expect(
		state.finish("session-2", summary.id, "accept", "", ["missing:L1"]),
	).toEqual({
		error: "One or more removed elements do not match the current outline.",
	});
	expect(state.get("session-2")?.id).toBe(summary.id);

	const accepted = state.finish("session-2", summary.id, "accept", "", [
		"home:L2",
	]);
	expect(accepted).toEqual({});
	const result = await verdict;
	expect(result.status).toBe("accepted");
	if (result.status === "accepted") {
		expect(result.instruction).toContain("accepted this design outline");
		expect(result.filteredSource.split("\n")).toEqual([
			"screen Home",
			"  box Actions",
			"    button {primary} New project",
			"    item {success} Synced · just now",
		]);
		expect(result.removedElements).toEqual([
			{ id: "home:L2", type: "box", context: '"Greeting"' },
		]);
	}
	expect(state.get("session-2")).toBeNull();
	expect(state.getReview("session-2", summary.id)).toMatchObject({
		status: "accepted",
		removed: ["home:L2"],
		comment: "",
	});
	expect(state.history("session-2").map((entry) => entry.status)).toEqual([
		"accepted",
	]);
	expect(changes).toBe(2);
	state.close();
});

test("requesting changes returns the comment, removed elements and filtered outline", async () => {
	const state = pendingDesignReviews(() => {});
	const { verdict, pending } = launch(
		state,
		"session-3",
		{ summary: "Initial outline", source: SOURCE },
		{ messageID: "message-2" },
	);
	const summary = await pending;
	expect(
		state.finish(
			"session-3",
			summary.id,
			"request_changes",
			"  Make the primary action clearer.  ",
			["home:L6"],
		),
	).toEqual({});
	const result = await verdict;
	expect(result.status).toBe("failed");
	if (result.status === "failed") {
		expect(result.instruction).toContain("requested changes");
		expect(result.comment).toBe("Make the primary action clearer.");
		expect(result.removedElements).toEqual([
			{ id: "home:L6", type: "button", context: '"New project"' },
		]);
		expect(result.filteredSource).toContain("box Actions");
		expect(result.filteredSource).not.toContain("New project");
	}
	const record = state.getReview("session-3", summary.id);
	expect(record).toMatchObject({
		status: "changes_requested",
		comment: "Make the primary action clearer.",
		removed: ["home:L6"],
	});
	expect(state.get("session-3")).toBeNull();
	expect(state.history("session-3")[0]).toMatchObject({
		id: summary.id,
		status: "changes_requested",
	});
	state.close();
});

test("a revised design can be reviewed after changes were requested", async () => {
	const state = pendingDesignReviews(() => {});
	const first = launch(state, "session-4", {
		summary: "First pass",
		source: SOURCE,
	});
	const firstSummary = await first.pending;
	state.finish(
		"session-4",
		firstSummary.id,
		"request_changes",
		"Tighten it",
		[],
	);
	await first.verdict;

	const second = launch(state, "session-4", {
		summary: "Second pass",
		source: SOURCE,
	});
	const secondSummary = await second.pending;
	expect(secondSummary.id).not.toBe(firstSummary.id);
	expect(state.history("session-4")).toHaveLength(2);
	state.finish("session-4", secondSummary.id, "accept", "", []);
	const result = await second.verdict;
	expect(result.status).toBe("accepted");
	expect(state.history("session-4").map((entry) => entry.status)).toEqual([
		"changes_requested",
		"accepted",
	]);
	state.close();
});

test("cancellation, location changes and duplicate pending reviews settle cleanly", async () => {
	const state = pendingDesignReviews(() => {});
	const first = launch(state, "session-5", {
		summary: "Waiting",
		source: SOURCE,
	});
	await first.pending;
	const duplicate = await state.run(
		"session-5",
		{ summary: "Another", source: SOURCE },
		new AbortController().signal,
		async () => true,
	);
	expect(duplicate.status).toBe("failed");
	if (duplicate.status === "failed") {
		expect(duplicate.instruction).toContain("Too many pending design reviews");
	}
	state.cancel("session-5");
	const cancelled = await first.verdict;
	expect(cancelled.status).toBe("failed");
	expect(state.get("session-5")).toBeNull();
	expect(state.history("session-5")[0]?.status).toBe("cancelled");

	const remote = launch(
		state,
		"session-6",
		{ summary: "Remote", source: SOURCE },
		{ isLocal: async () => false },
	);
	const remoteResult = await remote.verdict;
	expect(remoteResult.status).toBe("failed");
	if (remoteResult.status === "failed") {
		expect(remoteResult.instruction).toContain("not available");
	}
	expect(state.get("session-6")).toBeNull();
	expect(state.history("session-6")).toEqual([]);

	const forgotten = launch(state, "session-7", {
		summary: "Forget me",
		source: SOURCE,
	});
	await forgotten.pending;
	state.forget("session-7");
	expect((await forgotten.verdict).status).toBe("failed");
	expect(state.history("session-7")).toEqual([]);
	expect(state.get("session-7")).toBeNull();
	state.close();
});
