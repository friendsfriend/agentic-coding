import type { notificationSnapshotSchema } from "../../../../../../environment-mcp/src/domain/workspace-notification.ts";
import type { UiCapabilityApi } from "../../../../../../environment-mcp/src/ui/capability-api.ts";
import { parseOperationDetail } from "./model.ts";

type Notice = ReturnType<
	typeof notificationSnapshotSchema.parse
>["rows"][number];
export const detailsUnavailable = "Operation details unavailable in this scope";
export const canOpenNoticeDetails = (row: Notice) =>
	(row.outcome === "failed" || row.outcome === "exited") &&
	row.details === "available" &&
	Boolean(row.operationId);

export async function readNoticeDetails(
	api: Pick<UiCapabilityApi, "invoke">,
	row: Notice,
	signal: AbortSignal,
) {
	if (signal.aborted || !canOpenNoticeDetails(row)) return undefined;
	try {
		const raw = await api.invoke(
			"env_operation",
			{ operationId: row.operationId },
			{ signal },
		);
		if (signal.aborted || raw.id !== row.operationId) return undefined;
		const operation = parseOperationDetail(raw);
		const exits = Array.isArray(raw.runtimeExits)
			? raw.runtimeExits.slice(-32).flatMap((exit: unknown) => {
					if (
						!exit ||
						typeof exit !== "object" ||
						!("operationId" in exit) ||
						exit.operationId !== row.operationId ||
						!("requested" in exit) ||
						exit.requested !== false
					)
						return [];
					return [
						"exitCode" in exit &&
						typeof exit.exitCode === "number" &&
						Number.isSafeInteger(exit.exitCode)
							? `Unexpected runtime exit (code ${exit.exitCode})`
							: "Unexpected runtime exit",
					];
				})
			: [];
		return { operation, exits };
	} catch {
		return undefined;
	}
}
