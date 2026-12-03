import { createMcpHandler } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import type { ControllerSafetyInventory } from "../domain/controller-safety.ts";
import { DependencyBindingRefusal } from "../domain/dependency-binding.ts";
import type { KubernetesPort } from "../domain/kubernetes.ts";
import { OperationRefusal } from "../domain/operation.ts";
import type { ProviderPort } from "../domain/provider.ts";
import { createCapabilities } from "../interface/capabilities.ts";
import { describeAction } from "../interface/descriptors.ts";
import type { createCatalogService } from "../services/catalog-service.ts";
import type { ConfigurationWriteService } from "../services/configuration-write-service.ts";
import {
	createEnvironmentEventBus,
	type EnvironmentEventBus,
	type EnvironmentStreamEvent,
} from "../services/event-bus.ts";
import type { ExecutionSession } from "../services/execution-service.ts";
import { createGitActionService } from "../services/git-action-service.ts";
import { createGitStatusService } from "../services/git-status-service.ts";
import { matchesBearerCredential } from "../transports/http/authentication.ts";
import { readBoundedBody } from "../transports/http/read-body.ts";
import { createMcpServer, type McpServerExtension } from "./create-server.ts";

const securityHeaders = {
	"Cache-Control": "no-store",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
	"Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
};
const json = (value: unknown, status = 200) =>
	Response.json(value, { status, headers: securityHeaders });
const errorResponse = (error: string, status: number) =>
	json({ error }, status);
const capabilityPath = /^\/capabilities\/([a-z][a-z0-9_]{0,63})$/;

/** One listener over pre-bound sessions. Per-request SDK instances do not open
 * state, create scopes or select authority from client/model arguments. The same
 * registry serves MCP tools and the authenticated UI capability transport. */
