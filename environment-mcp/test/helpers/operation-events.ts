/** A real protocol completion watch for functional HTTP scenarios. No polling
 * or timing assumptions: establish the active boundary before dispatch. */
export async function watchOperations(url: string, token: string) {
	const version = "2026-07-28";
	const response = await fetch(url, {
		method: "POST",
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
			accept: "text/event-stream",
			"MCP-Protocol-Version": version,
			"Mcp-Method": "events/stream",
			"Mcp-Name": "environment.operation.settled",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: crypto.randomUUID(),
			method: "events/stream",
			params: {
				name: "environment.operation.settled",
				cursor: null,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": version,
					"io.modelcontextprotocol/clientInfo": {
						name: "completion-watch-fixture",
						version: "1.0.0",
					},
					"io.modelcontextprotocol/clientCapabilities": {
						extensions: { "io.modelcontextprotocol/events": {} },
					},
				},
			},
		}),
	});
	if (!response.ok || !response.body)
		throw new Error("Completion watch unavailable");
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	async function frame(): Promise<Record<string, unknown>> {
		for (;;) {
			const boundary = buffer.search(/\r?\n\r?\n/);
			if (boundary >= 0) {
				const raw = buffer.slice(0, boundary);
				buffer = buffer.slice(boundary + (buffer[boundary] === "\r" ? 4 : 2));
				const data = raw
					.split(/\r?\n/)
					.filter((line) => line.startsWith("data:"))
					.map((line) => line.slice(5).trimStart())
					.join("\n");
				if (data) return JSON.parse(data);
			}
			const next = await reader.read();
			if (next.done) throw new Error("Completion stream closed");
			buffer += decoder.decode(next.value, { stream: true });
		}
	}
	if ((await frame()).method !== "notifications/events/active") {
		await reader.cancel();
		throw new Error("Completion watch did not become active");
	}
	return {
		async settled(operationId: string) {
			for (;;) {
				const next = await frame();
				if (next.method !== "notifications/events/event") continue;
				const params = next.params as { data: { operationId: string } };
				if (params.data.operationId === operationId) return params.data;
			}
		},
		close: () => reader.cancel(),
	};
}
