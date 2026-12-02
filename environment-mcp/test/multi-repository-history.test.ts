import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ExecutionSession } from "../src/services/execution-service.ts";
import {
	createMultiRepositoryExecutionSession,
	createRepositoryRuntime,
} from "../src/services/multi-repository-session.ts";
import { openOperationJournal } from "../src/services/operation-journal.ts";

test("public history pagination includes later repository bindings without repeats or omissions", () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-multi-history-")),
	);
	const first = path.join(root, "first");
	const second = path.join(root, "second");
	fs.mkdirSync(first);
	fs.mkdirSync(second);
	fs.mkdirSync(path.join(root, "state"), { mode: 0o700 });
	const journal = openOperationJournal(path.join(root, "state"), [
		first,
		second,
	]);
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [first, second],
		services: [],
		apps: [],
	});
	const operations = (prefix: string, count: number, start: number) =>
		Array.from({ length: count }, (_, index) => ({
			id: `${prefix}-${index}`,
			createdAt: start + index,
		}));
	const histories = {
		[first]: operations("first", 45, 100),
		[second]: operations("second", 30, 1),
	};
	const bindings = [first, second].map((repository) => {
		const scope = journal.createScope("client", repository, repository);
		const values = histories[repository as keyof typeof histories];
		const execution = {
			history(offset: number, limit: number) {
				return {
					operations: values.slice(offset, offset + limit),
					total: values.length,
					nextOffset: offset + limit < values.length ? offset + limit : null,
				};
			},
		} as unknown as ExecutionSession;
		return {
			repository,
			scopeId: scope.id,
			scope,
			execution,
		};
	});
	const session = createMultiRepositoryExecutionSession(
		manifest,
		journal,
		bindings.map((binding) =>
			createRepositoryRuntime({
				repository: binding.repository,
				create: () => binding,
			}),
		),
	);
	try {
		const collected: string[] = [];
		let offset = 0;
		for (;;) {
			const page = session.history(offset, 20);
			collected.push(...page.operations.map((operation) => operation.id));
			if (page.nextOffset === null) break;
			offset = page.nextOffset;
		}
		expect(collected).toHaveLength(75);
		expect(new Set(collected).size).toBe(75);
		expect(collected).toContain("second-0");
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
