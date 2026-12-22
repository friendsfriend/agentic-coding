import type { Rpc } from "@opencode/schema/rpc";
import * as z from "zod/v4";

// Thin RPC pass-through for UiCapabilityApi so the Desktop GUI plugin stays
// registry-derived without accessing credentials or constructing the server.
export const uiCapabilityRpc = {
	id: "environment-ui-v1",
	methods: {
		list: {
			input: z.strictObject({}),
			output: z.strictObject({
				capabilities: z.array(z.unknown()),
			}),
		},
		invoke: {
			input: z.strictObject({
				name: z.string().min(1),
				input: z.record(z.string(), z.unknown()).optional(),
			}),
			output: z.strictObject({
				result: z.unknown(),
			}),
		},
	},
	events: {
		"git-activity": {
			schema: z.strictObject({
				active: z.boolean(),
				label: z.string(),
				source: z.enum(["user", "agent"]),
			}),
		},
	},
} as const satisfies Rpc.Definition;
