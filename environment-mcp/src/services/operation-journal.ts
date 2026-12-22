import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
	failedAction,
	failureDiagnosis,
	receiptFailureDiagnosis,
} from "../domain/failure-guidance.ts";
import {
	type OperationRecord,
	OperationRefusal,
	operationSubject,
	operationView,
	type ScopeRecord,
} from "../domain/operation.ts";
import {
	type OperationEventPage,
	type OperationEventRecord,
	operationEventData,
	operationEventSchema,
	operationOutcome,
} from "../domain/operation-event.ts";
import type { SharedService } from "../domain/shared-service.ts";
import {
	type JournalDocument,
	openJournalStore,
} from "../persistence/journal-store.ts";
import type { NotificationCheckout } from "./workspace-notifications.ts";

const digest = (value: string) =>
	createHash("sha256").update(value).digest("hex");
const inspectionConfirmation = (operation: OperationRecord) =>
	digest(
		JSON.stringify({
			kind: "inspection-resolution",
			id: operation.id,
			scope: operation.scope,
			state: operation.state,
			revision: operation.revision,
			inspectionRequired: operation.inspectionRequired,
		}),
	);
const key = (values: string[]) => digest(JSON.stringify(values));
const validRequest = (value: string) =>
	typeof value === "string" && value.trim().length > 0 && value.length <= 256;
type DispatchPermit = Readonly<{ id: string; plan: string }>;

function latestOperationTime(document: JournalDocument, scopeId: string) {
	let latest = 0;
	for (const operation of Object.values(document.operations))
		if (operation.scope === scopeId)
			latest = Math.max(latest, operation.createdAt);
	return latest;
}

function removeScope(document: JournalDocument, scopeId: string) {
	const operationIds = new Set(
		Object.values(document.operations)
			.filter((operation) => operation.scope === scopeId)
			.map((operation) => operation.id),
	);
	for (const [id, operation] of Object.entries(document.operations))
		if (operation.scope === scopeId) delete document.operations[id];
	for (const [request, entry] of Object.entries(document.scopeRequests))
		if (entry.scope === scopeId) delete document.scopeRequests[request];
	for (const [request, id] of Object.entries(document.operationRequests))
		if (operationIds.has(id)) delete document.operationRequests[request];
	for (const [request, entry] of Object.entries(document.decisions))
		if (entry.operation.scope === scopeId) delete document.decisions[request];
	for (const [request, entry] of Object.entries(document.acknowledgements))
		if (entry.operation.scope === scopeId)
			delete document.acknowledgements[request];
	delete document.scopes[scopeId];
}

/** Capacity pressure may discard only the oldest inactive scope with no owned
 * resources, no live review/issuance and no inspection-required uncertainty.
 * Active history is never silently deleted. */
function pruneForCapacity(document: JournalDocument) {
	const candidates = Object.keys(document.scopes)
		.filter((scopeId) => {
			const scope = document.scopes[scopeId];
			if (!scope || scope.state === "active" || scope.state === "closing")
				return false;
			if (
				Object.values(document.owned).some((owned) => owned.scope === scopeId)
			)
				return false;
			return !Object.values(document.operations).some(
				(operation) =>
					operation.scope === scopeId &&
					(operation.inspectionRequired ||
						["awaiting-approval", "approved", "issued"].includes(
							operation.state,
						)),
			);
		})
		.sort(
			(a, b) =>
				latestOperationTime(document, a) - latestOperationTime(document, b),
		);
	const victim = candidates[0];
	if (!victim) throw new OperationRefusal("journal-capacity");
	removeScope(document, victim);
	return victim;
}

function workspaceMatches(scope: ScopeRecord) {
	try {
		const current = fs.lstatSync(scope.workspace.directory);
		return (
			current.isDirectory() &&
			fs.realpathSync(scope.workspace.directory) ===
				scope.workspace.directory &&
			String(current.dev) === scope.workspace.device &&
			String(current.ino) === scope.workspace.inode
		);
	} catch {
		return false;
	}
}

