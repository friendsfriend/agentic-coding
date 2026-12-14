import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openOperationJournal } from "../src/services/operation-journal.ts";
import { startSharedServer } from "../src/services/shared-server.ts";
import { createHttpUiCapabilityApi } from "../src/ui/http-capability-api.ts";
import { watchOperations } from "./helpers/operation-events.ts";

const version = "2026-07-28";
const tasks = "io.modelcontextprotocol/tasks";
const events = "io.modelcontextprotocol/events";

function git(cwd: string, ...args: string[]) {
	const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
		stdout: "ignore",
		stderr: "ignore",
	});
	if (child.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed`);
}

function envelope() {
	return {
		"io.modelcontextprotocol/protocolVersion": version,
		"io.modelcontextprotocol/clientInfo": {
			name: "restart-fixture",
			version: "1.0.0",
		},
		"io.modelcontextprotocol/clientCapabilities": {
			extensions: { [tasks]: {}, [events]: {} },
		},
	};
}

async function rpc(
	url: string,
	token: string,
	body: { id: string; method: string; params: Record<string, unknown> },
	name?: string,
) {
	const response = await fetch(url, {
		method: "POST",
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
			"MCP-Protocol-Version": version,
			"Mcp-Method": body.method,
			...(name ? { "Mcp-Name": name } : {}),
		},
		body: JSON.stringify({ jsonrpc: "2.0", ...body }),
	});
	return (await response.json()) as Record<string, unknown>;
}

async function readFrame(
	reader: ReadableStreamDefaultReader<Uint8Array>,
	buffer: { text: string },
	decoder: TextDecoder,
) {
	for (;;) {
		const boundary = buffer.text.search(/\r?\n\r?\n/);
		if (boundary >= 0) {
			const raw = buffer.text.slice(0, boundary);
			buffer.text = buffer.text.slice(
				boundary + (buffer.text[boundary] === "\r" ? 4 : 2),
			);
			const data = raw
				.split(/\r?\n/)
				.filter((line) => line.startsWith("data:"))
				.map((line) => line.slice(5).trimStart())
				.join("\n");
			if (data) return JSON.parse(data) as Record<string, unknown>;
		}
		const { value, done } = await reader.read();
		if (done) throw new Error("event stream closed before a frame");
		buffer.text += decoder.decode(value, { stream: true });
	}
}

test("restart preserves owner task/event retrieval without restoring execution authority", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-async-restart-")),
	);
	const repository = path.join(root, "repo");
	const configDir = path.join(root, "config");
	const state = path.join(root, "state");
	const clients = path.join(root, "clients.json");
	const tokenA = "r".repeat(64);
	const tokenB = "t".repeat(64);
	for (const directory of [repository, configDir, state])
		fs.mkdirSync(directory, { mode: directory === state ? 0o700 : 0o755 });
	git(repository, "init", "--quiet");
	git(repository, "config", "user.name", "Fixture");
	git(repository, "config", "user.email", "fixture@example.invalid");
	git(repository, "commit", "--allow-empty", "--quiet", "-m", "fixture");
	fs.writeFileSync(
		path.join(configDir, "config.json"),
		JSON.stringify({ repositories: [repository] }),
	);
	fs.writeFileSync(
		path.join(configDir, "environments.json"),
		JSON.stringify({
			version: 1,
			projects: [
				{
					id: "api",
					repository,
					targets: [
						{ id: "ok", action: "build", runtime: "shell", command: "true" },
					],
				},
			],
		}),
	);
	fs.writeFileSync(
		clients,
		JSON.stringify({
			version: 1,
			clients: [
				{ id: "a", repository, tokenEnv: "MCP_RESTART_A" },
				{ id: "b", repository, tokenEnv: "MCP_RESTART_B" },
			],
		}),
	);
	process.env.MCP_RESTART_A = tokenA;
	process.env.MCP_RESTART_B = tokenB;

	const seeded = openOperationJournal(state, [repository]);
	const seededScope = seeded.createScope("a", repository, "seed-scope");
	const seededPlan = JSON.stringify({
		kind: "executable",
		scope: seededScope.id,
		principal: "a",
		workspace: seededScope.workspace,
		intent: { app: "api", target: "ok" },
		descriptor: {
			action: "build",
			executable: {
				kind: "command",
				program: "/bin/true",
				args: [],
				env: {},
				envRefs: {},
				timeoutSec: 600,
			},
		},
		dependencies: null,
	});
	const seededOperation = seeded
		.bind("a", seededScope.id)
		.admit(
			"seed-request",
			JSON.stringify({ seed: true }),
			seededPlan,
			"executable",
		);
	const seededBinding = seeded.bind("a", seededScope.id);
	const issued = seededBinding.issue(seededOperation.id, {
		digest: seededOperation.digest,
		revision: seededOperation.revision,
	});
	if (!issued.permit) throw new Error("Expected fixture permit");
	seededBinding.claimOwned(
		issued.permit,
		"api",
		[{ kind: "process", runtimeId: "pid:2147483647" }],
		repository,
	);
	seeded.close();

	let server: Awaited<ReturnType<typeof startSharedServer>> | undefined;
	let completedId = "";
	let completionWatch: Awaited<ReturnType<typeof watchOperations>> | undefined;
	try {
		server = await startSharedServer({
			configDir,
			directory: state,
			clients,
			port: 0,
			idleTimeoutSec: 0,
		});
		const first = createHttpUiCapabilityApi({ url: server.url, token: tokenA });
		completionWatch = await watchOperations(server.url, tokenA);
		const executed = await first.invoke("env_execute", {
			app: "api",
			target: "ok",
			requestId: "completed-before-restart",
		});
		completedId = (executed.operation as { id: string }).id;
		await completionWatch.settled(completedId);
		await completionWatch.close();
		completionWatch = undefined;
		await server.stop();
		server = undefined;

		server = await startSharedServer({
			configDir,
			directory: state,
			clients,
			port: 0,
			idleTimeoutSec: 0,
		});
		const owner = createHttpUiCapabilityApi({ url: server.url, token: tokenA });
		const other = createHttpUiCapabilityApi({ url: server.url, token: tokenB });
		expect(await owner.invoke("env_status", { workspace: repository })).toEqual(
			{
				workloads: [
					{
						app: "api",
						operationId: seededOperation.id,
						kind: "process",
						state: "unknown",
					},
				],
				truncated: false,
			},
		);
		expect(await other.invoke("env_status", { workspace: repository })).toEqual(
			{ workloads: [], truncated: false },
		);
		expect(
			await owner.invoke("env_status", {
				workspace: repository,
				appFamily: true,
			}),
		).toMatchObject({
			workloads: [
				{ app: "api", worktree: { directory: repository, main: true } },
			],
		});
		expect(
			await other.invoke("env_status", {
				workspace: repository,
				appFamily: true,
			}),
		).toEqual({ workloads: [], truncated: false });
		const completed = await owner.invoke("env_operation", {
			operationId: completedId,
		});
		expect(completed).toMatchObject({
			state: "completed",
			historical: true,
		});
		expect(JSON.parse(String(completed.result))).toMatchObject({
			status: "completed",
			kind: "command",
			exitCode: 0,
		});
		expect(
			await owner.invoke("env_operation", {
				operationId: seededOperation.id,
			}),
		).toMatchObject({
			state: "interrupted",
			inspectionRequired: true,
			historical: true,
		});
		expect(
			(await owner.invoke("env_history", { offset: 0, limit: 20 }))
				.operations as { id: string }[],
		).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ id: completedId }),
				expect.objectContaining({ id: seededOperation.id }),
			]),
		);
		await expect(
			other.invoke("env_operation", { operationId: completedId }),
		).rejects.toMatchObject({ code: "operation-unavailable" });

		const completedTask = await rpc(
			server.url,
			tokenA,
			{
				id: "task-completed",
				method: "tasks/get",
				params: { taskId: completedId, _meta: envelope() },
			},
			completedId,
		);
		expect(completedTask.result).toMatchObject({
			resultType: "complete",
			taskId: completedId,
			status: "completed",
		});
		expect(
			(completedTask.result as Record<string, unknown>).result,
		).toMatchObject({
			resultType: "complete",
			structuredContent: { receipt: { status: "completed" } },
		});
		const interruptedTask = await rpc(
			server.url,
			tokenA,
			{
				id: "task-interrupted",
				method: "tasks/get",
				params: { taskId: seededOperation.id, _meta: envelope() },
			},
			seededOperation.id,
		);
		expect(interruptedTask.result).toMatchObject({
			status: "failed",
			error: { code: -32603 },
		});
		expect(
			(
				await rpc(
					server.url,
					tokenB,
					{
						id: "cross-task",
						method: "tasks/get",
						params: { taskId: completedId, _meta: envelope() },
					},
					completedId,
				)
			).error,
		).toMatchObject({ code: -32602 });

		const decoder = new TextDecoder();
		const replayResponse = await fetch(server.url, {
			method: "POST",
			headers: {
				authorization: `Bearer ${tokenA}`,
				"content-type": "application/json",
				accept: "text/event-stream",
				"MCP-Protocol-Version": version,
				"Mcp-Method": "events/stream",
				"Mcp-Name": "environment.operation.settled",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: "restart-replay",
				method: "events/stream",
				params: {
					name: "environment.operation.settled",
					arguments: { repository },
					cursor: "0",
					_meta: envelope(),
				},
			}),
		});
		const reader = replayResponse.body?.getReader();
		if (!reader) throw new Error("expected replay stream");
		const buffer = { text: "" };
		const seen = new Set<string>();
		for (let index = 0; index < 8 && seen.size < 2; index++) {
			const frame = await readFrame(reader, buffer, decoder);
			if (frame.method !== "notifications/events/event") continue;
			const data = (frame.params as Record<string, unknown>).data as Record<
				string,
				unknown
			>;
			seen.add(String(data.operationId));
		}
		await reader.cancel().catch(() => {});
		expect(seen).toContain(completedId);
		expect(seen).toContain(seededOperation.id);

		const crossReplay = await fetch(server.url, {
			method: "POST",
			headers: {
				authorization: `Bearer ${tokenB}`,
				"content-type": "application/json",
				accept: "text/event-stream",
				"MCP-Protocol-Version": version,
				"Mcp-Method": "events/stream",
				"Mcp-Name": "environment.operation.settled",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: "cross-replay",
				method: "events/stream",
				params: {
					name: "environment.operation.settled",
					arguments: { operationId: completedId },
					cursor: "0",
					_meta: envelope(),
				},
			}),
		});
		expect(await crossReplay.json()).toMatchObject({
			error: { code: -32024 },
		});

		completionWatch = await watchOperations(server.url, tokenA);
		const after = await owner.invoke("env_execute", {
			app: "api",
			target: "ok",
			requestId: "completed-after-restart",
		});
		await completionWatch.settled((after.operation as { id: string }).id);
	} finally {
		await completionWatch?.close().catch(() => {});
		await server?.stop().catch(() => {});
		fs.rmSync(root, { recursive: true, force: true });
		delete process.env.MCP_RESTART_A;
		delete process.env.MCP_RESTART_B;
	}
});
