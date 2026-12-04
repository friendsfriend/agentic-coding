import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
	OperationEventRecord,
	OperationEventSource,
} from "../src/domain/operation-event.ts";
import { serveMcpHttp } from "../src/mcp/serve-http.ts";
import type { createCatalogService } from "../src/services/catalog-service.ts";
import { createEnvironmentEventBus } from "../src/services/event-bus.ts";
import type { ExecutionSession } from "../src/services/execution-service.ts";
import { startSharedServer } from "../src/services/shared-server.ts";

test("UI event capacity refusal sends no snapshot and exit invalidation is scope-private", async () => {
	const repository = "/repository";
	const tokens = ["a".repeat(64), "b".repeat(64)];
	const events = createEnvironmentEventBus(8, 2);
	const server = serveMcpHttp(
		{} as ReturnType<typeof createCatalogService>,
		tokens.map((token, i) => ({
			token,
			repositories: [repository],
			eventScopes: () => new Set([`scope-${i}`]),
		})),
		{ port: 0, events },
	);
	const abort = new AbortController();
	const open = (token: string) =>
		fetch(`${new URL(server.url).origin}/events`, {
			signal: abort.signal,
			headers: {
				authorization: `Bearer ${token}`,
				accept: "text/event-stream",
			},
		});
	try {
		const owner = (await open(tokens[0])).body?.getReader();
		const other = (await open(tokens[1])).body?.getReader();
		if (!owner || !other) throw new Error("Expected subscribed readers");
		const decoder = new TextDecoder();
		const frame = async (reader: typeof owner) =>
			decoder.decode((await reader.read()).value);
		expect(await frame(owner)).toContain("id: 0\nevent: snapshot");
		expect(await frame(other)).toContain("event: snapshot");
		const refused = await open(tokens[0]);
		expect(refused.status).toBe(503);
		expect(await refused.text()).not.toContain("snapshot");
		events.publish({ type: "git", repository: "/unrelated-repository" });
		events.publish({ type: "status", repository }, "scope-0");
		const privateFrame = await frame(owner);
		expect(privateFrame).toContain("event: status");
		expect(privateFrame).not.toMatch(/^id:/m);
		expect(events.currentSeq()).toBe(1);
		events.publish({ type: "git", repository });
		const unrelated = await frame(other);
		expect(unrelated).toContain("id: 2\nevent: git");
		expect(unrelated).not.toContain("event: status");
	} finally {
		abort.abort();
		await server.stop();
	}
});

test("authenticated SSE sends a snapshot frame", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-events-")),
	);
	const repository = path.join(root, "repo");
	const configDir = path.join(root, "config");
	const state = path.join(root, "state");
	const clients = path.join(root, "clients.json");
	const tokenFile = path.join(root, "token");
	for (const directory of [repository, configDir, state])
		fs.mkdirSync(directory, { mode: directory === state ? 0o700 : 0o755 });
	fs.writeFileSync(
		path.join(configDir, "config.json"),
		JSON.stringify({ repositories: [repository] }),
	);
	fs.writeFileSync(
		path.join(configDir, "environments.json"),
		JSON.stringify({
			version: 1,
			projects: [{ id: "alpha", repository, targets: [] }],
		}),
	);
	const token = "e".repeat(64);
	fs.writeFileSync(tokenFile, token, { mode: 0o600 });
	fs.writeFileSync(
		clients,
		JSON.stringify({
			version: 1,
			clients: [{ id: "client", repositories: [repository], tokenFile }],
		}),
	);
	const server = await startSharedServer({
		configDir,
		directory: state,
		clients,
		port: 0,
		idleTimeoutSec: 0,
	});
	try {
		const response = await fetch(`${new URL(server.url).origin}/events`, {
			headers: {
				authorization: `Bearer ${token}`,
				accept: "text/event-stream",
			},
		});
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("text/event-stream");
		const reader = response.body?.getReader();
		if (!reader) throw new Error("expected event body");
		const { value } = await reader.read();
		const frame = new TextDecoder().decode(value);
		expect(frame).toContain("event: snapshot");
		expect(frame).toContain('"type":"snapshot"');
		await reader.cancel().catch(() => {});
	} finally {
		await server.stop();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("disconnecting an extension event stream releases its source subscription", async () => {
	const token = "s".repeat(64);
	const released = Promise.withResolvers<void>();
	let subscribed = 0;
	let emit:
		| Parameters<OperationEventSource["subscribeOperationEvents"]>[0]
		| undefined;
	const source: OperationEventSource = {
		operationEventHead: () => 0,
		operationEvents: () => ({
			events: [],
			head: 0,
			floor: 0,
			afterSeq: 0,
			truncated: false,
		}),
		subscribeOperationEvents(listener) {
			emit = listener;
			subscribed++;
			return () => released.resolve();
		},
	};
	const server = serveMcpHttp(
		{} as ReturnType<typeof createCatalogService>,
		[
			{
				token,
				repositories: ["/repository"],
				execution: {
					taskView() {
						throw new Error("unused");
					},
					cancelTask() {
						throw new Error("unused");
					},
				} as unknown as ExecutionSession,
				eventScopes: () => new Set(["scope"]),
			},
		],
		{ port: 0, operationEvents: source },
	);
	const controller = new AbortController();
	try {
		const response = await fetch(server.url, {
			method: "POST",
			headers: {
				authorization: `Bearer ${token}`,
				"content-type": "application/json",
				accept: "text/event-stream",
				"MCP-Protocol-Version": "2026-07-28",
				"Mcp-Method": "events/stream",
				"Mcp-Name": "environment.runtime.exited",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: "stream-1",
				method: "events/stream",
				params: {
					name: "environment.runtime.exited",
					arguments: {},
					cursor: null,
					_meta: {
						"io.modelcontextprotocol/protocolVersion": "2026-07-28",
						"io.modelcontextprotocol/clientInfo": {
							name: "event-fixture",
							version: "1.0.0",
						},
						"io.modelcontextprotocol/clientCapabilities": {
							extensions: { "io.modelcontextprotocol/events": {} },
						},
					},
				},
			}),
			signal: controller.signal,
		});
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("text/event-stream");
		expect(subscribed).toBe(1);
		const reader = response.body?.getReader();
		if (!reader || !emit) throw new Error("Expected runtime stream");
		const buffer = { text: "" };
		const decoder = new TextDecoder();
		expect((await readFrame(reader, buffer, decoder))?.method).toBe(
			"notifications/events/active",
		);
		const base = {
			seq: 1,
			eventId: "runtime-exit",
			scope: "scope",
			operationId: "operation",
			repository: "/repository",
			at: Date.now(),
			data: { requested: false },
		};
		emit({ ...base, type: "environment.operation.settled" });
		emit({
			...base,
			type: "environment.runtime.exited",
			scope: "foreign-scope",
		});
		emit({ ...base, type: "environment.runtime.exited" });
		expect((await readFrame(reader, buffer, decoder))?.params).toMatchObject({
			name: "environment.runtime.exited",
			eventId: "runtime-exit",
		});
		controller.abort();
		await released.promise;
		expect(subscribed).toBe(1);
	} finally {
		controller.abort();
		await server.stop();
	}
});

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
		if (done) return undefined;
		buffer.text += decoder.decode(value, { stream: true });
	}
}

