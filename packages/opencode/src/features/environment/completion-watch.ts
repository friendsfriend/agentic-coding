import {
	failedAction,
	failureDiagnosis,
	failureGuidance,
	operationFailureDiagnosis,
	operationFailureLabel,
} from "../../../../../environment-mcp/src/domain/failure-guidance.ts";
import type { UiCapabilityApi } from "../../../../../environment-mcp/src/ui/capability-api.ts";
import { UiCapabilityError } from "../../../../../environment-mcp/src/ui/http-capability-api.ts";

const receiptUnavailable = (error: unknown) =>
	error instanceof UiCapabilityError && error.code === "operation-unavailable";

export class WatchRecoveryError extends Error {
	constructor(readonly stage: "scan" | "restore-watch" | "receipt") {
		super(stage);
	}
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Operation = {
	id: string;
	scope: string | null;
	seenRuntimeExits?: string[];
};
type Watch = {
	sessionID: string;
	automationID: string;
	runtimeAutomationID?: string;
	pending: Operation[];
	runtimes?: Operation[];
	delivered: string[];
};
const prefix = "completion-watch/";
const terminal = new Set(["completed", "interrupted", "rejected"]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CompletionHost = {
	storage: {
		set(key: string, value: Json): Promise<void>;
		remove(key: string): Promise<void>;
		scan(input: { prefix: string; after?: string; limit: number }): Promise<{
			entries: readonly { key: string; value: Json }[];
			next?: string;
		}>;
	};
	createWatch(
		sessionID: string,
		event?: string,
	): Promise<{ id: string; status: string }>;
	activeWatches(
		sessionID: string,
	): Promise<readonly { id: string; status: string }[]>;
	deleteWatch(automationID: string): Promise<void>;
	notify(input: { sessionID: string; id: string; text: string }): Promise<void>;
};

function object(value: unknown): Record<string, unknown> | undefined {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

const readyEvidence = new Map([
	["process", "Process running; app readiness unverified."],
	["text", "Declared readiness text matched."],
	["endpoint", "Declared readiness URL check passed."],
	["docker-health", "Container health check passed."],
	["docker-running", "Container running; app readiness unverified."],
	["podman-health", "Container health check passed."],
	["podman-running", "Container running; app readiness unverified."],
	["helm-deployments", "Deployments available; endpoint health unverified."],
	["docker-network", "Network setup complete; app readiness unverified."],
	["podman-network", "Network setup complete; app readiness unverified."],
]);

function startupNotice(readiness: unknown, source: unknown) {
	const evidence = typeof source === "string" && readyEvidence.get(source);
	const summary =
		readiness === "ready"
			? ` ${evidence || "App readiness unverified."}`
			: readiness === "waiting" ||
					readiness === "unknown" ||
					readiness === "failed"
				? ` Startup readiness: ${readiness}.`
				: "";
	return summary + (evidence ? ` Readiness source: ${source}.` : "");
}

function exitCode(value: unknown) {
	return typeof value === "number" &&
		Number.isInteger(value) &&
		value >= -2147483648 &&
		value <= 2147483647
		? ` Exit code: ${value}.`
		: "";
}

function appLabel(app: unknown): string {
	return typeof app === "string" && /^[a-z][a-z0-9-]{0,63}$/.test(app)
		? ` (${app})`
		: "";
}

function completionNotice(
	id: string,
	receipt: Record<string, unknown>,
	result: Record<string, unknown> | undefined,
) {
	const state =
		receipt.state === "completed"
			? "completed"
			: receipt.state === "rejected"
				? "rejected"
				: "interrupted";
	const run = object(result?.run);
	const failedStep =
		result?.kind === "launch" && Array.isArray(result.steps)
			? result.steps
					.slice(0, 16)
					.map(object)
					.find((step) => step?.status === "failed")
			: undefined;
	const code = result?.exitCode ?? run?.exitCode ?? failedStep?.exitCode;
	const status = result?.status;
	const outcome =
		status === "failed" ||
		typeof result?.error === "string" ||
		(exitCode(code) && code !== 0)
			? "failed"
			: status === "completed" || status === "starting"
				? status
				: "unavailable";
	const action = failedAction(receipt.kind, object(receipt.subject)?.action);
	const readiness = result?.readiness ?? run?.readiness;
	const source = result?.readinessSource ?? run?.readinessSource;
	return (
		`Environment operation ${id}${appLabel(object(receipt.subject)?.app)}: task ${state}. Tool result: ${outcome}.` +
		exitCode(code) +
		startupNotice(readiness, source) +
		(outcome === "failed" || (state !== "completed" && !receipt.cancelRequested)
			? ` ${operationFailureLabel(action)}. ${failureGuidance(operationFailureDiagnosis(result))}`
			: "") +
		` Use env_operation with operationId ${id} for the retained result. This notice grants no cleanup authority.`
	);
}

/** Only the returned tool handle establishes routing authority. Event payloads
 * never select a session or supply the final result. */
export function returnedOperation(result: unknown): Operation | undefined {
	const raw = object(result);
	const value = object(raw?.structuredContent) ?? raw;
	const operation = object(value?.operation);
	const id = operation?.id ?? value?.taskId;
	if (typeof id !== "string" || !uuid.test(id)) return;
	return {
		id,
		scope: typeof operation?.scope === "string" ? operation.scope : null,
		...(Array.isArray(operation?.seenRuntimeExits) &&
		operation.seenRuntimeExits.length <= 32 &&
		operation.seenRuntimeExits.every((value) => typeof value === "string")
			? { seenRuntimeExits: operation.seenRuntimeExits }
			: {}),
	};
}

function savedWatch(value: unknown): Watch {
	const item = object(value);
	if (
		typeof item?.sessionID !== "string" ||
		typeof item.automationID !== "string" ||
		!Array.isArray(item.pending) ||
		!Array.isArray(item.delivered) ||
		item.pending.length > 128 ||
		item.delivered.length > 256 ||
		!item.delivered.every((value) => typeof value === "string")
	)
		throw new Error("Invalid persisted environment completion watch");
	const pending = item.pending.map((value) =>
		returnedOperation({ operation: value }),
	);
	if (pending.some((value) => !value))
		throw new Error("Invalid persisted environment operation");
	return {
		sessionID: item.sessionID,
		automationID: item.automationID,
		...(typeof item.runtimeAutomationID === "string"
			? { runtimeAutomationID: item.runtimeAutomationID }
			: {}),
		runtimes: Array.isArray(item.runtimes)
			? item.runtimes
					.map((value) => returnedOperation({ operation: value }))
					.filter((value) => value !== undefined)
			: [],
		pending: pending.filter((value) => value !== undefined),
		delivered: item.delivered,
	};
}

/** The direct MCP streams own replay cursors. This durable store owns
 * operation-to-session routing. Serial mutation prevents duplicate
 * delivery and lost concurrent admissions; target execution is never serialized. */
export function createCompletionWatches(
	host: CompletionHost,
	api: UiCapabilityApi,
) {
	const watches = new Map<string, Watch>();
	const ended = new Set<string>();
	let tail: Promise<unknown> = Promise.resolve();
	const serial = <T>(work: () => Promise<T>): Promise<T> => {
		const next = tail.then(work);
		tail = next.catch(() => {});
		return next;
	};
	const save = (watch: Watch) =>
		host.storage.set(prefix + watch.sessionID, watch as unknown as Json);
	async function runtimeNotices(
		watch: Watch,
		operation: Operation,
		receipt: Record<string, unknown>,
	) {
		if (
			receipt.id !== operation.id ||
			(operation.scope && receipt.scope !== operation.scope)
		)
			throw new Error("Runtime receipt identity mismatch");
		const exits = Array.isArray(receipt.runtimeExits)
			? receipt.runtimeExits
			: [];
		for (const value of exits) {
			const exit = object(value);
			if (
				exit?.operationId !== operation.id ||
				typeof exit.resourceId !== "string" ||
				!uuid.test(exit.resourceId)
			)
				continue;
			if (operation.seenRuntimeExits?.includes(exit.resourceId)) continue;
			if (exit.requested === false)
				await host.notify({
					sessionID: watch.sessionID,
					id: `msg_environment-runtime-exit-${exit.resourceId}`,
					text:
						`Environment operation ${operation.id}${appLabel(exit.app)}: owned runtime exited unexpectedly.` +
						exitCode(exit.exitCode) +
						(exit.source === "process-exit" || exit.source === "container-wait"
							? ` Exit source: ${exit.source}.`
							: "") +
						` ${failureGuidance(failureDiagnosis({ exitCode: exit.exitCode }))} Do not restart or clean up automatically. Use env_operation with operationId ${operation.id} for the retained observation and env_logs for available runtime logs.`,
				});
			operation.seenRuntimeExits = [
				...(operation.seenRuntimeExits ?? []),
				exit.resourceId,
			].slice(-32);
		}
		await save(watch);
	}

	async function settle(watch: Watch, operation: Operation) {
		let receipt: Record<string, unknown>;
		try {
			receipt = await api.invoke("env_operation", {
				operationId: operation.id,
			});
		} catch (error) {
			await host.notify({
				sessionID: watch.sessionID,
				id: `msg_environment-completion-error-${operation.id}`,
				text: `Environment completion tracking could not retrieve operation ${operation.id}. Keep this handle; do not re-dispatch. Inspect the operation explicitly and reload the host integration. No result or readiness is claimed.`,
			});
			throw error;
		}
		if (
			receipt.id !== operation.id ||
			(operation.scope && receipt.scope !== operation.scope)
		)
			throw new Error("Environment completion receipt identity mismatch");
		if (typeof receipt.state !== "string" || !terminal.has(receipt.state))
			return;
		let result: Record<string, unknown> | undefined;
		try {
			if (typeof receipt.result === "string")
				result = object(JSON.parse(receipt.result));
		} catch {
			/* No usable retained result. */
		}
		await host.notify({
			sessionID: watch.sessionID,
			// Stable inbox identity also covers a crash between notification and
			// saving the delivered marker. Requires host synthetic-ID deduplication.
			id: `msg_environment-completion-${operation.id}`,
			text: completionNotice(operation.id, receipt, result),
		});
		watch.pending = watch.pending.filter((item) => item.id !== operation.id);
		if (
			result?.status === "completed" &&
			["process", "compose", "container", "container-run", "launch"].includes(
				String(result.kind),
			)
		) {
			watch.runtimes ??= [];
			if (!watch.runtimes.some((item) => item.id === operation.id))
				watch.runtimes.push(operation);
		}
		watch.delivered = [...watch.delivered, operation.id].slice(-256);
		await save(watch);
		await runtimeNotices(watch, operation, receipt);
	}

	async function ensure(watch: Watch) {
		const active = await host.activeWatches(watch.sessionID);
		if (
			active.some(
				(item) => item.id === watch.automationID && item.status === "active",
			)
		)
			return;
		// A paused watch is not silently resumed. Refuse before dispatch.
		if (active.some((item) => item.id === watch.automationID))
			throw new Error(
				"Environment completion watch is not active; execution refused",
			);
		const replacement = await host.createWatch(watch.sessionID);
		if (replacement.status !== "active") {
			await host.deleteWatch(replacement.id);
			throw new Error(
				"Environment completion watch is not active; execution refused",
			);
		}
		const previous = watch.automationID;
		watch.automationID = replacement.id;
		try {
			await save(watch);
		} catch (error) {
			await host.deleteWatch(replacement.id);
			throw error;
		}
		if (previous && previous !== replacement.id)
			await host.deleteWatch(previous);
	}

	async function ensureRuntime(watch: Watch) {
		const active = await host.activeWatches(watch.sessionID);
		const current = active.find(
			(item) => item.id === watch.runtimeAutomationID,
		);
		if (current?.status === "active") return;
		if (current)
			throw new Error("Runtime exit watch is not active; execution refused");
		const created = await host.createWatch(
			watch.sessionID,
			"environment.runtime.exited",
		);
		if (created.status !== "active") {
			await host.deleteWatch(created.id);
			throw new Error("Runtime exit watch is not active; execution refused");
		}
		const previous = watch.runtimeAutomationID;
		watch.runtimeAutomationID = created.id;
		try {
			await save(watch);
		} catch (error) {
			await host.deleteWatch(created.id);
			throw error;
		}
		if (previous && previous !== created.id) await host.deleteWatch(previous);
	}
	return {
		/** One reconciliation on load covers completions during adapter downtime.
		 * It never polls or re-dispatches interrupted work. */
		recover: () =>
			serial(async () => {
				let after: string | undefined;
				do {
					const page = await host.storage
						.scan({ prefix, after, limit: 100 })
						.catch(() => {
							throw new WatchRecoveryError("scan");
						});
					for (const entry of page.entries) {
						const watch = savedWatch(entry.value);
						watches.set(watch.sessionID, watch);
						// Migrate legacy no-op automations to adapter-owned push routing.
						try {
							await ensure(watch);
							await ensureRuntime(watch);
						} catch {
							throw new WatchRecoveryError("restore-watch");
						}
						for (const operation of [...watch.pending]) {
							try {
								await settle(watch, operation);
							} catch (error) {
								if (!receiptUnavailable(error))
									throw new WatchRecoveryError("receipt");
								watch.pending = watch.pending.filter(
									(item) => item.id !== operation.id,
								);
								await save(watch);
							}
						}
						for (const operation of [...(watch.runtimes ?? [])]) {
							try {
								await runtimeNotices(
									watch,
									operation,
									await api.invoke("env_operation", {
										operationId: operation.id,
									}),
								);
							} catch (error) {
								if (!receiptUnavailable(error))
									throw new WatchRecoveryError("receipt");
								watch.runtimes =
									watch.runtimes?.filter((item) => item.id !== operation.id) ??
									[];
								await save(watch);
							}
						}
					}
					after = page.next;
				} while (after);
			}),
		before: (sessionID: string) =>
			serial(async () => {
				if (ended.has(sessionID))
					throw new Error("Environment completion session has ended");
				const existing = watches.get(sessionID);
				if (existing) {
					if (existing.pending.length + (existing.runtimes?.length ?? 0) >= 128)
						throw new Error("Too many pending environment completions");
					await ensure(existing);
					await ensureRuntime(existing);
					return;
				}
				const actions = await api.list();
				if (!actions.some((action) => action.name === "env_operation"))
					throw new Error("Environment receipt API unavailable");
				const watch: Watch = {
					sessionID,
					automationID: "",
					pending: [],
					delivered: [],
				};
				await ensure(watch);
				watches.set(sessionID, watch);
				await ensureRuntime(watch);
			}),
		admitted: (sessionID: string, result: unknown) =>
			serial(async () => {
				const operation = returnedOperation(result);
				if (!operation) return; // A pre-admission refusal has no operation.
				const watch = watches.get(sessionID);
				if (!watch || ended.has(sessionID))
					throw new Error(
						"Environment operation admitted after session ended; inspect its receipt",
					);
				for (const owner of watches.values()) {
					if (owner.delivered.includes(operation.id)) return;
					if (
						owner !== watch &&
						owner.pending.some((item) => item.id === operation.id)
					)
						return;
				}
				if (!watch.pending.some((item) => item.id === operation.id))
					watch.pending.push(operation);
				await save(watch);
				// One immediate read closes completion-before-response and listener
				// startup races. Later completion is driven exclusively by events.
				await settle(watch, operation);
			}),
		event: (value: unknown) =>
			serial(async () => {
				const event = object(value);
				if (event?.name === "environment.runtime.exited") {
					const data = object(event.data);
					for (const watch of watches.values())
						for (const operation of watch.runtimes ?? []) {
							if (
								event.truncated === true ||
								data?.operationId === operation.id
							)
								await runtimeNotices(
									watch,
									operation,
									await api.invoke("env_operation", {
										operationId: operation.id,
									}),
								);
						}
					return;
				}
				if (event?.name !== "environment.operation.settled") return;
				const data = object(event.data);
				for (const watch of watches.values()) {
					for (const operation of [...watch.pending]) {
						if (event.truncated === true || data?.operationId === operation.id)
							await settle(watch, operation);
					}
				}
			}),
		remove: (sessionID: string) =>
			serial(async () => {
				ended.add(sessionID);
				const watch = watches.get(sessionID);
				if (!watch) return;
				await host.deleteWatch(watch.automationID);
				if (watch.runtimeAutomationID)
					await host.deleteWatch(watch.runtimeAutomationID);
				await host.storage.remove(prefix + sessionID);
				watches.delete(sessionID);
			}),
	};
}
