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

test("capacity pruning after historical bindings initialize leaves surviving history retrievable", () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-history-capacity-")),
	);
	const repository = path.join(root, "repo");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	const planFor = (scope: {
		id: string;
		principal: string;
		workspace: unknown;
	}) =>
		JSON.stringify({
			kind: "dependency-bindings",
			scope: scope.id,
			principal: scope.principal,
			workspace: scope.workspace,
		});
	const completeOperation = (
		journal: ReturnType<typeof openOperationJournal>,
		scope: { id: string; principal: string; workspace: unknown },
		requestId: string,
	) => {
		const session = journal.bind(scope.principal, scope.id);
		const operation = session.admit(
			requestId,
			`identity-${requestId}`,
			planFor(scope),
		);
		const issued = session.issue(operation.id, {
			digest: operation.digest,
			revision: operation.revision,
		});
		session.complete(issued.permit, JSON.stringify({ status: "completed" }));
		return operation.id;
	};
	const seeded = openOperationJournal(state, [repository]);
	const prunable = seeded.createScope("a", repository, "a-prunable");
	const surviving = seeded.createScope("a", repository, "a-surviving");
	const survivingOperation = completeOperation(
		seeded,
		surviving,
		"surviving-operation",
	);
	seeded.close();

	const journal = openOperationJournal(state, [repository]);
	const historical = journal.scopesFor("a", repository);
	const runtime = createRepositoryRuntime({
		repository,
		historical: () =>
			historical.map((scope) => ({
				repository,
				scopeId: scope.id,
				scope,
				execution: journal.bind("a", scope.id) as unknown as ExecutionSession,
			})),
		retained: (scopeId) => journal.hasScope(scopeId),
		create: () => {
			const scope = journal.createScope("a", repository, "a-current");
			return {
				repository,
				scopeId: scope.id,
				scope,
				execution: journal.bind("a", scope.id) as unknown as ExecutionSession,
			};
		},
	});
	const createOtherScope = (index: number) => {
		const scope = journal.createScope("b", repository, `b-${index}`);
		completeOperation(journal, scope, `b-operation-${index}`);
	};
	try {
		expect(runtime.all().map(({ scopeId }) => scopeId)).toContain(prunable.id);
		for (let index = 0; index < 61; index++) createOtherScope(index);
		expect(journal.hasScope(prunable.id)).toBe(true);
		createOtherScope(61);
		expect(journal.hasScope(prunable.id)).toBe(false);
		expect(runtime.find(prunable.id)).toBeUndefined();
		expect(runtime.all().map(({ scopeId }) => scopeId)).not.toContain(
			prunable.id,
		);
		const session = createMultiRepositoryExecutionSession(
			serverManifestSchema.parse({
				version: 1,
				repositories: [repository],
				services: [],
				apps: [],
			}),
			journal,
			[runtime],
		);
		const history = session.history(0, 20);
		expect(history.total).toBe(1);
		expect(history.operations.map(({ id }) => id)).toContain(
			survivingOperation,
		);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
