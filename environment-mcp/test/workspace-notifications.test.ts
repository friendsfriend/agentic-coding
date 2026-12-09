import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { OperationRecord } from "../src/domain/operation.ts";
import {
	type OperationEventRecord,
	operationEventData,
} from "../src/domain/operation-event.ts";
import { serveMcpHttp } from "../src/mcp/serve-http.ts";
import type { createCatalogService } from "../src/services/catalog-service.ts";
import {
	captureNotificationCheckout,
	openWorkspaceNotifications,
} from "../src/services/workspace-notifications.ts";

test("workspace observers share durable errors but only original ownership can dismiss after receipt pruning", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "notifications-")),
	);
	try {
		const repo = path.join(root, "repo");
		const sub = path.join(repo, "sub");
		const other = path.join(root, "other");
		const linked = path.join(root, "linked");
		const isolated = path.join(root, "isolated");
		for (const directory of [sub, other, isolated])
			fs.mkdirSync(directory, { recursive: true });
		for (const directory of [repo, other])
			expect(Bun.spawnSync(["git", "init", "-q", directory]).exitCode).toBe(0);
		expect(
			Bun.spawnSync([
				"git",
				"-C",
				repo,
				"worktree",
				"add",
				"-q",
				"--orphan",
				linked,
			]).exitCode,
		).toBe(0);
		const scope = randomUUID();
		const checkout = captureNotificationCheckout(repo, sub);
		if (!checkout) throw new Error("Missing fixture attribution");
		const owner = { owner: "original-client", ...checkout };
		const retained = new Map<string, string>();
		const open = () => openWorkspaceNotifications(root, () => retained, 1);
		const ledger = open();
		const observer = ledger.bind("observer", [repo]);
		const original = ledger.bind(owner.owner, [repo]);
		const at = 1234;
		const settled = (status: string): OperationEventRecord => {
			const id = randomUUID();
			const operation = {
				id,
				scope,
				kind: "executable",
				state: "completed",
				createdAt: at,
				plan: JSON.stringify({ intent: { app: "worker", target: "test" } }),
				result: JSON.stringify({ status, output: "private runtime output" }),
			} as OperationRecord;
			return {
				type: "environment.operation.settled",
				seq: 1,
				eventId: id,
				scope,
				operationId: id,
				at,
				repository: repo,
				data: operationEventData(operation, repo),
			};
		};
		const alias = path.join(root, "selected");
		const token = "n".repeat(64);
		const http = serveMcpHttp({} as ReturnType<typeof createCatalogService>, [
			{ token, repositories: [repo], notifications: observer },
		]);
		const url = new URL("/notification-events", http.url);
		url.searchParams.set("workspace", alias);
		const request = () =>
			fetch(url, {
				headers: {
					authorization: `Bearer ${token}`,
					accept: "text/event-stream",
					"last-event-id": "1",
				},
				signal: AbortSignal.timeout(2000),
			});
		const connect = async () => {
			const response = await request();
			expect(response.status).toBe(200);
			const reader = response.body?.getReader();
			if (!reader) throw new Error("Expected notification stream");
			expect(new TextDecoder().decode((await reader.read()).value)).toBe(
				'data: {"type":"ready"}\n\n',
			);
			return reader;
		};
		try {
			for (const replacement of [linked, undefined]) {
				fs.symlinkSync(repo, alias);
				const reader = await connect();
				fs.unlinkSync(alias);
				if (replacement) fs.symlinkSync(replacement, alias);
				ledger.record(settled("completed"), owner);
				expect((await reader.read()).done).toBe(true);
				if (replacement) fs.unlinkSync(alias);
			}
			const missed = settled("completed");
			const missing = await request();
			expect(missing.status).toBe(409);
			expect(await missing.json()).toEqual({
				error: "notification-workspace-missing",
			});
			fs.symlinkSync(other, alias);
			expect((await request()).status).toBe(403);
			fs.unlinkSync(alias);
			ledger.record(
				{ ...missed, data: { ...missed.data, outcome: "cancelled" } },
				owner,
			);
			fs.symlinkSync(repo, alias);
			const reconnected = await connect();
			ledger.record(settled("completed"), owner);
			const frame = new TextDecoder().decode((await reconnected.read()).value);
			expect(frame).toContain('"outcome":"completed"');
			expect(frame).not.toContain('"outcome":"cancelled"');
			await reconnected.cancel();
		} finally {
			await http.stop();
		}
		const signals: unknown[] = [];
		const unsubscribe = observer.subscribe(repo, (signal) =>
			signals.push(signal),
		);
		ledger.record(settled("completed"), owner);
		expect(signals).toEqual([
			{
				type: "live",
				notice: {
					id: expect.any(String),
					app: "worker",
					outcome: "completed",
					expiresAt: at + 10_000,
				},
			},
		]);
		expect(observer.list(sub).rows).toEqual([]);
		const failed = settled("failed");
		retained.set(failed.operationId, scope);
		ledger.record(
			{
				...failed,
				type: "environment.runtime.exited",
				data: { app: "worker", requested: true },
			},
			owner,
		);
		expect(signals).toHaveLength(1);
		ledger.record(failed, {
			...owner,
			diagnosis: "application",
			action: "build",
		});
		ledger.record(settled("failed"), owner);
		expect(signals.slice(1)).toEqual([
			{ type: "changed" },
			{ type: "changed" },
		]);
		expect(original.list(repo).rows[0]).toMatchObject({
			operationId: failed.operationId,
			diagnosis: "application",
			action: "build",
			details: "available",
			acknowledgeable: true,
		});
		const foreign = observer.list(repo);
		expect(foreign).toEqual({
			rows: [
				{
					id: expect.any(String),
					app: "worker",
					outcome: "failed",
					details: "private",
					acknowledgeable: false,
				},
			],
			overflow: true,
		});
		const row = foreign.rows[0];
		if (!row) throw new Error("Expected retained failure");
		expect(() => observer.acknowledge(repo, row.id)).toThrow(
			"operation-unavailable",
		);
		expect(() => observer.list(other)).toThrow("repository-unauthorized");
		expect(observer.list(linked)).toEqual({ rows: [], overflow: false });
		expect(() => original.acknowledge(linked, row.id)).toThrow(
			"operation-unavailable",
		);
		expect(
			openWorkspaceNotifications(isolated, () => new Map())
				.bind(owner.owner, [repo])
				.list(repo),
		).toEqual({ rows: [], overflow: false });
		unsubscribe?.();
		retained.clear();
		const reopened = open();
		const reopenedOwner = reopened.bind(owner.owner, [repo]);
		const reopenedObserver = reopened.bind("observer", [repo]);
		const changes: unknown[] = [];
		reopenedObserver.subscribe(repo, (value) => changes.push(value));
		expect(changes).toEqual([]);
		expect(reopenedOwner.list(sub).rows[0]).toEqual({
			id: row.id,
			app: "worker",
			outcome: "failed",
			diagnosis: "application",
			action: "build",
			details: "expired",
			acknowledgeable: true,
		});
		expect(reopenedOwner.acknowledge(sub, row.id)).toEqual({
			acknowledged: true,
		});
		expect(changes).toEqual([{ type: "changed" }]);
		expect(reopenedObserver.list(repo)).toEqual({ rows: [], overflow: false });
		reopened.record(settled("failed"), owner);
		reopened.record(settled("failed"), owner);
		const replaced = path.join(root, "old-repo");
		fs.renameSync(repo, replaced);
		expect(Bun.spawnSync(["git", "init", "-q", repo]).exitCode).toBe(0);
		expect(() => reopenedOwner.list(repo)).toThrow("repository-unauthorized");
		expect(() => reopenedOwner.acknowledge(repo, row.id)).toThrow(
			"repository-unauthorized",
		);
		expect(() => reopenedOwner.subscribe(repo, () => {})).toThrow(
			"repository-unauthorized",
		);
		fs.rmSync(repo, { recursive: true });
		fs.renameSync(replaced, repo);
		fs.renameSync(path.join(repo, ".git"), path.join(root, "old-metadata"));
		expect(Bun.spawnSync(["git", "init", "-q", repo]).exitCode).toBe(0);
		expect(() => reopenedOwner.list(repo)).toThrow("repository-unauthorized");
		const replacementOwner = open().bind(owner.owner, [repo]);
		expect(replacementOwner.list(repo)).toEqual({ rows: [], overflow: false });
		expect(() => replacementOwner.acknowledge(repo, row.id)).toThrow(
			"operation-unavailable",
		);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
