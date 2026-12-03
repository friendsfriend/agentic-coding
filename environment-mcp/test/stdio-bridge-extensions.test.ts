import { expect, test } from "bun:test";

const version = "2026-07-28";
const tasks = "io.modelcontextprotocol/tasks";
const events = "io.modelcontextprotocol/events";

function envelope() {
	return {
		"io.modelcontextprotocol/protocolVersion": version,
		"io.modelcontextprotocol/clientInfo": {
			name: "bridge-fixture",
			version: "1.0.0",
		},
		"io.modelcontextprotocol/clientCapabilities": {
			extensions: { [tasks]: {}, [events]: {} },
		},
	};
}

test("the stateless bridge forwards task results and event notifications without leaking its token", async () => {
	const token = "q".repeat(64);
	const seen: {
		method: string;
		headers: Headers;
		body: Record<string, unknown>;
	}[] = [];
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			if (new URL(request.url).pathname !== "/mcp")
				return new Response("not found", { status: 404 });
			const body = (await request.json()) as Record<string, unknown>,
				method = typeof body.method === "string" ? body.method : "";
			seen.push({ method, headers: request.headers, body });
			const id = body.id ?? null;
			if (method === "events/stream") {
				const params = body.params as Record<string, unknown>,
					meta = {
						"io.modelcontextprotocol/subscriptionId": id,
					},
					encoder = new TextEncoder();
				const stream = new ReadableStream<Uint8Array>({
					start(controller) {
						const write = (message: unknown) =>
							controller.enqueue(
								encoder.encode(
									`event: message\ndata: ${JSON.stringify(message)}\n\n`,
								),
							);
						write({
							jsonrpc: "2.0",
							method: "notifications/events/active",
							params: {
								cursor: "1",
								truncated: false,
								heartbeatMs: 1000,
								_meta: meta,
							},
						});
						write({
							jsonrpc: "2.0",
							method: "notifications/events/event",
							params: {
								eventId: "event-1",
								name: "environment.operation.settled",
								timestamp: new Date().toISOString(),
								data: { operationId: params.name ?? "operation" },
								cursor: "2",
								_meta: meta,
							},
						});
						write({
							jsonrpc: "2.0",
							id,
							result: {
								resultType: "complete",
								_meta: meta,
							},
						});
						controller.close();
					},
				});
				return new Response(stream, {
					headers: { "content-type": "text/event-stream" },
				});
			}
			const result =
				method === "tools/call"
					? {
							resultType: "task",
							taskId: "task-1",
							status: "working",
							createdAt: new Date().toISOString(),
							lastUpdatedAt: new Date().toISOString(),
							ttlMs: null,
							pollIntervalMs: 5000,
						}
					: method === "tasks/get"
						? {
								resultType: "complete",
								taskId: "task-1",
								status: "completed",
								createdAt: new Date().toISOString(),
								lastUpdatedAt: new Date().toISOString(),
								ttlMs: null,
								pollIntervalMs: 5000,
								result: { content: [], resultType: "complete" },
							}
						: {};
			return Response.json({ jsonrpc: "2.0", id, result });
		},
	});
	const child = Bun.spawn(
		[
			process.execPath,
			"src/cli.ts",
			"--connect",
			"--url",
			`http://127.0.0.1:${server.port}/mcp`,
			"--token-env",
			"MCP_BRIDGE_TOKEN",
		],
		{
			stdin: "pipe",
			stdout: "pipe",
			stderr: "pipe",
			env: {
				HOME: process.env.HOME ?? "",
				PATH: process.env.PATH ?? "/usr/bin:/bin",
				TMPDIR: process.env.TMPDIR ?? "/tmp",
				MCP_BRIDGE_TOKEN: token,
			},
		},
	);
	const decoder = new TextDecoder();
	let buffer = "";
	const reader = child.stdout.getReader();
	const next = async () => {
		for (;;) {
			const line = buffer.indexOf("\n");
			if (line >= 0) {
				const value = buffer.slice(0, line);
				buffer = buffer.slice(line + 1);
				if (!value.trim()) continue;
				return JSON.parse(value) as Record<string, unknown>;
			}
			const { done, value } = await reader.read();
			if (done) throw new Error("bridge closed before a response");
			buffer += decoder.decode(value, { stream: true });
		}
	};
	const send = async (message: Record<string, unknown>) => {
		child.stdin.write(`${JSON.stringify(message)}\n`);
		await child.stdin.flush();
	};
	try {
		await send({
			jsonrpc: "2.0",
			id: "call-1",
			method: "tools/call",
			params: {
				name: "env_execute",
				arguments: { app: "api", target: "build", requestId: "r1" },
				_meta: envelope(),
			},
		});
		const task = await next();
		expect(task.result).toMatchObject({ resultType: "task", taskId: "task-1" });
		expect(seen[0]?.headers.get("mcp-protocol-version")).toBe(version);
		expect(seen[0]?.headers.get("mcp-method")).toBe("tools/call");
		expect(seen[0]?.headers.get("mcp-name")).toBe("env_execute");
		expect(seen[0]?.headers.get("authorization")).toBe(`Bearer ${token}`);

		await send({
			jsonrpc: "2.0",
			id: "get-1",
			method: "tasks/get",
			params: { taskId: "task-1", _meta: envelope() },
		});
		const completed = await next();
		expect(completed.result).toMatchObject({
			resultType: "complete",
			status: "completed",
			taskId: "task-1",
		});
		expect(seen[1]?.headers.get("mcp-name")).toBe("task-1");

		await send({
			jsonrpc: "2.0",
			id: "stream-1",
			method: "events/stream",
			params: {
				name: "environment.operation.settled",
				arguments: {},
				cursor: null,
				_meta: envelope(),
			},
		});
		expect(await next()).toMatchObject({
			method: "notifications/events/active",
		});
		expect(await next()).toMatchObject({
			method: "notifications/events/event",
			params: { eventId: "event-1" },
		});
		expect(await next()).toMatchObject({
			id: "stream-1",
			result: { resultType: "complete" },
		});
		expect(seen[2]?.headers.get("mcp-method")).toBe("events/stream");
		expect(seen[2]?.headers.get("mcp-name")).toBe(
			"environment.operation.settled",
		);
		child.stdin.end();
		expect(await child.exited).toBe(0);
		const stderr = await new Response(child.stderr).text();
		expect(stderr).not.toContain(token);
	} finally {
		if (child.exitCode === null) child.kill("SIGTERM");
		await child.exited;
		server.stop(true);
	}
});
