import { expect, test } from "bun:test";
import { createMultiRepositoryExecutionSession } from "../src/services/multi-repository-session.ts";

test("multi-repository shutdown waits every binding and propagates aggregate uncertainty", async () => {
	const called: string[] = [];
	const binding = (name: string, shutdown: () => Promise<void>) =>
		({
			repository: `/${name}`,
			scopeId: name,
			scope: { id: name, state: "active", revision: 1 },
			execution: {
				async shutdown() {
					called.push(name);
					await shutdown();
				},
			},
		}) as never;
	const clean = binding("clean", async () => {});
	const failing = binding("failing", async () => {
		throw new Error("uncertain cleanup");
	});
	const runtime = (value: ReturnType<typeof binding>) =>
		({
			repository: (value as { repository: string }).repository,
			current: value,
			retired: [],
			active: () => value,
			find: () => value,
			all: () => [value],
		}) as never;
	const session = createMultiRepositoryExecutionSession(
		{ apps: [], repositories: [] } as never,
		{} as never,
		[runtime(clean), runtime(failing)],
	);
	await expect(session.shutdown()).rejects.toThrow("cleanup-unavailable");
	expect(called.sort()).toEqual(["clean", "failing"]);
});
