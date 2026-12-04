import { Rpc } from "@opencode/schema/rpc";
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

export const pushHealthRpc = Rpc.define({
	id: "environment-push-v1",
	methods: {
		snapshot: { input: z.strictObject({}), output: pushHealthSnapshot },
	},
	events: { changed: { schema: z.strictObject({}) } },
});
export const pushHealthChanged = `rpc.${pushHealthRpc.id}.changed` as const;
