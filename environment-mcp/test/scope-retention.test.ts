import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openOperationJournal } from "../src/services/operation-journal.ts";

function fixture() {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-retention-")),
	);
	const repository = path.join(root, "repo"),
		state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	return { root, repository, state };
}

test("scope capacity refuses to evict active scopes", () => {
	const { root, repository, state } = fixture();
	const journal = openOperationJournal(state, [repository]);
	try {
		for (let index = 0; index < 64; index++)
			journal.createScope("principal", repository, `scope-${index}`);
		expect(() =>
			journal.createScope("principal", repository, "scope-64"),
		).toThrow("journal-capacity");
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("scope capacity evicts only the oldest inactive scope", () => {
	const { root, repository, state } = fixture();
	const journal = openOperationJournal(state, [repository]);
	try {
		const scopes = [];
		for (let index = 0; index < 64; index++) {
			const scope = journal.createScope(
				"principal",
				repository,
				`scope-${index}`,
			);
			scopes.push(scope);
			const bound = journal.bind("principal", scope.id);
			const closing = bound.beginClose(scope.revision);
			bound.finishClose(closing.scope.revision, true);
		}
		const oldest = scopes[0];
		if (!oldest) throw new Error("Missing fixture scope");
		const replacement = journal.createScope(
			"principal",
			repository,
			"scope-64",
		);
		expect(replacement.id).not.toBe(oldest.id);
		expect(() => journal.bind("principal", oldest.id).scope()).toThrow(
			"scope-unavailable",
		);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("operation capacity retains active history but reclaims safely closed scopes", () => {
	const { root, repository, state } = fixture();
	const journal = openOperationJournal(state, [repository]);
	try {
		const old = journal.createScope("principal", repository, "old");
		const history = journal.bind("principal", old.id);
		const current = journal.createScope("principal", repository, "current");
		const agent = journal.bind("principal", current.id);
		const plan = (scope: typeof old) =>
			JSON.stringify({
				kind: "dependency-bindings",
				scope: scope.id,
				principal: "principal",
				workspace: scope.workspace,
			});
		for (let index = 0; index < 128; index++) {
			const operation = history.admit(
				`operation-${index}`,
				"history",
				plan(old),
			);
			const { permit } = history.issue(operation.id, operation);
			history.complete(permit, "completed");
		}
		expect(() => agent.admit("next", "next", plan(current))).toThrow(
			"journal-capacity",
		);
		expect(history.history().total).toBe(128);
		const closing = history.beginClose(old.revision);
		history.finishClose(closing.scope.revision, true);
		const admitted = agent.admit("next", "next", plan(current));
		expect(admitted.state).toBe("approved");
		expect(agent.admit("next", "next", plan(current)).id).toBe(admitted.id);
		expect(() => history.scope()).toThrow("scope-unavailable");
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
