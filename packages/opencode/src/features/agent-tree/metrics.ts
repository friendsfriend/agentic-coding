import type { ModelInfo, ModelRef, OpenCodeEvent } from "@opencode/client";

type Step = {
	id: string;
	model: ModelRef;
	seq: number;
	first?: number;
	streamed?: number;
	text?: boolean;
};

export type Metrics = {
	active?: number;
	since?: number;
	selected?: ModelRef;
	activeStep?: { id: string; model: ModelRef };
	effective?: ModelRef;
	step?: Step;
	sample?: { model: ModelRef; rate: number };
};

function sameModel(left: ModelRef | undefined, right: ModelRef): boolean {
	return (
		left?.id === right.id &&
		left.providerID === right.providerID &&
		left.variant === right.variant
	);
}

export function observeRunning(
	state: Metrics,
	running: boolean,
	now: number,
): Metrics {
	if (running)
		return state.since === undefined ? { ...state, since: now } : state;
	if (state.since === undefined) return state;
	return {
		...state,
		since: undefined,
		active: (state.active ?? 0) + Math.max(0, now - state.since),
	};
}

/** A snapshot must not overwrite a lifecycle event or outlive a membership. */
export function reconnectScope(family: ReadonlySet<string>) {
	const eligible = new Set(family);
	return {
		observeLifecycle(id: string) {
			eligible.delete(id);
		},
		retain(members: ReadonlySet<string>) {
			for (const id of eligible) if (!members.has(id)) eligible.delete(id);
		},
		*statuses(members: ReadonlySet<string>, active: object) {
			for (const id of eligible) {
				if (members.has(id)) yield [id, Object.hasOwn(active, id)] as const;
			}
		},
	};
}

export function observeStep(state: Metrics, event: OpenCodeEvent): Metrics {
	if (event.type === "server.connected") return { active: state.active };
	if (event.type === "session.model.selected") {
		state = {
			...state,
			selected: event.data.model,
			sample: undefined,
		};
	}
	if (event.type === "session.step.started") {
		return {
			...state,
			activeStep: {
				id: event.data.assistantMessageID,
				model: event.data.model,
			},
			effective: event.data.model,
			step: {
				id: event.data.assistantMessageID,
				seq: event.durable.seq,
				model: event.data.model,
			},
		};
	}
	if (
		state.activeStep &&
		(event.type.startsWith("session.execution.") ||
			((event.type === "session.step.ended" ||
				event.type === "session.step.failed") &&
				event.data.assistantMessageID === state.activeStep.id))
	) {
		state = { ...state, activeStep: undefined };
	}
	const step = state.step;
	if (!step || !("durable" in event) || !event.durable) return state;
	if (
		event.durable.aggregateID !==
		("sessionID" in event.data ? event.data.sessionID : undefined)
	)
		return state;
	if (event.durable.seq !== step.seq + 1) return { ...state, step: undefined };
	const next = { ...step, seq: event.durable.seq };
	if (event.type.startsWith("session.execution."))
		return { ...state, step: undefined };
	if (
		"assistantMessageID" in event.data &&
		event.data.assistantMessageID === step.id
	) {
		if (event.type.startsWith("session.tool."))
			return { ...state, step: undefined };
		switch (event.type) {
			case "session.text.started":
				return { ...state, step: { ...next, text: true } };
			case "session.step.first-token":
				return {
					...state,
					step:
						step.first === undefined && Number.isFinite(event.created)
							? { ...next, first: event.created }
							: undefined,
				};
			case "session.step.streamed":
				return {
					...state,
					step:
						step.text &&
						step.first !== undefined &&
						step.streamed === undefined &&
						Number.isFinite(event.created) &&
						event.created > step.first
							? { ...next, streamed: event.created }
							: undefined,
				};
			case "session.step.failed":
				return { ...state, step: undefined };
			case "session.step.ended": {
				const rate =
					(event.data.finish === "stop" || event.data.finish === "length") &&
					step.first !== undefined &&
					step.streamed !== undefined &&
					event.created >= step.streamed
						? (event.data.tokens.output * 1000) / (step.streamed - step.first)
						: 0;
				return {
					...state,
					step: undefined,
					sample:
						Number.isFinite(rate) &&
						rate > 0 &&
						(!state.selected || sameModel(state.selected, step.model))
							? { model: step.model, rate }
							: state.sample,
				};
			}
		}
	}
	return { ...state, step: next };
}

export function durationLabel(
	state: Pick<Metrics, "active" | "since">,
	now: number,
): string {
	const active =
		state.since === undefined
			? state.active
			: (state.active ?? 0) + Math.max(0, now - state.since);
	const seconds = active === undefined ? undefined : Math.floor(active / 1000);
	return seconds === undefined
		? "—"
		: seconds < 60
			? `${seconds}s`
			: seconds < 3600
				? `${Math.floor(seconds / 60)}m${seconds % 60}s`
				: `${Math.floor(seconds / 3600)}h`;
}

export type MetricIdentity = Pick<
	Metrics,
	"selected" | "activeStep" | "effective" | "sample"
>;

export type ModelCatalogEntry = Pick<ModelInfo, "providerID" | "id" | "name">;

export function describeModel(
	state: MetricIdentity,
	configured: ModelRef | undefined,
	catalog: readonly ModelCatalogEntry[] | undefined,
) {
	// Model capture precedes async preparation. Neither the step event nor its
	// dispatch timestamp proves that a conflicting selection was incorporated.
	const current =
		state.activeStep?.model ?? state.selected ?? state.effective ?? configured;
	const sample = state.sample;
	const rate =
		sample && sameModel(current, sample.model)
			? sample.rate < 0.1
				? "<0.1"
				: sample.rate >= 1000
					? `${(sample.rate / 1000).toPrecision(2)}k`
					: sample.rate.toFixed(1)
			: "—";
	const name = current
		? (catalog?.find(
				(item) =>
					item.providerID === current.providerID && item.id === current.id,
			)?.name ?? current.id)
		: "—";
	return {
		rate,
		name: `${name}${current?.variant ? `#${current.variant}` : ""}`
			.replace(/\s+/g, " ")
			.trim(),
	};
}