export function serveMcpHttp(
	catalog: ReturnType<typeof createCatalogService>,
	clients: readonly {
		token: string;
		repositories: readonly string[];
		execution?: ExecutionSession;
		touch?: () => void;
		onAction?: (action: string, code?: string) => void;
	}[],
	options: {
		port?: number;
		events?: EnvironmentEventBus;
		providers?: ProviderPort;
		kubernetes?: KubernetesPort;
		config?: ConfigurationWriteService;
		refresh?: () => Record<string, unknown>;
		safety?: ControllerSafetyInventory;
		workspaceApps?: () => readonly { id: string; repository: string }[];
		extensions?: readonly McpServerExtension[];
	} = {},
) {
	if (
		!clients.length ||
		clients.length > 32 ||
		new Set(clients.map((client) => client.token)).size !== clients.length ||
		clients.some((client) => !/^[A-Za-z0-9_-]{32,128}$/.test(client.token)) ||
		!Number.isInteger(options.port ?? 0) ||
		(options.port ?? 0) < 0 ||
		(options.port ?? 0) > 65535
	)
		throw new Error("Invalid MCP listener configuration");
	let activeInvocations = 0;
	const entries = clients.map(
		({ token, repositories, execution, touch, onAction }) => {
			const base = createCapabilities({
				catalog,
				repositories,
				execution,
				...(options.providers ? { providers: options.providers } : {}),
				...(options.kubernetes ? { kubernetes: options.kubernetes } : {}),
				...(options.config ? { config: options.config } : {}),
				...(options.safety ? { safety: options.safety } : {}),
				...(options.workspaceApps
					? { workspaceApps: options.workspaceApps }
					: {}),
				...(options.refresh
					? {
							refresh: () => {
								if (activeInvocations > 1)
									throw new OperationRefusal("configuration-busy");
								return options.refresh?.() ?? {};
							},
						}
					: {}),
				git: createGitStatusService(),
				gitActions: createGitActionService(),
			});
			const capabilities =
				touch || onAction || options.refresh
					? {
							list: () => base.list(),
							async invoke(
								name: string,
								input: unknown,
								context: { signal: AbortSignal },
							) {
								touch?.();
								activeInvocations++;
								try {
									const result = await base.invoke(name, input, context);
									onAction?.(name);
									return result;
								} catch (error) {
									const code =
										error &&
										typeof error === "object" &&
										"code" in error &&
										typeof error.code === "string"
											? error.code
											: "error";
									onAction?.(name, code);
									throw error;
								} finally {
									activeInvocations--;
								}
							},
						}
					: base;
			return {
				token,
				repositories,
				capabilities,
				handler: createMcpHandler(
					() => createMcpServer(capabilities, options.extensions),
					{
						maxRequestBodySize: 65536,
						maxSubscriptions: 8,
					},
				),
			};
		},
	);
	const events = options.events ?? createEnvironmentEventBus();
	const pending = new Set<Promise<Response>>();
	let closing = false,
		stopping: Promise<void> | undefined;
	const route = async (request: Request): Promise<Response> => {
		const url = new URL(request.url),
			origin = `http://127.0.0.1:${server.port}`;
		if (
			url.origin !== origin ||
			request.headers.get("host") !== `127.0.0.1:${server.port}` ||
			url.username ||
			url.password
		)
			return errorResponse("Invalid environment host", 403);
		if (
			request.headers.has("origin") &&
			request.headers.get("origin") !== origin
		)
			return errorResponse("Cross-origin request refused", 403);
		const client = entries.find(({ token }) =>
			matchesBearerCredential(request, token),
		);
		if (!client)
			return errorResponse("Environment authentication required", 401);
		if (url.pathname === "/events") {
			if (request.method !== "GET")
				return errorResponse("Event method not allowed", 405);
			if (url.searchParams.size)
				return errorResponse("Unexpected event query", 400);
			if (
				!request.headers
					.get("accept")
					?.split(",")
					.some((value) => value.trim() === "text/event-stream")
			)
				return errorResponse("Event stream required", 406);
			const lastId = Number.parseInt(
				request.headers.get("last-event-id") ?? "",
				10,
			);
			const encoder = new TextEncoder();
			let closed = false;
			let unsubscribe: (() => void) | undefined;
			let heartbeat: ReturnType<typeof setInterval> | undefined;
			const stream = new ReadableStream<Uint8Array>({
				start(controller) {
					const close = () => {
						if (closed) return;
						closed = true;
						if (heartbeat) clearInterval(heartbeat);
						unsubscribe?.();
						try {
							controller.close();
						} catch {
							// The stream was already closed by the client.
						}
					};
					const send = (event: EnvironmentStreamEvent) => {
						if (closed) return;
						try {
							controller.enqueue(
								encoder.encode(
									`id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
								),
							);
						} catch {
							close();
						}
					};
					unsubscribe = events.subscribe(client.repositories, send);
					if (!unsubscribe) {
						send({
							type: "snapshot",
							seq: events.currentSeq(),
							at: Date.now(),
						});
						close();
						return;
					}
					if (Number.isFinite(lastId) && lastId > 0)
						for (const event of events.replayAfter(lastId, client.repositories))
							send(event);
					send({
						type: "snapshot",
						seq: events.currentSeq(),
						at: Date.now(),
					});
					heartbeat = setInterval(() => {
						if (closed) return;
						try {
							controller.enqueue(encoder.encode(": keepalive\n\n"));
						} catch {
							close();
						}
					}, 15_000);
					request.signal.addEventListener("abort", close, { once: true });
				},
			});
			return new Response(stream, {
				headers: {
					...securityHeaders,
					"Content-Type": "text/event-stream",
					"Cache-Control": "no-cache",
					Connection: "keep-alive",
					"X-Accel-Buffering": "no",
				},
			});
		}
		if (url.pathname === "/capabilities") {
			if (request.method !== "GET")
				return errorResponse("Capability method not allowed", 405);
			if (url.searchParams.size)
				return errorResponse("Unexpected capability query", 400);
			return json({
				actions: client.capabilities.list().map(describeAction),
			});
		}
		const match = capabilityPath.exec(url.pathname);
		if (match?.[1]) {
			const name = match[1];
			if (request.method !== "POST")
				return errorResponse("Capability method not allowed", 405);
			if (url.searchParams.size)
				return errorResponse("Unexpected capability query", 400);
			if (
				!client.capabilities
					.list()
					.some((capability) => capability.name === name)
			)
				return errorResponse("Capability not found", 404);
			let input: unknown;
			try {
				if (
					request.headers.get("content-type")?.split(";")[0]?.trim() !==
					"application/json"
				)
					throw new Error("JSON required");
				input = JSON.parse(await readBoundedBody(request, 65536));
			} catch {
				return errorResponse("Invalid capability input", 400);
			}
			try {
				const result = await client.capabilities.invoke(name, input, {
					signal: request.signal,
				});
				return json({ result });
			} catch (error) {
				if (
					error instanceof OperationRefusal ||
					error instanceof DependencyBindingRefusal
				)
					return errorResponse(error.code, 409);
				if (error instanceof z.ZodError)
					return errorResponse("invalid-input", 400);
				return errorResponse("capability-request-failed", 500);
			}
		}
		if (url.pathname !== "/mcp" || url.searchParams.size)
			return errorResponse("Environment route not found", 404);
		try {
			const incoming =
				request.method === "POST"
					? new Request(request, {
							body: await readBoundedBody(request, 65536),
						})
					: request;
			const response = await client.handler.fetch(incoming),
				headers = new Headers(response.headers);
			for (const [key, value] of Object.entries(securityHeaders))
				headers.set(key, value);
			return new Response(response.body, { status: response.status, headers });
		} catch {
			return errorResponse(
				"MCP request refused; inspect durable receipts before retrying",
				400,
			);
		}
	};
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: options.port ?? 0,
		development: false,
		maxRequestBodySize: 65536,
		idleTimeout: 255,
		async fetch(request) {
			if (closing || pending.size >= 32)
				return errorResponse("Environment listener unavailable", 503);
			const response = route(request);
			pending.add(response);
			try {
				return await response;
			} finally {
				pending.delete(response);
			}
		},
		error: () => errorResponse("Environment listener failed", 500),
	});
	return {
		url: `http://127.0.0.1:${server.port}/mcp`,
		stop() {
			closing = true;
			stopping ??= (async () => {
				await server.stop(true);
				await Promise.allSettled(entries.map(({ handler }) => handler.close()));
				await Promise.allSettled([...pending]);
			})();
			return stopping;
		},
	};
}
