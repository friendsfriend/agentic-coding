import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import { createExecutionService } from "../src/services/execution-service.ts";
import { openOperationJournal } from "../src/services/operation-journal.ts";

test("inspection resolution requires exact confirmation and no remaining owned resource or shared service", () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-inspection-")),
	);
	const repository = path.join(root, "repo"),
		state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	const journal = openOperationJournal(state, [repository]);
	try {
		const scope = journal.createScope("client", repository, "scope");
		const session = journal.bind("client", scope.id);
		const execution = createExecutionService(
			serverManifestSchema.parse({
				version: 1,
				repositories: [repository],
				services: [],
				apps: [],
			}),
			journal,
			{} as never,
			{} as never,
			{ get: () => undefined },
		).bind("client", scope.id);
		const plan = JSON.stringify({
			kind: "executable",
			scope: scope.id,
			principal: scope.principal,
			workspace: scope.workspace,
			intent: { app: "api", target: "run" },
		});
		const operation = session.admit("request", plan, plan, "executable");
		const issued = session.issue(operation.id, {
			digest: operation.digest,
			revision: operation.revision,
		});
		if (!issued.permit) throw new Error("Missing fixture permit");
		const [owned] = session.claimOwned(issued.permit, "api", [
			{ kind: "container", runtimeId: "a".repeat(64) },
		]);
		if (!owned) throw new Error("Missing fixture owned resource");
		const sharedContainer = "c".repeat(64);
		session.installSharedService(
			issued.permit,
			"postgres",
			[sharedContainer],
			"/fixture/docker.sock",
			"docker",
		);
		const completed = session.complete(
			issued.permit,
			JSON.stringify({ status: "failed" }),
			true,
		);
		expect(completed).toMatchObject({
			state: "interrupted",
			inspectionRequired: true,
		});

		const blocked = execution.inspectInspection(operation.id);
		expect(blocked).toMatchObject({
			status: "blocked",
			ownedResources: 1,
			unreleasedSharedServices: 1,
			operation: {
				state: "interrupted",
				inspectionRequired: true,
			},
		});
		if (!blocked.confirm) throw new Error("Missing blocked confirmation");
		expect(
			execution.resolveInspection(operation.id, blocked.confirm),
		).toMatchObject({ status: "blocked", ownedResources: 1 });

		session.confirmReleased([owned.id]);
		const sharedBlocked = execution.inspectInspection(operation.id);
		expect(sharedBlocked).toMatchObject({
			status: "blocked",
			ownedResources: 0,
			unreleasedSharedServices: 1,
		});
		session.confirmSharedRelease("postgres", [sharedContainer]);
		const ready = execution.inspectInspection(operation.id);
		expect(ready).toMatchObject({
			status: "confirmation-required",
			ownedResources: 0,
			operation: { inspectionRequired: true },
		});
		if (!ready.confirm) throw new Error("Missing confirmation");
		expect(() =>
			execution.resolveInspection(operation.id, "0".repeat(64)),
		).toThrow("request-conflict");
		expect(
			execution.resolveInspection(operation.id, ready.confirm),
		).toMatchObject({
			status: "resolved",
			operation: {
				state: "interrupted",
				inspectionRequired: false,
				inspectionResolution: "explicit",
			},
		});
		expect(journal.scopeHasOpenWork(scope.id)).toBe(false);
		expect(
			execution.resolveInspection(operation.id, ready.confirm),
		).toMatchObject({ status: "not-required" });
		expect(() =>
			journal.inspectInspection("other-client", operation.id),
		).toThrow("operation-unavailable");
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("inspection resolution refuses while a dependent operation retains a shared-service lease", () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-inspection-lease-")),
	);
	const repository = path.join(root, "repo"),
		state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	const journal = openOperationJournal(state, [repository]);
	try {
		const scope = journal.createScope("client", repository, "lease-scope");
		const session = journal.bind("client", scope.id);
		const execution = createExecutionService(
			serverManifestSchema.parse({
				version: 1,
				repositories: [repository],
				services: [],
				apps: [],
			}),
			journal,
			{} as never,
			{} as never,
			{ get: () => undefined },
		).bind("client", scope.id);
		const plan = (app: string) =>
			JSON.stringify({
				kind: "executable",
				scope: scope.id,
				principal: scope.principal,
				workspace: scope.workspace,
				intent: { app, target: "run" },
			});
		const owner = session.admit(
			"owner",
			plan("postgres"),
			plan("postgres"),
			"executable",
		);
		const ownerIssued = session.issue(owner.id, {
			digest: owner.digest,
			revision: owner.revision,
		});
		if (!ownerIssued.permit) throw new Error("Missing owner permit");
		const sharedContainer = "d".repeat(64);
		session.installSharedService(
			ownerIssued.permit,
			"postgres",
			[sharedContainer],
			"/fixture/docker.sock",
			"docker",
		);
		const dependent = session.admit(
			"dependent",
			plan("worker"),
			plan("worker"),
			"executable",
		);
		const dependentIssued = session.issue(dependent.id, {
			digest: dependent.digest,
			revision: dependent.revision,
		});
		if (!dependentIssued.permit) throw new Error("Missing dependent permit");
		session.acquireSharedLeases(
			["postgres"],
			"worker",
			"run",
			scope.workspace.directory,
			dependent.id,
		);
		session.complete(
			dependentIssued.permit,
			JSON.stringify({ status: "failed" }),
			true,
		);

		const blocked = execution.inspectInspection(dependent.id);
		expect(blocked).toMatchObject({
			status: "blocked",
			ownedResources: 0,
			unreleasedSharedServices: 1,
			operation: {
				state: "interrupted",
				inspectionRequired: true,
			},
		});
		if (!blocked.confirm) throw new Error("Missing blocked confirmation");
		expect(
			execution.resolveInspection(dependent.id, blocked.confirm),
		).toMatchObject({
			status: "blocked",
			ownedResources: 0,
			unreleasedSharedServices: 1,
		});

		session.releaseSharedLeases(
			"worker",
			["postgres"],
			scope.workspace.directory,
			dependent.id,
		);
		const ready = execution.inspectInspection(dependent.id);
		expect(ready).toMatchObject({
			status: "confirmation-required",
			ownedResources: 0,
			unreleasedSharedServices: 0,
		});
		if (!ready.confirm) throw new Error("Missing confirmation");
		expect(
			execution.resolveInspection(dependent.id, ready.confirm),
		).toMatchObject({
			status: "resolved",
			operation: {
				state: "interrupted",
				inspectionRequired: false,
				inspectionResolution: "explicit",
			},
		});
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
