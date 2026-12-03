import type { OperationRecord } from "./operation.ts";

export type TaskWireStatus =
	| "working"
	| "input_required"
	| "completed"
	| "failed"
	| "cancelled";

export type TaskSource = Pick<
	OperationRecord,
	"id" | "state" | "result" | "createdAt" | "updatedAt" | "cancelRequested"
>;

export type ToolResult = {
	resultType: "complete";
	content: { type: "text"; text: string }[];
	structuredContent: Record<string, unknown>;
	isError?: boolean;
};

function parsedResult(result: string | undefined) {
	if (!result) return undefined;
	try {
		const value = JSON.parse(result) as unknown;
		return value && typeof value === "object"
			? (value as Record<string, unknown>)
			: undefined;
	} catch {
		return undefined;
	}
}

/** The Tasks extension separates JSON-RPC execution failures from tool results
 * that completed with `isError: true`. A build/start failure is the latter. */
export function taskStatus(record: TaskSource): TaskWireStatus {
	if (record.state === "completed") return "completed";
	if (record.state === "interrupted")
		return record.cancelRequested ? "cancelled" : "failed";
	if (record.state === "rejected") return "failed";
	return "working";
}

function taskMessage(record: TaskSource, status: TaskWireStatus) {
	if (status === "working") return "Operation is running.";
	if (status === "cancelled")
		return "Cancellation was requested; no further work or cleanup is implied.";
	if (status === "failed")
		return record.state === "rejected"
			? "Operation was rejected before dispatch."
			: "Operation was interrupted before a terminal receipt was retained. Inspect env_operation before retrying.";
	return "Operation settled; retrieve the authoritative receipt.";
}

function taskError(record: TaskSource) {
	if (taskStatus(record) === "cancelled") return undefined;
	if (record.state === "rejected")
		return {
			code: -32603,
			message: "Operation was rejected before dispatch.",
			data: { code: "operation-rejected" },
		};
	return {
		code: -32603,
		message: "Operation was interrupted before a terminal result was retained.",
		data: { code: "operation-interrupted" },
	};
}

/** Reconstruct the ordinary tool result the original call would have returned
 * after the operation settled. It is also the Tasks `completed.result` value. */
export function operationToolResult(
	operation: Record<string, unknown>,
	record: TaskSource,
): ToolResult {
	const receipt = parsedResult(record.result);
	const result = { operation, receipt: receipt ?? null };
	const failed =
		receipt?.status === "failed" ||
		typeof receipt?.error === "string" ||
		(record.state === "interrupted" && !record.cancelRequested);
	return {
		resultType: "complete",
		content: [{ type: "text", text: JSON.stringify(result) }],
		structuredContent: result,
		...(failed ? { isError: true } : {}),
	};
}

/** Build the `tasks/get` result (and the `CreateTaskResult` seed) from the same
 * durable operation record. Terminal outcomes are never reinterpreted. */
export function operationTask(
	record: TaskSource,
	operation: Record<string, unknown>,
	resultType: "complete" | "task",
): Record<string, unknown> {
	const status = taskStatus(record),
		createdAt = new Date(record.createdAt).toISOString(),
		lastUpdatedAt = new Date(
			record.updatedAt ?? record.createdAt,
		).toISOString();
	return {
		resultType,
		taskId: record.id,
		status,
		statusMessage: taskMessage(record, status),
		createdAt,
		lastUpdatedAt,
		ttlMs: null,
		pollIntervalMs: 5_000,
		...(status === "completed"
			? { result: operationToolResult(operation, record) }
			: {}),
		...(status === "failed" ? { error: taskError(record) } : {}),
	};
}
