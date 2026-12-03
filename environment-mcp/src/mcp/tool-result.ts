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
	return {
		isError: true,
		content: [{ type: "text", text: `Environment request refused: ${code}` }],
	};
}

/** The 2026-07-28 CallToolResult discriminator. The SDK stamps this for normal
 * tools; intercepted task-admission paths must stamp it themselves. */
export function modernToolResult(result: McpToolResult) {
	return { ...result, resultType: "complete" as const };
}
