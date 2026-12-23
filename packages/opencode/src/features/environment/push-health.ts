import type { Rpc } from "@opencode/schema/rpc";
import * as z from "zod/v4";
import { transportCodes } from "../../../../../environment-mcp/src/proxy/transport-failure.ts";

const streamHealth = z.strictObject({
	lifecycle: z.enum(["connected", "reconnecting", "failed"]),
	replay: z.enum(["no-gap-observed", "gap", "reconciled"]),
});
const streamDiagnostics = streamHealth.extend({
	failure: z
		.strictObject({
			stage: z.enum([
				"transport",
				"http",
				"deadline",
				"protocol",
				"stream-closed",
				"consumer",
				"cursor-read",
				"cursor-write",
				"connection",
			]),
			code: z.enum(transportCodes).optional(),
			status: z.int().min(100).max(599).optional(),
		})
		.optional(),
});
export const pushHealthSnapshot = z.strictObject({
	completion: streamHealth,
	runtimeExit: streamHealth,
});
const pushHealthDiagnostics = z.strictObject({
	completion: streamDiagnostics,
	runtimeExit: streamDiagnostics,
	trackingFailure: z
		.enum(["recovery", "session-lifecycle", "admission"])
		.optional(),
	recoveryError: z
		.enum([
			"receipt-unavailable",
			"invalid-watch",
			"other",
			"scan",
			"restore-watch",
			"receipt",
		])
		.optional(),
});
export type StreamHealth = z.output<typeof streamDiagnostics>;
export type PushHealth = z.output<typeof pushHealthSnapshot>;
export type PushHealthDiagnostics = z.output<typeof pushHealthDiagnostics>;

// The public RPC definition is plain data. Keep host schema packages type-only
// so the TUI loader does not need to resolve them as plugin runtime modules.
export const pushHealthRpc = {
	id: "environment-push-v1",
	methods: {
		snapshot: { input: z.strictObject({}), output: pushHealthSnapshot },
		diagnostics: { input: z.strictObject({}), output: pushHealthDiagnostics },
	},
	events: { changed: { schema: z.strictObject({}) } },
} as const satisfies Rpc.Definition;
export const pushHealthChanged = `rpc.${pushHealthRpc.id}.changed` as const;
