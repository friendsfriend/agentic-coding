import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "../opencode/plugins/intellij-mcp.ts";

test("starting IDEA requires checkout approval and an earlier Disconnect prevents it", async () => {
	const directory = realpathSync(
		mkdtempSync(join(tmpdir(), "intellij-mcp-test-")),
	);
	try {
		const git = Bun.spawnSync(["git", "init", "-q"], { cwd: directory });
		expect(git.exitCode).toBe(0);
		type Context = Parameters<typeof plugin.setup>[0];
		type Editor = Parameters<Parameters<Context["tool"]["transform"]>[0]>[0];
		type Tool = Parameters<Editor["add"]>[0];
		const tools = new Map<string, Tool>();
		const registration = { async dispose() {} };
		const requests: string[][] = [];
		const cleanup = await plugin.setup({
			location: { directory },
			tool: {
				async transform(edit) {
					edit({ add: (tool) => tools.set(tool.name, tool) });
					return registration;
				},
			},
			permission: {
				async hook() {
					return registration;
				},
				async assert(request) {
					requests.push(request.resources);
					throw new Error("Approval declined");
				},
			},
			mcp: {
				async transform() {
					throw new Error("Should not register");
				},
				async reload() {
					throw new Error("Should not reload");
				},
				async list() {
					throw new Error("Should not list servers");
				},
			},
		});
		try {
			const connect = tools.get("connect_intellij_mcp");
			const disconnect = tools.get("disconnect_intellij_mcp");
			if (!connect || !disconnect)
				throw new Error("Expected Connect and Disconnect tools");
			const call = {
				signal: new AbortController().signal,
				sessionID: "session",
				agent: "build",
				messageID: "message",
				id: "call",
			};
			const pendingConnect = connect.execute({}, call);
			const pendingDisconnect = disconnect.execute({}, call);
			await expect(pendingConnect).rejects.toThrow(
				"IntelliJ connection was cancelled",
			);
			await pendingDisconnect;
			expect(requests).toEqual([]);
			await expect(connect.execute({}, call)).rejects.toThrow(
				"Approval declined",
			);
			expect(requests).toEqual([[directory]]);
		} finally {
			await cleanup();
		}
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});
