import type { ModelRef, OpenCodeEvent } from "@opencode/client";
import {
	type Activity,
	type ActivityChange,
	activityLabel,
	changeActivity,
} from "../src/features/agent-tree/activity";
import {
	describeModel,
	durationLabel,
	type MetricIdentity,
	type Metrics,
	type ModelCatalogEntry,
	observeRunning,
	observeStep,
} from "../src/features/agent-tree/metrics";
import {
	type AgentRow,
	type AgentSession,
	agentTree,
	type FilterMode,
	filterAgents,
} from "../src/features/agent-tree/model";

export type DesktopSessionStatus =
	"idle" | "busy" | "waiting-permission" | "waiting-question" | "error";

/** The fields of a desktop Session the agent tree reads. */
export interface DesktopAgentSession {
	id: string;
	serverId?: string;
	directory?: string;
	title?: string;
	parentId?: string | null;
	agent?: string;
	variant?: string | null;
	busy?: boolean;
	status?: DesktopSessionStatus;
	created?: number;
	updated?: number;
	providerId?: string | null;
	modelId?: string | null;
	version?: number;
}

export interface DesktopModelCatalogEntry {
	providerId: string;
	modelId: string;
	name: string;
}

export interface DesktopAgentEvent {
	type: string;
	data?: unknown;
	serverId?: string;
}

const TRACKED_EVENTS = new Set([
	"session.model.selected",
	"session.execution.started",
	"session.execution.succeeded",
	"session.execution.failed",
	"session.execution.interrupted",
	"session.step.started",
	"session.step.first-token",
	"session.step.streamed",
	"session.step.ended",
	"session.step.failed",
	"session.text.started",
	"session.text.ended",
	"session.reasoning.started",
	"session.reasoning.ended",
	"session.tool.input.started",
	"session.tool.called",
	"session.tool.success",
	"session.tool.failed",
]);

export function isTrackedGuiAgentEvent(type: string): boolean {
	return TRACKED_EVENTS.has(type);
}

export function sessionRunning(session: DesktopAgentSession): boolean {
	if (session.status === "error") return false;
	return session.busy === true || session.status === "busy";
}

export function sessionNeedsAttention(session: DesktopAgentSession): boolean {
	return (
		session.status === "waiting-permission" ||
		session.status === "waiting-question"
	);
}

function toAgentSession(session: DesktopAgentSession): AgentSession {
	return {
		id: session.id,
		parentID: session.parentId ?? undefined,
		agent: session.agent,
		title: session.title,
		outcome: session.status === "error" ? "failed" : undefined,
		time: { created: session.created ?? session.updated ?? 0 },
	};
}

/** Walk parent links to the root session, tolerating cycles and missing parents. */
export function findAgentRoot(
	sessions: readonly DesktopAgentSession[],
	sessionId: string,
): string | undefined {
	const byId = new Map(sessions.map((session) => [session.id, session]));
	if (!byId.has(sessionId)) return undefined;
	let current = sessionId;
	const seen = new Set<string>([current]);
	for (;;) {
		const parentId = byId.get(current)?.parentId;
		if (!parentId || seen.has(parentId) || !byId.has(parentId)) return current;
		seen.add(parentId);
		current = parentId;
	}
}

export function guiAgentTree(
	sessions: readonly DesktopAgentSession[],
	routedId: string,
): AgentRow[] {
	const byId = new Map(sessions.map((session) => [session.id, session]));
	const rootId = findAgentRoot(sessions, routedId);
	if (!rootId) return [];
	return agentTree(
		[...byId.values()].map(toAgentSession),
		rootId,
		(id) => {
			const session = byId.get(id);
			return session ? sessionRunning(session) : false;
		},
		(id) => {
			const session = byId.get(id);
			return session ? sessionNeedsAttention(session) : false;
		},
	);
}

export function guiAgentRows(
	sessions: readonly DesktopAgentSession[],
	routedId: string,
	filter: FilterMode,
): AgentRow[] {
	return filterAgents(guiAgentTree(sessions, routedId), filter);
}

export function configuredSessionModel(
	session: DesktopAgentSession | undefined,
): ModelRef | undefined {
	if (!session?.providerId || !session.modelId) return undefined;
	return {
		providerID: session.providerId,
		id: session.modelId,
		variant: session.variant ?? undefined,
	};
}

export function guiModelCatalog(
	entries: readonly DesktopModelCatalogEntry[] | undefined,
): ModelCatalogEntry[] {
	return (entries ?? []).map((entry) => ({
		providerID: entry.providerId,
		id: entry.modelId,
		name: entry.name,
	}));
}

export function describeGuiModel(
	session: DesktopAgentSession | undefined,
	identity: MetricIdentity,
	catalog: readonly ModelCatalogEntry[] | undefined,
) {
	return describeModel(identity, configuredSessionModel(session), catalog);
}

/**
 * Observe desktop session events with a local monotonic sequence and receipt
 * clock. The GUI event envelope does not expose durable sequence or server
 * creation timestamps, so only a complete sequence observed on this connection
 * can produce a rate sample.
 */
