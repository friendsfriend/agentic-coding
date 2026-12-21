import { createMcpHandler } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { ConfigurationBusyRefusal } from "../domain/configuration-busy.ts";
import { ConfigurationRepositoryRefusal } from "../domain/configuration-write.ts";
import type { ControllerSafetyInventory } from "../domain/controller-safety.ts";
import { DependencyBindingRefusal } from "../domain/dependency-binding.ts";
import type { KubernetesPort } from "../domain/kubernetes.ts";
import { OperationRefusal } from "../domain/operation.ts";
import type {
	OperationEventRecord,
	OperationEventSource,
} from "../domain/operation-event.ts";
import { operationEventName } from "../domain/operation-event.ts";
import type { ProviderPort } from "../domain/provider.ts";
import { createCapabilities } from "../interface/capabilities.ts";
import { describeAction } from "../interface/descriptors.ts";
import {
	bodyMethodAndId,
	clientExtensionCapabilities,
	createEventsExtension,
	createTasksExtension,
	declaresExtension,
	eventsStreamParamsSchema,
	forbidden,
	invalidParams,
	jsonRpcError,
	jsonRpcResult,
	modernProtocolVersion,
	notFound,
	resourceExhausted,
	taskFromOperation,
	tasksExtension,
} from "../mcp/extensions.ts";
import {
	modernToolResult,
	toolRefusal,
	toolResult,
} from "../mcp/tool-result.ts";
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
import {
	NotificationWorkspaceMissing,
	type WorkspaceNotificationAccess,
} from "../services/workspace-notifications.ts";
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
		provisioning?: Parameters<typeof createCapabilities>[0]["provisioning"];
		execution?: ExecutionSession;
		notifications?: WorkspaceNotificationAccess;
		/** Exact durable scopes owned by this authenticated client. Event push
		 * rechecks this at delivery so two clients in one repository cannot
		 * observe one another's operations. */
		eventScopes?: () => ReadonlySet<string>;
		touch?: () => void;
		onAction?: (action: string, code?: string) => void;
	}[],
	options: {
		port?: number;
		events?: EnvironmentEventBus;
		operationEvents?: OperationEventSource;
		maxEventSubscriptions?: number;
		providers?: ProviderPort;
		kubernetes?: KubernetesPort;
		config?: ConfigurationWriteService;
		protectedRepository?: Parameters<
			typeof createCapabilities
		>[0]["protectedRepository"];
		refresh?: () => Record<string, unknown>;
		safety?: ControllerSafetyInventory;
		workspaceApps?: () => readonly { id: string; repository: string }[];
		/** Static protocol extensions (for example Skills) attached to every
		 * per-request server. Execution-bound Tasks/Events are added per client. */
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
		({
			token,
			repositories,
			provisioning,
			execution,
			notifications,
			eventScopes,
			touch,
			onAction,
		}) => {
			const staticExtensions = options.extensions ?? [];
			const modernExtensions: McpServerExtension[] = [
				...(execution ? [createTasksExtension(execution)] : []),
				...(execution && options.operationEvents
					? [createEventsExtension()]
					: []),
			];
			const base = createCapabilities({
				catalog,
				repositories,
				provisioning,
				protectedRepository: options.protectedRepository,
				execution,
				notifications,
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
									throw new ConfigurationBusyRefusal([
										"concurrent-invocations",
									]);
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
			const cachedCapabilityList = capabilities.list();
			const cachedCapabilities: typeof capabilities = {
				list: () => cachedCapabilityList,
				invoke: capabilities.invoke.bind(capabilities),
			};
			const legacyExtensions = [...staticExtensions];
			const allExtensions = [...staticExtensions, ...modernExtensions];
			return {
				token,
				notifications,
				repositories,
				execution,
				eventScopes: eventScopes ?? (() => new Set<string>()),
				capabilities: cachedCapabilities,
				handler: createMcpHandler(
					(ctx) =>
						createMcpServer(
							cachedCapabilities,
							ctx.era === "modern" ? allExtensions : legacyExtensions,
						),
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
	const eventStreams = new Set<() => void>();
	const notificationStreams = new Set<() => void>();
	const maxEventStreamBufferBytes = 1_048_576;
	const maxEventSubscriptions = Math.min(
		Math.max(options.maxEventSubscriptions ?? 64, 1),
		256,
	);
	type Entry = (typeof entries)[number];
	const taskTools = new Set(["env_execute", "env_launch"]);
	const subscriptionIdKey = "io.modelcontextprotocol/subscriptionId";

	const envelopeFor = (body: unknown) => clientExtensionCapabilities(body);

	const headerError = (
		request: Request,
		body: unknown,
		method: string,
		name: string | undefined,
	) => {
		const envelope = envelopeFor(body),
			{ id } = bodyMethodAndId(body),
			headerVersion = request.headers.get("mcp-protocol-version"),
			headerMethod = request.headers.get("mcp-method"),
			headerName = request.headers.get("mcp-name");
		if (!envelope) return undefined;
		const mismatch = (reason: string) =>
			json(
				jsonRpcError(id, -32020, "Header mismatch", {
					code: "HeaderMismatch",
					reason,
				}),
				400,
			);
		if (!headerVersion) return mismatch("protocol-version-missing");
		if (headerVersion !== envelope.protocolVersion)
			return mismatch("protocol-version-mismatch");
		if (!headerMethod) return mismatch("method-missing");
		if (headerMethod !== method) return mismatch("method-mismatch");
		if (name !== undefined) {
			if (!headerName) return mismatch("name-missing");
			if (headerName !== name) return mismatch("name-mismatch");
		}
		return undefined;
	};

	const taskCall = (body: unknown, entry: Entry) => {
		const { method, params, id } = bodyMethodAndId(body);
		if (method !== "tools/call" || id === undefined) return undefined;
		const name = params?.name,
			envelope = envelopeFor(body);
		if (
			!entry.execution ||
			typeof name !== "string" ||
			!taskTools.has(name) ||
			!envelope ||
			envelope.protocolVersion !== modernProtocolVersion ||
			!declaresExtension(envelope, tasksExtension)
		)
			return undefined;
		return { id, name, arguments: params?.arguments };
	};

	const eventStream = (body: unknown, entry: Entry) => {
		const { method, id } = bodyMethodAndId(body),
			envelope = envelopeFor(body);
		if (
			method !== "events/stream" ||
			id === undefined ||
			!entry.execution ||
			!options.operationEvents ||
			!envelope ||
			envelope.protocolVersion !== modernProtocolVersion
		)
			return undefined;
		return { id };
	};

	const routeTaskCall = async (
		request: Request,
		body: unknown,
		entry: Entry,
		call: { id: string | number; name: string; arguments: unknown },
	) => {
		const mismatch = headerError(request, body, "tools/call", call.name);
		if (mismatch) return mismatch;
		try {
			const result = await entry.capabilities.invoke(
				call.name,
				call.arguments,
				{
					signal: request.signal,
				},
			);
			const operation =
				result.operation &&
				typeof result.operation === "object" &&
				!Array.isArray(result.operation)
					? (result.operation as Record<string, unknown>)
					: undefined;
			return json(
				jsonRpcResult(
					call.id,
					operation && typeof operation.id === "string"
						? taskFromOperation(operation)
						: modernToolResult(toolResult(result)),
				),
			);
		} catch (error) {
			return json(jsonRpcResult(call.id, modernToolResult(toolRefusal(error))));
		}
	};

	const routeEventStream = (
		request: Request,
		body: unknown,
		entry: Entry,
		call: { id: string | number },
	) => {
		const mismatch = headerError(
			request,
			body,
			"events/stream",
			typeof bodyMethodAndId(body).params?.name === "string"
				? (bodyMethodAndId(body).params?.name as string)
				: undefined,
		);
		if (mismatch) return mismatch;
		const params = bodyMethodAndId(body).params;
		let parsed: z.output<typeof eventsStreamParamsSchema>;
		try {
			parsed = eventsStreamParamsSchema.parse(params);
		} catch {
			return json(
				jsonRpcError(call.id, invalidParams, "Invalid event subscription"),
			);
		}
		if (
			parsed.name !== operationEventName &&
			parsed.name !== "environment.runtime.exited"
		)
			return json(
				jsonRpcError(call.id, notFound, "Unknown event type", {
					kind: "event",
				}),
			);
		if (
			parsed.arguments.repository !== undefined &&
			!entry.repositories.includes(parsed.arguments.repository)
		)
			return json(
				jsonRpcError(call.id, forbidden, "Event subscription not permitted"),
			);
		if (parsed.arguments.operationId !== undefined) {
			try {
				entry.execution?.taskView(parsed.arguments.operationId);
			} catch {
				return json(
					jsonRpcError(call.id, forbidden, "Event subscription not permitted"),
				);
			}
		}
		if (eventStreams.size >= maxEventSubscriptions)
			return json(
				jsonRpcError(call.id, resourceExhausted, "Subscription limit reached", {
					limit: "subscriptions",
					max: maxEventSubscriptions,
				}),
			);
		let cursor: number | undefined;
		if (parsed.cursor !== undefined && parsed.cursor !== null) {
			cursor = Number.parseInt(parsed.cursor, 10);
			if (!Number.isSafeInteger(cursor) || cursor < 0)
				return json(
					jsonRpcError(call.id, invalidParams, "Invalid event cursor"),
				);
		}
		const source = options.operationEvents;
		if (!source)
			return json(jsonRpcError(call.id, notFound, "Unknown event type"));
		if (cursor !== undefined && cursor > source.operationEventHead())
			return json(jsonRpcError(call.id, invalidParams, "Invalid event cursor"));
		const heartbeatMs = Math.min(
			Math.max(parsed.heartbeatMs ?? 15_000, 1_000),
			60_000,
		);
		const authorized = (event: OperationEventRecord) => {
			if (event.type !== parsed.name) return false;
			if (!entry.repositories.includes(event.repository)) return false;
			let scopes: ReadonlySet<string>;
			try {
				scopes = entry.eventScopes();
			} catch {
				return false;
			}
			return (
				scopes.has(event.scope) &&
				(parsed.arguments.repository === undefined ||
					event.repository === parsed.arguments.repository) &&
				(parsed.arguments.operationId === undefined ||
					event.operationId === parsed.arguments.operationId)
			);
		};
		const encoder = new TextEncoder();
		let closed = false,
			unsubscribe: (() => void) | undefined,
			heartbeat: ReturnType<typeof setInterval> | undefined;
		let removeAbort: (() => void) | undefined;
		let teardownStream: (() => void) | undefined;
		const stream = new ReadableStream<Uint8Array>(
			{
				start(controller) {
					const teardown = () => {
						if (closed) return;
						closed = true;
						if (heartbeat) clearInterval(heartbeat);
						unsubscribe?.();
						removeAbort?.();
						eventStreams.delete(teardown);
						try {
							controller.close();
						} catch {
							// The client already closed the response stream.
						}
					};
					teardownStream = teardown;
					eventStreams.add(teardown);
					const write = (message: unknown) => {
						if (closed) return;
						try {
							const frame = encoder.encode(
								`event: message\ndata: ${JSON.stringify(message)}\n\n`,
							);
							const buffered =
								controller.desiredSize === null
									? 0
									: Math.max(0, -controller.desiredSize);
							if (buffered + frame.byteLength > maxEventStreamBufferBytes) {
								/* A slow consumer must not grow the stream without bound.
								 * Closing releases the subscription/timer; durable replay
								 * remains available from the requested cursor. */
								teardown();
								return;
							}
							controller.enqueue(frame);
						} catch {
							teardown();
						}
					};
					const meta = { [subscriptionIdKey]: call.id };
					const sendEvent = (event: OperationEventRecord) =>
						write({
							jsonrpc: "2.0",
							method: "notifications/events/event",
							params: {
								eventId: event.eventId,
								name: event.type,
								timestamp: new Date(event.at).toISOString(),
								data: event.data,
								cursor: String(event.seq),
								_meta: meta,
							},
						});
					const sendActive = (position: string, truncated: boolean) =>
						write({
							jsonrpc: "2.0",
							method: "notifications/events/active",
							params: {
								cursor: position,
								truncated,
								heartbeatMs,
								_meta: meta,
							},
						});
					const queued: OperationEventRecord[] = [];
					let live = false;
					let lastSeq = -1;
					try {
						unsubscribe = source.subscribeOperationEvents((event) => {
							if (!authorized(event)) return;
							if (!live) {
								queued.push(event);
								return;
							}
							sendEvent(event);
						});
					} catch {
						teardown();
						return;
					}
					try {
						if (cursor === undefined) {
							lastSeq = source.operationEventHead();
							sendActive(String(lastSeq), false);
						} else {
							const page = source.operationEvents({
								afterSeq: cursor,
								limit: 512,
								...(parsed.maxAgeMs !== undefined
									? { maxAgeMs: parsed.maxAgeMs }
									: {}),
								...(parsed.arguments.repository !== undefined
									? { repository: parsed.arguments.repository }
									: {}),
								...(parsed.arguments.operationId !== undefined
									? { operationId: parsed.arguments.operationId }
									: {}),
								authorize: authorized,
							});
							lastSeq = page.afterSeq;
							sendActive(String(page.afterSeq), page.truncated);
							for (const event of page.events) {
								sendEvent(event);
								lastSeq = Math.max(lastSeq, event.seq);
							}
						}
						queued.sort((left, right) => left.seq - right.seq);
						for (const event of queued)
							if (event.seq > lastSeq) {
								sendEvent(event);
								lastSeq = event.seq;
							}
						queued.length = 0;
						if (closed) return;
						live = true;
						heartbeat = setInterval(() => {
							if (closed) return;
							try {
								write({
									jsonrpc: "2.0",
									method: "notifications/events/heartbeat",
									params: {
										cursor: String(source.operationEventHead()),
										_meta: meta,
									},
								});
							} catch {
								teardown();
							}
						}, heartbeatMs);
					} catch {
						teardown();
						return;
					}
					if (request.signal.aborted) {
						teardown();
						return;
					}
					const abort = () => teardown();
					request.signal.addEventListener("abort", abort, { once: true });
					removeAbort = () =>
						request.signal.removeEventListener("abort", abort);
				},
				cancel() {
					teardownStream?.();
				},
			},
			{
				highWaterMark: 0,
				size: (chunk) => chunk?.byteLength ?? 0,
			},
		);
		return new Response(stream, {
			headers: {
				...securityHeaders,
				"Content-Type": "text/event-stream",
				"Cache-Control": "no-cache, no-transform",
				Connection: "keep-alive",
				"X-Accel-Buffering": "no",
			},
		});
	};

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
		const notificationStream = url.pathname === "/notification-events";
		if (url.pathname === "/events" || notificationStream) {
			if (request.method !== "GET")
				return errorResponse("Event method not allowed", 405);
			const workspace = url.searchParams.get("workspace");
			if (
				notificationStream
					? url.searchParams.size !== 1 || !workspace || workspace.length > 4096
					: url.searchParams.size
			)
				return errorResponse("Unexpected event query", 400);
			if (notificationStream && !client.notifications)
				return errorResponse("Notification stream unavailable", 404);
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
			let refused = false;
			let unauthorized = false;
			let workspaceMissing = false;
			let dispose: (() => void) | undefined;
			let revalidate: (() => boolean) | undefined;
			const stream = new ReadableStream<Uint8Array>(
				{
					start(controller) {
						const close = () => {
							if (closed) return;
							closed = true;
							if (heartbeat) clearInterval(heartbeat);
							unsubscribe?.();
							if (notificationStream) notificationStreams.delete(close);
							request.signal.removeEventListener("abort", close);
							try {
								controller.close();
							} catch {
								// The stream was already closed by the client.
							}
						};
						dispose = close;
						const notify = (value: unknown) => {
							if (closed) return;
							if ((controller.desiredSize ?? 0) <= 0) {
								close();
								return;
							}
							controller.enqueue(
								encoder.encode(`data: ${JSON.stringify(value)}\n\n`),
							);
						};
						const send = (event: EnvironmentStreamEvent, liveOnly = false) => {
							if (closed) return;
							const id = liveOnly ? "" : `id: ${event.seq}\n`;
							try {
								controller.enqueue(
									encoder.encode(
										`${id}event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
									),
								);
							} catch {
								close();
							}
						};
						try {
							if (notificationStream && workspace) {
								const subscription = client.notifications?.subscribe(
									workspace,
									notify,
									close,
								);
								unsubscribe = subscription;
								revalidate = subscription?.revalidate;
							} else
								unsubscribe = events.subscribe(
									client.repositories,
									send,
									client.eventScopes,
								);
						} catch (error) {
							workspaceMissing =
								notificationStream &&
								error instanceof NotificationWorkspaceMissing;
							unauthorized = !workspaceMissing;
							close();
							return;
						}
						if (!unsubscribe) {
							refused = true;
							close();
							return;
						}
						if (notificationStream) notify({ type: "ready" });
						else {
							if (Number.isFinite(lastId) && lastId > 0)
								for (const event of events.replayAfter(
									lastId,
									client.repositories,
								))
									send(event);
							send({
								type: "snapshot",
								seq: events.currentSeq(),
								at: Date.now(),
							});
						}
						heartbeat = setInterval(() => {
							if (closed) return;
							if (revalidate && !revalidate()) return;
							if (notificationStream && (controller.desiredSize ?? 0) <= 0) {
								close();
								return;
							}
							try {
								controller.enqueue(encoder.encode(": keepalive\n\n"));
							} catch {
								close();
							}
						}, 15_000);
						request.signal.addEventListener("abort", close, { once: true });
						if (notificationStream) notificationStreams.add(close);
						if (request.signal.aborted) close();
					},
					cancel() {
						dispose?.();
					},
				},
				notificationStream ? { highWaterMark: 64 } : undefined,
			);
			if (workspaceMissing)
				return errorResponse("notification-workspace-missing", 409);
			if (unauthorized) return errorResponse("repository-unauthorized", 403);
			if (refused)
				return errorResponse(
					"Environment event subscriptions unavailable",
					503,
				);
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
				if (error instanceof ConfigurationRepositoryRefusal)
					return json({ error: error.code, detail: error.detail }, 409);
				if (
					error instanceof OperationRefusal ||
					error instanceof DependencyBindingRefusal
				)
					return errorResponse(error.code, 409);
				if (error instanceof z.ZodError) {
					const field = error.issues
						.map((issue) => issue.path.join("."))
						.find((path) => path.length > 0);
					return json(
						{
							error: "invalid-input",
							...(field ? { field } : {}),
						},
						400,
					);
				}
				return errorResponse("capability-request-failed", 500);
			}
		}
		if (url.pathname !== "/mcp" || url.searchParams.size)
			return errorResponse("Environment route not found", 404);
		try {
			if (request.method === "POST") {
				const bodyText = await readBoundedBody(request, 65536);
				let body: unknown;
				try {
					body = JSON.parse(bodyText);
				} catch {
					body = undefined;
				}
				if (body) {
					const call = taskCall(body, client);
					if (call) return await routeTaskCall(request, body, client, call);
					const stream = eventStream(body, client);
					if (stream) return routeEventStream(request, body, client, stream);
				}
				const incoming = new Request(request, { body: bodyText });
				const response = await client.handler.fetch(incoming),
					headers = new Headers(response.headers);
				for (const [key, value] of Object.entries(securityHeaders))
					headers.set(key, value);
				return new Response(response.body, {
					status: response.status,
					headers,
				});
			}
			const response = await client.handler.fetch(request),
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
				for (const close of [...eventStreams]) close();
				for (const close of [...notificationStreams]) close();
				await server.stop(true);
				await Promise.allSettled(entries.map(({ handler }) => handler.close()));
				await Promise.allSettled([...pending]);
			})();
			return stopping;
		},
	};
}
