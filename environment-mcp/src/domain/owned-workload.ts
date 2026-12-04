export const ownedWorkloadLimit = 8;

/** Observations only. No engine IDs, paths, plans or control handles. */
export type OwnedWorkload = {
	app: string;
	operationId: string;
	kind: "process" | "container" | "helm-release";
	state: "running" | "exited" | "unknown";
	source?:
		| "process"
		| "docker-running"
		| "podman-running"
		| "docker-health"
		| "podman-health"
		| "retained-exit";
	engineHealth?: "ready" | "waiting";
};

export type OwnedWorkloads = { workloads: OwnedWorkload[]; truncated: boolean };