test("an event stream terminates a slow consumer at its bounded replay budget", async () => {
	const token = "u".repeat(64);
	const released = Promise.withResolvers<void>();
	const events: OperationEventRecord[] = Array.from(
		{ length: 400 },
		(_, index) => ({
			seq: index + 1,
			eventId: `event-${index + 1}`,
			scope: "scope",
			operationId: `operation-${index + 1}`,
			repository: "/repository",
			at: Date.now(),
			type: "environment.operation.settled" as const,
			data: {
				operationId: `operation-${index + 1}`,
				blob: "x".repeat(8192),
			},
		}),
	);
	const source: OperationEventSource = {
		operationEventHead: () => 0,
		operationEvents: () => ({
			events,
			head: 0,
			floor: 0,
			afterSeq: 0,
			truncated: false,
		}),
		subscribeOperationEvents() {
			return () => released.resolve();
		},
	};
	const server = serveMcpHttp(
		{} as ReturnType<typeof createCatalogService>,
		[
			{
				token,
				repositories: ["/repository"],
				execution: {
					taskView() {
						throw new Error("unused");
					},
					cancelTask() {
						throw new Error("unused");
					},
				} as unknown as ExecutionSession,
				eventScopes: () => new Set(["scope"]),
			},
		],
		{ port: 0, operationEvents: source },
	);
	try {
		const response = await fetch(server.url, {
			method: "POST",
			headers: {
				authorization: `Bearer ${token}`,
				"content-type": "application/json",
				accept: "text/event-stream",
				"MCP-Protocol-Version": "2026-07-28",
				"Mcp-Method": "events/stream",
				"Mcp-Name": "environment.operation.settled",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: "slow-stream",
				method: "events/stream",
				params: {
					name: "environment.operation.settled",
					arguments: { repository: "/repository" },
					cursor: "0",
					_meta: {
						"io.modelcontextprotocol/protocolVersion": "2026-07-28",
						"io.modelcontextprotocol/clientInfo": {
							name: "slow-fixture",
							version: "1.0.0",
						},
						"io.modelcontextprotocol/clientCapabilities": {
							extensions: { "io.modelcontextprotocol/events": {} },
						},
					},
				},
			}),
		});
		const reader = response.body?.getReader();
		if (!reader) throw new Error("expected event stream");
		const buffer = { text: "" };
		const decoder = new TextDecoder();
		let delivered = 0;
		for (;;) {
			const frame = await readFrame(reader, buffer, decoder);
			if (!frame) break;
			if (frame.method === "notifications/events/event") delivered++;
		}
		await released.promise;
		expect(delivered).toBeGreaterThan(0);
		expect(delivered).toBeLessThan(events.length);
	} finally {
		await server.stop();
	}
});
