import { createInterface } from "node:readline";

const maxInputBytes = 65536;
const maxFrameBytes = 1_048_576;
const maxNameLength = 4096;

type JsonRpcMessage = Record<string, unknown> & {
	jsonrpc?: unknown;
	id?: string | number | null;
	method?: unknown;
	params?: unknown;
};
type Frame = Record<string, unknown>;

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
		try {
			const response = await fetch(options.url, {
				method: "POST",
				headers: headersFor(message, options.token),
				body: JSON.stringify(message),
				signal: controller.signal,
			});
			const contentType = response.headers.get("content-type") ?? "";
			if (contentType.includes("text/event-stream") && response.body) {
				const reader = response.body.getReader(),
					decoder = new TextDecoder();
				let buffer = "";
				let finished = false;
				while (!finished) {
					const { done, value } = await reader.read();
					if (done) break;
					buffer += decoder.decode(value, { stream: true });
					if (Buffer.byteLength(buffer) > maxFrameBytes) {
						await reader.cancel().catch(() => {});
						throw new Error("bridge-frame-too-large");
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
						for (const line of data.split("\n")) {
							let parsed: Frame;
							try {
								const value = JSON.parse(line) as unknown;
								const object = record(value);
								if (!object) continue;
								parsed = object;
							} catch {
								continue;
							}
							await write(parsed);
							if (
								parsed.id !== undefined &&
								("result" in parsed || "error" in parsed)
							)
								finished = true;
						}
					}
				}
				return;
			}
			const text = await response.text();
			let parsed: unknown;
			try {
				parsed = JSON.parse(text);
			} catch {
				throw new Error("bridge-invalid-response");
			}
			if (!response.ok) {
				const body = record(parsed);
				if (body && (body.jsonrpc !== undefined || body.id !== undefined)) {
					await write(body);
					return;
				}
				throw new Error("bridge-request-failed");
			}
			await write(parsed);
		} catch (error) {
			if (controller.signal.aborted) return;
			if (id !== undefined)
				await errorFor(
					id,
					error instanceof Error && error.message === "bridge-frame-too-large"
						? "Bridge response exceeded its bound"
						: "Bridge request failed; inspect durable receipts before retrying",
				);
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
