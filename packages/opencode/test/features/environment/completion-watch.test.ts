import { expect, test } from "bun:test";
import type { UiCapabilityApi } from "../../../../../environment-mcp/src/ui/capability-api.ts";
import { UiCapabilityError } from "../../../../../environment-mcp/src/ui/http-capability-api.ts";
import {
	type CompletionHost,
	createCompletionWatches,
} from "../../../src/features/environment/completion-watch.ts";

function fixture() {
	const stored = new Map<
		string,
		Parameters<CompletionHost["storage"]["set"]>[1]
	>();
	const active = new Map<string, { id: string; status: string }[]>();
	const receipts = new Map<string, Record<string, unknown>>();
	const notices: { sessionID: string; id: string; text: string }[] = [];
	let creations = 0;
	const host: CompletionHost = {
		storage: {
			async set(key, value) {
				stored.set(key, structuredClone(value));
			},
			async remove(key) {
				stored.delete(key);
			},
			async scan() {
				return { entries: [...stored].map(([key, value]) => ({ key, value })) };
			},
		},
		async createWatch(sessionID) {
			const watch = { id: `watch-${++creations}`, status: "active" };
			active.set(sessionID, [...(active.get(sessionID) ?? []), watch]);
			return watch;
		},
		async activeWatches(sessionID) {
			return active.get(sessionID) ?? [];
		},
		async deleteWatch(id) {
			for (const [session, watches] of active)
				active.set(
					session,
					watches.filter((watch) => watch.id !== id),
				);
		},
		async notify(input) {
			// OpenCode 2.4.3 SessionMessage.ID is a msg_-prefixed string.
			// Reject at this external boundary as the live synthetic API does.
			if (!input.id.startsWith("msg_"))
				throw new Error("Invalid synthetic message ID");
			if (!notices.some((notice) => notice.id === input.id))
				notices.push(input);
		},
	};
	const api: UiCapabilityApi = {
		async list() {
			return [{ name: "env_operation" }] as never;
		},
		async invoke(_name, input) {
			const id = (input as { operationId: string }).operationId;
			const receipt = receipts.get(id);
			if (!receipt) throw new UiCapabilityError("operation-unavailable", 409);
			return receipt;
		},
	};
	const manager = createCompletionWatches(host, api);
	return { manager, host, api, stored, active, receipts, notices };
}

test("session-owned completion routing handles fast events, duplicates and reload without polling", async () => {
	const f = fixture();
	const a = "00000000-0000-4000-8000-000000000001";
	const b = "00000000-0000-4000-8000-000000000002";
	await Promise.all([
		f.manager.before("session-a"),
		f.manager.before("session-a"),
		f.manager.before("session-b"),
	]);
	expect(f.active.get("session-a")).toHaveLength(2);
	f.receipts.set(a, {
		id: a,
		scope: "scope-a",
		state: "completed",
		result: JSON.stringify({
			status: "completed",
			kind: "container",
			readiness: "ready",
			readinessSource: "docker-running",
		}),
	});
	f.receipts.set(b, { id: b, scope: "scope-b", state: "issued" });
	const event = (id: string) => ({
		name: "environment.operation.settled",
		data: { operationId: id, sessionID: "wrong-session", outcome: "untrusted" },
	});
	await f.manager.event(event(a)); // Completion before the handle returns.
	await f.manager.admitted("session-a", {
		operation: { id: a, scope: "scope-a" },
	});
	await f.manager.admitted("session-b", {
		operation: { id: b, scope: "scope-b" },
	});
	await f.manager.event(event(a));
	expect(f.notices.map((notice) => notice.sessionID)).toEqual(["session-a"]);
	expect(f.notices[0]?.text).toContain(
		"task completed. Tool result: completed. Container running; app readiness unverified. Readiness source: docker-running.",
	);
	expect(f.notices[0]?.text).not.toContain("Startup readiness: ready");

	f.receipts.set(b, {
		id: b,
		scope: "scope-b",
		kind: "executable",
		subject: { app: "worker", action: "build" },
		state: "completed",
		result: JSON.stringify({
			status: "failed",
			exitCode: 2,
			output: "injected".repeat(20_000),
			readiness: "failed",
			readinessSource: "injected",
		}),
	});
	const restored = createCompletionWatches(f.host, f.api);
	await restored.recover(); // One reconciliation for completion during downtime.
	await restored.event(event(b));
	expect(f.notices.map((notice) => notice.sessionID)).toEqual([
		"session-a",
		"session-b",
	]);
	expect(f.notices[1]?.text).toContain(
		"task completed. Tool result: failed. Exit code: 2. Startup readiness: failed.",
	);
	expect(f.notices[1]?.text).toContain(`env_operation with operationId ${b}`);
	expect(f.notices[1]?.text).toContain(
		"Build failed. The command reported a nonzero exit. Inspect the operation receipt and available logs.",
	);
	expect(f.notices[1]?.text).not.toContain("injected");
	expect(f.notices[1]?.text.length).toBeLessThan(400);
	await restored.remove("session-b");
	expect(f.active.get("session-b")).toHaveLength(0);
	expect(f.stored.has("completion-watch/session-b")).toBe(false);
});

