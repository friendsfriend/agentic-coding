import { DependencyBindingRefusal } from "../domain/dependency-binding.ts";
import { OperationRefusal } from "../domain/operation.ts";

export type McpToolResult = {
	content: { type: "text"; text: string }[];
	structuredContent?: Record<string, unknown>;
	isError?: boolean;
};

/** The single ordinary tool-result shape used by MCP transports. It is also
 * the `result` inside a completed Tasks extension task. */
export function toolResult(
	structuredContent: Record<string, unknown>,
): McpToolResult {
	return {
		content: [{ type: "text", text: JSON.stringify(structuredContent) }],
		structuredContent,
	};
}

export function toolRefusal(error: unknown): McpToolResult {
	const code =
		error instanceof OperationRefusal ||
		error instanceof DependencyBindingRefusal
			? error.code
			: "operation-unavailable";
	const guidance =
		code === "configuration-busy"
			? ". Configuration changes are not permitted while any client has running targets, other owned resources, or active or unresolved work. Check env_status for owned resources. Ask the user before stopping running targets with env_stop; for targets outside your scope, ask their owner to stop them. Retry only once the controller is idle."
			: "";
	return {
		isError: true,
		content: [
			{ type: "text", text: `Environment request refused: ${code}${guidance}` },
		],
	};
}

/** The 2026-07-28 CallToolResult discriminator. The SDK stamps this for normal
 * tools; intercepted task-admission paths must stamp it themselves. */
export function modernToolResult(result: McpToolResult) {
	return { ...result, resultType: "complete" as const };
}
