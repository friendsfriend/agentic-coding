import * as z from "zod/v4";

const boundedIdentity = z.string().trim().min(1).max(256);
export const runtimeExitSchema = z.strictObject({
	eventId: z.string().min(1).max(128),
	resourceId: z.uuid(),
	operationId: z.uuid(),
	app: boundedIdentity,
	target: boundedIdentity,
	workspace: z.string().min(1).max(4096),
	kind: z.enum(["process", "container"]),
	exitedAt: z.string().datetime(),
	exitCode: z.number().int().nullable(),
	requested: z.boolean(),
	source: z.enum(["process-exit", "container-wait"]),
});
export type RuntimeExit = z.output<typeof runtimeExitSchema>;
export const operationIntentSchema = z.strictObject({
	app: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
	target: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
	repository: z.string().min(1).max(4096).optional(),
});
const workspaceSchema = z.strictObject({
	directory: z.string(),
	device: z.string(),
	inode: z.string(),
});
export const scopeRecordSchema = z.strictObject({
	id: z.uuid(),
	principal: boundedIdentity,
	host: z.uuid(),
	workspace: workspaceSchema,
	state: z.enum(["active", "closing", "closed", "interrupted"]),
	revision: z.number().int().positive(),
});
export const operationRecordSchema = z.strictObject({
	id: z.uuid(),
	scope: z.uuid(),
	host: z.uuid(),
	kind: z.enum(["dependency-bindings", "executable", "launch"]),
	identity: z.string(),
	plan: z.string(),
	digest: z.string().regex(/^[a-f0-9]{64}$/),
	/** `awaiting-approval` and `rejected` remain readable for journals written
	 * before direct execution; new operations start approved and are issued
	 * immediately. */
	state: z.enum([
		"awaiting-approval",
		"approved",
		"rejected",
		"issued",
		"completed",
		"interrupted",
	]),
	revision: z.number().int().positive(),
	createdAt: z.number().int(),
	/** Last durable state transition; absent in journals written before async
	 * completion events. */
	updatedAt: z.number().int().optional(),
	/** Cooperative cancellation intent. A terminal outcome remains immutable;
	 * this flag only distinguishes a requested cancellation from an
	 * interrupted/unknown operation. */
	cancelRequested: z.boolean().optional(),
	inspectionRequired: z.boolean(),
	/** Set only by the explicit, resource-proven inspection resolution path.
	 * The interrupted state and terminal history remain authoritative. */
	inspectionResolvedAt: z.number().int().optional(),
	inspectionResolution: z.enum(["explicit"]).optional(),
	result: z.string().optional(),
	/** Later runtime observations do not rewrite the immutable startup result. */
	runtimeExits: z.array(runtimeExitSchema).max(32).optional(),
});
export type OperationIntent = z.output<typeof operationIntentSchema>;
export type ScopeRecord = z.output<typeof scopeRecordSchema>;
export type OperationRecord = z.output<typeof operationRecordSchema>;

export class OperationRefusal extends Error {
	constructor(
		readonly code:
			| "journal-unavailable"
			| "notifications-unavailable"
			| "scope-unavailable"
			| "operation-unavailable"
			| "compose-model-too-large"
			| "operation-in-progress"
			| "request-conflict"
			| "journal-capacity"
			| "cleanup-unavailable"
			| "configuration-busy"
			| "configuration-refresh-invalid"
			| "repository-ambiguous"
			| "repository-unauthorized"
			| "network-prerequisite-unavailable"
			| "secret-reference-unavailable"
			| "worktree-unsupported"
			| "force-lease-missing"
			| "provider-not-configured"
			| "provider-token-unavailable"
			| "provider-unauthorized"
			| "provider-forbidden"
			| "provider-not-found"
			| "provider-rate-limited"
			| "provider-unavailable"
			| "provider-invalid"
			| "provider-response-too-large"
			| "kubernetes-cluster-unavailable"
			| "provider-write-unavailable"
			| "provider-write-in-progress"
			| "git-write-in-progress"
			| "provider-head-changed"
			| "config-stale"
			| "config-invalid"
			| "config-repository-family"
			| "config-write-unavailable"
			| "app-not-found"
			| "app-exists"
			| "app-has-targets"
			| "target-not-found"
			| "target-exists"
			| "target-referenced"
			| "target-is-default"
			| "instance-ambiguous"
			| "artifact-binding-required"
			| "artifact-unavailable"
			| "artifact-verification-unavailable"
			| "launch-unavailable"
			| "launch-replace-required"
			| "runtime-identity-conflict"
			| "retirement-blocked",
	) {
		super(code);
	}
}

export type OperationSubject = {
	app: string;
	target: string;
	action?: string;
	repository?: string;
	worktree?: string;
};

/** Safe UI attribution from the frozen plan. The plan itself never leaves the
 * private execution plan; the UI only receives the exact app/target/action
 * and repository directory. */
export function operationSubject(
	record: OperationRecord,
): OperationSubject | undefined {
	try {
		const plan = JSON.parse(record.plan) as unknown;
		if (!plan || typeof plan !== "object") return undefined;
		const value = plan as Record<string, unknown>;
		const intent =
			value.intent && typeof value.intent === "object"
				? (value.intent as Record<string, unknown>)
				: undefined;
		const descriptor =
			value.descriptor && typeof value.descriptor === "object"
				? (value.descriptor as Record<string, unknown>)
				: undefined;
		const workspace =
			value.workspace && typeof value.workspace === "object"
				? (value.workspace as Record<string, unknown>)
				: undefined;
		const app = typeof intent?.app === "string" ? intent.app : undefined;
		const target =
			typeof intent?.target === "string" ? intent.target : undefined;
		if (!app || !target) return undefined;
		const action =
			typeof descriptor?.action === "string" ? descriptor.action : undefined;
		const repository =
			typeof workspace?.directory === "string"
				? workspace.directory
				: undefined;
		const executionWorkspace =
			typeof value.executionWorkspace === "string"
				? value.executionWorkspace
				: undefined;
		return {
			app,
			target,
			...(action ? { action } : {}),
			...(repository ? { repository } : {}),
			...(executionWorkspace && executionWorkspace !== repository
				? { worktree: executionWorkspace }
				: {}),
		};
	} catch {
		return undefined;
	}
}

export function operationView(record: OperationRecord, currentHost: string) {
	const { plan: _plan, identity: _identity, host, ...view } = record;
	const subject = operationSubject(record);
	return {
		...view,
		updatedAt: record.updatedAt ?? record.createdAt,
		...(subject ? { subject } : {}),
		historical: host !== currentHost,
	};
}
