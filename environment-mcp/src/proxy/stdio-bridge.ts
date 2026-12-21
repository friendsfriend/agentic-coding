import { createInterface } from "node:readline";
import { transportCode } from "./transport-failure.ts";

const maxInputBytes = 65536;
const maxFrameBytes = 1_048_576;
const maxNameLength = 4096;
const frameTooLarge = Symbol("bridge-frame-too-large");

type JsonRpcMessage = Record<string, unknown> & {
	jsonrpc?: unknown;
	id?: string | number | null;
	method?: unknown;
	params?: unknown;
};

function record(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

function requestId(value: unknown): string | number | undefined {
	return typeof value === "string" || typeof value === "number"
		? value
		: undefined;
}

function responseKind(value: unknown, id: string | number | undefined) {
	const frame = record(value);
	if (frame?.jsonrpc !== "2.0") return;
	const hasResult = "result" in frame;
	const hasError = "error" in frame;
	if (typeof frame.method === "string" && !hasResult && !hasError) {
		if ("id" in frame && requestId(frame.id) === undefined) return;
		if (
			"params" in frame &&
			!record(frame.params) &&
			!Array.isArray(frame.params)
		)
			return;
		return "message";
	}
	if ("method" in frame || hasResult === hasError) return;
	if (id === undefined || (frame.id !== id && !(hasError && frame.id === null)))
		return;
	if (hasError) {
		const error = record(frame.error);
		if (!Number.isInteger(error?.code) || typeof error?.message !== "string")
			return;
	}
	return "reply";
}

const headerNameMethods = new Set([
	"tools/call",
	"prompts/get",
	"resources/read",
	"tasks/get",
	"tasks/update",
	"tasks/cancel",
	"events/poll",
	"events/stream",
	"events/subscribe",
	"events/unsubscribe",
]);

function mcpName(message: JsonRpcMessage) {
	if (
		typeof message.method !== "string" ||
		!headerNameMethods.has(message.method)
	)
		return undefined;
	const params = record(message.params);
	const value =
		message.method === "resources/read"
			? params?.uri
			: message.method.startsWith("tasks/")
				? params?.taskId
				: params?.name;
	return typeof value === "string" && value.length <= maxNameLength
		? value
		: undefined;
}

function headersFor(message: JsonRpcMessage, token: string) {
	const params = record(message.params),
		meta = record(params?._meta),
		protocolVersion = meta?.["io.modelcontextprotocol/protocolVersion"],
		headers: Record<string, string> = {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
		};
	if (typeof protocolVersion === "string") {
		headers["MCP-Protocol-Version"] = protocolVersion;
		if (typeof message.method === "string")
			headers["Mcp-Method"] = message.method;
		const name = mcpName(message);
		if (name) headers["Mcp-Name"] = name;
	}
	return headers;
}

/** Stateless JSON-RPC proxy for hosts that cannot configure a remote bearer
 * header. It forwards messages to the authenticated shared listener and never
 * constructs state, journals, sessions or runtime adapters. The bearer token is
 * used only in an outbound request header and is never printed. */
export async function runStdioBridge(options: {
	url: string;
	token: string;
}): Promise<void> {
	const controllers = new Map<string | number, AbortController>();
	let output = Promise.resolve();
	let closed = false;
	const write = (message: unknown) => {
		output = output.then(
			() =>
				new Promise<void>((resolve) => {
					process.stdout.write(`${JSON.stringify(message)}\n`, () => resolve());
				}),
		);
		return output;
	};
	const errorFor = (id: string | number | null | undefined, error: string) =>
		write({
			jsonrpc: "2.0",
			id: id ?? null,
			error: { code: -32603, message: error },
		});

	const forward = async (message: JsonRpcMessage) => {
		const id = requestId(message.id),
			controller = new AbortController();
		if (id !== undefined) controllers.set(id, controller);
		let failure: string | undefined;
		let replied = false;
		try {
			const response = await fetch(options.url, {
				method: "POST",
				headers: headersFor(message, options.token),
				body: JSON.stringify(message),
				signal: controller.signal,
			});
			if (!response.ok) failure = `HTTP ${response.status}`;
			const contentType = response.headers.get("content-type") ?? "";
			if (contentType.includes("text/event-stream") && response.body) {
				const reader = response.body.getReader(),
					decoder = new TextDecoder();
				let buffer = "";
				while (!replied) {
					const { done, value } = await reader.read();
					if (done) break;
					buffer += decoder.decode(value, { stream: true });
					if (Buffer.byteLength(buffer) > maxFrameBytes) {
						await reader.cancel().catch(() => {});
						throw frameTooLarge;
					}
					for (;;) {
						const boundary = buffer.search(/\r?\n\r?\n/);
						if (boundary < 0) break;
						const frame = buffer.slice(0, boundary);
						buffer = buffer.slice(
							boundary + (buffer[boundary] === "\r" ? 4 : 2),
						);
						const data = frame
							.split(/\r?\n/)
							.filter((line) => line.startsWith("data:"))
							.map((line) => line.slice(5).trimStart())
							.join("\n");
						if (!data) continue;
						let parsed: unknown;
						try {
							parsed = JSON.parse(data);
						} catch {
							continue;
						}
						const kind = responseKind(parsed, id);
						if (!kind || (kind === "reply" && replied)) continue;
						await write(parsed);
						if (kind === "reply") replied = true;
					}
				}
				if (id !== undefined && !replied) {
					failure ??= "stream ended without a valid reply";
					throw new Error("bridge-incomplete-response");
				}
				return;
			}
			const text = await response.text();
			let parsed: unknown;
			try {
				parsed = JSON.parse(text);
				const kind = responseKind(parsed, id);
				if (!kind || (id !== undefined && kind !== "reply"))
					throw new Error("bridge-invalid-response");
			} catch {
				failure ??= "invalid response";
				throw new Error("bridge-invalid-response");
			}
			await write(parsed);
		} catch (error) {
			if (controller.signal.aborted || replied) return;
			if (error === frameTooLarge) failure = "response exceeded its bound";
			if (id !== undefined) {
				const code = failure ? undefined : transportCode(error);
				const message =
					code === "ECONNREFUSED"
						? "Bridge request failed (transport: ECONNREFUSED): the shared environment-mcp --serve listener is not running or unreachable; start it (or check `systemctl --user status environment-mcp.service` on Linux) and inspect durable receipts before retrying"
						: `Bridge request failed (${failure ?? `transport: ${code}`}); inspect durable receipts before retrying`;
				await errorFor(id, message);
			}
		} finally {
			if (id !== undefined) controllers.delete(id);
		}
	};

	const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
	lines.on("line", (line) => {
		if (closed) return;
		if (Buffer.byteLength(line) > maxInputBytes) {
			void errorFor(null, "Bridge input exceeded its bound");
			return;
		}
		let parsed: JsonRpcMessage;
		try {
			const value = JSON.parse(line) as unknown;
			const object = record(value);
			if (!object) throw new Error("not an object");
			parsed = object as JsonRpcMessage;
		} catch {
			void errorFor(null, "Invalid bridge input");
			return;
		}
		if (parsed.method === "notifications/cancelled") {
			const params = record(parsed.params),
				requested = requestId(params?.requestId);
			if (requested !== undefined) controllers.get(requested)?.abort();
			return;
		}
		void forward(parsed);
	});
	const done = Promise.withResolvers<void>();
	const stop = () => {
		if (closed) return;
		closed = true;
		lines.close();
		for (const controller of controllers.values()) controller.abort();
		done.resolve();
	};
	process.once("SIGINT", stop);
	process.once("SIGTERM", stop);
	lines.once("close", stop);
	try {
		await done.promise;
		await output;
	} finally {
		process.removeListener("SIGINT", stop);
		process.removeListener("SIGTERM", stop);
	}
}