test("startup notices distinguish a passed declared URL check from waiting", async () => {
	const f = fixture();
	await f.manager.before("owner");
	for (const [index, readiness] of ["ready", "waiting"].entries()) {
		const id = `00000000-0000-4000-8000-00000000001${index}`;
		const status = readiness === "ready" ? "completed" : "starting";
		const run = {
			status,
			kind: "compose",
			readiness,
			readinessSource: "endpoint",
		};
		f.receipts.set(id, {
			id,
			state: "completed",
			result: JSON.stringify(
				readiness === "ready"
					? run
					: { ...run, status: "completed", kind: "launch", run },
			),
		});
		await f.manager.admitted("owner", { taskId: id });
	}
	expect(f.notices[0]?.text).toContain("Declared readiness URL check passed.");
	expect(f.notices[1]?.text).toContain("Startup readiness: waiting.");
	expect(f.notices[1]?.text).not.toContain("check passed");
});

test("runtime exits wake only the originating session, suppress planned stops and deduplicate replay", async () => {
	const f = fixture();
	const id = "00000000-0000-4000-8000-000000000004";
	await f.manager.before("owner");
	await f.manager.before("unrelated");
	const receipt = {
		id,
		scope: "scope",
		state: "completed",
		result: JSON.stringify({
			status: "completed",
			kind: "process",
			readiness: "ready",
			readinessSource: "process",
		}),
		runtimeExits: [] as Record<string, unknown>[],
	};
	f.receipts.set(id, receipt);
	await f.manager.admitted("owner", { operation: { id, scope: "scope" } });
	expect(f.notices[0]?.text).toContain(
		"Process running; app readiness unverified.",
	);
	receipt.runtimeExits.push({
		operationId: id,
		resourceId: "00000000-0000-4000-8000-000000000005",
		requested: false,
		exitCode: 2,
		source: "process-exit",
		app: "injected".repeat(20_000),
	});
	const event = {
		name: "environment.runtime.exited",
		data: { operationId: id, requested: true },
	};
	await f.manager.event(event);
	await f.manager.event(event);
	expect(f.notices.map((notice) => notice.sessionID)).toEqual([
		"owner",
		"owner",
	]);
	expect(f.notices[1]?.text).toContain("Do not restart");
	expect(f.notices[1]?.text).toContain(
		"Exit code: 2. Exit source: process-exit.",
	);
	expect(f.notices[1]?.text).toContain(
		"The command reported a nonzero exit. Inspect the operation receipt and available logs.",
	);
	expect(f.notices[1]?.text).not.toContain("injected");
	receipt.runtimeExits.push({
		operationId: id,
		resourceId: "00000000-0000-4000-8000-000000000006",
		requested: true,
		exitCode: 0,
	});
	await f.manager.event(event);
	expect(f.notices).toHaveLength(2);
	const restored = createCompletionWatches(f.host, f.api);
	await restored.recover();
	expect(f.notices).toHaveLength(2);
	// Retention can remove the receipt while the host still has a watch for it.
	f.receipts.delete(id);
	const afterRetention = createCompletionWatches(f.host, f.api);
	await afterRetention.recover();
	await afterRetention.before("new-session");
	expect(f.notices).toHaveLength(2);
	await restored.remove("owner");
	expect(f.active.get("owner")).toHaveLength(0);
});

test("inactive watches refuse dispatch and receipt identity mismatches never wake another session", async () => {
	const f = fixture();
	await f.manager.before("session-a");
	const watch = f.active.get("session-a")?.[0];
	if (!watch) throw new Error("Expected watch");
	watch.status = "paused";
	await expect(f.manager.before("session-a")).rejects.toThrow("not active");
	watch.status = "active";
	const id = "00000000-0000-4000-8000-000000000003";
	f.receipts.set(id, { id, scope: "another-principal", state: "completed" });
	await expect(
		f.manager.admitted("session-a", {
			operation: { id, scope: "expected-principal" },
		}),
	).rejects.toThrow("identity mismatch");
	expect(f.notices).toHaveLength(0);
});