/** Internal journal boundary, not a credential authenticator or MCP tool. */
export function openOperationJournal(
	directory: string,
	configuredRepositories: readonly string[],
) {
	const repositories = configuredRepositories.map((repository) =>
		fs.realpathSync(repository),
	);
	const store = openJournalStore(directory, repositories);
	const host = randomUUID();
	const permits = new WeakMap<
		DispatchPermit,
		{ revision: number; digest: string }
	>();
	const terminalListeners = new Set<(event: OperationEventRecord) => void>();
	const pruneListeners = new Set<(scope: string) => void>();
	const emitPruned = (scopes: string[]) => {
		for (const scope of scopes)
			for (const listener of pruneListeners)
				try {
					listener(scope);
				} catch {
					/* Observers cannot fail journal changes. */
				}
	};
	const eventLimit = 512;
	const appendTerminalEvent = (
		document: JournalDocument,
		operation: OperationRecord,
	) => {
		const scope = document.scopes[operation.scope];
		if (!scope) return undefined;
		document.eventSeq += 1;
		const event: OperationEventRecord = {
			seq: document.eventSeq,
			eventId: operation.id,
			scope: operation.scope,
			operationId: operation.id,
			repository: scope.workspace.directory,
			at: operation.updatedAt ?? Date.now(),
			type: "environment.operation.settled",
			data: operationEventData(operation, scope.workspace.directory),
		};
		document.events.push(operationEventSchema.parse(event));
		if (document.events.length > eventLimit) document.events.shift();
		return event;
	};
	const emitTerminal = (event: OperationEventRecord | undefined) => {
		if (!event) return;
		for (const listener of terminalListeners)
			try {
				listener(event);
			} catch {
				/* A transport listener cannot fail durable publication. */
			}
	};
	const newlyInterrupted: OperationEventRecord[] = [];
	try {
		store.transaction((document) => {
			const now = Date.now();
			for (const scope of Object.values(document.scopes))
				if (scope.state === "active") {
					scope.state = "interrupted";
					scope.revision++;
				}
			for (const operation of Object.values(document.operations)) {
				if (
					["awaiting-approval", "approved", "issued"].includes(operation.state)
				) {
					operation.inspectionRequired = operation.state === "issued";
					operation.state = "interrupted";
					operation.updatedAt = now;
					operation.revision++;
					const event = appendTerminalEvent(document, operation);
					if (event?.data.outcome === "failed") newlyInterrupted.push(event);
				}
			}
			for (const service of Object.values(document.sharedServices)) {
				service.leases = [];
				// A cleanly released service has no containers left to observe.
				// Re-quarantining it would create an uncertain record that exact
				// reconciliation can never resolve.
				if (service.state === "released") continue;
				service.state = "uncertain";
			}
		});
	} catch (error) {
		store.close();
		throw error;
	}
	const readScope = (
		document: JournalDocument,
		id: string,
		principal: string,
		active = false,
	) => {
		const scope = document.scopes[id];
		if (
			!scope ||
			scope.principal !== principal ||
			(active &&
				(scope.state !== "active" ||
					scope.host !== host ||
					!workspaceMatches(scope)))
		)
			throw new OperationRefusal("scope-unavailable");
		return scope;
	};
	const readOperation = (
		document: JournalDocument,
		id: string,
		scope: string,
	) => {
		const operation = document.operations[id];
		if (
			!operation ||
			operation.scope !== scope ||
			digest(operation.plan) !== operation.digest
		)
			throw new OperationRefusal("operation-unavailable");
		return operation;
	};
	return {
		host,
		close: () => store.close(),
		takeStartupNotificationEvents() {
			// These came from this open's committed transitions, never the replay ring.
			return newlyInterrupted.splice(0);
		},
		subscribePrunedScopes(listener: (scope: string) => void) {
			pruneListeners.add(listener);
			return () => pruneListeners.delete(listener);
		},
		notificationSource(event: OperationEventRecord) {
			const document = store.read();
			const scope = document.scopes[event.scope];
			const operation = document.operations[event.operationId];
			if (
				!scope ||
				!operation ||
				operation.scope !== scope.id ||
				!workspaceMatches(scope)
			)
				return;
			const checkout = (
				JSON.parse(operation.plan) as {
					notificationCheckout?: NotificationCheckout | null;
				}
			).notificationCheckout;
			if (
				!checkout ||
				typeof checkout.directory !== "string" ||
				typeof checkout.workspace !== "string" ||
				typeof checkout.repositoryIdentity !== "string"
			)
				return;
			return {
				...checkout,
				owner: scope.principal,
				action:
					event.type === "environment.operation.settled" &&
					event.data.outcome === "failed"
						? failedAction(operation.kind, event.data.action)
						: undefined,
				diagnosis:
					event.type === "environment.runtime.exited"
						? failureDiagnosis({ exitCode: event.data.exitCode })
						: event.data.outcome === "failed"
							? receiptFailureDiagnosis(operation.result)
							: undefined,
			};
		},
		operationScope(id: string) {
			if (!/^[0-9a-f-]{36}$/.test(id)) return undefined;
			return store.read().operations[id]?.scope;
		},
		scopesFor(principal: string, repository: string) {
			return Object.values(store.read().scopes).filter(
				(scope) =>
					scope.principal === principal &&
					scope.workspace.directory === repository,
			);
		},
		hasScope(id: string) {
			return Boolean(store.read().scopes[id]);
		},
		operationEvents(query: {
			afterSeq: number;
			limit: number;
			repository?: string;
			operationId?: string;
			maxAgeMs?: number;
			now?: number;
			authorize(event: OperationEventRecord): boolean;
		}): OperationEventPage {
			const document = store.read(),
				head = document.eventSeq,
				oldest = document.events[0]?.seq,
				floor = oldest ? oldest - 1 : head;
			let truncated = query.afterSeq < floor,
				afterSeq = Math.max(query.afterSeq, floor);
			let events = document.events.filter((event) => event.seq > afterSeq);
			if (query.repository)
				events = events.filter(
					(event) => event.repository === query.repository,
				);
			if (query.operationId)
				events = events.filter(
					(event) => event.operationId === query.operationId,
				);
			if (query.maxAgeMs !== undefined) {
				const cutoff = (query.now ?? Date.now()) - query.maxAgeMs,
					withinAge = events.filter((event) => event.at >= cutoff);
				if (withinAge.length !== events.length) {
					truncated = true;
					afterSeq = withinAge[0] ? withinAge[0].seq - 1 : head;
				}
				events = withinAge;
			}
			const limit = Math.min(Math.max(Math.floor(query.limit), 1), eventLimit),
				authorized = events.filter((event) => query.authorize(event));
			return {
				events: authorized.slice(0, limit),
				head,
				floor,
				afterSeq,
				truncated,
			};
		},
		subscribeOperationEvents(listener: (event: OperationEventRecord) => void) {
			terminalListeners.add(listener);
			return () => {
				terminalListeners.delete(listener);
			};
		},
		operationEventHead() {
			return store.read().eventSeq;
		},
		liveOwned() {
			return Object.values(store.read().owned);
		},
		liveSafetyOperations() {
			return Object.values(store.read().operations).map((operation) => ({
				id: operation.id,
				scope: operation.scope,
				state: operation.state,
				inspectionRequired: operation.inspectionRequired,
				subject: operationSubject(operation),
			}));
		},
		/** Preview an explicit inspection resolution. No mutation and no
		 * authority transfer: the caller receives only the exact confirmation
		 * digest and the blockers attributed to this operation. */
		inspectInspection(principal: string, id: string) {
			const document = store.read();
			const operation = document.operations[id];
			const scope = operation ? document.scopes[operation.scope] : undefined;
			if (!operation || !scope || scope.principal !== principal)
				throw new OperationRefusal("operation-unavailable");
			const ownedResources = Object.values(document.owned).filter(
				(item) => item.operation === id,
			).length;
			const unreleasedSharedServices = Object.values(
				document.sharedServices,
			).filter(
				(service) =>
					service.state !== "released" &&
					(service.operation === id ||
						service.leases.some((lease) => lease.operation === id)),
			).length;
			return {
				status: operation.inspectionRequired
					? ownedResources > 0 || unreleasedSharedServices > 0
						? ("blocked" as const)
						: ("confirmation-required" as const)
					: ("not-required" as const),
				operation: operationView(operation, host),
				...(operation.inspectionRequired
					? { confirm: inspectionConfirmation(operation) }
					: {}),
				ownedResources,
				unreleasedSharedServices,
			};
		},
		/** Resolve only an already-interrupted, resource-proven inspection hold.
		 * The operation remains interrupted and is never made retryable. */
		resolveInspection(principal: string, id: string, confirm: string) {
			return store.transaction((document) => {
				const operation = document.operations[id];
				const scope = operation ? document.scopes[operation.scope] : undefined;
				if (!operation || !scope || scope.principal !== principal)
					throw new OperationRefusal("operation-unavailable");
				const ownedResources = Object.values(document.owned).filter(
					(item) => item.operation === id,
				).length;
				const unreleasedSharedServices = Object.values(
					document.sharedServices,
				).filter(
					(service) =>
						service.state !== "released" &&
						(service.operation === id ||
							service.leases.some((lease) => lease.operation === id)),
				).length;
				if (!operation.inspectionRequired)
					return {
						status: "not-required" as const,
						operation: operationView(operation, host),
						ownedResources,
						unreleasedSharedServices,
					};
				if (ownedResources > 0 || unreleasedSharedServices > 0)
					return {
						status: "blocked" as const,
						operation: operationView(operation, host),
						ownedResources,
						unreleasedSharedServices,
					};
				if (confirm !== inspectionConfirmation(operation))
					throw new OperationRefusal("request-conflict");
				operation.inspectionRequired = false;
				operation.inspectionResolvedAt = Date.now();
				operation.inspectionResolution = "explicit";
				operation.updatedAt = operation.inspectionResolvedAt;
				operation.revision++;
				return {
					status: "resolved" as const,
					operation: operationView(operation, host),
					ownedResources: 0,
					unreleasedSharedServices: 0,
				};
			});
		},
		/** Narrow restart recovery: only an uncertain record whose exact
		 * recorded containers are all running may become ready again. It does
		 * not adopt by name and grants no operation or cleanup authority. */
		markSharedServiceReady(service: string, containers: readonly string[]) {
			return store.transaction((document) => {
				const record = document.sharedServices[service];
				if (record?.state !== "uncertain" || record.leases.length > 0)
					return record;
				const expected = [...new Set(record.containers)].sort();
				const observed = [...new Set(containers)].sort();
				if (
					expected.length === 0 ||
					expected.length !== observed.length ||
					expected.some((id, index) => id !== observed[index])
				)
					throw new OperationRefusal("cleanup-unavailable");
				record.state = "ready";
				return record;
			});
		},
		scopeHasOpenWork(scopeId: string) {
			return Object.values(store.read().operations).some(
				(operation) =>
					operation.scope === scopeId &&
					(operation.inspectionRequired ||
						["awaiting-approval", "approved", "issued"].includes(
							operation.state,
						)),
			);
		},
		confirmSharedRelease(service: string, containers: readonly string[]) {
			return store.transaction((document) => {
				const record = document.sharedServices[service];
				if (record?.state !== "ready" || record.leases.length > 0)
					throw new OperationRefusal("cleanup-unavailable");
				const confirmed = new Set(containers);
				for (const [id, owned] of Object.entries(document.owned))
					if (
						owned.operation === record.operation &&
						confirmed.has(owned.runtimeId)
					)
						delete document.owned[id];
				record.containers = record.containers.filter(
					(id) => !confirmed.has(id),
				);
				record.state =
					record.containers.length === 0 ? "released" : "uncertain";
				return record;
			});
		},
		prepareRepository(repository: string) {
			const relative = path.relative(repository, directory);
			if (
				relative === "" ||
				(!relative.startsWith(`..${path.sep}`) &&
					relative !== ".." &&
					!path.isAbsolute(relative))
			)
				throw new OperationRefusal("scope-unavailable");
			if (repositories.includes(repository)) return () => {};
			const snapshot = store.read();
			if (Object.keys(snapshot.scopes).length >= 64) pruneForCapacity(snapshot);
			return () => {
				repositories.push(repository);
			};
		},
		createScope(principal: string, repository: string, requestId: string) {
			if (
				!validRequest(principal) ||
				principal !== principal.trim() ||
				!validRequest(requestId) ||
				!repositories.includes(repository)
			)
				throw new OperationRefusal("scope-unavailable");
			const identity = JSON.stringify({ principal, repository }),
				request = key([principal, requestId]);
			const pruned: string[] = [];
			const created = store.transaction((document) => {
				const previous = document.scopeRequests[request];
				if (previous) {
					if (previous.identity !== identity)
						throw new OperationRefusal("request-conflict");
					return readScope(document, previous.scope, principal);
				}
				if (Object.keys(document.scopes).length >= 64)
					pruned.push(pruneForCapacity(document));
				const stat = fs.lstatSync(repository);
				if (!stat.isDirectory() || fs.realpathSync(repository) !== repository)
					throw new OperationRefusal("scope-unavailable");
				const scope: ScopeRecord = {
					id: randomUUID(),
					principal,
					host,
					workspace: {
						directory: repository,
						device: String(stat.dev),
						inode: String(stat.ino),
					},
					state: "active",
					revision: 1,
				};
				document.scopes[scope.id] = scope;
				document.scopeRequests[request] = { identity, scope: scope.id };
				return scope;
			});
			emitPruned(pruned);
			return created;
		},
		bind(principal: string, scopeId: string) {
			return {
				scope: (active = false) =>
					readScope(store.read(), scopeId, principal, active),
				read(id: string) {
					const document = store.read();
					readScope(document, scopeId, principal);
					return readOperation(document, id, scopeId);
				},
				history(offset = 0, limit = 20) {
					if (
						!Number.isSafeInteger(offset) ||
						offset < 0 ||
						!Number.isSafeInteger(limit) ||
						limit < 1 ||
						limit > 20
					)
						throw new OperationRefusal("operation-unavailable");
					const document = store.read();
					readScope(document, scopeId, principal);
					const operations = Object.values(document.operations)
						.filter((operation) => operation.scope === scopeId)
						.sort((a, b) => b.createdAt - a.createdAt);
					return {
						operations: operations
							.slice(offset, offset + limit)
							.map((operation) => {
								const { result, ...view } = operationView(operation, host);
								return {
									...view,
									outcome: operationOutcome(operation),
									hasResult: result !== undefined,
								};
							}),
						total: operations.length,
						nextOffset:
							offset + limit < operations.length ? offset + limit : null,
					};
				},
				find(requestId: string, identity: string) {
					if (!validRequest(requestId))
						throw new OperationRefusal("operation-unavailable");
					const document = store.read();
					readScope(document, scopeId, principal);
					const id =
						document.operationRequests[key([principal, scopeId, requestId])];
					if (!id) return undefined;
					const operation = readOperation(document, id, scopeId);
					if (operation.identity !== identity)
						throw new OperationRefusal("request-conflict");
					return operation;
				},
				admit(
					requestId: string,
					identity: string,
					plan: string,
					kind: OperationRecord["kind"] = "dependency-bindings",
				) {
					if (
						!validRequest(requestId) ||
						Buffer.byteLength(plan) > 128 * 1024 ||
						identity.length > 1024
					)
						throw new OperationRefusal("operation-unavailable");
					const pruned: string[] = [];
					const admitted = store.transaction((document) => {
						const scope = readScope(document, scopeId, principal);
						const request = key([principal, scopeId, requestId]),
							previous = document.operationRequests[request];
						if (previous) {
							const operation = readOperation(document, previous, scopeId);
							if (operation.identity !== identity)
								throw new OperationRefusal("request-conflict");
							return operation;
						}
						readScope(document, scopeId, principal, true);
						const frozen = JSON.parse(plan) as {
							kind?: string;
							scope?: string;
							principal?: string;
							workspace?: unknown;
						};
						if (
							frozen.kind !== kind ||
							frozen.scope !== scope.id ||
							frozen.principal !== principal ||
							JSON.stringify(frozen.workspace) !==
								JSON.stringify(scope.workspace)
						)
							throw new OperationRefusal("operation-unavailable");
						while (Object.keys(document.operations).length >= 128)
							pruned.push(pruneForCapacity(document));
						const operation: OperationRecord = {
							id: randomUUID(),
							scope: scopeId,
							host,
							kind,
							identity,
							plan,
							digest: digest(plan),
							state: "approved",
							revision: 1,
							createdAt: Date.now(),
							inspectionRequired: false,
						};
						document.operations[operation.id] = operation;
						document.operationRequests[request] = operation.id;
						return operation;
					});
					emitPruned(pruned);
					return admitted;
				},
				issue(id: string, expected: { digest: string; revision: number }) {
					const issued = store.transaction((document) => {
						readScope(document, scopeId, principal, true);
						const operation = readOperation(document, id, scopeId);
						if (
							operation.host !== host ||
							operation.state !== "approved" ||
							operation.cancelRequested ||
							operation.digest !== expected.digest ||
							operation.revision !== expected.revision
						)
							throw new OperationRefusal("operation-unavailable");
						operation.state = "issued";
						operation.updatedAt = Date.now();
						operation.revision++;
						return operation;
					});
					const permit = Object.freeze({ id, plan: issued.plan });
					permits.set(permit, {
						revision: issued.revision,
						digest: issued.digest,
					});
					return { operation: issued, permit };
				},
				complete(permit: DispatchPermit, result: string, interrupted = false) {
					const expected = permits.get(permit);
					if (!expected || Buffer.byteLength(result) > 32768)
						throw new OperationRefusal("operation-unavailable");
					const completed = store.transaction((document) => {
						readScope(document, scopeId, principal);
						const operation = readOperation(document, permit.id, scopeId);
						if (
							operation.host !== host ||
							operation.state !== "issued" ||
							operation.revision !== expected.revision ||
							operation.digest !== expected.digest ||
							operation.plan !== permit.plan
						)
							throw new OperationRefusal("operation-unavailable");
						operation.state = interrupted ? "interrupted" : "completed";
						operation.updatedAt = Date.now();
						operation.revision++;
						operation.result = result;
						operation.inspectionRequired = interrupted;
						const event = appendTerminalEvent(document, operation);
						return { operation, event };
					});
					permits.delete(permit);
					emitTerminal(completed.event);
					return completed.operation;
				},
				requestCancel(id: string) {
					let event: OperationEventRecord | undefined;
					const operation = store.transaction((document) => {
						readScope(document, scopeId, principal);
						const current = readOperation(document, id, scopeId);
						if (
							["completed", "interrupted", "rejected"].includes(current.state)
						)
							return current;
						current.cancelRequested = true;
						current.updatedAt = Date.now();
						if (
							current.state === "approved" ||
							current.state === "awaiting-approval"
						) {
							current.state = "interrupted";
							current.result = JSON.stringify({
								error: "Cancellation requested before dispatch.",
							});
							current.inspectionRequired = false;
							current.revision++;
							event = appendTerminalEvent(document, current);
						}
						return current;
					});
					emitTerminal(event);
					return operation;
				},
				sharedServices() {
					return Object.values(store.read().sharedServices);
				},
				sharedService(service: string) {
					return store.read().sharedServices[service];
				},
				installSharedService(
					permit: DispatchPermit,
					service: string,
					containers: string[],
					socket: string,
					provider: "docker" | "podman",
				) {
					const expected = permits.get(permit);
					if (!expected || containers.length > 32 || !containers.length)
						throw new OperationRefusal("operation-unavailable");
					return store.transaction((document) => {
						readScope(document, scopeId, principal, true);
						const operation = readOperation(document, permit.id, scopeId);
						if (
							operation.host !== host ||
							operation.state !== "issued" ||
							operation.revision !== expected.revision ||
							operation.digest !== expected.digest ||
							operation.plan !== permit.plan
						)
							throw new OperationRefusal("operation-unavailable");
						const current = document.sharedServices[service];
						if (current && current.state !== "released") return current;
						const record: SharedService = {
							service,
							state: "ready",
							operation: permit.id,
							scope: scopeId,
							containers: [...new Set(containers)],
							socket,
							provider,
							startedAt: Date.now(),
							leases: [],
						};
						document.sharedServices[service] = record;
						return record;
					});
				},
				acquireSharedLeases(
					services: readonly string[],
					app: string,
					target: string,
					workspace?: string,
					operation?: string,
				) {
					return store.transaction((document) => {
						readScope(document, scopeId, principal, true);
						const acquired: string[] = [];
						for (const service of [...new Set(services)]) {
							const record = document.sharedServices[service];
							if (!record) continue;
							if (record.state !== "ready")
								throw new OperationRefusal("operation-unavailable");
							if (
								record.leases.some(
									(lease) =>
										lease.scope === scopeId &&
										lease.app === app &&
										lease.workspace === workspace &&
										lease.operation === operation,
								)
							) {
								acquired.push(service);
								continue;
							}
							if (record.leases.length >= 256)
								throw new OperationRefusal("journal-capacity");
							record.leases.push({
								scope: scopeId,
								app,
								target,
								...(workspace ? { workspace } : {}),
								...(operation ? { operation } : {}),
								acquiredAt: Date.now(),
							});
							acquired.push(service);
						}
						return acquired;
					});
				},
				releaseSharedLeases(
					app: string,
					services?: readonly string[],
					workspace?: string,
					operation?: string,
				) {
					return store.transaction((document) => {
						const selected = services ? new Set(services) : undefined;
						const released: SharedService[] = [];
						for (const record of Object.values(document.sharedServices)) {
							if (selected && !selected.has(record.service)) continue;
							const before = record.leases.length;
							record.leases = record.leases.filter(
								(lease) =>
									!(
										lease.scope === scopeId &&
										lease.app === app &&
										lease.workspace === workspace &&
										(operation === undefined || lease.operation === operation)
									),
							);
							if (
								record.leases.length < before &&
								record.leases.length === 0 &&
								record.state === "ready"
							)
								released.push(structuredClone(record));
						}
						return released;
					});
				},
				confirmSharedRelease(service: string, containers: readonly string[]) {
					return store.transaction((document) => {
						const record = document.sharedServices[service];
						if (record?.state !== "ready" || record.leases.length > 0)
							throw new OperationRefusal("cleanup-unavailable");
						const confirmed = new Set(containers);
						for (const [id, owned] of Object.entries(document.owned))
							if (
								owned.operation === record.operation &&
								confirmed.has(owned.runtimeId)
							)
								delete document.owned[id];
						record.containers = record.containers.filter(
							(id) => !confirmed.has(id),
						);
						record.state =
							record.containers.length === 0 ? "released" : "uncertain";
						return record;
					});
				},
				sharedServiceOwners(operationIds: readonly string[]) {
					const ids = new Set(operationIds);
					return Object.values(store.read().sharedServices).filter((record) =>
						ids.has(record.operation),
					);
				},
				releaseSharedService(operation: string) {
					return store.transaction((document) => {
						for (const record of Object.values(document.sharedServices))
							if (record.operation === operation && record.leases.length === 0)
								record.state = "released";
					});
				},
				claimOwned(
					permit: DispatchPermit,
					app: string,
					resources: readonly {
						kind:
							| "container"
							| "image"
							| "process"
							| "helm-release"
							| "network";
						runtimeId: string;
						runtime?: string;
					}[],
					workspace?: string,
				) {
					const expected = permits.get(permit);
					if (!expected || resources.length > 32)
						throw new OperationRefusal("operation-unavailable");
					return store.transaction((document) => {
						readScope(document, scopeId, principal, true);
						const operation = readOperation(document, permit.id, scopeId);
						if (
							operation.host !== host ||
							operation.state !== "issued" ||
							operation.revision !== expected.revision ||
							operation.digest !== expected.digest ||
							operation.plan !== permit.plan
						)
							throw new OperationRefusal("operation-unavailable");
						const objects = resources.map((resource) => {
							if (
								Object.values(document.owned).some(
									(existing) =>
										existing.operation !== permit.id &&
										existing.kind === resource.kind &&
										existing.runtimeId === resource.runtimeId &&
										(existing.runtime === undefined ||
											resource.runtime === undefined ||
											existing.runtime === resource.runtime),
								)
							)
								throw new OperationRefusal("runtime-identity-conflict");
							const owned = {
								id: randomUUID(),
								scope: scopeId,
								operation: permit.id,
								app,
								kind: resource.kind,
								runtimeId: resource.runtimeId,
								...(workspace ? { workspace } : {}),
								...(resource.runtime ? { runtime: resource.runtime } : {}),
								createdAt: Date.now(),
							};
							document.owned[owned.id] = owned;
							return owned;
						});
						if (Object.keys(document.owned).length > 256)
							throw new OperationRefusal("journal-capacity");
						return objects;
					});
				},
				owned() {
					const document = store.read();
					readScope(document, scopeId, principal);
					return Object.values(document.owned).filter(
						(owned) => owned.scope === scopeId,
					);
				},
				recordRuntimeExit(
					resourceId: string,
					observation: {
						exitCode: number | null;
						requested: boolean;
						source: "process-exit" | "container-wait";
					},
				) {
					const event = store.transaction((document) => {
						readScope(document, scopeId, principal, true);
						const owned = document.owned[resourceId];
						if (
							!owned ||
							owned.scope !== scopeId ||
							!["process", "container"].includes(owned.kind)
						)
							return;
						const operation = readOperation(document, owned.operation, scopeId);
						if (operation.host !== host || operation.state !== "completed")
							return;
						if (
							Object.values(document.sharedServices).some(
								(service) => service.operation === operation.id,
							)
						)
							return;
						if (
							operation.runtimeExits?.some(
								(exit) => exit.resourceId === resourceId,
							)
						)
							return;
						const subject = operationSubject(operation);
						if (!subject) return;
						const at = Date.now();
						const exit = {
							eventId: `runtime-exit:${resourceId}`,
							resourceId,
							operationId: operation.id,
							app: owned.app,
							target: subject.target,
							workspace:
								owned.workspace ??
								document.scopes[scopeId]?.workspace.directory ??
								"",
							kind: owned.kind as "process" | "container",
							exitedAt: new Date(at).toISOString(),
							...observation,
						};
						operation.runtimeExits = [...(operation.runtimeExits ?? []), exit];
						const event: OperationEventRecord = {
							seq: ++document.eventSeq,
							eventId: exit.eventId,
							scope: scopeId,
							operationId: operation.id,
							repository: document.scopes[scopeId]?.workspace.directory ?? "",
							at,
							type: "environment.runtime.exited",
							data: exit,
						};
						document.events.push(operationEventSchema.parse(event));
						if (document.events.length > eventLimit) document.events.shift();
						return event;
					});
					emitTerminal(event);
					return event;
				},
				/** Controller-wide live handles for conflict/refusal checks. This is
				 * observation only; control still requires exact owning scope. */
				liveOwned() {
					return Object.values(store.read().owned);
				},
				/** Per-app stop is not a scope close; it reports only exact created
				 * handles and leaves borrowed observations untouched. */
				releaseOwned(app?: string, workspace?: string) {
					const document = store.read();
					readScope(document, scopeId, principal, true);
					return Object.values(document.owned).filter(
						(owned) =>
							owned.scope === scopeId &&
							(app === undefined || owned.app === app) &&
							(workspace === undefined || owned.workspace === workspace),
					);
				},
				confirmReleased(ids: readonly string[]) {
					return store.transaction((document) => {
						readScope(document, scopeId, principal);
						for (const [key, owned] of Object.entries(document.owned))
							if (owned.scope === scopeId && ids.includes(owned.id))
								delete document.owned[key];
						return Object.values(document.owned).filter(
							(owned) => owned.scope === scopeId,
						);
					});
				},
				/** Fence the scope before any cleanup. Borrowed/shared resources are
				 * never part of this list because only created operations may claim. */
				beginClose(revision: number) {
					return store.transaction((document) => {
						const scope = readScope(document, scopeId, principal);
						if (scope.state === "closed" || scope.state === "closing")
							return {
								scope,
								owned: Object.values(document.owned).filter(
									(owned) => owned.scope === scopeId,
								),
							};
						if (
							scope.host !== host ||
							scope.state !== "active" ||
							scope.revision !== revision
						)
							throw new OperationRefusal("scope-unavailable");
						scope.state = "closing";
						scope.revision++;
						for (const operation of Object.values(document.operations))
							if (
								operation.scope === scopeId &&
								["awaiting-approval", "approved"].includes(operation.state)
							) {
								operation.state = "interrupted";
								operation.revision++;
							}
						return {
							scope,
							owned: Object.values(document.owned).filter(
								(owned) => owned.scope === scopeId,
							),
						};
					});
				},
				finishClose(revision: number, cleaned: boolean) {
					return store.transaction((document) => {
						const scope = readScope(document, scopeId, principal);
						if (scope.state === "closed" || scope.state === "interrupted")
							return scope;
						if (scope.state !== "closing" || scope.revision !== revision)
							throw new OperationRefusal("scope-unavailable");
						if (cleaned) {
							for (const owned of Object.values(document.owned))
								if (owned.scope === scopeId) delete document.owned[owned.id];
							for (const service of Object.values(document.sharedServices))
								service.leases = service.leases.filter(
									(lease) => lease.scope !== scopeId,
								);
						}
						scope.state = cleaned ? "closed" : "interrupted";
						scope.revision++;
						return scope;
					});
				},
			};
		},
	};
}

export type OperationJournal = ReturnType<typeof openOperationJournal>;
export type OperationSession = ReturnType<OperationJournal["bind"]>;
export type DependencyUsePermit = DispatchPermit;
