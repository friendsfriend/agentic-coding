import type { ServerManifest } from "../configuration/server-manifest.ts";
import { OperationRefusal, type ScopeRecord } from "../domain/operation.ts";
import {
	type OwnedWorkloads,
	ownedWorkloadLimit,
} from "../domain/owned-workload.ts";
import {
	type ExecutionBusyFilter,
	type ExecutionSession,
	resolveWorktreeContext,
} from "./execution-service.ts";
import type { OperationJournal } from "./operation-journal.ts";

export type RepositoryBinding = {
	repository: string;
	scopeId: string;
	scope: ScopeRecord;
	execution: ExecutionSession;
};

export type RepositoryRuntime = {
	repository: string;
	current: RepositoryBinding;
	retired: RepositoryBinding[];
	active(): RepositoryBinding;
	find(scopeId: string): RepositoryBinding | undefined;
	all(): RepositoryBinding[];
	/** Current and retired scopes owned by this process. Historical bindings
	 * from a previous controller incarnation are read-only and excluded. */
	executionBindings(): RepositoryBinding[];
};

/** A repository runtime owns the current scope plus closed scopes retained for
 * operation/history reads. A closed scope is reopened only by an action that
 * needs execution authority, never by observation. Historical bindings are
 * persisted principal/repository scopes from a previous controller process;
 * they support authoritative retrieval and event replay but never execution,
 * cleanup, shutdown or PID adoption. */
export function createRepositoryRuntime(options: {
	repository: string;
	create: () => RepositoryBinding;
	historical?: () => readonly RepositoryBinding[];
	/** Durable-retention check. Historical/retired bindings disappear from
	 * lookup and enumeration when their journal scope is pruned. The current
	 * active scope is never filtered. */
	retained?: (scopeId: string) => boolean;
	lazy?: boolean;
}): RepositoryRuntime {
	const historical = new Map(
		(options.historical?.() ?? []).map((binding) => [binding.scopeId, binding]),
	);
	const create = () => {
		const binding = options.create();
		historical.delete(binding.scopeId);
		return binding;
	};
	let current = options.lazy ? undefined : create();
	const retired: RepositoryBinding[] = [];
	const retained = (binding: RepositoryBinding) =>
		options.retained?.(binding.scopeId) ?? true;
	const pruneRetired = () => {
		for (let index = retired.length - 1; index >= 0; index--) {
			const binding = retired[index];
			if (binding && !retained(binding)) retired.splice(index, 1);
		}
	};
	const historicalBindings = () => {
		const values: RepositoryBinding[] = [];
		for (const [scopeId, binding] of historical) {
			if (retained(binding)) values.push(binding);
			else historical.delete(scopeId);
		}
		return values;
	};
	return {
		repository: options.repository,
		get current() {
			current ??= create();
			return current;
		},
		retired,
		active() {
			current ??= create();
			if (current.scope.state === "closed") {
				retired.push(current);
				if (retired.length > 32) retired.shift();
				current = options.create();
			} else if (current.scope.state !== "active")
				throw new OperationRefusal("scope-unavailable");
			return current;
		},
		find(scopeId: string) {
			if (current?.scopeId === scopeId) return current;
			const retiredBinding = retired.find(
				(binding) => binding.scopeId === scopeId,
			);
			if (retiredBinding) {
				if (retained(retiredBinding)) return retiredBinding;
				pruneRetired();
				return undefined;
			}
			const historicalBinding = historical.get(scopeId);
			if (!historicalBinding) return undefined;
			if (retained(historicalBinding)) return historicalBinding;
			historical.delete(scopeId);
			return undefined;
		},
		all() {
			pruneRetired();
			return [
				...(current ? [current] : []),
				...retired,
				...historicalBindings(),
			];
		},
		executionBindings() {
			pruneRetired();
			return [...(current ? [current] : []), ...retired];
		},
	};
}

/** Close one idle active scope only when it has no owned resources, no live
 * execution and no pending/inspection operation. The next execution action
 * reopens a fresh scope; historical operations remain readable. */
export async function closeIdleRepository(
	runtime: RepositoryRuntime,
	journal: OperationJournal,
) {
	const binding = runtime.executionBindings()[0];
	if (!binding) return false;
	if (binding.scope.state !== "active") return false;
	if (journal.scopeHasOpenWork(binding.scope.id)) return false;
	if (binding.execution.isBusy()) return false;
	if (binding.execution.status().owned.length) return false;
	const begun = binding.execution.closeScope(binding.scope.revision);
	if (begun.owned.length) return false;
	const closed = binding.execution.finishClose(begun.scope.revision, true);
	binding.scope = closed;
	return true;
}

