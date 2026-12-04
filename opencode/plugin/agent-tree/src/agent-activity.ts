import type { SessionMessageInfo } from "@opencode/client";
import type { Status } from "./agent-tree-model";

export function statusLabel(
	status: Status,
	activity: string,
	spinner: string,
	width: number,
): string {
	const prefix = status === "working" && spinner ? `${spinner} ` : "";
	const label = (status === "working" ? activity || "working" : status)
		.replace(/\s+/g, " ")
		.trim();
	const available = Math.max(1, width - prefix.length);
	const characters = Array.from(label);
	const clipped =
		characters.length > available
			? `${characters.slice(0, available - 1).join("")}…`
			: label;
	const text = `${prefix}${clipped}`;
	return " ".repeat(Math.max(0, width - Array.from(text).length)) + text;
}

export interface Activity {
	phase?: { key: string; label: string };
	tools: Record<string, string>;
}

export type ActivityChange =
	| { type: "phase"; key: string; label: string }
	| { type: "phase-ended"; key: string }
	| { type: "tool"; key: string; name: string }
	| { type: "tool-ended"; key: string }
	| { type: "step-ended" }
	| { type: "reset" };

export function changeActivity(
	activity: Activity,
	change: ActivityChange,
): Activity {
	switch (change.type) {
		case "reset":
			return { tools: {} };
		case "phase":
			return { ...activity, phase: { key: change.key, label: change.label } };
		case "phase-ended":
			return activity.phase?.key === change.key
				? { ...activity, phase: undefined }
				: activity;
		case "step-ended":
			return { ...activity, phase: undefined };
		case "tool":
			return {
				...activity,
				tools: { ...activity.tools, [change.key]: change.name },
			};
		case "tool-ended": {
			const tools = { ...activity.tools };
			delete tools[change.key];
			return { ...activity, tools };
		}
	}
}

/** Read only already-cached content. Do not mistake old answer text for live output. */
export function cachedActivity(
	messages: readonly SessionMessageInfo[],
): Activity {
	const activity: Activity = { tools: {} };
	for (let index = messages.length - 1; index >= 0; index--) {
		const message = messages[index];
		if (message.type === "idle") break;
		if (message.type !== "assistant") continue;
		for (const part of message.content) {
			if (
				part.type === "tool" &&
				(part.state.status === "running" || part.state.status === "streaming")
			) {
				activity.tools[`${message.id}:${part.id}`] = part.name;
			}
			if (
				part.type === "reasoning" &&
				message.time.completed === undefined &&
				part.time &&
				part.time.completed === undefined
			) {
				activity.phase = { key: `${message.id}:thinking`, label: "thinking" };
			}
		}
		break;
	}
	return activity;
}

export function activityLabel(activity: Activity): string {
	const names = [...new Set(Object.values(activity.tools))];
	if (names.length)
		return names.length > 2
			? `${names.slice(0, 2).join(", ")} +${names.length - 2}`
			: names.join(", ");
	return activity.phase?.label ?? "";
}
