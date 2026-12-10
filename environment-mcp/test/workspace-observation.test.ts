import { expect, test } from "bun:test";
import type { GitActionPort } from "../src/domain/git-actions.ts";
import type { GitStatusPort } from "../src/domain/git-status.ts";
import { OperationRefusal } from "../src/domain/operation.ts";
import { createCapabilities } from "../src/interface/capabilities.ts";
import type { createCatalogService } from "../src/services/catalog-service.ts";
import type { ExecutionSession } from "../src/services/execution-service.ts";

test("unmanaged workspace observation is empty instead of an authorization refusal", async () => {
	const workspace = "/tmp/unmanaged-workspace";
	let familyNote: string | undefined = "unavailable";
	let workloads:
		| { workloads: { app: string }[]; truncated: boolean }
		| undefined;
	let workloadsError: OperationRefusal | undefined = new OperationRefusal(
		"repository-unauthorized",
	);
	const capabilities = createCapabilities({
		catalog: {} as ReturnType<typeof createCatalogService>,
		repositories: [],
		git: {} as GitStatusPort,
		gitActions: {
			async family() {
				return {
					requested: workspace,
					root: workspace,
					directory: workspace,
					commonDirectory: workspace,
					prefix: "",
					worktrees: [],
					...(familyNote ? { note: familyNote } : {}),
				};
			},
		} as unknown as GitActionPort,
		execution: {
			status: () => ({ owned: [] }),
			async workloads() {
				if (workloads) return workloads;
				throw workloadsError;
			},
		} as unknown as ExecutionSession,
	});
	const observe = () =>
		capabilities.invoke(
			"env_status",
			{ workspace },
			{ signal: new AbortController().signal },
		);

	expect(await observe()).toEqual({
		workloads: [],
		truncated: false,
		note: "workspace-not-managed",
	});

	familyNote = undefined;
	expect(await observe()).toEqual({
		workloads: [],
		truncated: false,
		note: "workspace-not-managed",
	});

	workloadsError = new OperationRefusal("worktree-unsupported");
	expect(await observe()).toEqual({
		workloads: [],
		truncated: false,
		note: "workspace-not-managed",
	});

	workloads = { workloads: [{ app: "api" }], truncated: false };
	expect(await observe()).toMatchObject({
		workloads: [{ app: "api" }],
		truncated: false,
	});
});
