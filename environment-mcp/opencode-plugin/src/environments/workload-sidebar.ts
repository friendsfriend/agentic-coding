import * as z from "zod/v4";
import {
	ownedWorkloadLimit,
	workloadServiceName,
} from "../../../src/domain/owned-workload.ts";
import type { UiCapabilityApi } from "../../../src/ui/capability-api.ts";
import { UiCapabilityError } from "../../../src/ui/http-capability-api.ts";
import type { createEnvironmentEvents } from "../client.ts";
import type { PushHealth } from "../push-health.ts";

export function workloadPushIndicator(state: PushHealth | undefined) {
	if (!state)
		return {
			glyph: "○",
			tone: "muted",
			label: "Push unavailable",
			detail: "Push unavailable",
		} as const;
	const streams = [state.completion, state.runtimeExit];
	const indicator = streams.some((stream) => stream.lifecycle === "failed")
		? ({ glyph: "×", tone: "error", label: "Push failed" } as const)
		: streams.some((stream) => stream.lifecycle === "reconnecting")
			? ({ glyph: "◌", tone: "warning", label: "Push reconnecting" } as const)
			: ({ glyph: "●", tone: "success", label: "Push connected" } as const);
	const replay = streams.some((stream) => stream.replay === "gap")
		? " · replay gap"
		: streams.some((stream) => stream.replay === "reconciled")
			? " · receipts reconciled"
			: "";
	return {
		glyph: indicator.glyph,
		tone: indicator.tone,
		label: indicator.label + replay,
		detail:
			indicator.tone === "success" && !replay
				? undefined
				: indicator.label + replay,
	};
}

const inventorySchema = z.object({
	workloads: z
		.array(
			z.object({
				app: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
				service: z.string().regex(workloadServiceName).optional(),
				state: z.enum(["running", "exited", "unknown"]),
				source: z
					.enum([
						"process",
						"docker-running",
						"podman-running",
						"docker-health",
						"podman-health",
						"retained-exit",
					])
					.optional(),
				engineHealth: z.enum(["ready", "waiting"]).optional(),
			}),
		)
		.max(ownedWorkloadLimit),
	truncated: z.boolean(),
});

export type SidebarInventory = {
	rows: {
		name: string;
		status: "Running" | "Engine healthy" | "Engine not ready";
	}[];
	unknown: boolean;
	truncated: boolean;
};

export const inventoryGuidance = {
	update: "Update the Environment controller to check apps.",
	unauthorized: "Use an authorized workspace to check apps.",
	unavailable:
		"Can’t check apps. Check the Environment controller connection and refresh.",
} as const;

export type InventoryIssue = keyof typeof inventoryGuidance;

function observationIssue(error: unknown): InventoryIssue {
	if (error instanceof UiCapabilityError) {
		if (error.status === 409 && error.code === "repository-unauthorized")
			return "unauthorized";
		if (
			(error.status === 400 && error.code === "invalid-input") ||
			(error.status === 404 && error.code === "Capability not found") ||
			(error.code === "invalid-response" &&
				error.status !== undefined &&
				error.status >= 200 &&
				error.status < 300)
		)
			return "update";
	}
	return "unavailable";
}

export function watchWorkloads(input: {
	workspace: string;
	api: UiCapabilityApi;
	events?: ReturnType<typeof createEnvironmentEvents>;
	show: (state: {
		inventory?: SidebarInventory;
		issue?: InventoryIssue;
		stale: boolean;
		reading: boolean;
	}) => void;
}) {
	const abort = new AbortController();
	const { signal } = abort;
	let connected = false;
	let dirty = false;
	let reading = false;
	let inventory: SidebarInventory | undefined;
	let issue: InventoryIssue | undefined;
	const show = () => {
		if (!signal.aborted)
			input.show({ inventory, issue, stale: !connected, reading });
	};
	async function refresh() {
		if (signal.aborted) return;
		dirty = true;
		if (reading) return;
		reading = true;
		show();
		try {
			while (dirty && !signal.aborted) {
				dirty = false;
				let next: SidebarInventory | undefined;
				let failure: InventoryIssue | undefined;
				try {
					const parsed = inventorySchema.safeParse(
						await input.api.invoke(
							"env_status",
							{ workspace: input.workspace },
							{ signal },
						),
					);
					if (!parsed.success) failure = "update";
					else {
						const observation = parsed.data;
						next = {
							rows: observation.workloads.flatMap((row) =>
								row.state !== "running"
									? []
									: [
											{
												name: row.service ?? row.app,
												status:
													row.source !== "docker-health" &&
													row.source !== "podman-health"
														? "Running"
														: row.engineHealth === "ready"
															? "Engine healthy"
															: row.engineHealth === "waiting"
																? "Engine not ready"
																: "Running",
											},
										],
							),
							unknown: observation.workloads.some(
								(row) => row.state === "unknown",
							),
							truncated: observation.truncated,
						};
					}
				} catch (error) {
					failure = observationIssue(error);
				}
				if (!dirty && !signal.aborted) {
					inventory = next;
					issue = failure;
				}
			}
		} finally {
			reading = false;
			show();
		}
	}
	const disconnected = () => {
		connected = false;
		show();
	};
	void refresh();
	void input.events
		?.subscribe(
			signal,
			(event) => {
				if (signal.aborted) return;
				if (event.type === "snapshot") connected = true;
				if (event.type === "snapshot" || (connected && event.type === "status"))
					void refresh();
			},
			disconnected,
		)
		.then(disconnected, disconnected);
	return { refresh, dispose: () => abort.abort() };
}
