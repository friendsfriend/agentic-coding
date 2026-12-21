import { expect, test } from "bun:test";
import { transportCode } from "../src/proxy/transport-failure.ts";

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
	const pending = Promise.withResolvers<void>();
	const finishPending = Promise.withResolvers<void>();
	const nullIdError = {
		jsonrpc: "2.0",
		id: null,
		error: { code: -32700, message: "Parse error" },
	};
	const upstreamNotice = { jsonrpc: "2.0", method: "notifications/fixture" };
	const eventStream = (...frames: unknown[]) =>
		new Response(
			frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(""),
			{ headers: { "content-type": "text/event-stream" } },
		);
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
			if (method === "fixture/pending") {
				pending.resolve();
				await finishPending.promise;
				return Response.json({ jsonrpc: "2.0", id, result: "real reply" });
			}
			if (method === "notifications/fixture")
				return eventStream(
					{ jsonrpc: "2.0", id: "pending", result: token },
					upstreamNotice,
				);
			if (method === "fixture/http-null-error")
				return Response.json(nullIdError, { status: 400 });
			if (method === "fixture/stream-null-error")
				return eventStream(
					{ jsonrpc: "2.0", id: null, result: token },
					nullIdError,
				);
			if (method === "fixture/http-error" || method === "fixture/invalid-json")
				return new Response(token, {
					status: method === "fixture/http-error" ? 401 : 200,
				});
			if (
				method === "fixture/invalid-envelope" ||
				method === "fixture/http-invalid-envelope"
			)
				return Response.json(
					{ jsonrpc: "2.0", id, private: token },
					{
						status: method === "fixture/http-invalid-envelope" ? 503 : 200,
					},
				);
			if (method === "fixture/rpc-error")
				return Response.json(
					{
						jsonrpc: "2.0",
						id,
						error: { code: -32602, message: "Invalid params" },
					},
					{ status: 400 },
				);
			if (
				method === "fixture/stream-eof" ||
				method === "fixture/stream-oversize"
			)
				return new Response(
					method === "fixture/stream-eof"
						? `data: ${JSON.stringify({ jsonrpc: "2.0", id: "unrelated", result: token })}\n\n`
						: `data: ${token.repeat(17_000)}\n\n`,
					{ headers: { "content-type": "text/event-stream" } },
				);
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
		for (const [method, category] of [
			["fixture/http-error", "HTTP 401"],
			["fixture/invalid-json", "invalid response"],
			["fixture/invalid-envelope", "invalid response"],
			["fixture/http-invalid-envelope", "HTTP 503"],
			["fixture/stream-eof", "stream ended without a valid reply"],
			["fixture/stream-oversize", "response exceeded its bound"],
		]) {
			await send({ jsonrpc: "2.0", id: method, method });
			expect(await next()).toEqual({
				jsonrpc: "2.0",
				id: method,
				error: {
					code: -32603,
					message: `Bridge request failed (${category}); inspect durable receipts before retrying`,
				},
			});
		}
		await send({
			jsonrpc: "2.0",
			id: "fixture/rpc-error",
			method: "fixture/rpc-error",
		});
		expect(await next()).toEqual({
			jsonrpc: "2.0",
			id: "fixture/rpc-error",
			error: { code: -32602, message: "Invalid params" },
		});
		for (const method of [
			"fixture/http-null-error",
			"fixture/stream-null-error",
		]) {
			await send({ jsonrpc: "2.0", id: method, method });
			expect(await next()).toEqual(nullIdError);
		}
		await send({ jsonrpc: "2.0", id: "pending", method: "fixture/pending" });
		await pending.promise;
		await send({ jsonrpc: "2.0", method: "notifications/fixture" });
		expect(await next()).toEqual(upstreamNotice);
		finishPending.resolve();
		expect(await next()).toEqual({
			jsonrpc: "2.0",
			id: "pending",
			result: "real reply",
		});
		server.stop(true);
		await send({
			jsonrpc: "2.0",
			id: "refused",
			method: "fixture/after-stop",
		});
		const refused = await next();
		expect(refused).toMatchObject({
			jsonrpc: "2.0",
			id: "refused",
			error: { code: -32603 },
		});
		const refusedMessage = (refused.error as { message: string }).message;
		expect(refusedMessage).toContain("ECONNREFUSED");
		expect(refusedMessage).toContain("environment-mcp --serve");
		expect(refusedMessage).not.toContain(token);
		child.stdin.end();
		expect(await child.exited).toBe(0);
		const stderr = await new Response(child.stderr).text();
		expect(stderr).not.toContain(token);
	} finally {
		finishPending.resolve();
		if (child.exitCode === null) child.kill("SIGTERM");
		await child.exited;
		server.stop(true);
	}
});

test("CLI --help and option errors are accurate and sanitized", async () => {
	const help = Bun.spawn([process.execPath, "src/cli.ts", "--help"], {
		stdout: "pipe",
		stderr: "pipe",
	});
	const [helpCode, helpErr] = await Promise.all([
		help.exited,
		new Response(help.stderr).text(),
	]);
	expect(helpCode).toBe(0);
	expect(helpErr).toContain("--config-dir");
	expect(helpErr).toContain("--provider-env-file");
	expect(helpErr).toContain("--doctor");
	expect(helpErr).toContain("--connect");
	expect(helpErr).not.toContain("Catalog/dependency review only");

	const secret = "super-secret-token-value";
	const badConnect = Bun.spawn(
		[
			process.execPath,
			"src/cli.ts",
			"--connect",
			"--url",
			"http://127.0.0.1:9/mcp",
		],
		{
			stdout: "pipe",
			stderr: "pipe",
			env: {
				HOME: process.env.HOME ?? "",
				PATH: process.env.PATH ?? "/usr/bin:/bin",
				TMPDIR: process.env.TMPDIR ?? "/tmp",
				MCP_BRIDGE_TOKEN: secret,
			},
		},
	);
	const [badCode, badErr] = await Promise.all([
		badConnect.exited,
		new Response(badConnect.stderr).text(),
	]);
	expect(badCode).toBe(1);
	expect(badErr).toContain("Bridge URL and one credential source required");
	expect(badErr).not.toContain("Details withheld");
	expect(badErr).not.toContain(secret);

	const missingDoctor = Bun.spawn(
		[
			process.execPath,
			"src/cli.ts",
			"--doctor",
			"--config-dir",
			"/nonexistent/environment-mcp-config-dir",
		],
		{ stdout: "pipe", stderr: "pipe" },
	);
	const [doctorCode, doctorErr] = await Promise.all([
		missingDoctor.exited,
		new Response(missingDoctor.stderr).text(),
	]);
	expect(doctorCode).toBe(1);
	expect(doctorErr).toContain("Environment configuration doctor failed");
	expect(doctorErr).toContain("Details withheld");
	expect(doctorErr).not.toContain("Credential file is missing or unreadable");
});

test("transport diagnostics only retain allowlisted codes", () => {
	const privateText = "private URL or token";
	expect(
		transportCode(new Error(privateText, { cause: { code: "ECONNREFUSED" } })),
	).toBe("ECONNREFUSED");
	expect(
		transportCode(new Error("ECONNREFUSED", { cause: { code: privateText } })),
	).toBe("unknown");
});