type Intent = { app: string; target: string; repository?: string };

/** Runtimes created before historical bindings existed still provide `all()`;
 * preserve that test/custom runtime shape without granting historical
 * execution authority where `executionBindings()` is available. */
function executableBindings(runtime: RepositoryRuntime) {
	return typeof runtime.executionBindings === "function"
		? runtime.executionBindings()
		: runtime.all();
}

function resolver(
	manifest: ServerManifest,
	journal: OperationJournal,
	runtimes: readonly RepositoryRuntime[],
) {
	const repositoriesFor = (app: string) =>
		runtimes.filter((runtime) =>
			manifest.apps.some(
				(candidate) =>
					candidate.id === app && candidate.repository === runtime.repository,
			),
		);
	const select = (intent: Intent) => {
		if (intent.repository) {
			const runtime = runtimes.find(
				(entry) => entry.repository === intent.repository,
			);
			if (!runtime) throw new OperationRefusal("repository-unauthorized");
			return runtime;
		}
		const matches = repositoriesFor(intent.app);
		if (matches.length === 0)
			throw new OperationRefusal("operation-unavailable");
		if (matches.length > 1) throw new OperationRefusal("repository-ambiguous");
		const selected = matches[0];
		if (!selected) throw new OperationRefusal("operation-unavailable");
		return selected;
	};
	const operation = (id: string) => {
		const scope = journal.operationScope(id);
		const runtime = scope
			? runtimes.find((candidate) => candidate.find(scope))
			: undefined;
		const binding = scope ? runtime?.find(scope) : undefined;
		if (!binding) throw new OperationRefusal("operation-unavailable");
		return { runtime, binding };
	};
	return { select, operation };
}

function aggregateHistory(
	bindings: readonly RepositoryBinding[],
	offset: number,
	limit: number,
) {
	if (bindings.length === 1 && bindings[0])
		return bindings[0].execution.history(offset, limit);
	const needed = offset + limit;
	const collected: {
		operation: ReturnType<
			RepositoryBinding["execution"]["history"]
		>["operations"][number];
		createdAt: number;
	}[] = [];
	let total = 0;
	for (const binding of bindings) {
		let pageOffset = 0;
		let descending = true;
		let lastCreatedAt: number | undefined;
		for (;;) {
			const page = binding.execution.history(pageOffset, 20);
			if (pageOffset === 0) total += page.total;
			for (const operation of page.operations) {
				if (lastCreatedAt !== undefined && operation.createdAt > lastCreatedAt)
					descending = false;
				lastCreatedAt = operation.createdAt;
				collected.push({ operation, createdAt: operation.createdAt });
			}
			if (page.nextOffset === null || (descending && page.nextOffset >= needed))
				break;
			pageOffset = page.nextOffset;
		}
	}
	collected.sort((left, right) => right.createdAt - left.createdAt);
	const selected = collected.slice(offset, offset + limit);
	return {
		operations: selected.map((entry) => entry.operation),
		total,
		nextOffset:
			offset + selected.length < total ? offset + selected.length : null,
	};
}