function syntheticMetricEvent(
	type: string,
	data: Record<string, unknown>,
	sessionID: string,
	seq: number,
	now: number,
): OpenCodeEvent {
	return {
		id: `gui-agent-tree-${sessionID}-${seq}`,
		type,
		created: now,
		durable: { aggregateID: sessionID, seq, version: 1 },
		data,
	} as unknown as OpenCodeEvent;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function activityChangeFor(
	type: string,
	data: Record<string, unknown>,
	activity: Activity,
): ActivityChange | undefined {
	const assistantMessageID =
		typeof data.assistantMessageID === "string"
			? data.assistantMessageID
			: undefined;
	switch (type) {
		case "session.execution.started":
		case "session.execution.succeeded":
		case "session.execution.failed":
		case "session.execution.interrupted":
			return { type: "reset" };
		case "session.text.started":
			return assistantMessageID
				? {
						type: "phase",
						key: `${assistantMessageID}:answering`,
						label: "answering",
					}
				: undefined;
		case "session.text.ended":
			return assistantMessageID
				? { type: "phase-ended", key: `${assistantMessageID}:answering` }
				: undefined;
		case "session.reasoning.started":
			return assistantMessageID
				? {
						type: "phase",
						key: `${assistantMessageID}:thinking`,
						label: "thinking",
					}
				: undefined;
		case "session.reasoning.ended":
			return assistantMessageID
				? { type: "phase-ended", key: `${assistantMessageID}:thinking` }
				: undefined;
		case "session.tool.input.started": {
			const id = typeof data.id === "string" ? data.id : undefined;
			const name = typeof data.name === "string" ? data.name : undefined;
			return assistantMessageID && id && name
				? { type: "tool", key: `${assistantMessageID}:${id}`, name }
				: undefined;
		}
		case "session.tool.called": {
			const id = typeof data.id === "string" ? data.id : undefined;
			if (!assistantMessageID || !id) return undefined;
			const key = `${assistantMessageID}:${id}`;
			return {
				type: "tool",
				key,
				name: activity.tools[key] ?? "tool",
			};
		}
		case "session.tool.success":
		case "session.tool.failed": {
			const id = typeof data.id === "string" ? data.id : undefined;
			return assistantMessageID && id
				? { type: "tool-ended", key: `${assistantMessageID}:${id}` }
				: undefined;
		}
		case "session.step.ended":
		case "session.step.failed":
			return { type: "step-ended" };
		default:
			return undefined;
	}
}

interface TrackedSession {
	metrics: Metrics;
	activity: Activity;
	seq: number;
	running: boolean;
}

const EMPTY_METRICS: Metrics = {};

export function createGuiAgentTracker() {
	const sessions = new Map<string, TrackedSession>();

	function syncFamily(
		familySessions: readonly DesktopAgentSession[],
		routedId: string,
		now: number,
	): boolean {
		const rows = guiAgentTree(familySessions, routedId);
		const byId = new Map(
			familySessions.map((session) => [session.id, session]),
		);
		const family = new Set(rows.map((row) => row.id));
		let changed = false;
		for (const id of [...sessions.keys()]) {
			if (family.has(id)) continue;
			sessions.delete(id);
			changed = true;
		}
		for (const id of family) {
			let state = sessions.get(id);
			if (!state) {
				state = {
					metrics: {},
					activity: { tools: {} },
					seq: 0,
					running: false,
				};
				sessions.set(id, state);
				changed = true;
			}
			const session = byId.get(id);
			const running = session ? sessionRunning(session) : false;
			if (state.running === running) continue;
			state.running = running;
			state.metrics = observeRunning(state.metrics, running, now);
			if (!running) {
				state.metrics = {
					...state.metrics,
					activeStep: undefined,
					step: undefined,
				};
				state.activity = { tools: {} };
			}
			changed = true;
		}
		return changed;
	}

	function handleEvent(event: DesktopAgentEvent, now: number): boolean {
		if (!isTrackedGuiAgentEvent(event.type)) return false;
		if (!isRecord(event.data)) return false;
		const sessionID =
			typeof event.data.sessionID === "string"
				? event.data.sessionID
				: undefined;
		if (!sessionID) return false;
		const state = sessions.get(sessionID);
		if (!state) return false;
		state.seq += 1;
		const data = event.data;
		const nextMetrics = observeStep(
			state.metrics,
			syntheticMetricEvent(event.type, data, sessionID, state.seq, now),
		);
		const change = activityChangeFor(event.type, data, state.activity);
		const nextActivity = change
			? changeActivity(state.activity, change)
			: state.activity;
		if (nextMetrics === state.metrics && nextActivity === state.activity)
			return false;
		state.metrics = nextMetrics;
		state.activity = nextActivity;
		return true;
	}

	function disconnect(now: number): boolean {
		let changed = false;
		for (const state of sessions.values()) {
			const stopped = observeRunning(state.metrics, false, now);
			if (state.running) {
				state.running = false;
				changed = true;
			}
			if (
				state.metrics.activeStep ||
				state.metrics.step ||
				state.metrics.selected ||
				state.metrics.effective ||
				state.metrics.sample
			) {
				// Match reconnect behavior: keep only observed active time, not
				// identities or samples from the replaced event connection.
				state.metrics =
					stopped.active === undefined ? {} : { active: stopped.active };
				changed = true;
			} else if (stopped !== state.metrics) {
				state.metrics = stopped;
				changed = true;
			}
			if (
				state.activity.phase ||
				Object.keys(state.activity.tools).length > 0
			) {
				state.activity = { tools: {} };
				changed = true;
			}
		}
		return changed;
	}

	return {
		syncFamily,
		handleEvent,
		disconnect,
		metricsFor(id: string): Metrics {
			return sessions.get(id)?.metrics ?? EMPTY_METRICS;
		},
		durationFor(id: string, now: number): string {
			return durationLabel(sessions.get(id)?.metrics ?? EMPTY_METRICS, now);
		},
		activityTextFor(id: string): string {
			const activity = sessions.get(id)?.activity;
			return activity
				? activityLabel(activity).replace(/\s+/g, " ").trim()
				: "";
		},
		anyRunning(): boolean {
			for (const state of sessions.values()) {
				if (state.running) return true;
			}
			return false;
		},
	};
}
