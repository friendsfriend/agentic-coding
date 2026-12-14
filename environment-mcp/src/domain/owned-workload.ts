export const ownedWorkloadLimit = 8;
export const workloadServiceName = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;

/** Observations only. No engine IDs, plans or control handles. */
export type OwnedWorkload = {
	app: string;
	/** Recorded launch directory, exposed only for app-family observation. */
	worktree?: { directory: string; main: boolean };
	/** Compose service label, when observed on the owned container. */
	service?: string;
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

export type OwnedWorkloads = {
	workloads: OwnedWorkload[];
	truncated: boolean;
	note?: "workspace-not-managed";
};