export function createMultiRepositoryExecutionSession(
	manifest: ServerManifest,
	journal: OperationJournal,
	runtimes: readonly RepositoryRuntime[],
) {
	const { select, operation } = resolver(manifest, journal, runtimes);
	const primary = () => {
		const runtime = runtimes[0];
		if (!runtime) throw new OperationRefusal("operation-unavailable");
		return runtime;
	};
	const history = (offset: number, limit: number, repository?: string) => {
		const selected = repository
			? runtimes.find((runtime) => runtime.repository === repository)
			: undefined;
		if (repository && !selected)
			throw new OperationRefusal("repository-unauthorized");
		const bindings = selected
			? selected.all()
			: runtimes.flatMap((runtime) => runtime.all());
		return aggregateHistory(bindings, offset, limit);
	};
	const session = {
		async admit(requestId: string, rawIntent: unknown, signal: AbortSignal) {
			const intent = rawIntent as Intent;
			const selected = select(intent);
			return selected.active().execution.admit(requestId, rawIntent, signal);
		},
		async executeIntent(
			requestId: string,
			rawIntent: unknown,
			signal: AbortSignal,
		) {
			const intent = rawIntent as Intent;
			const selected = select(intent);
			return selected
				.active()
				.execution.executeIntent(requestId, rawIntent, signal);
		},
		async launch(requestId: string, rawIntent: unknown, signal: AbortSignal) {
			const intent = rawIntent as Intent;
			const selected = select(intent);
			return selected.active().execution.launch(requestId, rawIntent, signal);
		},
		read(id: string, progressOffset?: number) {
			return operation(id).binding.execution.read(id, progressOffset);
		},
		history(offset = 0, limit = 20, repository?: string) {
			return history(offset, limit, repository);
		},
		sharedServices() {
			return primary().current.execution.sharedServices();
		},
		sharedService(service: string) {
			return primary().current.execution.sharedService(service);
		},
		inspectInspection(id: string) {
			return primary().current.execution.inspectInspection(id);
		},
		resolveInspection(id: string, confirm: string) {
			return primary().current.execution.resolveInspection(id, confirm);
		},
		isBusy(filter?: ExecutionBusyFilter) {
			if (filter?.repository) {
				const repository = filter.repository;
				const selected =
					runtimes.find((runtime) => runtime.repository === repository) ??
					runtimes.find((runtime) => {
						try {
							resolveWorktreeContext(runtime.repository, repository);
							return true;
						} catch {
							return false;
						}
					});
				if (selected)
					return selected.current.execution.isBusy({ app: filter.app });
			}
			return runtimes.some((runtime) =>
				runtime.current.execution.isBusy({ app: filter?.app }),
			);
		},
		status(repository?: string) {
			if (repository) {
				const runtime = runtimes.find((item) => item.repository === repository);
				if (!runtime) throw new OperationRefusal("repository-unauthorized");
				return runtime.current.execution.status(repository);
			}
			if (runtimes.length === 1) {
				const runtime = runtimes[0];
				if (!runtime) throw new OperationRefusal("operation-unavailable");
				return runtime.current.execution.status();
			}
			const statuses = runtimes.map((runtime) => ({
				repository: runtime.repository,
				...runtime.current.execution.status(),
			}));
			const first = statuses[0];
			if (!first) throw new OperationRefusal("operation-unavailable");
			return {
				scope: first.scope,
				scopes: statuses.map(({ repository, scope, owned }) => ({
					...scope,
					repository,
					owned: owned.length,
				})),
				owned: statuses.flatMap(({ owned }) => owned),
				authority:
					"Observation only; owned resources are partitioned by repository scope and borrowed dependencies are absent. Pass repository to select one scope.",
			};
		},
		async workloads(
			workspace: string,
			signal: AbortSignal,
			appFamily = false,
		): Promise<OwnedWorkloads> {
			const staged: Awaited<ReturnType<ExecutionSession["stageWorkloads"]>>[] =
				[];
			let remaining = ownedWorkloadLimit;
			let authorized = false;
			let configured = false;
			workspaces: for (const runtime of runtimes) {
				signal.throwIfAborted();
				let directory: string;
				try {
					directory = resolveWorktreeContext(runtime.repository, workspace, {
						requireAppDirectory: !appFamily,
					}).directory;
				} catch {
					continue;
				}
				authorized = true;
				if (
					appFamily &&
					!manifest.apps.some((app) => app.repository === runtime.repository)
				)
					continue;
				configured = true;
				for (const binding of runtime.all()) {
					const page = await binding.execution.stageWorkloads(
						workspace,
						signal,
						remaining,
						directory,
						appFamily,
					);
					staged.push(page);
					remaining -= page.count;
					if (page.truncated) break workspaces;
				}
			}
			if (!authorized) throw new OperationRefusal("repository-unauthorized");
			signal.throwIfAborted();
			// No async work follows final attribution, even across scopes.
			return {
				workloads: staged.flatMap((page) => page.snapshot().workloads),
				truncated: staged.some((page) => page.truncated),
				...(!configured ? { note: "workspace-not-managed" as const } : {}),
			};
		},
		async execute(id: string, signal: AbortSignal) {
			const selected = operation(id);
			if (
				!selected.runtime ||
				!executableBindings(selected.runtime).some(
					(binding) => binding.scopeId === selected.binding.scopeId,
				)
			)
				throw new OperationRefusal("operation-unavailable");
			return selected.binding.execution.execute(id, signal);
		},
		async wait(id: string, waitSec: number, signal: AbortSignal) {
			return operation(id).binding.execution.wait(id, waitSec, signal);
		},
		taskView(id: string) {
			return operation(id).binding.execution.taskView(id);
		},
		cancelTask(id: string) {
			const selected = operation(id);
			if (
				!selected.runtime ||
				!executableBindings(selected.runtime).some(
					(binding) => binding.scopeId === selected.binding.scopeId,
				)
			)
				return selected.binding.execution.taskView(id);
			return selected.binding.execution.cancelTask(id);
		},
		async containerStats(signal: AbortSignal) {
			const results = await Promise.all(
				runtimes.map(async (runtime, index) => ({
					repository: runtime.repository,
					result: await runtime.current.execution.containerStats(signal, {
						includeSharedServices: index === 0,
					}),
				})),
			);
			const containers: (Awaited<
				ReturnType<ExecutionSession["containerStats"]>
			>["containers"][number] & { repository: string })[] = [];
			const seen = new Set<string>();
			let unavailable = 0;
			for (const { repository, result } of results) {
				unavailable += result.unavailable;
				for (const entry of result.containers) {
					if (seen.has(entry.container)) continue;
					seen.add(entry.container);
					containers.push({
						...entry,
						repository,
					});
				}
			}
			return {
				containers,
				unavailable,
				note: "Only containers owned by these scopes or registered shared services are observed.",
			};
		},
		async stop(
			app: string,
			signal: AbortSignal,
			repository?: string,
			worktree?: string,
		) {
			if (repository) {
				const runtime = runtimes.find((item) => item.repository === repository);
				if (!runtime) throw new OperationRefusal("repository-unauthorized");
				if (runtime.current.scope.state !== "active")
					return { stopped: [], remaining: 0, retainedLogsAvailable: false };
				return runtime.current.execution.stop(
					app,
					signal,
					repository,
					worktree,
				);
			}
			if (runtimes.length === 1) {
				const runtime = runtimes[0];
				if (!runtime)
					return { stopped: [], remaining: 0, retainedLogsAvailable: false };
				if (runtime.current.scope.state !== "active")
					return { stopped: [], remaining: 0, retainedLogsAvailable: false };
				return runtime.current.execution.stop(app, signal, undefined, worktree);
			}
			const matches = runtimes.filter(
				(runtime) =>
					runtime.current.scope.state === "active" &&
					runtime.current.execution.hasInstance(app, worktree),
			);
			if (matches.length > 1)
				throw new OperationRefusal("repository-ambiguous");
			const selected = matches[0];
			if (!selected)
				return { stopped: [], remaining: 0, retainedLogsAvailable: false };
			return selected.current.execution.stop(app, signal, undefined, worktree);
		},
		async logs(
			app: string,
			tail: number,
			signal: AbortSignal,
			grep?: string,
			repository?: string,
			worktree?: string,
		) {
			const selected = repository
				? runtimes.find((runtime) => runtime.repository === repository)
				: undefined;
			if (repository && !selected)
				throw new OperationRefusal("repository-unauthorized");
			const candidates = selected
				? executableBindings(selected)
				: runtimes.flatMap((runtime) => executableBindings(runtime));
			const owned = candidates.filter((binding) =>
				binding.execution.hasInstance(app, worktree),
			);
			if (owned.length > 1) throw new OperationRefusal("repository-ambiguous");
			const ordered = owned.length ? owned : candidates;
			let failure: unknown;
			for (const binding of ordered)
				try {
					return await binding.execution.logs(
						app,
						tail,
						signal,
						grep,
						undefined,
						worktree,
					);
				} catch (error) {
					failure = error;
				}
			throw failure ?? new OperationRefusal("operation-unavailable");
		},
		async telemetry(
			app: string,
			traceId?: string,
			repository?: string,
			worktree?: string,
		) {
			const selected = repository
				? runtimes.find((runtime) => runtime.repository === repository)
				: undefined;
			if (repository && !selected)
				throw new OperationRefusal("repository-unauthorized");
			const values: {
				repository: string;
				value: ReturnType<ExecutionSession["telemetry"]>;
			}[] = [];
			for (const runtime of selected ? [selected] : runtimes) {
				for (const binding of executableBindings(runtime))
					try {
						values.push({
							repository: runtime.repository,
							value: binding.execution.telemetry(
								app,
								traceId,
								undefined,
								worktree,
							),
						});
						break;
					} catch {
						/* No capture in this scope. */
					}
			}
			if (values.length > 1) throw new OperationRefusal("repository-ambiguous");
			const first = values[0];
			if (!first) throw new OperationRefusal("operation-unavailable");
			return { repository: first.repository, ...first.value };
		},
		async shutdown() {
			const bindings = new Set(
				runtimes.flatMap((runtime) => executableBindings(runtime)),
			);
			const results = await Promise.allSettled(
				[...bindings].map((binding) => binding.execution.shutdown()),
			);
			if (results.some((result) => result.status === "rejected"))
				throw new OperationRefusal("cleanup-unavailable");
		},
		closeScope(revision: number) {
			return primary().current.execution.closeScope(revision);
		},
		finishClose(revision: number, cleaned: boolean) {
			return primary().current.execution.finishClose(revision, cleaned);
		},
	};
	return session as unknown as ExecutionSession;
}
