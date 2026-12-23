import type { Rpc } from "@opencode/schema/rpc";
import * as z from "zod/v4";

const gitWorktreeState = {
	sessionDirectory: z.string().min(1),
	worktree: z.string().min(1).nullable(),
	directory: z.string().min(1),
	recent: z.array(z.string().min(1)),
};

const gitWorktreeSelectionOutput = z.strictObject(gitWorktreeState);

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
		gitWorktree: {
			input: z.strictObject({
				sessionID: z.string().min(1),
			}),
			output: gitWorktreeSelectionOutput,
		},
		selectGitWorktree: {
			input: z.strictObject({
				sessionID: z.string().min(1),
				path: z.string().min(1).nullable(),
			}),
			output: gitWorktreeSelectionOutput,
		},
		pruneGitWorktrees: {
			input: z.strictObject({
				sessionID: z.string().min(1),
			}),
			output: z.strictObject({
				sessionID: z.string().min(1),
				directory: z.string().min(1),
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
		"git-worktree": {
			schema: z.strictObject({
				sessionID: z.string().min(1),
				...gitWorktreeState,
			}),
		},
	},
} as const satisfies Rpc.Definition;
