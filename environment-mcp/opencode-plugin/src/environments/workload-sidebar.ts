import * as z from "zod/v4";
import { ownedWorkloadLimit } from "../../../src/domain/owned-workload.ts";
import type { UiCapabilityApi } from "../../../src/ui/capability-api.ts";
import type { createEnvironmentEvents } from "../client.ts";
import type { PushHealth } from "../push-health.ts";

export function workloadPushLabel(state: PushHealth | undefined) {
	if (!state) return "○ Push unavailable";
	const streams = [state.completion, state.runtimeExit];
	const lifecycle = streams.some((stream) => stream.lifecycle === "failed")
		? "! Push failed"
		: streams.some((stream) => stream.lifecycle === "reconnecting")
			? "◌ Push reconnecting"
			: "● Push connected";
	const replay = streams.some((stream) => stream.replay === "gap")
		? " · replay gap"
		: streams.some((stream) => stream.replay === "reconciled")
			? " · receipts reconciled"
			: "";
	return lifecycle + replay;
}

const inventorySchema = z.object({
	workloads: z
		.array(
			z.object({
				app: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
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

export function watchWorkloads(input: {
	workspace: string;
	api: UiCapabilityApi;
	events?: ReturnType<typeof createEnvironmentEvents>;
	show: (state: {
		inventory?: SidebarInventory;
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
	const show = () => {
		if (!signal.aborted) input.show({ inventory, stale: !connected, reading });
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
				try {
					const observation = inventorySchema.parse(
						await input.api.invoke(
							"env_status",
							{ workspace: input.workspace },
							{ signal },
						),
					);
					next = {
						rows: observation.workloads.flatMap((row) =>
							row.state !== "running"
								? []
								: [
										{
											name: row.app,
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
				} catch {
					/* Missing or malformed observation is unavailable. */
				}
				if (!dirty) inventory = next;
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
