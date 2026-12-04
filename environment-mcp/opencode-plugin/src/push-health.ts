import type { Rpc } from "@opencode/schema/rpc";
import * as z from "zod/v4";

const streamHealth = z.strictObject({
	lifecycle: z.enum(["connected", "reconnecting", "failed"]),
	replay: z.enum(["no-gap-observed", "gap", "reconciled"]),
});
export const pushHealthSnapshot = z.strictObject({
	completion: streamHealth,
	runtimeExit: streamHealth,
});
export type StreamHealth = z.output<typeof streamHealth>;
export type PushHealth = z.output<typeof pushHealthSnapshot>;

// The public RPC definition is plain data. Keep host schema packages type-only
// so the TUI loader does not need to resolve them as plugin runtime modules.
export const pushHealthRpc = {
	id: "environment-push-v1",
	methods: {
		snapshot: { input: z.strictObject({}), output: pushHealthSnapshot },
	},
	events: { changed: { schema: z.strictObject({}) } },
} as const satisfies Rpc.Definition;
export const pushHealthChanged = `rpc.${pushHealthRpc.id}.changed` as const;
