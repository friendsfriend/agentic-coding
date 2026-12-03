import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	Client,
	StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { startSharedServer } from "../src/services/shared-server.ts";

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
			name: "async-fixture",
			version: "1.0.0",
		},
		"io.modelcontextprotocol/clientCapabilities": {
			extensions: { [events]: {}, [tasks]: {} },
		},
	};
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
		const { done, value } = await reader.read();
		if (done) throw new Error("event stream closed before a frame");
		buffer.text += decoder.decode(value, { stream: true });
	}
}

function eventRequest(
	token: string,
	body: Record<string, unknown>,
	operationName = "environment.operation.settled",
) {
	return fetch(bodyUrl, {
		method: "POST",
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
			accept: "text/event-stream",
			"MCP-Protocol-Version": version,
			"Mcp-Method": "events/stream",
			"Mcp-Name": operationName,
		},
		body: JSON.stringify(body),
	});
}

async function rpc(
	token: string,
	body: {
		id: string;
		method: string;
		params: Record<string, unknown>;
	},
	name?: string,
) {
	const response = await fetch(bodyUrl, {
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
	const parsed = (await response.json()) as Record<string, unknown>;
	if (parsed.error) throw parsed.error;
	return parsed.result as Record<string, unknown>;
}

function taskCall(
	token: string,
	id: string,
	target: string,
	requestId: string,
) {
	return rpc(
		token,
		{
			id,
			method: "tools/call",
			params: {
				name: "env_execute",
				arguments: { app: "api", target, requestId },
				_meta: envelope(),
			},
		},
		"env_execute",
	);
}

function taskGet(token: string, id: string, taskId: string) {
	return rpc(
		token,
		{
			id,
			method: "tasks/get",
			params: { taskId, _meta: envelope() },
		},
		taskId,
	);
}

function taskCancel(token: string, id: string, taskId: string) {
	return rpc(
		token,
		{
			id,
			method: "tasks/cancel",
			params: { taskId, _meta: envelope() },
		},
		taskId,
	);
}

let bodyUrl = "";

test("async receipts, negotiated tasks, event replay and ownership", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-async-")),
	);
	const repository = path.join(root, "repo");
	const configDir = path.join(root, "config");
	const state = path.join(root, "state");
	const clients = path.join(root, "clients.json");
	const tokenA = "a".repeat(64);
	const tokenB = "b".repeat(64);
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
						{
							id: "failed",
							action: "test",
							runtime: "shell",
							command: "exit 3",
						},
						{
							id: "slow",
							action: "build",
							runtime: "shell",
							command: "sleep 30",
						},
						{
							id: "missing-secret",
							action: "build",
							runtime: "shell",
							command: "true",
							secretRefs: { TOKEN: "MCP_ASYNC_MISSING_REFERENCE" },
						},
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
				{ id: "a", repository, tokenEnv: "MCP_ASYNC_A" },
				{ id: "b", repository, tokenEnv: "MCP_ASYNC_B" },
			],
		}),
	);
	process.env.MCP_ASYNC_A = tokenA;
	process.env.MCP_ASYNC_B = tokenB;
	const server = await startSharedServer({
		configDir,
		directory: state,
		clients,
		port: 0,
		idleTimeoutSec: 0,
	});
	bodyUrl = `${new URL(server.url).origin}/mcp`;
	const clientA = new Client(
		{ name: "async-a", version: "1.0.0" },
		{
			capabilities: { extensions: { [tasks]: {} } },
			versionNegotiation: { mode: { pin: version } },
		},
	);
	const clientB = new Client(
		{ name: "async-b", version: "1.0.0" },
		{
			capabilities: { extensions: { [tasks]: {} } },
			versionNegotiation: { mode: { pin: version } },
		},
	);
	const clientPlain = new Client(
		{ name: "async-plain", version: "1.0.0" },
		{ versionNegotiation: { mode: { pin: version } } },
	);
	const clientLegacy = new Client({ name: "async-legacy", version: "1.0.0" });
	const transport = (token: string) =>
		new StreamableHTTPClientTransport(new URL(server.url), {
			requestInit: { headers: { authorization: `Bearer ${token}` } },
		});
	try {
		await clientA.connect(transport(tokenA));
		await clientB.connect(transport(tokenB));
		await clientPlain.connect(transport(tokenA));
		await clientLegacy.connect(transport(tokenA));
		const refusal = await clientA.callTool({
			name: "env_execute",
			arguments: {
				app: "api",
				target: "missing-secret",
				requestId: "missing-secret",
			},
		});
		expect(refusal.isError).toBe(true);
		expect(JSON.stringify(refusal)).toContain("secret-reference-unavailable");
		const legacy = await clientLegacy.callTool({
			name: "env_execute",
			arguments: { app: "api", target: "ok", requestId: "legacy-1" },
		});
		expect(legacy.structuredContent).toMatchObject({
			operation: { state: "issued" },
			receipt: null,
		});
		const plain = await clientPlain.callTool({
			name: "env_execute",
			arguments: { app: "api", target: "ok", requestId: "plain-1" },
		});
		expect(plain.structuredContent).toMatchObject({
			operation: { state: "issued" },
			receipt: null,
		});
		expect(
			(plain.structuredContent as Record<string, unknown>).resultType,
		).toBeUndefined();
		const serverCapabilities = clientA.getServerCapabilities();
		expect(serverCapabilities?.extensions).toMatchObject({
			[tasks]: {},
			[events]: { listChanged: false },
		});
		const discovery = await rpc(tokenA, {
			id: "list-1",
			method: "events/list",
			params: { _meta: envelope() },
		});
		expect(discovery).toMatchObject({
			resultType: "complete",
			events: [
				{
					name: "environment.operation.settled",
					delivery: ["push"],
				},
			],
		});
		const invoked = await taskCall(tokenA, "ok-1", "ok", "ok-1");
		expect(invoked.resultType).toBe("task");
		const taskId = invoked.taskId as string;
		expect(taskId).toMatch(/^[0-9a-f-]{36}$/);
		const repeated = await taskCall(tokenA, "ok-1-repeat", "ok", "ok-1");
		expect(repeated.taskId).toBe(taskId);
		await clientA.callTool({
			name: "env_wait",
			arguments: { operationId: taskId, waitSec: 5 },
		});
		const completed = await taskGet(tokenA, "get-ok", taskId);
		expect(completed).toMatchObject({
			resultType: "complete",
			status: "completed",
			taskId,
		});
		const completedResult = completed.result as Record<string, unknown>;
		expect(completedResult.isError).toBeUndefined();
		expect(
			(completedResult.structuredContent as Record<string, unknown>).receipt,
		).toMatchObject({ status: "completed", kind: "command", exitCode: 0 });

		const failedTask = await taskCall(
			tokenA,
			"failed-task",
			"failed",
			"failed-1",
		);
		const failedId = failedTask.taskId as string;
		await clientA.callTool({
			name: "env_wait",
			arguments: { operationId: failedId, waitSec: 5 },
		});
		const failed = await taskGet(tokenA, "get-failed", failedId);
		expect(failed.status).toBe("completed");
		expect((failed.result as Record<string, unknown>).isError).toBe(true);

		await expect(taskGet(tokenB, "cross-get", taskId)).rejects.toMatchObject({
			code: -32602,
		});
		await expect(
			taskCancel(tokenB, "cross-cancel", taskId),
		).rejects.toMatchObject({ code: -32602 });
		expect(await taskCancel(tokenA, "cancel-ok", taskId)).toMatchObject({
			resultType: "complete",
		});

		const slow = await taskCall(tokenA, "slow-task", "slow", "slow-1");
		const slowId = slow.taskId as string;
		await expect(
			taskCancel(tokenB, "cross-slow", slowId),
		).rejects.toMatchObject({ code: -32602 });
		expect(await taskCancel(tokenA, "cancel-slow", slowId)).toMatchObject({
			resultType: "complete",
		});
		const waitedSlow = await clientA.callTool({
			name: "env_wait",
			arguments: { operationId: slowId, waitSec: 5 },
		});
		expect(
			(waitedSlow.structuredContent as Record<string, unknown>).operation,
		).toMatchObject({ state: expect.not.stringMatching(/issued|approved/) });
		const slowSettled = await taskGet(tokenA, "get-slow", slowId);
		expect(["completed", "cancelled", "failed"]).toContain(
			slowSettled.status as string,
		);

		const decoder = new TextDecoder();
		const streamBody = {
			jsonrpc: "2.0",
			id: "watch-1",
			method: "events/stream",
			params: {
				name: "environment.operation.settled",
				arguments: { repository },
				cursor: null,
				heartbeatMs: 1000,
				_meta: envelope(),
			},
		};
		const stream = await eventRequest(tokenA, streamBody);
		expect(stream.status).toBe(200);
		expect(stream.headers.get("content-type")).toContain("text/event-stream");
		const reader = stream.body?.getReader();
		if (!reader) throw new Error("expected event stream");
		const buffer = { text: "" };
		const active = await readFrame(reader, buffer, decoder);
		expect(active.method).toBe("notifications/events/active");
		const startCursor = (active.params as Record<string, unknown>)
			.cursor as string;
		expect(startCursor).toEqual(expect.any(String));

		const eventTask = await taskCall(tokenA, "event-task", "ok", "event-1");
		const eventOperation = eventTask.taskId as string;
		let notification: Record<string, unknown> | undefined;
		for (let index = 0; index < 4 && !notification; index++) {
			const frame = await readFrame(reader, buffer, decoder);
			if (frame.method === "notifications/events/event") notification = frame;
		}
		if (!notification) throw new Error("missing terminal event");
		const eventParams = notification.params as Record<string, unknown>;
		expect(eventParams.name).toBe("environment.operation.settled");
		expect((eventParams.data as Record<string, unknown>).operationId).toBe(
			eventOperation,
		);
		expect((eventParams.data as Record<string, unknown>).outcome).toBe(
			"completed",
		);
		expect(JSON.stringify(eventParams)).not.toContain("output");
		const eventId = eventParams.eventId as string;
		await reader.cancel().catch(() => {});

		const replay = await eventRequest(tokenA, {
			...streamBody,
			id: "watch-2",
			params: { ...streamBody.params, cursor: startCursor },
		});
		const replayReader = replay.body?.getReader();
		if (!replayReader) throw new Error("expected replay stream");
		const replayBuffer = { text: "" };
		expect(await readFrame(replayReader, replayBuffer, decoder)).toMatchObject({
			method: "notifications/events/active",
		});
		const replayed = await readFrame(replayReader, replayBuffer, decoder);
		expect(replayed.method).toBe("notifications/events/event");
		expect((replayed.params as Record<string, unknown>).eventId).toBe(eventId);
		await replayReader.cancel().catch(() => {});

		const truncated = await eventRequest(tokenA, {
			...streamBody,
			id: "watch-3",
			params: { ...streamBody.params, cursor: startCursor, maxAgeMs: 0 },
		});
		const truncatedReader = truncated.body?.getReader();
		if (!truncatedReader) throw new Error("expected gap stream");
		const truncatedBuffer = { text: "" };
		const gap = await readFrame(truncatedReader, truncatedBuffer, decoder);
		expect(gap.method).toBe("notifications/events/active");
		expect((gap.params as Record<string, unknown>).truncated).toBe(true);
		await truncatedReader.cancel().catch(() => {});

		const crossOwner = await eventRequest(tokenB, {
			...streamBody,
			id: "watch-4",
			params: {
				...streamBody.params,
				arguments: { operationId: eventOperation },
			},
		});
		expect(crossOwner.headers.get("content-type")).toContain(
			"application/json",
		);
		expect(await crossOwner.json()).toMatchObject({
			error: { code: -32024 },
		});
	} finally {
		await clientA.close().catch(() => {});
		await clientB.close().catch(() => {});
		await clientPlain.close().catch(() => {});
		await clientLegacy.close().catch(() => {});
		await server.stop();
		fs.rmSync(root, { recursive: true, force: true });
		delete process.env.MCP_ASYNC_A;
		delete process.env.MCP_ASYNC_B;
	}
});
