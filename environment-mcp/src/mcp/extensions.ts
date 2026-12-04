import type { McpServer } from "@modelcontextprotocol/server";
import {
	MissingRequiredClientCapabilityError,
	ProtocolError,
} from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { OperationRefusal } from "../domain/operation.ts";
import {
	operationEventName,
	runtimeExitEventName,
} from "../domain/operation-event.ts";
import { operationTask, type TaskSource } from "../domain/operation-task.ts";
import type { McpServerExtension } from "./create-server.ts";

export const tasksExtension = "io.modelcontextprotocol/tasks";
export const eventsExtension = "io.modelcontextprotocol/events";
export const modernProtocolVersion = "2026-07-28";
export const missedCapability = -32021;
export const invalidParams = -32602;
export const notFound = -32023;
export const forbidden = -32024;
export const resourceExhausted = -32025;
export const unsupported = -32026;

const envelopeVersionKey = "io.modelcontextprotocol/protocolVersion";
const envelopeCapabilitiesKey = "io.modelcontextprotocol/clientCapabilities";

function record(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

export type ClientExtensionCapabilities = {
	protocolVersion: string;
	capabilities: Record<string, unknown>;
	extensions: Record<string, unknown>;
};

/** Read the per-request capabilities envelope without trusting any other
 * parameter. Returns undefined for a legacy or malformed envelope so callers
 * can leave normal SDK validation in place. */
export function clientExtensionCapabilities(
	value: unknown,
): ClientExtensionCapabilities | undefined {
	const params = record(record(value)?.params),
		meta = record(params?._meta),
		version = meta?.[envelopeVersionKey],
		capabilities = record(meta?.[envelopeCapabilitiesKey]);
	if (typeof version !== "string" || !capabilities) return undefined;
	return {
		protocolVersion: version,
		capabilities,
		extensions: record(capabilities.extensions) ?? {},
	};
}

export function declaresExtension(
	capabilities: ClientExtensionCapabilities | undefined,
	identifier: string,
) {
	return capabilities !== undefined && identifier in capabilities.extensions;
}

export function requireClientExtension(envelope: unknown, identifier: string) {
	const capabilities = clientExtensionCapabilities({
		params: { _meta: envelope },
	});
	if (declaresExtension(capabilities, identifier)) return;
	throw new MissingRequiredClientCapabilityError({
		requiredCapabilities: { extensions: { [identifier]: {} } },
	});
}

export type TaskProtocolService = {
	get(taskId: string): Record<string, unknown>;
	cancel(taskId: string): Record<string, unknown>;
	update(taskId: string): Record<string, unknown>;
};

function taskNotFound(): never {
	throw new ProtocolError(
		invalidParams,
		"Failed to retrieve task: Task not found",
	);
}

function taskAt(
	view: Record<string, unknown>,
	resultType: "complete" | "task",
) {
	return operationTask(
		{
			id: String(view.id),
			state: view.state as TaskSource["state"],
			result:
				typeof view.result === "string" ? (view.result as string) : undefined,
			createdAt: Number(view.createdAt),
			updatedAt:
				typeof view.updatedAt === "number"
					? (view.updatedAt as number)
					: undefined,
			cancelRequested: view.cancelRequested === true,
		},
		view,
		resultType,
	);
}

export function createTaskProtocol(execution: {
	taskView(id: string): Record<string, unknown>;
	cancelTask(id: string): Record<string, unknown>;
}): TaskProtocolService {
	return {
		get(taskId) {
			try {
				return taskAt(execution.taskView(taskId), "complete");
			} catch (error) {
				if (error instanceof OperationRefusal) taskNotFound();
				throw error;
			}
		},
		cancel(taskId) {
			try {
				execution.cancelTask(taskId);
				return { resultType: "complete" };
			} catch (error) {
				if (error instanceof OperationRefusal) taskNotFound();
				throw error;
			}
		},
		update(taskId) {
			try {
				execution.taskView(taskId);
				return { resultType: "complete" };
			} catch (error) {
				if (error instanceof OperationRefusal) taskNotFound();
				throw error;
			}
		},
	};
}

export function taskFromOperation(view: Record<string, unknown>) {
	return taskAt(view, "task");
}

/** Attach only the Tasks methods the server actually implements. The client
 * must declare the extension on each request; the SDK supplies the modern
 * envelope and standard-header validation before dispatch. */
export function createTasksExtension(execution: {
	taskView(id: string): Record<string, unknown>;
	cancelTask(id: string): Record<string, unknown>;
}): McpServerExtension {
	const tasks = createTaskProtocol(execution);
	return {
		attach(server: McpServer) {
			server.server.registerCapabilities({
				extensions: { [tasksExtension]: {} },
			});
			server.server.setRequestHandler(
				"tasks/get",
				{ params: tasksGetParamsSchema, result: tasksGetResultSchema },
				(params, ctx) => {
					requireClientExtension(ctx.mcpReq.envelope, tasksExtension);
					return tasks.get(params.taskId);
				},
			);
			server.server.setRequestHandler(
				"tasks/update",
				{ params: tasksUpdateParamsSchema, result: tasksUpdateResultSchema },
				(params, ctx) => {
					requireClientExtension(ctx.mcpReq.envelope, tasksExtension);
					return tasks.update(params.taskId);
				},
			);
			server.server.setRequestHandler(
				"tasks/cancel",
				{ params: tasksCancelParamsSchema, result: tasksCancelResultSchema },
				(params, ctx) => {
					requireClientExtension(ctx.mcpReq.envelope, tasksExtension);
					return tasks.cancel(params.taskId);
				},
			);
		},
	};
}

export const tasksGetParamsSchema = z.object({
	taskId: z.string().min(1).max(256),
});
export const tasksUpdateParamsSchema = z.object({
	taskId: z.string().min(1).max(256),
	inputResponses: z.record(z.string(), z.unknown()).default({}),
});
export const tasksCancelParamsSchema = z.object({
	taskId: z.string().min(1).max(256),
});
const taskResultSchema = z.record(z.string(), z.unknown());

export const tasksGetResultSchema = taskResultSchema;
export const tasksUpdateResultSchema = taskResultSchema;
export const tasksCancelResultSchema = taskResultSchema;

export const eventsListParamsSchema = z
	.object({
		cursor: z.string().min(1).max(1024).optional(),
	})
	.optional();
const eventTypeSchema = z.record(z.string(), z.unknown());
export const eventsListResultSchema = z.object({
	resultType: z.literal("complete"),
	events: z.array(eventTypeSchema),
});

export const eventArgumentsSchema = z.strictObject({
	repository: z.string().min(1).max(4096).optional(),
	operationId: z.uuid().optional(),
});
export const eventsStreamParamsSchema = z.strictObject({
	name: z.string().min(1).max(256),
	arguments: eventArgumentsSchema.default({}),
	cursor: z.string().min(1).max(1024).nullable().optional(),
	maxAgeMs: z.number().int().min(0).max(86_400_000).optional(),
	heartbeatMs: z.number().int().min(1).max(120_000).optional(),
	_meta: z.record(z.string(), z.unknown()).optional(),
});

const eventDescriptor = {
	name: operationEventName,
	description:
		"Fires once when a durable build, test or start operation reaches a terminal outcome for this client scope.",
	delivery: ["push"] as const,
	inputSchema: {
		type: "object",
		additionalProperties: false,
		properties: {
			repository: {
				type: "string",
				description:
					"Optional authorized repository filter. Unauthorized values are refused.",
			},
			operationId: {
				type: "string",
				format: "uuid",
				description:
					"Optional operation identity owned by this client. Other scopes are refused.",
			},
		},
	},
	payloadSchema: {
		type: "object",
		additionalProperties: true,
		required: [
			"operationId",
			"taskId",
			"kind",
			"outcome",
			"repository",
			"settledAt",
			"hasResult",
		],
		properties: {
			operationId: { type: "string", format: "uuid" },
			taskId: { type: "string", format: "uuid" },
			kind: {
				type: "string",
				enum: ["dependency-bindings", "executable", "launch"],
			},
			outcome: {
				type: "string",
				enum: ["completed", "failed", "cancelled"],
			},
			app: { type: "string" },
			target: { type: "string" },
			action: { type: "string", enum: ["build", "test", "run"] },
			repository: { type: "string" },
			settledAt: { type: "string", format: "date-time" },
			hasResult: { type: "boolean" },
			inspectionRequired: { type: "boolean" },
			cancellationRequested: { type: "boolean" },
			reason: { type: "string" },
			readiness: {
				type: "string",
				enum: ["ready", "waiting", "unknown"],
			},
			readinessSource: { type: "string" },
		},
	},
};

export type EventsListResult = {
	resultType: "complete";
	events: Record<string, unknown>[];
};

export function eventsListResult(): EventsListResult {
	return {
		resultType: "complete",
		events: [
			eventDescriptor,
			{
				name: runtimeExitEventName,
				description:
					"An exact controller-owned process or container exited after successful startup. Read env_operation.runtimeExits for authoritative observations; this event never authorizes restart or cleanup.",
				delivery: ["push"],
				inputSchema: eventDescriptor.inputSchema,
				payloadSchema: {
					type: "object",
					additionalProperties: false,
					required: [
						"eventId",
						"resourceId",
						"operationId",
						"app",
						"target",
						"workspace",
						"kind",
						"exitedAt",
						"exitCode",
						"requested",
						"source",
					],
					properties: {
						eventId: { type: "string" },
						resourceId: { type: "string", format: "uuid" },
						operationId: { type: "string", format: "uuid" },
						app: { type: "string" },
						target: { type: "string" },
						workspace: { type: "string" },
						kind: { type: "string", enum: ["process", "container"] },
						exitedAt: { type: "string", format: "date-time" },
						exitCode: { type: ["integer", "null"] },
						requested: { type: "boolean" },
						source: {
							type: "string",
							enum: ["process-exit", "container-wait"],
						},
					},
				},
			},
		],
	};
}

/** Advertise only push delivery. The authenticated HTTP route owns the
 * `events/stream` SSE lifecycle; this hook supplies discovery. */
export function createEventsExtension(): McpServerExtension {
	return {
		attach(server: McpServer) {
			server.server.registerCapabilities({
				extensions: { [eventsExtension]: { listChanged: false } },
			});
			server.server.setRequestHandler(
				"events/list",
				{ params: eventsListParamsSchema, result: eventsListResultSchema },
				() => eventsListResult(),
			);
		},
	};
}

export function jsonRpcError(
	id: string | number | null | undefined,
	code: number,
	message: string,
	data?: Record<string, unknown>,
) {
	return {
		jsonrpc: "2.0",
		id: id ?? null,
		error: { code, message, ...(data ? { data } : {}) },
	};
}

export function jsonRpcResult(id: string | number, result: unknown) {
	return { jsonrpc: "2.0", id, result };
}

export function validRequestId(value: unknown): value is string | number {
	return typeof value === "string" || typeof value === "number";
}

export function bodyMethodAndId(value: unknown) {
	const body = record(value);
	return {
		body,
		method: typeof body?.method === "string" ? body.method : undefined,
		id: validRequestId(body?.id) ? body.id : undefined,
		params: record(body?.params),
	};
}
