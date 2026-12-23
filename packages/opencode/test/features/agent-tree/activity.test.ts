import { expect, test } from "bun:test";
import type {
	SessionMessageAssistant,
	SessionMessageInfo,
} from "@opencode/client";
import {
	type Activity,
	activityLabel,
	cachedActivity,
	changeActivity,
	statusLabel,
} from "../../../src/features/agent-tree/activity.ts";

test("working status is replaced by its action while keeping the spinner and column aligned", () => {
	expect(statusLabel("working", "thinking", "⠋", 12)).toBe("  ⠋ thinking");
	expect(statusLabel("working", "very-long-tool-name", "⠋", 12)).toBe(
		"⠋ very-long…",
	);
	expect(statusLabel("idle", "old tool", "⠋", 12)).toBe("        idle");
	expect(statusLabel("working", "", "⠋", 12).trim()).toBe("⠋ working");
	expect(statusLabel("working", "shell", "", 6)).toBe(" shell");
});

test("live activity follows thinking, answering and parallel tools without stale completion labels", () => {
	let activity: Activity = { tools: {} };
	activity = changeActivity(activity, {
		type: "phase",
		key: "message:thinking",
		label: "thinking",
	});
	expect(activityLabel(activity)).toBe("thinking");
	activity = changeActivity(activity, {
		type: "phase",
		key: "message:answering",
		label: "answering",
	});
	activity = changeActivity(activity, {
		type: "phase-ended",
		key: "message:thinking",
	});
	expect(activityLabel(activity)).toBe("answering");
	activity = changeActivity(activity, {
		type: "phase-ended",
		key: "message:answering",
	});
	activity = changeActivity(activity, {
		type: "tool",
		key: "message:a",
		name: "shell",
	});
	activity = changeActivity(activity, {
		type: "tool",
		key: "message:b",
		name: "grep",
	});
	expect(activityLabel(activity)).toBe("shell, grep");
	activity = changeActivity(activity, { type: "step-ended" });
	activity = changeActivity(activity, { type: "tool-ended", key: "message:a" });
	expect(activityLabel(activity)).toBe("grep");
	activity = changeActivity(activity, { type: "tool-ended", key: "message:b" });
	expect(activityLabel(activity)).toBe("");
	activity = changeActivity(activity, {
		type: "tool",
		key: "message:c",
		name: "read",
	});
	activity = changeActivity(activity, { type: "reset" });
	expect(activityLabel(activity)).toBe("");
});

test("cached activity recovers an in-flight tool, not completed tools or old answer text", () => {
	const message: SessionMessageAssistant = {
		id: "message",
		type: "assistant",
		agent: "general",
		model: { providerID: "test", id: "test" },
		time: { created: 1 },
		content: [
			{ type: "text", text: "An earlier answer" },
			{
				type: "tool",
				id: "a",
				name: "read",
				time: { created: 1 },
				state: { status: "running", input: {}, metadata: {} },
			},
		],
	};
	expect(activityLabel(cachedActivity([message]))).toBe("read");
	const finished: SessionMessageInfo = {
		...message,
		content: [
			{ type: "text", text: "An earlier answer" },
			{
				type: "tool",
				id: "a",
				name: "read",
				time: { created: 1, completed: 2 },
				state: {
					status: "completed",
					input: {},
					metadata: {},
					content: [{ type: "text", text: "done" }],
				},
			},
		],
	};
	expect(activityLabel(cachedActivity([finished]))).toBe("");
	const idle: SessionMessageInfo = {
		id: "idle",
		type: "idle",
		outcome: "succeeded",
		time: { created: 2 },
	};
	expect(activityLabel(cachedActivity([message, idle]))).toBe("");
});
