import * as z from "zod/v4";
import { type OperationRecord, operationSubject } from "./operation.ts";

/** One terminal operation event retained by the durable journal. The event is
 * written in the same transaction as the terminal operation result, so a
 * replayed event cannot describe a different outcome. Payloads are sanitized
 * projections: no plans, logs, credentials or borrowed-resource identities. */
export const operationEventSchema = z.strictObject({
	seq: z.number().int().positive(),
	eventId: z.string().min(1).max(128),
	scope: z.uuid(),
	operationId: z.uuid(),
	repository: z.string().min(1).max(4096),
	at: z.number().int().positive(),
	type: z.enum(["environment.operation.settled", "environment.runtime.exited"]),
	data: z.record(z.string(), z.unknown()),
});
export type OperationEventRecord = z.output<typeof operationEventSchema>;

export type OperationEventPage = {
	events: OperationEventRecord[];
	head: number;
	floor: number;
	afterSeq: number;
	truncated: boolean;
};

export type OperationEventQuery = {
	afterSeq: number;
	limit: number;
	repository?: string;
	operationId?: string;
	maxAgeMs?: number;
	now?: number;
	authorize(event: OperationEventRecord): boolean;
};

/** The protocol-facing durable event boundary. The shared journal is the
 * implementation; transports never construct a second event store. */
export type OperationEventSource = {
	operationEvents(query: OperationEventQuery): OperationEventPage;
	operationEventHead(): number;
	subscribeOperationEvents(
		listener: (event: OperationEventRecord) => void,
	): () => void;
};

export const operationEventName = "environment.operation.settled";
export const runtimeExitEventName = "environment.runtime.exited";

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

function receiptStatus(result: Record<string, unknown> | undefined) {
	const status = result?.status;
	return status === "completed" || status === "failed" || status === "starting"
		? status
		: undefined;
}

function readiness(result: Record<string, unknown> | undefined) {
	const run =
		result?.run && typeof result.run === "object"
			? (result.run as Record<string, unknown>)
			: undefined;
	const value = result?.readiness ?? run?.readiness;
	const source = result?.readinessSource ?? run?.readinessSource;
	return {
		...(value === "ready" || value === "waiting" || value === "unknown"
			? { readiness: value }
			: {}),
		...(typeof source === "string" ? { readinessSource: source } : {}),
	};
}

export function operationOutcome(
	record: Pick<OperationRecord, "state" | "result" | "cancelRequested">,
): "completed" | "failed" | "cancelled" | "working" {
	if (record.state === "interrupted")
		return record.cancelRequested ? "cancelled" : "failed";
	if (record.state === "rejected") return "failed";
	if (record.state !== "completed") return "working";
	const result = parsedResult(record.result);
	if (receiptStatus(result) === "failed") return "failed";
	if (typeof result?.error === "string") return "failed";
	return "completed";
}

/** Safe payload for an authorized operation event. */
export function operationEventData(
	record: OperationRecord,
	repository: string,
): Record<string, unknown> {
	const subject = operationSubject(record);
	const result = parsedResult(record.result);
	const outcome = operationOutcome(record);
	return {
		operationId: record.id,
		taskId: record.id,
		kind: record.kind,
		outcome,
		cancellationRequested: record.cancelRequested === true,
		...(subject?.app ? { app: subject.app } : {}),
		...(subject?.target ? { target: subject.target } : {}),
		...(subject?.action ? { action: subject.action } : {}),
		repository,
		settledAt: new Date(record.updatedAt ?? record.createdAt).toISOString(),
		hasResult: record.result !== undefined,
		inspectionRequired: record.inspectionRequired,
		...(outcome === "failed" && record.state === "interrupted"
			? { reason: "interrupted" }
			: {}),
		...readiness(result),
	};
}
