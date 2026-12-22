import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
	buildSecretRedactionValues,
	resolveBuildSecrets,
} from "../configuration/build-secrets.ts";
import {
	captureHelmChart,
	verifyHelmChart,
} from "../configuration/helm-chart.ts";
import { clusterConnection } from "../configuration/kubernetes-cluster.ts";
import {
	resolveReferences,
	type SecretSource,
} from "../configuration/secrets.ts";
import type { ServerManifest } from "../configuration/server-manifest.ts";
import { ComposeStartupRefusal } from "../domain/compose-workload.ts";
import type { ContainerStatsPort } from "../domain/container-stats.ts";
import type { ControllerSafetyInventory } from "../domain/controller-safety.ts";
import {
	type ContainerInspectionPort,
	matchBorrowedContainer,
} from "../domain/dependency-binding.ts";
import {
	type ComposeLaunchTimingsMs,
	type Executable,
	type ExecutionPort,
	type ExecutionReceipt,
	executionDescriptorSchema,
	executionIntentSchema,
	type LaunchReceipt,
	type LaunchStepReceipt,
	launchIntentSchema,
	type ProcessHandle,
} from "../domain/execution.ts";
import { isDiagnosticRefusal } from "../domain/failure-guidance.ts";
import {
	isLaunchDigest,
	launchArtifact,
	launchReceiptText,
	receiptOutputLimit,
	truncateReceiptOutput as truncate,
	verifyComposeArtifacts,
} from "../domain/launch-rules.ts";
import {
	OperationRefusal,
	operationSubject,
	operationView,
} from "../domain/operation.ts";
import type { OwnedResource } from "../domain/owned-resource.ts";
import {
	type OwnedWorkload,
	type OwnedWorkloads,
	ownedWorkloadLimit,
	workloadServiceName,
} from "../domain/owned-workload.ts";
import type { SharedService } from "../domain/shared-service.ts";
import { createTelemetryReceiver } from "../telemetry/receiver.ts";
import { createDependencyBindingService } from "./dependency-binding-service.ts";
import type { EnvironmentEventInput } from "./event-bus.ts";
import type { OperationJournal } from "./operation-journal.ts";
import {
	captureNotificationCheckout,
	currentNotificationCheckout,
	type NotificationCheckout,
} from "./workspace-notifications.ts";

type FrozenDependency = {
	service: string;
	lifecycle: "shared" | "external" | "owned";
	binding: unknown;
	identity: unknown;
	action: "reuse";
	cleanup: "never";
};

/** Narrow a mutation gate to the repository/worktree and app it protects.
 * Omitted fields retain the controller-wide behavior. */
export type ExecutionBusyFilter = {
	repository?: string;
	app?: string;
};

async function gitHead(directory: string) {
	const child = Bun.spawn(["git", "-C", directory, "rev-parse", "HEAD"], {
		stdin: "ignore",
		stdout: "pipe",
		stderr: "ignore",
	});
	const [code, output] = await Promise.all([
		child.exited,
		new Response(child.stdout).text(),
	]);
	if (code !== 0 || !/^[a-f0-9]{40,64}\n?$/.test(output))
		throw new OperationRefusal("operation-unavailable");
	return output.trim();
}

function gitOutput(directory: string, args: readonly string[]) {
	const child = Bun.spawnSync(["git", "-C", directory, ...args], {
		stdin: "ignore",
		stdout: "pipe",
		stderr: "ignore",
	});
	if (child.exitCode !== 0) return undefined;
	return child.stdout.toString().trim();
}

/** A linked worktree is valid only when it shares the configured repository's
 * git common directory. The app may be a subdirectory of the worktree root. */
export function resolveWorktreeContext(
	repository: string,
	worktree: string,
	{ requireAppDirectory = true } = {},
) {
	if (!path.isAbsolute(worktree))
		throw new OperationRefusal("worktree-unsupported");
	let root: string;
	try {
		root = fs.realpathSync(worktree);
		if (!fs.lstatSync(root).isDirectory())
			throw new OperationRefusal("worktree-unsupported");
	} catch {
		throw new OperationRefusal("worktree-unsupported");
	}
	const context = (directory: string) => {
		const value = gitOutput(directory, [
			"rev-parse",
			"--show-toplevel",
			"--git-common-dir",
			"--show-prefix",
		]);
		if (value === undefined) return undefined;
		const [top, common, prefix = ""] = value.split("\n");
		if (!top || !common) return undefined;
		try {
			return {
				top: fs.realpathSync(top),
				common: fs.realpathSync(path.resolve(directory, common)),
				prefix: prefix.replace(/\/+$/, ""),
			};
		} catch {
			return undefined;
		}
	};
	const worktreeContext = context(root);
	if (!worktreeContext || worktreeContext.top !== root)
		throw new OperationRefusal("worktree-unsupported");
	const configuredContext =
		repository === root ? worktreeContext : context(repository);
	if (!configuredContext || configuredContext.common !== worktreeContext.common)
		throw new OperationRefusal("worktree-unsupported");
	const directory = path.resolve(root, configuredContext.prefix);
	if (requireAppDirectory) {
		try {
			if (!fs.lstatSync(directory).isDirectory())
				throw new OperationRefusal("worktree-unsupported");
		} catch {
			throw new OperationRefusal("worktree-unsupported");
		}
	}
	const relative = path.relative(root, directory);
	if (relative.startsWith("..") || path.isAbsolute(relative))
		throw new OperationRefusal("worktree-unsupported");
	return { root, directory };
}

function worktreeSuffix(worktreeDirectory: string) {
	return createHash("sha256")
		.update(fs.realpathSync(worktreeDirectory))
		.digest("hex")
		.slice(0, 8);
}

function suffixedName(name: string, suffix: string, limit: number) {
	const tail = `-wt-${suffix}`;
	return `${name.slice(0, Math.max(1, limit - tail.length))}${tail}`;
}

/** Private, invocation-scoped build reference. The configured image remains a
 * logical output name and is never published by a linked-worktree or launch
 * build. */
function privateBuildRef(operationId: string, image: string, output?: string) {
	const digest = createHash("sha256")
		.update(
			output === undefined
				? `${operationId}\0${image}`
				: `${operationId}\0${image}\0${output}`,
		)
		.digest("hex")
		.slice(0, 24);
	return `environment-mcp-build:${digest}`;
}

function runtimeScopeOf(executable: Executable) {
	if (
		executable.kind === "compose" ||
		executable.kind === "container-run" ||
		executable.kind === "network-only"
	)
		return `${executable.provider ?? "docker"}\0${executable.socket}`;
	if (executable.kind === "helm-release")
		return `kubernetes\0${executable.clusterDigest}`;
	return "process";
}

function insideRepository(repository: string, value: string) {
	const root = fs.realpathSync(repository);
	const resolved = fs.realpathSync(value);
	return resolved.startsWith(`${root}${path.sep}`)
		? { root, resolved, relative: path.relative(root, resolved) }
		: undefined;
}

export function rewriteWorktreeExecutable(
	executable: Executable,
	repository: string,
	worktreeDirectory: string,
) {
	const map = (value: string) => {
		if (value === repository) return worktreeDirectory;
		if (value.startsWith(`${repository}/`))
			return `${worktreeDirectory}${value.slice(repository.length)}`;
		return value;
	};
	const suffix = worktreeSuffix(worktreeDirectory);
	if (executable.kind === "command" || executable.kind === "process") {
		executable.program = map(executable.program);
		executable.args = executable.args.map(map);
	} else if (executable.kind === "docker-build") {
		executable.context = map(executable.context);
		if (executable.dockerfile)
			executable.dockerfile = map(executable.dockerfile);
		// Keep the configured output name immutable. A linked worktree never
		// retags a shared build name; launch binds the concrete image identity.
	} else if (executable.kind === "compose") {
		if (!executable.sharedProject)
			executable.project = suffixedName(executable.project, suffix, 63);
		if (executable.file) {
			const inside = (() => {
				try {
					return insideRepository(repository, executable.file as string);
				} catch {
					return undefined;
				}
			})();
			if (!inside) throw new OperationRefusal("worktree-unsupported");
			const mapped = path.resolve(worktreeDirectory, inside.relative);
			let resolved: string;
			try {
				resolved = fs.realpathSync(mapped);
				if (!fs.lstatSync(resolved).isFile())
					throw new OperationRefusal("worktree-unsupported");
			} catch {
				throw new OperationRefusal("worktree-unsupported");
			}
			executable.file = resolved;
		}
	} else if (executable.kind === "container-run") {
		executable.name = suffixedName(executable.name, suffix, 120);
	} else if (executable.kind === "helm-release") {
		let inside: ReturnType<typeof insideRepository>;
		try {
			inside = insideRepository(repository, executable.chart);
		} catch {
			throw new OperationRefusal("worktree-unsupported");
		}
		if (!inside) throw new OperationRefusal("worktree-unsupported");
		try {
			const capture = captureHelmChart(worktreeDirectory, {
				chart: inside.relative,
				release: executable.release,
				values: executable.values,
				setString: executable.setString,
			});
			executable.chart = capture.root;
			executable.chartDigest = capture.digest;
			executable.values = capture.values;
		} catch {
			throw new OperationRefusal("worktree-unsupported");
		}
		executable.release = suffixedName(executable.release, suffix, 53);
	}
}

/** Re-observe exactly the reviewed dependency identity; never replace the frozen
 * review with a newer generation. */
async function revalidateFrozen(
	manifest: ServerManifest,
	frozen: readonly FrozenDependency[],
	containers: ContainerInspectionPort,
	signal: AbortSignal,
) {
	for (const dependency of frozen) {
		signal.throwIfAborted();
		const service = manifest.services.find(
			(service) => service.id === dependency.service,
		);
		if (!service?.binding) throw new OperationRefusal("operation-unavailable");
		const inspection = await containers.inspect(service.binding, signal);
		if (inspection.status !== "present")
			throw new OperationRefusal("operation-unavailable");
		const observation = matchBorrowedContainer(
			service.binding,
			inspection.document,
		);
		if (!observation.ready) throw new OperationRefusal("operation-unavailable");
		const current: FrozenDependency = {
			service: service.id,
			lifecycle: dependency.lifecycle,
			binding: service.binding,
			identity: observation.identity,
			action: "reuse",
			cleanup: "never",
		};
		if (JSON.stringify(current) !== JSON.stringify(dependency))
			throw new OperationRefusal("operation-unavailable");
	}
}

/** Runtime composition over the same durable journal. Borrowed dependencies are
 * revalidated before issuance; only containers created by an issued operation
 * can enter the owned ledger, and cleanup is exact-ID. */
export function createExecutionService(
	manifest: ServerManifest,
	journal: OperationJournal,
	containers: ContainerInspectionPort,
	executor: ExecutionPort,
	secrets: SecretSource,
	options: {
		telemetryDirectory?: string;
		configDir?: string;
		quarantined?: ReadonlySet<string>;
		containerStats?: ContainerStatsPort;
		onEvent?: (event: EnvironmentEventInput, scope?: string) => void;
	} = {},
) {
	let configurationRevision = 0;
	let launchReuseEpoch = randomUUID();
	const launchImageProofs = new Map<
		string,
		{ key: string; imageIds: readonly string[]; expiresAt: number }
	>();
	const ensureSecrets = (executable: Executable) => {
		const refs: string[] = [];
		const add = (values: Record<string, string>) => {
			refs.push(...Object.values(values));
		};
		if (
			executable.kind === "command" ||
			executable.kind === "process" ||
			executable.kind === "container-run"
		)
			add(executable.envRefs);
		else if (executable.kind === "compose") {
			add(executable.envRefs);
			for (const service of Object.values(executable.serviceEnvRefs))
				add(service);
		} else if (executable.kind === "docker-build") {
			for (const secret of executable.secrets)
				if (secret.kind === "template") add(secret.refs);
				else if (secret.kind === "env") refs.push(secret.env);
		}
		for (const reference of new Set(refs))
			if (!secrets.get(reference))
				throw new OperationRefusal("secret-reference-unavailable");
	};
	const cleanupShared = async (service: SharedService, signal: AbortSignal) => {
		if (service.leases.length > 0) return;
		const stopped = await executor.stopContainers({
			containers: service.containers,
			socket: service.socket,
			provider: service.provider,
			signal,
		});
		const confirmed = service.containers.filter((container) =>
			stopped.includes(container),
		);
		if (confirmed.length)
			journal.confirmSharedRelease(service.service, confirmed);
	};
	/** Controller-wide arbitration. Every bound client shares these transitions;
	 * they are live in-memory state and never restored from persisted handles. */
	type InstanceTransition = {
		operationId?: string;
		admission: string;
		invocation?: string;
		workspace?: string;
		scope?: string;
	};
	const instanceTransitions = new Map<string, InstanceTransition>();
	const instanceKey = (app: string, workspace: string) =>
		`${workspace}\0${app}`;
	const appFor = (app: string) =>
		manifest.apps.find((candidate) => candidate.id === app);
	/** Normalize any control selector (worktree root, configured app repository
	 * or app-relative execution directory) to the app-relative instance
	 * directory. No string-prefix matching is used. */
	const normalizeInstance = (app: string, workspace: string) => {
		const configured = appFor(app);
		if (!configured) return path.resolve(workspace);
		try {
			// A configured, still-canonical app directory is already an instance
			// key. This comparison does not grant admission or cleanup authority;
			// those boundaries still validate the current scope and Git family.
			if (
				path.resolve(workspace) === configured.repository &&
				fs.realpathSync(workspace) === configured.repository
			)
				return configured.repository;
			return resolveWorktreeContext(configured.repository, workspace).directory;
		} catch {
			return path.resolve(workspace);
		}
	};
	const transitionKey = (app: string, workspace: string) =>
		instanceKey(app, normalizeInstance(app, workspace));
	const reserveAdmission = (
		key: string,
		meta?: { workspace?: string; scope?: string },
	) => {
		if (instanceTransitions.has(key))
			throw new OperationRefusal("operation-in-progress");
		const admission = randomUUID();
		instanceTransitions.set(key, { admission, ...meta });
		return admission;
	};
	const commitAdmission = (
		key: string,
		admission: string,
		operationId: string,
	) => {
		const current = instanceTransitions.get(key);
		if (current?.admission !== admission)
			throw new OperationRefusal("operation-in-progress");
		instanceTransitions.set(key, {
			...current,
			admission,
			operationId,
		});
	};
	const releaseAdmission = (key: string, admission: string) => {
		const current = instanceTransitions.get(key);
		if (current?.admission === admission && !current.operationId)
			instanceTransitions.delete(key);
	};
	const releaseCommittedAdmission = (
		key: string,
		admission: string,
		operationId: string,
	) => {
		const current = instanceTransitions.get(key);
		if (
			current?.admission === admission &&
			current.operationId === operationId &&
			!current.invocation
		)
			instanceTransitions.delete(key);
	};
	const acquireInvocation = (
		key: string,
		operationId: string,
		meta?: { workspace?: string; scope?: string },
	) => {
		const current = instanceTransitions.get(key);
		if (!current) {
			const invocation = randomUUID();
			instanceTransitions.set(key, {
				admission: invocation,
				operationId,
				invocation,
				...meta,
			});
			return invocation;
		}
		if (current.operationId !== operationId || current.invocation)
			throw new OperationRefusal("operation-in-progress");
		const invocation = randomUUID();
		instanceTransitions.set(key, { ...current, invocation });
		return invocation;
	};
	const releaseInvocation = (
		key: string,
		operationId: string,
		invocation: string,
	) => {
		const current = instanceTransitions.get(key);
		if (
			current?.operationId === operationId &&
			current.invocation === invocation
		)
			instanceTransitions.delete(key);
	};

	/** Controller-wide arbitration for the external runtime namespace shared by
	 * Compose projects. The same provider/socket/project cannot be started by
	 * two apps or scopes concurrently, before either observes pre-existing
	 * containers. */
	const projectQueues = new Map<string, Set<() => void>>();
	/** Per-issuance side-effect certainty, shared by dispatch, launch cleanup and
	 * shutdown. A dispatched runtime start without confirmed exact cleanup must
	 * retain shared leases even if its owned ledger is empty. */
	const operationEffects = new Map<
		string,
		{ dispatched: boolean; uncertain: boolean }
	>();
	// A running container awaiting registration is not an untracked dependency.
	const pendingSharedStarts = new Map<string, Set<string>>();
	const projectNamespaceKey = (executable: Executable) => {
		if (executable.kind !== "compose") return undefined;
		const provider = executable.provider ?? "docker";
		let socket = path.resolve(executable.socket);
		try {
			socket = fs.realpathSync(executable.socket);
		} catch {
			/* Nonexistent sockets still bind to the same resolved path. */
		}
		return `${provider}\0${socket}\0${executable.project}`;
	};
	const reserveProject = (key: string, signal: AbortSignal) => {
		signal.throwIfAborted();
		const queue = projectQueues.get(key) ?? new Set<() => void>();
		projectQueues.set(key, queue);
		return new Promise<() => void>((resolve, reject) => {
			const abort = () => {
				queue.delete(grant);
				reject(signal.reason);
			};
			const grant = () => {
				signal.removeEventListener("abort", abort);
				resolve(() => {
					if (!queue.delete(grant)) return;
					const next = queue.values().next().value;
					if (next) next();
					else projectQueues.delete(key);
				});
			};
			queue.add(grant);
			signal.addEventListener("abort", abort, { once: true });
			if (queue.size === 1) grant();
		});
	};
	return {
		/** Controller-wide, read-only safety facts for retirement/conflict checks.
		 * Never grants cleanup authority outside an exact owning scope. */
		safetyInventory(): ControllerSafetyInventory {
			return {
				owned: () => journal.liveOwned(),
				operations: () => journal.liveSafetyOperations(),
				pending: () =>
					[...instanceTransitions.values()]
						.filter((transition) => transition.operationId === undefined)
						.map((transition) => ({
							...(transition.workspace
								? { workspace: transition.workspace }
								: {}),
							...(transition.scope ? { scope: transition.scope } : {}),
						})),
			};
		},
		/** Called only by the controller's synchronous idle-only refresh. Keep the
		 * manifest identity stable for repository resolvers and bound sessions. */
		refresh(next: ServerManifest) {
			Object.assign(manifest, next);
			configurationRevision++;
			launchReuseEpoch = randomUUID();
			launchImageProofs.clear();
		},
		bind(principal: string, scopeId: string) {
			const session = journal.bind(principal, scopeId);
			let shuttingDown = false;
			const scopeClosing = new AbortController();
			const launchAdmissions = new Map<string, AbortController>();
			let pendingAdmissions = 0;
			const admissionWaiters: (() => void)[] = [];
			const trackAdmission = () => {
				pendingAdmissions++;
				let done = false;
				return () => {
					if (done) return;
					done = true;
					pendingAdmissions--;
					if (pendingAdmissions === 0)
						for (const resolve of admissionWaiters.splice(0)) resolve();
				};
			};
			const waitForAdmissions = () =>
				pendingAdmissions === 0
					? Promise.resolve()
					: new Promise<void>((resolve) => admissionWaiters.push(resolve));
			const requireRepository = (repository?: string) => {
				if (repository && repository !== session.scope().workspace.directory)
					throw new OperationRefusal("repository-unauthorized");
			};
			let redactionCache: string[] | undefined;
			let redactionRevision = configurationRevision;
			const redactionValues = () => {
				if (redactionRevision !== configurationRevision) {
					redactionCache = undefined;
					redactionRevision = configurationRevision;
				}
				if (redactionCache) return redactionCache;
				const values: string[] = [];
				for (const app of manifest.apps)
					for (const target of app.targets) {
						const executable = target.executable;
						if (!executable) continue;
						if (executable.kind === "docker-build") {
							values.push(
								...buildSecretRedactionValues(executable.secrets, secrets),
							);
							continue;
						}
						if (
							executable.kind === "helm-release" ||
							executable.kind === "network-only"
						)
							continue;
						for (const reference of Object.values(executable.envRefs)) {
							const value = secrets.get(reference);
							if (value) values.push(value);
						}
					}
				redactionCache = values;
				return values;
			};
			const redact = (text: string) =>
				redactionValues().reduce(
					(current, value) =>
						value.length >= 4
							? current.split(value).join("[REDACTED]")
							: current,
					text,
				);
			const runs = new Map<
				string,
				{
					controller: AbortController;
					promise: Promise<unknown>;
					app: string;
				}
			>();
			const liveOutputLimit = 4 * 1024 * 1024;
			const liveOutput = new Map<
				string,
				{ text: string; total: number; carry: string }
			>();
			const liveLaunchSteps = new Map<
				string,
				{
					step: "prepare" | "build" | "run";
					status: "running" | "completed" | "failed";
					startedAt: number;
					finishedAt?: number;
				}[]
			>();
			const startLiveStep = (id: string, step: "prepare" | "build" | "run") => {
				const steps = liveLaunchSteps.get(id) ?? [];
				const existing = steps.find((item) => item.step === step);
				if (existing) {
					existing.status = "running";
					existing.startedAt = performance.now();
					delete existing.finishedAt;
				} else {
					steps.push({ step, status: "running", startedAt: performance.now() });
				}
				liveLaunchSteps.set(id, steps);
			};
			const finishLiveStep = (
				id: string,
				step: "prepare" | "build" | "run",
				status: "completed" | "failed",
			) => {
				const steps = liveLaunchSteps.get(id);
				const existing = steps
					?.slice()
					.reverse()
					.find((item) => item.step === step);
				if (!existing) return;
				existing.status = status;
				existing.finishedAt = performance.now();
			};
			const failRunningLiveSteps = (id: string) => {
				const steps = liveLaunchSteps.get(id);
				if (!steps) return;
				for (const step of steps)
					if (step.status === "running") {
						step.status = "failed";
						step.finishedAt = performance.now();
					}
			};
			const redactionCarryLength = Math.min(
				65536,
				Math.max(128, ...redactionValues().map((value) => value.length)),
			);
			const appendLiveOutput = (id: string, chunk: string) => {
				if (!chunk) return;
				const current = liveOutput.get(id) ?? {
					text: "",
					total: 0,
					carry: "",
				};
				const combined = current.carry + chunk;
				const redacted = redact(combined);
				const redactedCarry = current.carry ? redact(current.carry) : "";
				const addition =
					redactedCarry && redacted.startsWith(redactedCarry)
						? redacted.slice(redactedCarry.length)
						: redacted;
				const next = current.text + addition;
				liveOutput.set(id, {
					text:
						next.length > liveOutputLimit
							? next.slice(next.length - liveOutputLimit)
							: next,
					total: current.total + addition.length,
					carry: combined.slice(-redactionCarryLength),
				});
			};
			const filterLogs = (text: string, grep: string | undefined) =>
				grep
					? text
							.split("\n")
							.filter((line) => line.includes(grep))
							.join("\n")
					: text;
			const retainedLogs = new Map<
				string,
				{ output: string; retainedAt: number }
			>();
			const processHandles = new Map<
				string,
				{
					app: string;
					handle: ProcessHandle;
					telemetry?: ReturnType<typeof createTelemetryReceiver>;
				}
			>();
			const runtimeObservers = new Map<string, AbortController>();
			const runtimeStops = new Set<string>();
			const telemetryByInstance = new Map<
				string,
				{
					receiver: ReturnType<typeof createTelemetryReceiver>;
					operation: string;
					closed?: boolean;
				}
			>();
			const installTelemetry = (
				app: string,
				workspace: string,
				operation: string,
				receiver: ReturnType<typeof createTelemetryReceiver>,
			) => {
				const key = instanceKey(app, workspace);
				const existing = telemetryByInstance.get(key);
				if (existing && existing.operation !== operation && !existing.closed) {
					receiver.close();
					return false;
				}
				existing?.receiver.close();
				telemetryByInstance.set(key, { receiver, operation });
				return true;
			};
			const closeTelemetryOwn = (key: string, operation: string) => {
				const existing = telemetryByInstance.get(key);
				if (existing?.operation !== operation) return;
				existing.receiver.close();
				telemetryByInstance.delete(key);
			};
			const telemetryConflict = (
				app: string,
				workspace: string,
				operation: string,
			) => {
				const existing = telemetryByInstance.get(instanceKey(app, workspace));
				return Boolean(
					existing && existing.operation !== operation && !existing.closed,
				);
			};
			const closeTelemetryCaptured = (
				key: string,
				captured:
					| {
							receiver: ReturnType<typeof createTelemetryReceiver>;
							operation: string;
							closed?: boolean;
					  }
					| undefined,
			) => {
				if (!captured || telemetryByInstance.get(key) !== captured) return;
				captured.receiver.close();
				captured.closed = true;
			};
			const instanceMatches = (
				app: string,
				candidate: string | undefined,
				selector: string | undefined,
			) => {
				if (candidate === undefined || selector === undefined)
					return candidate === selector;
				if (candidate === selector) return true;
				return (
					normalizeInstance(app, candidate) === normalizeInstance(app, selector)
				);
			};
			/** Exact instance selection for controls. Omitted selectors stay valid
			 * only while one normalized instance exists; ambiguity refuses instead
			 * of stopping or observing several worktrees. */
			const liveOwnedForInstance = (
				app: string,
				workspace: string | undefined,
				executable?: Executable,
			) => {
				const runtime = executable ? runtimeScopeOf(executable) : undefined;
				return session
					.liveOwned()
					.filter(
						(item) =>
							item.app === app &&
							item.kind !== "image" &&
							(workspace === undefined ||
								instanceMatches(app, item.workspace, workspace)) &&
							(runtime === undefined ||
								item.runtime === undefined ||
								item.runtime === runtime),
					);
			};
			const selectInstance = (app: string, workspace?: string) => {
				const all = session.releaseOwned(app);
				// Deduplicate only within this synchronous selection. Do not retain
				// resolutions across awaits, later requests or configuration refresh.
				const keys = new Map<string, string>();
				const normalize = (value: string) => {
					let key = keys.get(value);
					if (key === undefined) {
						key = normalizeInstance(app, value);
						keys.set(value, key);
					}
					return key;
				};
				const normalized = all.map((item) => ({
					item,
					key:
						item.workspace === undefined
							? undefined
							: normalize(item.workspace),
				}));
				const selector =
					workspace === undefined ? undefined : normalize(workspace);
				const instances = [...new Set(normalized.map((entry) => entry.key))];
				const selectedKey =
					selector !== undefined
						? selector
						: instances.length > 1
							? (() => {
									throw new OperationRefusal("instance-ambiguous");
								})()
							: instances[0];
				const owned = normalized
					.filter((entry) => entry.key === selectedKey)
					.map((entry) => entry.item);
				return {
					workspace: owned[0]?.workspace ?? workspace,
					owned,
				};
			};
			/** Retained logs/telemetry outlive the owned list after a successful
			 * stop. Resolve one unambiguous instance key instead of guessing. */
			const observationKey = (app: string, workspace?: string) => {
				const selected = selectInstance(app, workspace);
				if (selected.owned.length && selected.workspace !== undefined)
					return instanceKey(app, selected.workspace);
				if (selected.owned.length) return app;
				const candidates = new Set(
					[...retainedLogs.keys(), ...telemetryByInstance.keys()].filter(
						(key) => {
							const separator = key.lastIndexOf("\0");
							if (separator < 0) return key === app;
							const keyWorkspace = key.slice(0, separator);
							const keyApp = key.slice(separator + 1);
							return (
								keyApp === app &&
								(workspace === undefined ||
									instanceMatches(app, keyWorkspace, workspace))
							);
						},
					),
				);
				if (candidates.size > 1)
					throw new OperationRefusal("instance-ambiguous");
				return candidates.values().next().value ?? app;
			};
			const unresolvedForInstance = (app: string, workspace?: string) =>
				journal
					.liveSafetyOperations()
					.filter((operation) => {
						if (!operation.inspectionRequired) return false;
						const subject = operation.subject;
						if (!subject || subject.app !== app) return false;
						if (workspace === undefined) return true;
						return (
							(subject.worktree !== undefined &&
								instanceMatches(app, subject.worktree, workspace)) ||
							(subject.repository !== undefined &&
								instanceMatches(app, subject.repository, workspace))
						);
					})
					.map((operation) => operation.id);
			const dispatch = async (
				permit: NonNullable<
					Awaited<ReturnType<typeof session.issue>>["permit"]
				>,
				frozen: {
					intent: { app: string; target: string };
					descriptor: {
						action: "build" | "test" | "run";
						executable: Executable;
						prerequisites: {
							app: string;
							target: string;
							executable: Executable;
						}[];
						endpoints: Record<string, string>;
						endpointServices: Record<string, string>;
					};
					dependencies: { dependencies: FrozenDependency[] } | null;
				},
				cwd: string,
				signal: AbortSignal,
				dispatchOptions?: {
					deferCompletion?: boolean;
					serviceImages?: Record<string, string>;
					imageOverride?: string;
					noPull?: true;
					privateBuild?: boolean;
					buildOutput?: string;
					composeTimingsMs?: ComposeLaunchTimingsMs;
					releaseStartupProject?: () => void;
				},
			): Promise<ExecutionReceipt | undefined> => {
				const sharedServiceIds =
					frozen.dependencies?.dependencies.map((item) => item.service) ?? [];
				const finish = (
					value: ExecutionReceipt,
					interrupted = false,
				): ExecutionReceipt => {
					if (!dispatchOptions?.deferCompletion) {
						session.complete(permit, JSON.stringify(value), interrupted);
						if (!interrupted && value.status === "completed")
							observeRuntime(permit.id);
					} else if (interrupted)
						(
							value as ExecutionReceipt & { inspectionRequired?: boolean }
						).inspectionRequired = true;
					return value;
				};
				const effectState = (dispatchOptions?.buildOutput
					? operationEffects.get(permit.id)
					: undefined) ?? { dispatched: false, uncertain: false };
				operationEffects.set(permit.id, effectState);
				let releaseProject: (() => void) | undefined;
				try {
					let executable = frozen.descriptor.executable;
					if (executable.kind === "compose" && executable.provider === "podman")
						throw new ComposeStartupRefusal();
					const namespace = projectNamespaceKey(executable);
					if (namespace && !dispatchOptions?.releaseStartupProject)
						releaseProject = await reserveProject(namespace, signal);
					if (namespace && frozen.dependencies)
						await revalidateFrozen(
							manifest,
							frozen.dependencies.dependencies,
							containers,
							signal,
						);
					signal.throwIfAborted();
					if (sharedServiceIds.length) {
						for (const service of session.sharedServices()) {
							if (
								service.state !== "uncertain" ||
								service.leases.length > 0 ||
								service.containers.length === 0
							)
								continue;
							try {
								const observed = await executor.containersReady({
									containers: service.containers,
									socket: service.socket,
									provider: service.provider,
									signal,
								});
								if (observed.readiness === "ready")
									journal.markSharedServiceReady(
										service.service,
										service.containers,
									);
							} catch {
								/* Exact observation unavailable; keep the hold. */
							}
						}
						if (
							[...pendingSharedStarts.values()].some((pending) =>
								sharedServiceIds.some((service) => pending.has(service)),
							)
						)
							throw new OperationRefusal("operation-unavailable");
						session.acquireSharedLeases(
							sharedServiceIds,
							frozen.intent.app,
							frozen.intent.target,
							cwd,
							permit.id,
						);
					}
					let receipt: ExecutionReceipt;
					if (executable.kind === "process") {
						if (!executor.processStart)
							throw new Error("process-runtime-unavailable");
						const receiver = executable.telemetry
							? createTelemetryReceiver({
									app: frozen.intent.app,
									scope: scopeId,
									redact,
								})
							: undefined;
						if (
							receiver &&
							telemetryConflict(frozen.intent.app, cwd, permit.id)
						) {
							receiver.close();
							throw new OperationRefusal("operation-in-progress");
						}
						const env = {
							...resolveReferences(secrets, executable.envRefs),
							...(receiver?.env ?? {}),
						};
						let handle: ProcessHandle;
						try {
							effectState.dispatched = true;
							handle = await executor.processStart({
								executable,
								cwd,
								env,
								signal,
							});
						} catch (error) {
							receiver?.close();
							throw error;
						}
						let owned: OwnedResource[];
						try {
							owned = session.claimOwned(
								permit,
								frozen.intent.app,
								[
									{
										kind: "process",
										runtimeId: `pid:${handle.pid}`,
										runtime: runtimeScopeOf(executable),
									},
								],
								cwd,
							);
						} catch (error) {
							await handle.stop();
							throw error;
						}
						processHandles.set(permit.id, {
							app: frozen.intent.app,
							handle,
							...(receiver ? { telemetry: receiver } : {}),
						});
						if (
							receiver &&
							!installTelemetry(frozen.intent.app, cwd, permit.id, receiver)
						) {
							const stopped = await handle.stop();
							if (stopped)
								session.confirmReleased(owned.map((item) => item.id));
							processHandles.delete(permit.id);
							throw new OperationRefusal("operation-in-progress");
						}
						let ready: boolean;
						try {
							ready = await handle.ready(signal);
						} catch (error) {
							const stopped = await handle.stop();
							if (stopped)
								session.confirmReleased(owned.map((item) => item.id));
							throw error;
						}
						const source = executable.readyUrl
							? "endpoint"
							: executable.readyText
								? "text"
								: "process";
						const output = handle.output();
						if (!ready || handle.exited()) {
							const stopped = await handle.stop();
							if (stopped) {
								session.confirmReleased(owned.map((item) => item.id));
								processHandles.delete(permit.id);
								if (receiver)
									closeTelemetryOwn(
										instanceKey(frozen.intent.app, cwd),
										permit.id,
									);
							}
							receipt = {
								status: "failed",
								kind: "process",
								pid: handle.pid,
								readiness: "failed",
								readinessSource: source,
								exitCode: handle.exitCode(),
								output: truncate(redact(output)),
								truncated: Buffer.byteLength(output) > receiptOutputLimit,
							};
							if (!stopped) return finish(receipt, true);
						} else {
							receipt = {
								status: "completed",
								kind: "process",
								pid: handle.pid,
								readiness: "ready",
								readinessSource: source,
								exitCode: null,
								output: truncate(redact(output)),
								truncated: Buffer.byteLength(output) > receiptOutputLimit,
							};
						}
						return finish(receipt);
					}
					if (executable.kind === "command") {
						const env = resolveReferences(secrets, executable.envRefs);
						const result = await executor.command({
							executable,
							cwd,
							env,
							redact,
							onOutput: (chunk) => appendLiveOutput(permit.id, chunk),
							signal,
						});
						receipt = {
							status: result.exitCode === 0 ? "completed" : "failed",
							kind: "command",
							exitCode: result.exitCode,
							timedOut: result.timedOut,
							output: truncate(result.output),
							truncated: result.truncated,
						};
					} else if (executable.kind === "docker-build") {
						const secretValues = resolveBuildSecrets(
							executable.secrets,
							secrets,
						);
						const logicalImage = executable.image;
						const imageRef = dispatchOptions?.privateBuild
							? privateBuildRef(
									permit.id,
									logicalImage,
									dispatchOptions.buildOutput,
								)
							: undefined;
						const buildExecutable = imageRef
							? { ...executable, image: imageRef }
							: executable;
						effectState.dispatched = true;
						const result = await executor.dockerBuild({
							executable: buildExecutable,
							cwd,
							secrets: secretValues,
							redact,
							onOutput: (chunk) => appendLiveOutput(permit.id, chunk),
							signal,
						});
						receipt = {
							status: result.exitCode === 0 ? "completed" : "failed",
							kind: "docker-build",
							exitCode: result.exitCode,
							timedOut: result.timedOut,
							output: truncate(result.output),
							truncated: result.truncated,
							image: logicalImage,
							...(imageRef ? { imageRef } : {}),
							...(result.imageId ? { imageId: result.imageId } : {}),
						};
					} else if (executable.kind === "container-run") {
						if (!executor.containerRun)
							throw new Error("container-runtime-unavailable");
						if (dispatchOptions?.imageOverride)
							executable = {
								...executable,
								image: dispatchOptions.imageOverride,
							};
						const refs = resolveReferences(secrets, executable.envRefs);
						const receiver = executable.telemetry
							? createTelemetryReceiver({
									app: frozen.intent.app,
									scope: scopeId,
									redact,
									transport: "tls-host-gateway-v1",
									stateDir: options.telemetryDirectory,
								})
							: undefined;
						if (
							receiver &&
							telemetryConflict(frozen.intent.app, cwd, permit.id)
						) {
							receiver.close();
							throw new OperationRefusal("operation-in-progress");
						}
						const env = {
							...executable.env,
							...refs,
							...(receiver?.containerEnvironment() ?? {}),
						};
						let result: Awaited<
							ReturnType<NonNullable<ExecutionPort["containerRun"]>>
						>;
						try {
							effectState.dispatched = true;
							result = await executor.containerRun({
								executable,
								cwd,
								env,
								...(dispatchOptions?.noPull ? { noPull: true } : {}),
								...(receiver
									? {
											telemetry: {
												certificate: receiver.collectorCertificatePath(),
											},
										}
									: {}),
								redact,
								signal,
							});
						} catch (error) {
							receiver?.close();
							throw error;
						}
						if (!result.containerId) {
							receiver?.close();
							return finish(
								{
									status: "failed",
									kind: "container",
									containerId: "",
									readiness: "unknown",
									readinessSource: `${executable.provider}-running`,
									output: truncate(result.output),
									truncated: result.truncated,
								},
								true,
							);
						}
						try {
							session.claimOwned(
								permit,
								frozen.intent.app,
								[
									{
										kind: "container",
										runtimeId: result.containerId,
										runtime: runtimeScopeOf(executable),
									},
								],
								cwd,
							);
						} catch (error) {
							try {
								await executor.stopContainers({
									containers: [result.containerId],
									socket: executable.socket,
									provider: executable.provider,
									signal,
								});
							} catch {
								/* Retain inspection through the original operation. */
							}
							receiver?.close();
							throw error;
						}
						if (dispatchOptions?.imageOverride)
							try {
								if (!executor.containerIdentities)
									throw new OperationRefusal(
										"artifact-verification-unavailable",
									);
								const identities = await executor.containerIdentities({
									provider: executable.provider,
									socket: executable.socket,
									containers: [result.containerId],
									signal,
								});
								const observed = identities.find(
									(identity) => identity.container === result.containerId,
								);
								if (
									!observed ||
									observed.imageId !== dispatchOptions.imageOverride
								)
									throw new OperationRefusal("artifact-unavailable");
							} catch (error) {
								receiver?.close();
								throw error;
							}
						if (receiver)
							installTelemetry(frozen.intent.app, cwd, permit.id, receiver);
						signal.throwIfAborted();
						let readiness: "ready" | "waiting" | "unknown" = "waiting";
						let readinessSource:
							| "docker-health"
							| "docker-running"
							| "podman-health"
							| "podman-running" = `${executable.provider}-running`;
						const deadline = Math.min(
							Date.now() + executable.timeoutSec * 1000,
							Date.now() + 60_000,
						);
						for (;;) {
							const state = await executor.containersReady({
								socket: executable.socket,
								provider: executable.provider,
								containers: [result.containerId],
								requireHealth: executable.readiness === "healthy",
								signal,
							});
							readiness = state.readiness;
							readinessSource = state.source;
							signal.throwIfAborted();
							if (readiness !== "waiting" || Date.now() >= deadline) break;
							await Bun.sleep(250);
						}
						receipt = {
							status: readiness === "ready" ? "completed" : "starting",
							kind: "container",
							containerId: result.containerId,
							readiness,
							readinessSource,
							output: truncate(result.output),
							truncated: result.truncated,
						};
					} else if (executable.kind === "helm-release") {
						if (!executor.helmInstall)
							throw new Error("helm-runtime-unavailable");
						if (!options.configDir)
							throw new Error("kubernetes-cluster-unavailable");
						verifyHelmChart(executable.chart, executable.chartDigest);
						const cluster = clusterConnection(
							options.configDir,
							manifest.repositories,
							executable.cluster,
							executable.clusterDigest,
							options.quarantined,
						);
						effectState.dispatched = true;
						const result = await executor.helmInstall({
							executable,
							cluster,
							runLabel: permit.id,
							signal,
							redact,
						});
						let owned: OwnedResource | undefined;
						if (result.created) {
							const runtimeId = JSON.stringify({
								cluster: executable.cluster,
								clusterDigest: executable.clusterDigest,
								namespace: result.created.namespace,
								release: result.created.release,
								revision: result.created.revision,
								label: result.created.label,
							});
							if (Buffer.byteLength(runtimeId) > 512)
								throw new Error("helm-identity-too-large");
							try {
								owned = session.claimOwned(
									permit,
									frozen.intent.app,
									[
										{
											kind: "helm-release",
											runtimeId,
											runtime: runtimeScopeOf(executable),
										},
									],
									cwd,
								)[0];
							} catch (error) {
								if (executor.helmUninstall)
									try {
										await executor.helmUninstall({
											executable,
											cluster,
											release: result.created.release,
											namespace: result.created.namespace,
											revision: result.created.revision,
											label: result.created.label,
											signal: AbortSignal.timeout(30_000),
											redact,
										});
									} catch {
										/* The release remains inspection-only. */
									}
								throw error;
							}
						}
						if (result.exitCode !== 0 || !owned) {
							session.complete(
								permit,
								JSON.stringify({
									status: "failed",
									kind: "helm",
									release: executable.release,
									namespace: executable.namespace,
									deployments: result.deployments,
									readiness: result.readiness,
									readinessSource: "helm-deployments",
									output: truncate(result.output),
									truncated: result.truncated,
									...(owned ? {} : { inspectionRequired: true }),
								}),
								true,
							);
							return;
						}
						receipt = {
							status: result.readiness === "ready" ? "completed" : "starting",
							kind: "helm",
							release: executable.release,
							namespace: executable.namespace,
							deployments: result.deployments,
							readiness: result.readiness,
							readinessSource: "helm-deployments",
							output: truncate(result.output),
							truncated: result.truncated,
						};
					} else if (executable.kind === "network-only") {
						if (!executor.networkCreate)
							throw new Error("network-runtime-unavailable");
						effectState.dispatched = true;
						const result = await executor.networkCreate({
							executable,
							signal,
							redact,
						});
						if (!result.networkId) {
							session.complete(
								permit,
								JSON.stringify({
									status: "failed",
									kind: "network",
									networkId: "",
									name: executable.network,
									readiness: "ready",
									readinessSource: `${executable.provider}-network`,
									output: truncate(result.output),
									truncated: result.truncated,
									inspectionRequired: true,
								}),
								true,
							);
							return;
						}
						const runtimeId = JSON.stringify({
							networkId: result.networkId,
							name: executable.network,
							provider: executable.provider,
							socket: executable.socket,
						});
						if (Buffer.byteLength(runtimeId) > 512)
							throw new Error("network-identity-too-large");
						try {
							session.claimOwned(
								permit,
								frozen.intent.app,
								[
									{
										kind: "network",
										runtimeId,
										runtime: runtimeScopeOf(executable),
									},
								],
								cwd,
							);
						} catch (error) {
							if (executor.networkRemove)
								try {
									await executor.networkRemove({
										socket: executable.socket,
										provider: executable.provider,
										networkId: result.networkId,
										name: executable.network,
										signal: AbortSignal.timeout(30_000),
										redact,
									});
								} catch {
									/* The network remains inspection-only. */
								}
							throw error;
						}
						receipt = {
							status: "completed",
							kind: "network",
							networkId: result.networkId,
							name: executable.network,
							readiness: "ready",
							readinessSource: `${executable.provider}-network`,
							output: truncate(result.output),
							truncated: result.truncated,
						};
					} else {
						if (executable.kind !== "compose")
							throw new OperationRefusal("operation-unavailable");
						let composeExecutable = executable;
						if (dispatchOptions?.serviceImages) {
							const bound = Object.keys(dispatchOptions.serviceImages);
							if (
								!bound.length ||
								bound.some(
									(service) => !composeExecutable.services.includes(service),
								)
							)
								throw new OperationRefusal("artifact-unavailable");
							composeExecutable = {
								...composeExecutable,
								services: [...composeExecutable.services],
							};
						}
						const env = resolveReferences(secrets, composeExecutable.envRefs);
						let networkId: string | undefined;
						if (composeExecutable.networkFrom) {
							if (
								!executor.networkInspect ||
								!executor.networkCreate ||
								!executor.networkRemove
							)
								throw new Error("network-runtime-unavailable");
							const network = await executor.networkInspect({
								socket: composeExecutable.socket,
								provider: composeExecutable.provider,
								name: composeExecutable.networkFrom.network,
								signal,
							});
							if (network) {
								if (
									network.name !== composeExecutable.networkFrom.network ||
									network.labels["environment-mcp-app"] !==
										composeExecutable.networkFrom.app ||
									network.labels["environment-mcp-target"] !==
										composeExecutable.networkFrom.target
								)
									throw new OperationRefusal(
										"network-prerequisite-unavailable",
									);
								networkId = network.id;
							} else {
								const prerequisite = frozen.descriptor.prerequisites.find(
									(candidate) =>
										candidate.app === composeExecutable.networkFrom?.app &&
										candidate.target === composeExecutable.networkFrom?.target,
								);
								if (prerequisite?.executable.kind !== "network-only")
									throw new OperationRefusal(
										"network-prerequisite-unavailable",
									);
								const prerequisiteExecutable = prerequisite.executable;
								effectState.dispatched = true;
								const created = await executor.networkCreate({
									executable: prerequisiteExecutable,
									signal,
									redact,
								});
								if (!created.networkId)
									throw new OperationRefusal(
										"network-prerequisite-unavailable",
									);
								try {
									session.claimOwned(
										permit,
										frozen.intent.app,
										[
											{
												kind: "network",
												runtimeId: JSON.stringify({
													networkId: created.networkId,
													name: prerequisite.executable.network,
													provider: prerequisite.executable.provider,
													socket: prerequisite.executable.socket,
												}),
												runtime: runtimeScopeOf(prerequisiteExecutable),
											},
										],
										cwd,
									);
								} catch (error) {
									try {
										await executor.networkRemove({
											socket: prerequisiteExecutable.socket,
											provider: prerequisiteExecutable.provider,
											networkId: created.networkId,
											name: prerequisiteExecutable.network,
											signal: AbortSignal.timeout(30_000),
											redact,
										});
									} catch {
										/* The bridge remains inspection-only. */
									}
									throw error;
								}
								networkId = created.networkId;
							}
						}
						const serviceEnv: Record<
							string,
							Record<string, string>
						> = Object.fromEntries(
							Object.entries(composeExecutable.serviceEnvRefs).map(
								([service, refs]) => [
									service,
									resolveReferences(secrets, refs),
								],
							),
						);
						const receiver = composeExecutable.telemetry
							? createTelemetryReceiver({
									app: frozen.intent.app,
									scope: scopeId,
									redact,
									transport: "tls-host-gateway-v1",
									stateDir: options.telemetryDirectory,
								})
							: undefined;
						if (
							receiver &&
							telemetryConflict(frozen.intent.app, cwd, permit.id)
						) {
							receiver.close();
							throw new OperationRefusal("operation-in-progress");
						}
						const serviceMounts: Record<
							string,
							{ source: string; target: string }[]
						> = {};
						if (receiver && composeExecutable.telemetry) {
							const collector = composeExecutable.telemetry.collectorService;
							serviceEnv[collector] = {
								...(serviceEnv[collector] ?? {}),
								...receiver.collectorEnvironment(),
							};
							serviceMounts[collector] = [
								{
									source: receiver.collectorCertificatePath(),
									target: "/environment-mcp-otel-ca.pem",
								},
							];
						}
						const composeTimings = dispatchOptions?.composeTimingsMs;
						const existingStarted = performance.now();
						let beforeIds: string[] | undefined;
						try {
							const observed = await executor.composeContainers({
								executable: composeExecutable,
								cwd,
								env,
								allowEmpty: true,
								signal,
							});
							if (Array.isArray(observed)) beforeIds = observed;
						} catch {
							/* Absence remains unknown; never adopt unverified workload IDs. */
						} finally {
							if (composeTimings)
								composeTimings.existingContainers = Math.round(
									performance.now() - existingStarted,
								);
						}
						if (beforeIds === undefined) {
							receiver?.close();
							throw new OperationRefusal("operation-unavailable");
						}
						if (beforeIds.length) {
							receiver?.close();
							throw new OperationRefusal("operation-in-progress");
						}
						const registrations = manifest.services.flatMap((service) => {
							const binding = service.binding;
							return binding?.start?.app === frozen.intent.app &&
								binding.start.target === frozen.intent.target
								? [{ id: service.id, binding }]
								: [];
						});
						if (registrations.length)
							pendingSharedStarts.set(
								permit.id,
								new Set(registrations.map(({ id }) => id)),
							);
						const startupId = crypto.randomUUID();
						const priorDispatch = effectState.dispatched;
						let result: Awaited<ReturnType<ExecutionPort["composeUp"]>>;
						if (signal.aborted) {
							receiver?.close();
							signal.throwIfAborted();
						}
						try {
							effectState.dispatched = true;
							result = await executor.composeUp({
								executable: composeExecutable,
								startupId,
								cwd,
								env,
								serviceEnv,
								serviceMounts,
								...(dispatchOptions?.serviceImages
									? { serviceImages: dispatchOptions.serviceImages }
									: {}),
								...(dispatchOptions?.serviceImages ? { noBuild: true } : {}),
								...(composeTimings
									? {
											onTiming: (phase, durationMs) => {
												composeTimings[phase] = durationMs;
											},
										}
									: {}),
								redact,
								signal,
							});
						} catch (error) {
							receiver?.close();
							if (error instanceof ComposeStartupRefusal) {
								effectState.dispatched = priorDispatch;
								throw error;
							}
							result = {
								exitCode: null,
								timedOut: signal.aborted,
								output: "Compose dispatch did not settle normally.",
								truncated: false,
							};
						}
						const ownershipStarted = performance.now();
						let createdIds: string[] = [];
						let uncertain =
							result.exitCode === null || result.timedOut || signal.aborted;
						try {
							const observed = await executor.composeContainers({
								executable: composeExecutable,
								startupId,
								cwd,
								env,
								allowEmpty: result.exitCode !== 0,
								signal: AbortSignal.timeout(30_000),
							});
							const before = new Set(beforeIds);
							const ids = Array.isArray(observed)
								? observed
								: observed.verified;
							createdIds = ids.filter((id) => !before.has(id));
							uncertain ||= !Array.isArray(observed);
						} catch {
							uncertain = true;
						}
						if (result.exitCode !== 0 || uncertain || !createdIds.length) {
							if (composeTimings)
								composeTimings.ownership = Math.round(
									performance.now() - ownershipStarted,
								);
							receiver?.close();
							uncertain ||= result.exitCode === 0 && !createdIds.length;
							if (createdIds.length)
								try {
									session.claimOwned(
										permit,
										frozen.intent.app,
										createdIds.map((runtimeId) => ({
											kind: "container" as const,
											runtimeId,
											runtime: runtimeScopeOf(composeExecutable),
										})),
										cwd,
									);
								} catch {
									createdIds = [];
									uncertain = true;
								}
							effectState.uncertain = uncertain;
							/* A failed start with confirmed empty workload state has no
							 * runtime effects to protect; a nonzero with created handles keeps
							 * them in the owned ledger. */
							if (!uncertain && !createdIds.length)
								effectState.dispatched = priorDispatch;
							return finish(
								{
									status: "failed",
									kind: "compose",
									services: composeExecutable.services,
									containers: createdIds,
									readiness: "unknown",
									readinessSource: `${composeExecutable.provider}-running`,
									output: truncate(result.output),
									truncated: result.truncated,
									...(uncertain ? { inspectionRequired: true } : {}),
								},
								uncertain,
							);
						}
						if (receiver)
							installTelemetry(frozen.intent.app, cwd, permit.id, receiver);
						const ids = createdIds;
						const owned = session.claimOwned(
							permit,
							frozen.intent.app,
							ids.map((runtimeId) => ({
								kind: "container" as const,
								runtimeId,
								runtime: runtimeScopeOf(composeExecutable),
							})),
							cwd,
						);
						signal.throwIfAborted();
						if (dispatchOptions?.serviceImages) {
							if (!executor.containerIdentities)
								throw new OperationRefusal("artifact-verification-unavailable");
							const identities = await executor.containerIdentities({
								provider: composeExecutable.provider,
								socket: composeExecutable.socket,
								containers: ids,
								signal,
							});
							verifyComposeArtifacts(
								ids,
								composeExecutable.services,
								identities,
								dispatchOptions.serviceImages,
							);
						}
						if (composeTimings)
							composeTimings.ownership = Math.round(
								performance.now() - ownershipStarted,
							);
						if (networkId) {
							if (!executor.networkConnect)
								throw new Error("network-runtime-unavailable");
							const connected = await executor.networkConnect({
								socket: composeExecutable.socket,
								provider: composeExecutable.provider,
								networkId,
								containers: ids,
								signal,
							});
							if (connected.length !== ids.length)
								throw new Error("compose-network-attach-failed");
						}
						signal.throwIfAborted();
						(dispatchOptions?.releaseStartupProject ?? releaseProject)?.();
						releaseProject = undefined;
						const endpoints = Object.entries(frozen.descriptor.endpoints).map(
							([name, url]) => ({ name, url }),
						);
						let endpointsObserved: {
							name: string;
							url: string;
							status: "ready" | "unreachable";
						}[] = endpoints.map((endpoint) => ({
							...endpoint,
							status: "unreachable" as const,
						}));
						let readiness: "ready" | "waiting" | "unknown" = "waiting";
						let readinessSource:
							| "endpoint"
							| "docker-health"
							| "docker-running"
							| "podman-health"
							| "podman-running" = "docker-running";
						const readinessStarted = performance.now();
						const deadline = Math.min(
							Date.now() + composeExecutable.timeoutSec * 1000,
							Date.now() + 60_000,
						);
						let containersAreReady = false;
						for (;;) {
							if (!containersAreReady) {
								const containerState = await executor.containersReady({
									socket: composeExecutable.socket,
									provider: composeExecutable.provider,
									containers: ids,
									signal,
								});
								readiness = containerState.readiness;
								readinessSource = containerState.source;
								if (containerState.readiness === "ready")
									containersAreReady = true;
							}
							if (endpoints.length) {
								readinessSource = "endpoint";
								if (containersAreReady && executor.probeEndpoints) {
									const probed = await executor.probeEndpoints({
										endpoints,
										signal,
									});
									endpointsObserved = endpoints.map((endpoint) => ({
										...endpoint,
										status: probed[endpoint.name] ?? "unreachable",
									}));
									readiness = endpointsObserved.every(
										(endpoint) => endpoint.status === "ready",
									)
										? "ready"
										: "waiting";
								} else if (containersAreReady) {
									// An endpoint was declared but this runtime cannot probe it; running
									// containers are not evidence that the application is ready.
									readiness = "unknown";
								}
							}
							signal.throwIfAborted();
							if (readiness !== "waiting" || Date.now() >= deadline) break;
							await Bun.sleep(250);
						}
						if (composeTimings)
							composeTimings.readiness = Math.round(
								performance.now() - readinessStarted,
							);
						if (readiness === "ready") {
							if (namespace && registrations.length)
								releaseProject = await reserveProject(namespace, signal);
							const verifiedServices: string[] = [];
							for (const { id, binding } of registrations) {
								signal.throwIfAborted();
								try {
									const inspection = await containers.inspect(binding, signal);
									if (
										inspection.status === "present" &&
										matchBorrowedContainer(binding, inspection.document).ready
									)
										verifiedServices.push(id);
								} catch {
									/* Observation failure leaves the service unregistered. */
								}
							}
							signal.throwIfAborted();
							for (const id of verifiedServices)
								try {
									session.installSharedService(
										permit,
										id,
										ids,
										composeExecutable.socket,
										composeExecutable.provider,
									);
								} catch {
									/* Registration failure leaves the service unregistered. */
								}
							pendingSharedStarts.delete(permit.id);
						}
						receipt = {
							status: readiness === "ready" ? "completed" : "starting",
							kind: "compose",
							services: composeExecutable.services,
							containers: owned.map((item) => item.runtimeId),
							readiness,
							readinessSource,
							...(endpoints.length ? { endpoints: endpointsObserved } : {}),
							output: truncate(result.output),
							truncated: result.truncated,
						};
					}
					return finish(receipt);
				} catch (error) {
					if (dispatchOptions?.deferCompletion) throw error;
					const retain =
						effectState.dispatched === true ||
						effectState.uncertain === true ||
						operationEffects.get(permit.id)?.uncertain === true;
					if (!retain)
						try {
							const remaining = session
								.releaseOwned(frozen.intent.app, cwd)
								.filter((item) => item.operation === permit.id);
							if (!remaining.length)
								session.releaseSharedLeases(
									frozen.intent.app,
									sharedServiceIds,
									cwd,
									permit.id,
								);
						} catch {
							/* Retain leases for inspection. */
						}
					try {
						session.complete(
							permit,
							JSON.stringify({
								...(error instanceof OperationRefusal &&
								isDiagnosticRefusal(error.code)
									? { failureCode: error.code }
									: {}),
								error: retain
									? "Execution became uncertain; inspect the original operation and any created resources. No automatic resend."
									: "Execution failed before runtime effects; no cleanup is implied.",
							}),
							retain,
						);
					} catch {
						/* Retain the interrupted issuance for inspection. */
					}
				} finally {
					if (!dispatchOptions?.deferCompletion)
						pendingSharedStarts.delete(permit.id);
					releaseProject?.();
				}
			};
			type FrozenLaunch = {
				intent: {
					app: string;
					target: string;
					repository?: string;
					worktree?: string;
					replace?: boolean;
					rebuild?: true;
				};
				workspace: { directory: string };
				notificationCheckout: NotificationCheckout | null;
				executionWorkspace: string;
				repositoryHead: string;
				dependencies: { dependencies: FrozenDependency[] } | null;
				launch: {
					reuse?: { program: string; epoch: string };
					prepare?: {
						target: string;
						descriptor: {
							action: "build" | "test" | "run";
							executable: Executable;
							prerequisites: {
								app: string;
								target: string;
								executable: Executable;
							}[];
							endpoints: Record<string, string>;
							endpointServices: Record<string, string>;
						};
					};
					parallelBuilds: boolean;
					builds: {
						output: string;
						target: string;
						descriptor: {
							action: "build" | "test" | "run";
							executable: Executable;
							prerequisites: {
								app: string;
								target: string;
								executable: Executable;
							}[];
							endpoints: Record<string, string>;
							endpointServices: Record<string, string>;
						};
					}[];
					run: {
						target: string;
						descriptor: {
							action: "build" | "test" | "run";
							executable: Executable;
							prerequisites: {
								app: string;
								target: string;
								executable: Executable;
							}[];
							endpoints: Record<string, string>;
							endpointServices: Record<string, string>;
						};
					};
					serviceImages: Record<string, string>;
					imageOutput?: string;
				};
			};
			const launchStep = (
				step: LaunchStepReceipt["step"],
				receipt: ExecutionReceipt,
				started: number,
				outputName?: string,
			): LaunchStepReceipt => ({
				step,
				durationMs: Math.round(performance.now() - started),
				status: receipt.status,
				kind: receipt.kind,
				output: truncate(receipt.output),
				truncated: receipt.truncated,
				...("exitCode" in receipt ? { exitCode: receipt.exitCode } : {}),
				...("image" in receipt ? { image: receipt.image } : {}),
				...("imageId" in receipt && receipt.imageId
					? { imageId: receipt.imageId }
					: {}),
				...("readiness" in receipt
					? {
							readiness: receipt.readiness,
							readinessSource: receipt.readinessSource,
						}
					: {}),
				...("endpoints" in receipt && receipt.endpoints
					? { endpoints: receipt.endpoints }
					: {}),
				...(outputName ? { outputName } : {}),
			});
			const completeLaunch = (
				permit: NonNullable<
					Awaited<ReturnType<typeof session.issue>>["permit"]
				>,
				receipt: LaunchReceipt,
				interrupted: boolean,
			) => {
				const minimal = JSON.stringify({
					status: receipt.status,
					kind: "launch",
					steps: [],
					composeTimingsMs: receipt.composeTimingsMs,
					artifacts: receipt.artifacts,
					provenance: receipt.provenance,
					isolation: receipt.isolation,
					...(receipt.failure ? { failure: receipt.failure } : {}),
					replaced: receipt.replaced,
					...(interrupted ? { inspectionRequired: true } : {}),
				});
				for (const text of [launchReceiptText(receipt), minimal]) {
					try {
						session.complete(permit, text, interrupted);
						if (!interrupted && receipt.status === "completed")
							observeRuntime(permit.id);
						return true;
					} catch {
						/* Try the smaller terminal receipt. */
					}
				}
				return false;
			};
			const launchReuse = (frozen: FrozenLaunch, signal: AbortSignal) => {
				const { reuse, prepare, builds, run, imageOutput, serviceImages } =
					frozen.launch;
				const runtime = run.descriptor.executable;
				const checkout = frozen.notificationCheckout;
				const readKey = executor.launchEquivalenceKey;
				const inspectImage = executor.dockerImageId;
				const preparation = prepare?.descriptor.executable;
				if (
					!reuse ||
					reuse.epoch !== launchReuseEpoch ||
					!checkout ||
					!readKey ||
					!inspectImage ||
					!executor.containerIdentities ||
					(runtime.kind !== "container-run" && runtime.kind !== "compose") ||
					runtime.provider !== "docker" ||
					Object.keys(runtime.envRefs).length ||
					(preparation &&
						(preparation.kind !== "command" ||
							Object.keys(preparation.envRefs).length > 0))
				)
					return;
				if (runtime.kind === "compose") {
					const boundOutputs = new Set(Object.values(serviceImages));
					if (
						!boundOutputs.size ||
						!builds.every((build) => boundOutputs.has(build.output))
					)
						return;
				} else if (!imageOutput || Object.keys(runtime.env).length) {
					return;
				}
				const executables = builds.flatMap(({ descriptor }) => {
					const build = descriptor.executable;
					return build.kind === "docker-build" &&
						build.provider === "docker" &&
						build.socket === runtime.socket &&
						build.secrets.length === 0
						? [build]
						: [];
				});
				if (executables.length !== builds.length) return;
				const isCurrent = () =>
					reuse.epoch === launchReuseEpoch && !signal.aborted;
				return {
					slot: JSON.stringify([
						principal,
						scopeId,
						frozen.intent.app,
						frozen.intent.target,
						checkout.workspace,
						checkout.repositoryIdentity,
						frozen.executionWorkspace,
						runtime.kind,
						runtime.socket,
					]),
					executables,
					isCurrent,
					async key() {
						if (
							!isCurrent() ||
							!currentNotificationCheckout(frozen.workspace.directory, checkout)
						)
							return null;
						try {
							const key = await readKey({
								program: reuse.program,
								cwd: frozen.executionWorkspace,
								signal,
							});
							return isCurrent() && key && isLaunchDigest(key) ? key : null;
						} catch {
							return null;
						}
					},
					async verify(imageIds: readonly string[]) {
						if (
							!isCurrent() ||
							imageIds.length !== builds.length ||
							!imageIds.every(isLaunchDigest)
						)
							return false;
						try {
							const actual = await Promise.all(
								imageIds.map((imageId) =>
									inspectImage({ socket: runtime.socket, imageId, signal }),
								),
							);
							return (
								isCurrent() &&
								actual.every((id, index) => id === imageIds[index])
							);
						} catch {
							return false;
						}
					},
				};
			};
			const dispatchLaunch = async (
				permit: NonNullable<
					Awaited<ReturnType<typeof session.issue>>["permit"]
				>,
				frozen: FrozenLaunch,
				signal: AbortSignal,
				releaseProject?: () => void,
			) => {
				const cwd = frozen.executionWorkspace;
				const namespace = projectNamespaceKey(
					frozen.launch.run.descriptor.executable,
				);
				const steps: LaunchStepReceipt[] = [];
				const composeTimingsMs: ComposeLaunchTimingsMs = {};
				const artifacts: LaunchReceipt["artifacts"][number][] = [];
				const artifactByOutput = new Map<string, string>();
				let enteredRun = false;
				let startupProjectReleased = false;
				let buildEvidenceCertain = true;
				let failedStep: "prepare" | "build" | "run" = "run";
				let failureCode: string | undefined;
				const errorCode = (error: unknown) => {
					if (signal.aborted) return "cancelled";
					if (failureCode) return failureCode;
					if (error instanceof OperationRefusal) return error.code;
					if (error instanceof Error && error.name === "AbortError")
						return "cancelled";
					return "launch-failed";
				};
				const fail = async (codeOrError?: string | unknown): Promise<never> => {
					if (typeof codeOrError === "string") failureCode = codeOrError;
					throw codeOrError instanceof Error
						? codeOrError
						: new OperationRefusal("artifact-unavailable");
				};
				const buildArtifacts = async () => {
					if (frozen.launch.prepare) {
						failedStep = "prepare";
						const prepare = frozen.launch.prepare;
						const started = performance.now();
						startLiveStep(permit.id, "prepare");
						const result = await dispatch(
							permit,
							{
								intent: frozen.intent,
								descriptor: prepare.descriptor,
								dependencies: null,
							},
							cwd,
							signal,
							{ deferCompletion: true, privateBuild: true },
						);
						if (!result) throw new OperationRefusal("launch-unavailable");
						if ("timedOut" in result && result.timedOut)
							buildEvidenceCertain = false;
						finishLiveStep(
							permit.id,
							"prepare",
							result.status === "failed" ? "failed" : "completed",
						);
						steps.push(launchStep("prepare", result, started));
						if (result.status === "failed") await fail("prepare-failed");
					}
					failedStep = "build";
					const builds = frozen.launch.builds;
					if (builds.length) startLiveStep(permit.id, "build");
					const outcomes: {
						step?: LaunchStepReceipt;
						artifact?: ReturnType<typeof launchArtifact>;
					}[] = [];
					let nextBuild = 0;
					let buildFailure: { error: unknown; code?: string } | undefined;
					const worker = async () => {
						while (!buildFailure && !signal.aborted) {
							const index = nextBuild++;
							const build = builds[index];
							if (!build) return;
							const outcome: (typeof outcomes)[number] = {};
							let code: string | undefined;
							outcomes[index] = outcome;
							const started = performance.now();
							try {
								const result = await dispatch(
									permit,
									{
										intent: frozen.intent,
										descriptor: build.descriptor,
										dependencies: null,
									},
									cwd,
									signal,
									{
										deferCompletion: true,
										privateBuild: true,
										buildOutput: build.output,
									},
								);
								if (!result) throw new OperationRefusal("launch-unavailable");
								if ("timedOut" in result && result.timedOut)
									buildEvidenceCertain = false;
								outcome.step = launchStep(
									"build",
									result,
									started,
									build.output,
								);
								if (result.status === "failed") {
									code = "build-failed";
									throw new OperationRefusal("artifact-unavailable");
								}
								outcome.artifact = launchArtifact(result);
							} catch (error) {
								buildFailure ??= { error, ...(code ? { code } : {}) };
							}
						}
					};
					await Promise.all(
						Array.from(
							{
								length: Math.min(
									builds.length,
									frozen.launch.parallelBuilds ? 2 : 1,
								),
							},
							worker,
						),
					);
					for (const [index, outcome] of outcomes.entries()) {
						if (outcome.step) steps.push(outcome.step);
						const build = builds[index];
						if (build && outcome.artifact) {
							artifacts.push({ output: build.output, ...outcome.artifact });
							artifactByOutput.set(build.output, outcome.artifact.imageId);
						}
					}
					if (builds.length)
						finishLiveStep(
							permit.id,
							"build",
							buildFailure ? "failed" : "completed",
						);
					if (buildFailure) {
						failureCode = buildFailure.code;
						throw buildFailure.error;
					}
				};
				try {
					const reuse = launchReuse(frozen, signal);
					const key = await reuse?.key();
					signal.throwIfAborted();
					const proof = reuse && launchImageProofs.get(reuse.slot);
					const hit =
						reuse &&
						key &&
						!frozen.intent.rebuild &&
						proof?.key === key &&
						proof.expiresAt > performance.now() &&
						(await reuse.verify(proof.imageIds)) &&
						key === (await reuse.key()) &&
						reuse.isCurrent() &&
						launchImageProofs.get(reuse.slot) === proof &&
						proof.expiresAt > performance.now()
							? proof
							: undefined;
					signal.throwIfAborted();
					let provenIds: string[] | undefined;
					if (hit && reuse) {
						for (const [index, build] of frozen.launch.builds.entries()) {
							const imageId = hit.imageIds[index];
							const buildExecutable = reuse.executables[index];
							if (!imageId || !buildExecutable)
								throw new OperationRefusal("artifact-unavailable");
							artifacts.push({
								output: build.output,
								image: buildExecutable.image,
								imageId,
								reused: true,
							});
							artifactByOutput.set(build.output, imageId);
						}
					} else {
						if (
							reuse?.isCurrent() &&
							launchImageProofs.get(reuse.slot) === proof
						)
							launchImageProofs.delete(reuse.slot);
						await buildArtifacts();
						if (reuse && key && buildEvidenceCertain && !signal.aborted) {
							const ids = artifacts.map((artifact) => artifact.imageId);
							if ((await reuse.verify(ids)) && key === (await reuse.key()))
								provenIds = ids;
						}
					}
					signal.throwIfAborted();
					const serviceImages = Object.fromEntries(
						Object.entries(frozen.launch.serviceImages).map(
							([service, output]) => {
								const imageId = artifactByOutput.get(output);
								if (!imageId)
									throw new OperationRefusal("artifact-unavailable");
								return [service, imageId];
							},
						),
					);
					const imageOverride = frozen.launch.imageOutput
						? artifactByOutput.get(frozen.launch.imageOutput)
						: undefined;
					if (frozen.launch.imageOutput && !imageOverride)
						throw new OperationRefusal("artifact-unavailable");
					failedStep = "run";
					if (namespace && !releaseProject)
						releaseProject = await reserveProject(namespace, signal);
					signal.throwIfAborted();
					enteredRun = true;
					const started = performance.now();
					startLiveStep(permit.id, "run");
					const runReceipt = await dispatch(
						permit,
						{
							intent: frozen.intent,
							descriptor: frozen.launch.run.descriptor,
							dependencies: frozen.dependencies,
						},
						cwd,
						signal,
						{
							deferCompletion: true,
							composeTimingsMs,
							...(releaseProject
								? {
										releaseStartupProject: () => {
											releaseProject?.();
											releaseProject = undefined;
											startupProjectReleased = true;
										},
									}
								: {}),
							...(Object.keys(serviceImages).length ? { serviceImages } : {}),
							...(imageOverride ? { imageOverride } : {}),
							...(hit && imageOverride ? { noPull: true } : {}),
						},
					);
					if (!runReceipt) throw new OperationRefusal("launch-unavailable");
					finishLiveStep(
						permit.id,
						"run",
						runReceipt.status === "failed" ? "failed" : "completed",
					);
					steps.push(launchStep("run", runReceipt, started));
					const receipt: LaunchReceipt = {
						status: runReceipt.status === "failed" ? "failed" : "completed",
						kind: "launch",
						steps,
						...(Object.keys(composeTimingsMs).length
							? { composeTimingsMs }
							: {}),
						artifacts,
						run: runReceipt,
						...("readiness" in runReceipt
							? {
									readiness:
										runReceipt.readiness === "failed"
											? ("unknown" as const)
											: runReceipt.readiness,
									readinessSource: runReceipt.readinessSource,
								}
							: {}),
						...("endpoints" in runReceipt && runReceipt.endpoints
							? { endpoints: runReceipt.endpoints }
							: {}),
						provenance: {
							repositoryHead: frozen.repositoryHead,
							sourceState: "head-recorded-dirty-source-unknown",
						},
						isolation: {
							state: "not-guaranteed",
							notes: [
								...(frozen.launch.run.descriptor.executable.kind ===
									"compose" &&
								frozen.launch.run.descriptor.executable.sharedProject
									? [
											"The environment-mcp Compose project groups workloads across workspaces; it does not isolate networks or volumes.",
										]
									: []),
								"Fixed host ports and explicit container, volume and external resource names are not rewritten.",
								"Conflicts with unrelated host workloads are not prevented or reported as isolated.",
							],
						},
						replaced: Boolean(frozen.intent.replace),
					};
					if (receipt.status === "failed") {
						const uncertainRun =
							"inspectionRequired" in runReceipt &&
							runReceipt.inspectionRequired === true;
						const cleanup = await cleanupLaunchOwned(
							permit,
							frozen.intent.app,
							cwd,
							AbortSignal.timeout(30_000),
							{ releaseLeases: !uncertainRun },
						).catch(() => undefined);
						const cleanupUncertain =
							cleanup === undefined ||
							cleanup.cleaned !== true ||
							cleanup.remaining > 0 ||
							cleanup.inspectionRequired === true;
						const terminalUncertain = uncertainRun || cleanupUncertain;
						receipt.inspectionRequired = terminalUncertain;
						receipt.failure = {
							step: "run",
							code: terminalUncertain
								? uncertainRun
									? "run-uncertain"
									: "cleanup-failed"
								: "run-failed",
						};
						completeLaunch(permit, receipt, terminalUncertain);
						return;
					}
					if (
						completeLaunch(permit, receipt, false) &&
						reuse &&
						key &&
						provenIds &&
						reuse.isCurrent() &&
						!launchImageProofs.has(reuse.slot)
					) {
						launchImageProofs.set(reuse.slot, {
							key,
							imageIds: provenIds,
							expiresAt: performance.now() + 30 * 60_000,
						});
						if (launchImageProofs.size > 64) {
							const oldest = launchImageProofs.keys().next().value;
							if (oldest !== undefined) launchImageProofs.delete(oldest);
						}
					}
				} catch (error) {
					failRunningLiveSteps(permit.id);
					const effects = operationEffects.get(permit.id);
					const unresolved =
						effects?.uncertain === true ||
						(enteredRun &&
							!startupProjectReleased &&
							effects?.dispatched === true &&
							!(error instanceof ComposeStartupRefusal));
					const cleanup = await (async () => {
						const cleanupSignal = AbortSignal.timeout(30_000);
						if (namespace && startupProjectReleased)
							releaseProject = await reserveProject(namespace, cleanupSignal);
						return cleanupLaunchOwned(
							permit,
							frozen.intent.app,
							cwd,
							cleanupSignal,
							{
								releaseLeases: !unresolved,
							},
						);
					})().catch(() => undefined);
					const cleanupUncertain =
						cleanup === undefined ||
						cleanup.cleaned !== true ||
						cleanup.remaining > 0 ||
						cleanup.inspectionRequired === true;
					const interrupted = unresolved || cleanupUncertain;
					const receipt: LaunchReceipt = {
						status: "failed",
						kind: "launch",
						steps,
						...(Object.keys(composeTimingsMs).length
							? { composeTimingsMs }
							: {}),
						artifacts,
						failure: {
							step: failedStep,
							code: errorCode(error),
						},
						...(!signal.aborted &&
						!failureCode &&
						error instanceof OperationRefusal &&
						isDiagnosticRefusal(error.code)
							? { failureCode: error.code }
							: {}),
						provenance: {
							repositoryHead: frozen.repositoryHead,
							sourceState: "head-recorded-dirty-source-unknown",
						},
						isolation: {
							state: "not-guaranteed",
							notes: [
								"Fixed host ports and explicit container, volume and external resource names are not rewritten.",
								"Conflicts with unrelated host workloads are not prevented or reported as isolated.",
							],
						},
						...(interrupted ? { inspectionRequired: true } : {}),
						replaced: Boolean(frozen.intent.replace),
					};
					completeLaunch(permit, receipt, interrupted);
					return;
				} finally {
					pendingSharedStarts.delete(permit.id);
					releaseProject?.();
				}
			};
			const operationDescriptor = (owned: OwnedResource) => {
				const plan = JSON.parse(session.read(owned.operation).plan) as {
					descriptor?: { executable: Executable };
					launch?: { run?: { descriptor?: { executable: Executable } } };
				};
				const descriptor = plan.launch?.run?.descriptor ?? plan.descriptor;
				if (!descriptor) throw new OperationRefusal("operation-unavailable");
				return descriptor;
			};
			const providerOf = (owned: OwnedResource) => {
				const descriptor = operationDescriptor(owned);
				return descriptor.executable.kind === "compose" ||
					descriptor.executable.kind === "container-run"
					? (descriptor.executable.provider ?? "docker")
					: "docker";
			};
			const socketOf = (owned: OwnedResource) => {
				const descriptor = operationDescriptor(owned);
				if (
					descriptor.executable.kind !== "compose" &&
					descriptor.executable.kind !== "container-run"
				)
					throw new OperationRefusal("operation-unavailable");
				return descriptor.executable.socket;
			};
			const observeRuntime = (operationId: string) => {
				if (shuttingDown || session.sharedServiceOwners([operationId]).length)
					return;
				for (const item of session
					.owned()
					.filter((item) => item.operation === operationId)) {
					if (
						runtimeObservers.has(item.id) ||
						!["process", "container"].includes(item.kind)
					)
						continue;
					const controller = new AbortController();
					const source =
						item.kind === "process" ? "process-exit" : "container-wait";
					const observed =
						item.kind === "process"
							? processHandles
									.get(operationId)
									?.handle.waitForExit?.(controller.signal)
							: executor.waitContainerExit?.({
									provider: providerOf(item),
									socket: socketOf(item),
									container: item.runtimeId,
									signal: controller.signal,
								});
					if (!observed) continue;
					runtimeObservers.set(item.id, controller);
					void observed
						.then((observation) => {
							if (!observation || controller.signal.aborted || shuttingDown)
								return;
							if (item.kind === "process") {
								const entry = processHandles.get(operationId);
								if (entry) {
									const key = instanceKey(
										item.app,
										item.workspace ?? session.scope().workspace.directory,
									);
									if (retainedLogs.size >= 128 && !retainedLogs.has(key))
										retainedLogs.delete(
											retainedLogs.keys().next().value as string,
										);
									retainedLogs.set(key, {
										output: redact(entry.handle.output()),
										retainedAt: Date.now(),
									});
								}
							}
							const event = session.recordRuntimeExit(item.id, {
								...observation,
								source,
								requested: runtimeStops.has(item.id),
							});
							if (event)
								options.onEvent?.(
									{
										type: "status",
										repository: event.repository,
									},
									event.scope,
								);
						})
						.catch(() => {
							// Observer/transport failure is unknown, not an application exit.
						})
						.finally(() => runtimeObservers.delete(item.id));
				}
			};
			async function cleanupLaunchOwned(
				permit: NonNullable<
					Awaited<ReturnType<typeof session.issue>>["permit"]
				>,
				app: string,
				cwd: string,
				signal: AbortSignal,
				cleanupOptions?: { releaseLeases?: boolean },
			) {
				const owned = session
					.releaseOwned(app, cwd)
					.filter((item) => item.operation === permit.id);
				const effects = operationEffects.get(permit.id);
				const effectsUncertain =
					effects?.uncertain === true ||
					(effects?.dispatched === true && owned.length === 0);
				const confirmed: string[] = [];
				const containers = owned.filter((item) => item.kind === "container");
				if (containers.length) {
					const first = containers[0];
					if (first)
						try {
							const stopped = await executor.stopContainers({
								containers: containers.map((item) => item.runtimeId),
								socket: socketOf(first),
								provider: providerOf(first),
								signal,
							});
							for (const item of containers)
								if (stopped.includes(item.runtimeId)) confirmed.push(item.id);
						} catch {
							/* Retained containers remain inspection-only. */
						}
				}
				for (const item of owned.filter((entry) => entry.kind === "process")) {
					const entry = processHandles.get(item.operation);
					if (!entry) continue;
					try {
						if (await entry.handle.stop()) {
							entry.telemetry?.close();
							processHandles.delete(item.operation);
							confirmed.push(item.id);
						}
					} catch {
						/* Retained process identity remains inspection-only. */
					}
				}
				if (confirmed.length) session.confirmReleased(confirmed);
				const remaining = session
					.releaseOwned(app, cwd)
					.filter((item) => item.operation === permit.id);
				if (remaining.length)
					return {
						cleaned: false,
						remaining: remaining.length,
						leasesReleased: false,
					};
				if (cleanupOptions?.releaseLeases === false || effectsUncertain) {
					closeTelemetryOwn(instanceKey(app, cwd), permit.id);
					return {
						cleaned: false,
						remaining: 0,
						leasesReleased: false,
						inspectionRequired: true,
					};
				}
				const released = session.releaseSharedLeases(
					app,
					undefined,
					cwd,
					permit.id,
				);
				for (const service of released)
					try {
						await cleanupShared(service, signal);
					} catch {
						/* Shared-service last-release cleanup remains inspection-only. */
					}
				closeTelemetryOwn(instanceKey(app, cwd), permit.id);
				return {
					cleaned: true,
					remaining: 0,
					leasesReleased: true,
					sharedServices: released.length,
				};
			}
			return {
				async admit(
					requestId: string,
					rawIntent: unknown,
					signal: AbortSignal,
				) {
					if (shuttingDown) throw new OperationRefusal("operation-unavailable");
					const admissionDone = trackAdmission();
					try {
						const intent = executionIntentSchema.parse(rawIntent);
						const identity = JSON.stringify({ kind: "executable", ...intent });
						const previous = session.find(requestId, identity);
						if (previous) return operationView(previous, journal.host);
						const scope = session.scope(true);
						if (
							intent.repository &&
							intent.repository !== scope.workspace.directory
						)
							throw new OperationRefusal("repository-unauthorized");
						const app = manifest.apps.find(
							(app) =>
								app.id === intent.app &&
								app.repository === scope.workspace.directory,
						);
						const target = app?.targets.find(
							(target) => target.id === intent.target,
						);
						if (!app || !target?.executable)
							throw new OperationRefusal("operation-unavailable");
						const prerequisites = target.prerequisites.map((prerequisite) => {
							const prerequisiteApp = manifest.apps.find(
								(app) => app.id === prerequisite.app,
							);
							const prerequisiteTarget = prerequisiteApp?.targets.find(
								(candidate) => candidate.id === prerequisite.target,
							);
							if (prerequisiteTarget?.executable?.kind !== "network-only")
								throw new OperationRefusal("operation-unavailable");
							return {
								...prerequisite,
								executable: prerequisiteTarget.executable,
							};
						});
						const descriptor = executionDescriptorSchema.parse({
							action: target.action,
							executable: target.executable,
							prerequisites,
							endpoints: target.endpoints,
							endpointServices: target.endpointServices,
						});
						if (Object.keys(target.serviceImages).length || target.imageOutput)
							throw new OperationRefusal("artifact-binding-required");
						const worktree = intent.worktree
							? resolveWorktreeContext(app.repository, intent.worktree)
							: undefined;
						const selectedCheckout = captureNotificationCheckout(
							scope.workspace.directory,
							worktree?.root ?? scope.workspace.directory,
						);
						if (worktree) {
							if (descriptor.executable.kind === "network-only")
								throw new OperationRefusal("worktree-unsupported");
							rewriteWorktreeExecutable(
								descriptor.executable,
								app.repository,
								worktree.directory,
							);
						}
						if (
							descriptor.executable.kind === "compose" &&
							descriptor.executable.file
						) {
							// Trusted configuration may place a compose file outside the
							// repository (v1 keeps them under its config root). Freeze the
							// canonical path so a symlink swap cannot redirect dispatch.
							const file = fs.realpathSync(descriptor.executable.file);
							if (!fs.lstatSync(file).isFile())
								throw new OperationRefusal("operation-unavailable");
							descriptor.executable.file = file;
						}
						ensureSecrets(descriptor.executable);
						for (const prerequisite of descriptor.prerequisites)
							ensureSecrets(prerequisite.executable);
						if (descriptor.executable.kind === "helm-release")
							verifyHelmChart(
								descriptor.executable.chart,
								descriptor.executable.chartDigest,
							);
						const admissionWorkspace =
							worktree?.directory ?? scope.workspace.directory;
						const directRuntimeStart =
							descriptor.action === "run" &&
							[
								"compose",
								"container-run",
								"process",
								"helm-release",
								"network-only",
							].includes(descriptor.executable.kind);
						let pendingKey: string | undefined;
						let pendingAdmission: string | undefined;
						if (directRuntimeStart) {
							if (
								liveOwnedForInstance(
									app.id,
									admissionWorkspace,
									descriptor.executable,
								).length
							)
								throw new OperationRefusal("operation-in-progress");
							pendingKey = transitionKey(app.id, admissionWorkspace);
							pendingAdmission = reserveAdmission(pendingKey, {
								workspace: normalizeInstance(app.id, admissionWorkspace),
								scope: scopeId,
							});
						} else {
							/* Pure build/test work has no runtime instance to serialize, but
							 * retirement, scope-busy and shutdown must still see it before the
							 * journal record exists. A unique key exposes the pending fact
							 * without blocking an equivalent build. */
							pendingKey = `pending\0${randomUUID()}`;
							pendingAdmission = reserveAdmission(pendingKey, {
								workspace: normalizeInstance(app.id, admissionWorkspace),
								scope: scopeId,
							});
						}
						try {
							if (
								descriptor.executable.kind === "compose" &&
								descriptor.executable.networkFrom
							) {
								const networkFrom = descriptor.executable.networkFrom;
								const configuredPrerequisite = descriptor.prerequisites.some(
									(prerequisite) =>
										prerequisite.app === networkFrom.app &&
										prerequisite.target === networkFrom.target &&
										prerequisite.executable.kind === "network-only",
								);
								if (!executor.networkInspect)
									throw new OperationRefusal(
										"network-prerequisite-unavailable",
									);
								let network:
									| Awaited<
											ReturnType<NonNullable<ExecutionPort["networkInspect"]>>
									  >
									| undefined;
								try {
									network = await executor.networkInspect({
										socket: descriptor.executable.socket,
										provider: descriptor.executable.provider,
										name: networkFrom.network,
										signal,
									});
								} catch {
									throw new OperationRefusal(
										"network-prerequisite-unavailable",
									);
								}
								if (
									network &&
									(network.name !== networkFrom.network ||
										network.labels["environment-mcp-app"] !== networkFrom.app ||
										network.labels["environment-mcp-target"] !==
											networkFrom.target)
								)
									throw new OperationRefusal(
										"network-prerequisite-unavailable",
									);
								if (!network && !configuredPrerequisite)
									throw new OperationRefusal(
										"network-prerequisite-unavailable",
									);
							}
							const head = await gitHead(
								worktree?.directory ?? scope.workspace.directory,
							);
							signal.throwIfAborted();
							let dependencies: unknown = null;
							if (target.dependsOn.length) {
								const bindings = createDependencyBindingService(
									manifest,
									scope.workspace.directory,
									containers,
								);
								dependencies = JSON.parse(
									(await bindings.prepare(intent.app, intent.target, signal))
										.plan,
								);
								signal.throwIfAborted();
							}
							if (shuttingDown)
								throw new OperationRefusal("operation-unavailable");
							const plan = JSON.stringify({
								kind: "executable",
								scope: scope.id,
								principal,
								workspace: scope.workspace,
								...(worktree ? { executionWorkspace: worktree.directory } : {}),
								notificationCheckout: currentNotificationCheckout(
									scope.workspace.directory,
									selectedCheckout,
								),
								intent,
								descriptor,
								dependencies,
								repositoryHead: head,
								authority:
									"Execute exactly this configured command or Compose project. Only resources created by this issuance may enter cleanup; borrowed dependencies and volumes grant no cleanup authority. Nonzero exits are failures, not successful verification. Cancellation is not rollback of server-side effects.",
							});
							const operation = session.admit(
								requestId,
								identity,
								plan,
								"executable",
							);
							if (pendingKey && pendingAdmission) {
								if (directRuntimeStart)
									commitAdmission(pendingKey, pendingAdmission, operation.id);
								else releaseAdmission(pendingKey, pendingAdmission);
							}
							return operationView(operation, journal.host);
						} catch (error) {
							if (pendingKey && pendingAdmission)
								releaseAdmission(pendingKey, pendingAdmission);
							throw error;
						}
					} finally {
						admissionDone();
					}
				},
				async executeIntent(
					requestId: string,
					rawIntent: unknown,
					signal: AbortSignal,
				) {
					const admitted = await this.admit(requestId, rawIntent, signal);
					if (admitted.state === "approved")
						return this.execute(admitted.id, signal);
					const operation = session.read(admitted.id);
					const receipt = operation.result
						? (JSON.parse(operation.result) as ExecutionReceipt)
						: null;
					return {
						operation: operationView(operation, journal.host),
						receipt,
					};
				},
				read(
					id: string,
					progressOffset = 0,
				): ReturnType<typeof operationView> & {
					progress?: {
						offset: number;
						text: string;
						reset?: boolean;
						steps?: {
							step: "prepare" | "build" | "run";
							status: "running" | "completed" | "failed";
							durationMs: number;
						}[];
					};
				} {
					const view = operationView(session.read(id), journal.host);
					const current = liveOutput.get(id);
					const liveSteps = liveLaunchSteps.get(id);
					const progressSteps = liveSteps?.length
						? {
								steps: liveSteps.map((item) => ({
									step: item.step,
									status: item.status,
									durationMs: Math.max(
										0,
										Math.round(
											(item.finishedAt ?? performance.now()) - item.startedAt,
										),
									),
								})),
							}
						: {};
					if (!current || current.total === 0) {
						if (!liveSteps?.length) return view;
						return {
							...view,
							progress: { offset: 0, text: "", ...progressSteps },
						};
					}
					const chunkLimit = 64 * 1024;
					const requested =
						Number.isFinite(progressOffset) && progressOffset > 0
							? Math.floor(progressOffset)
							: 0;
					const base = current.total - current.text.length;
					if (requested < base)
						return {
							...view,
							progress: {
								offset: current.total,
								text: current.text.slice(-chunkLimit),
								reset: true,
								...progressSteps,
							},
						};
					const offset = Math.min(requested, current.total);
					const start = offset - base;
					const text = current.text.slice(start, start + chunkLimit);
					return {
						...view,
						progress: { offset: offset + text.length, text, ...progressSteps },
					};
				},
				history(offset = 0, limit = 20, repository?: string) {
					requireRepository(repository);
					return session.history(offset, limit);
				},
				sharedServices() {
					return session.sharedServices();
				},
				sharedService(service: string) {
					return session.sharedService(service);
				},
				inspectInspection(id: string) {
					return journal.inspectInspection(principal, id);
				},
				resolveInspection(id: string, confirm: string) {
					return journal.resolveInspection(principal, id, confirm);
				},
				isBusy(filter?: ExecutionBusyFilter) {
					if (filter?.repository) {
						const repository = session.scope().workspace.directory;
						if (filter.repository !== repository) {
							try {
								resolveWorktreeContext(repository, filter.repository);
							} catch {
								return false;
							}
						}
					}
					return (
						[...runs.values()].some(
							(run) => filter?.app === undefined || run.app === filter.app,
						) ||
						[...instanceTransitions.entries()].some(
							([key, transition]) =>
								transition.scope === scopeId &&
								(filter?.app === undefined || key.endsWith(`\0${filter.app}`)),
						)
					);
				},
				hasInstance(app: string, workspace?: string) {
					try {
						if (selectInstance(app, workspace).owned.length) return true;
					} catch {
						return true;
					}
					return session
						.sharedServices()
						.some(
							(service) =>
								service.state !== "released" &&
								service.leases.some(
									(lease) =>
										lease.scope === scopeId &&
										lease.app === app &&
										(workspace === undefined ||
											instanceMatches(app, lease.workspace, workspace)),
								),
						);
				},
				status(repository?: string) {
					requireRepository(repository);
					const scope = session.scope();
					return {
						scope: {
							id: scope.id,
							state: scope.state,
							revision: scope.revision,
						},
						owned: session.owned().map((owned) => ({
							id: owned.id,
							app: owned.app,
							kind: owned.kind,
							runtimeId: owned.runtimeId,
							createdAt: owned.createdAt,
							...(owned.workspace
								? { workspace: owned.workspace, instance: owned.workspace }
								: {}),
						})),
						authority:
							"Observation only; borrowed dependencies are absent from this list and are never stopped here.",
					};
				},
				async workloads(
					workspace: string,
					signal: AbortSignal,
					appFamily = false,
				): Promise<OwnedWorkloads> {
					return (
						await this.stageWorkloads(
							workspace,
							signal,
							ownedWorkloadLimit,
							undefined,
							appFamily,
						)
					).snapshot();
				},
				async stageWorkloads(
					workspace: string,
					signal: AbortSignal,
					limit = ownedWorkloadLimit,
					resolvedDirectory?: string,
					appFamily = false,
				): Promise<{
					count: number;
					truncated: boolean;
					snapshot(): OwnedWorkloads;
				}> {
					signal.throwIfAborted();
					const repository = session.scope().workspace.directory;
					// The multi-repository adapter resolves each authorized repository
					// once and reuses that exact directory across its retained scopes.
					const directory =
						resolvedDirectory ??
						resolveWorktreeContext(repository, workspace, {
							requireAppDirectory: !appFamily,
						}).directory;
					const worktreePrefix = appFamily
						? path.relative(workspace, directory)
						: "";
					const worktreeParents = worktreePrefix
						? worktreePrefix.split(path.sep).map(() => "..")
						: [];
					const apps = appFamily
						? new Set(
								manifest.apps
									.filter((app) => app.repository === repository)
									.map((app) => app.id),
							)
						: undefined;
					if (apps?.size === 0)
						return {
							count: 0,
							truncated: false,
							snapshot: () => ({
								workloads: [],
								truncated: false,
								note: "workspace-not-managed",
							}),
						};
					const owned = session.owned().filter(
						(
							item,
						): item is OwnedResource & {
							kind: OwnedWorkload["kind"];
							workspace: string;
						} =>
							typeof item.workspace === "string" &&
							(apps ? apps.has(item.app) : item.workspace === directory) &&
							(item.kind === "process" ||
								item.kind === "container" ||
								item.kind === "helm-release"),
					);
					const shared = new Set(
						session
							.sharedServiceOwners(owned.map((item) => item.operation))
							.map((item) => item.operation),
					);
					const readOperationCache = new Map<
						string,
						ReturnType<typeof session.read> | null
					>();
					const cachedRead = (operationId: string) => {
						if (readOperationCache.has(operationId))
							return readOperationCache.get(operationId) ?? undefined;
						try {
							const op = session.read(operationId);
							readOperationCache.set(operationId, op);
							return op;
						} catch {
							readOperationCache.set(operationId, null);
							return undefined;
						}
					};
					const candidates = owned
						.filter((item) => {
							if (shared.has(item.operation)) return false;
							// Use the same frozen app/target as registration, including
							// while startup has claimed containers but not registered them.
							const op = cachedRead(item.operation);
							if (!op) return false;
							const subject = operationSubject(op);
							return (
								subject &&
								!manifest.services.some(
									({ binding }) =>
										binding?.start?.app === subject.app &&
										binding.start.target === subject.target,
								)
							);
						})
						.sort((a, b) => b.createdAt - a.createdAt);
					const selected = candidates.slice(0, limit);
					const truncated = candidates.length > limit;
					if (!selected.length)
						return {
							count: 0,
							truncated,
							snapshot: () => ({ workloads: [], truncated }),
						};
					const containerReadyBatchSymbol = Symbol.for(
						"environment-mcp.containersReadyByContainer",
					);
					type ContainerReadyObservation = Awaited<
						ReturnType<ExecutionPort["containersReady"]>
					>;
					const containerGroups = new Map<
						string,
						{
							provider: "docker" | "podman";
							socket: string;
							runtimeIds: Set<string>;
						}
					>();
					const resolvedRows: (OwnedWorkload | undefined)[] = selected.map(
						(item) => {
							const row: OwnedWorkload = {
								app: item.app,
								operationId: item.operation,
								...(appFamily
									? {
											worktree: {
												directory: path.resolve(
													item.workspace,
													...worktreeParents,
												),
												main: item.workspace === repository,
											},
										}
									: {}),
								kind: item.kind,
								state: "unknown",
							};
							signal.throwIfAborted();
							const operation = cachedRead(item.operation);
							if (!operation) return row;
							if (
								operation.runtimeExits?.some(
									(exit) => exit.resourceId === item.id,
								)
							)
								return { ...row, state: "exited", source: "retained-exit" };
							if (operation.host !== journal.host) return row;
							if (item.kind === "process") {
								const handle = processHandles.get(item.operation)?.handle;
								return handle && item.runtimeId === `pid:${handle.pid}`
									? {
											...row,
											state: handle.exited() ? "exited" : "running",
											source: "process",
										}
									: row;
							}
							if (
								item.kind !== "container" ||
								!/^[0-9a-f]{64}$/.test(item.runtimeId)
							)
								return row;
							try {
								const provider = providerOf(item);
								const socket = socketOf(item);
								const key = `${provider}\0${socket}`;
								let group = containerGroups.get(key);
								if (!group) {
									group = { provider, socket, runtimeIds: new Set() };
									containerGroups.set(key, group);
								}
								group.runtimeIds.add(item.runtimeId);
								return undefined;
							} catch {
								return row;
							}
						},
					);
					const observedContainers = new Map<
						string,
						ContainerReadyObservation
					>();
					await Promise.all(
						[...containerGroups.entries()].map(async ([key, group]) => {
							signal.throwIfAborted();
							const ids = [...group.runtimeIds];
							try {
								const result = await executor.containersReady({
									containers: ids,
									includeService: true,
									provider: group.provider,
									socket: group.socket,
									signal,
								});
								const byContainer = (result as Record<symbol, unknown>)[
									containerReadyBatchSymbol
								] as Record<string, ContainerReadyObservation> | undefined;
								if (byContainer) {
									for (const id of ids) {
										const entry = byContainer[id];
										if (entry) observedContainers.set(`${key}\0${id}`, entry);
									}
									return;
								}
								if (ids.length > 1) {
									await Promise.all(
										ids.map(async (id) => {
											try {
												const single = await executor.containersReady({
													containers: [id],
													includeService: true,
													provider: group.provider,
													socket: group.socket,
													signal,
												});
												observedContainers.set(`${key}\0${id}`, single);
											} catch {
												/* Unavailable evidence remains unknown. */
											}
										}),
									);
									return;
								}
								for (const id of ids)
									observedContainers.set(`${key}\0${id}`, result);
							} catch {
								/* Unavailable evidence is not an exit or running observation. */
							}
						}),
					);
					const workloads: OwnedWorkload[] = selected.map((item, index) => {
						const preset = resolvedRows[index];
						if (preset) return preset;
						const row: OwnedWorkload = {
							app: item.app,
							operationId: item.operation,
							...(appFamily
								? {
										worktree: {
											directory: path.resolve(
												item.workspace,
												...worktreeParents,
											),
											main: item.workspace === repository,
										},
									}
								: {}),
							kind: item.kind,
							state: "unknown",
						};
						try {
							const provider = providerOf(item);
							const socket = socketOf(item);
							const observed = observedContainers.get(
								`${provider}\0${socket}\0${item.runtimeId}`,
							);
							if (!observed) return row;
							const { readiness, source, service } = observed;
							if (service && workloadServiceName.test(service))
								row.service = service;
							if (
								source === `${provider}-health` &&
								(readiness === "ready" || readiness === "waiting")
							)
								return {
									...row,
									state: "running",
									source,
									engineHealth: readiness,
								};
							if (source === `${provider}-running` && readiness === "ready")
								return { ...row, state: "running", source };
							if (source === `${provider}-running` && readiness === "waiting")
								return { ...row, state: "exited", source };
						} catch {
							/* Unavailable evidence is not an exit or running observation. */
						}
						return row;
					});
					return {
						count: selected.length,
						truncated,
						snapshot() {
							signal.throwIfAborted();
							const stillOwned = new Set(
								session.owned().map((item) => item.id),
							);
							const nowShared = new Set(
								session
									.sharedServiceOwners(selected.map((item) => item.operation))
									.map((item) => item.operation),
							);
							const snapshotReadCache = new Map<
								string,
								ReturnType<typeof session.read> | null
							>();
							const readSnapshotOp = (operationId: string) => {
								if (snapshotReadCache.has(operationId))
									return snapshotReadCache.get(operationId) ?? undefined;
								try {
									const op = session.read(operationId);
									snapshotReadCache.set(operationId, op);
									return op;
								} catch {
									snapshotReadCache.set(operationId, null);
									return undefined;
								}
							};
							return {
								workloads: workloads.flatMap((row, i) => {
									const item = selected[i];
									if (
										!item ||
										!stillOwned.has(item.id) ||
										nowShared.has(row.operationId)
									)
										return [];
									const op = readSnapshotOp(item.operation);
									if (!op) {
										return [
											{
												app: row.app,
												...(row.worktree ? { worktree: row.worktree } : {}),
												operationId: row.operationId,
												kind: row.kind,
												state: "unknown",
											},
										];
									}
									if (
										op.runtimeExits?.some((exit) => exit.resourceId === item.id)
									) {
										return [
											{
												app: row.app,
												...(row.worktree ? { worktree: row.worktree } : {}),
												operationId: row.operationId,
												kind: row.kind,
												state: "exited",
												source: "retained-exit",
											},
										];
									}
									return [row];
								}),
								truncated,
							};
						},
					};
				},
				async execute(id: string, signal: AbortSignal) {
					if (shuttingDown) throw new OperationRefusal("operation-unavailable");
					const operation = session.read(id);
					if (
						operation.kind !== "executable" ||
						operation.state !== "approved" ||
						operation.host !== journal.host
					)
						return {
							operation: operationView(operation, journal.host),
							receipt: null,
						};
					const stored = JSON.parse(operation.plan) as {
						intent: { app: string; target: string; worktree?: string };
						executionWorkspace?: string;
						descriptor: {
							action: "build" | "test" | "run";
							executable: Executable;
							prerequisites?: {
								app: string;
								target: string;
								executable: Executable;
							}[];
							endpoints?: Record<string, string>;
							endpointServices?: Record<string, string>;
						};
						dependencies: { dependencies: FrozenDependency[] } | null;
					};
					const frozen = {
						...stored,
						descriptor: {
							...stored.descriptor,
							prerequisites: stored.descriptor.prerequisites ?? [],
							endpoints: stored.descriptor.endpoints ?? {},
							endpointServices: stored.descriptor.endpointServices ?? {},
						},
					};
					const scope = session.scope(true);
					const admissionDone = trackAdmission();
					try {
						if (shuttingDown)
							throw new OperationRefusal("operation-unavailable");
						if (frozen.dependencies)
							await revalidateFrozen(
								manifest,
								frozen.dependencies.dependencies,
								containers,
								signal,
							);
						signal.throwIfAborted();
					} finally {
						admissionDone();
					}
					if (runs.has(id)) throw new OperationRefusal("operation-unavailable");
					const repository = scope.workspace.directory;
					const executionWorkspace = stored.executionWorkspace ?? repository;
					const runtimeStart =
						frozen.descriptor.action === "run" &&
						[
							"compose",
							"container-run",
							"process",
							"helm-release",
							"network-only",
						].includes(frozen.descriptor.executable.kind);
					if (
						runtimeStart &&
						liveOwnedForInstance(
							stored.intent.app,
							executionWorkspace,
							frozen.descriptor.executable,
						).some((item) => item.operation !== id)
					)
						throw new OperationRefusal("operation-in-progress");
					const arbiterKey = runtimeStart
						? transitionKey(stored.intent.app, executionWorkspace)
						: undefined;
					const invocation = arbiterKey
						? acquireInvocation(arbiterKey, id, {
								workspace: normalizeInstance(
									stored.intent.app,
									executionWorkspace,
								),
								scope: scopeId,
							})
						: undefined;
					if (shuttingDown) {
						if (arbiterKey && invocation)
							releaseInvocation(arbiterKey, id, invocation);
						throw new OperationRefusal("operation-unavailable");
					}
					let issued: ReturnType<typeof session.issue>;
					try {
						issued = session.issue(id, operation);
					} catch (error) {
						if (arbiterKey && invocation)
							releaseInvocation(arbiterKey, id, invocation);
						throw error;
					}
					const permit = issued.permit;
					if (!permit) {
						if (arbiterKey && invocation)
							releaseInvocation(arbiterKey, id, invocation);
						throw new OperationRefusal("operation-unavailable");
					}
					const controller = new AbortController();
					options.onEvent?.({
						type: "operation",
						repository,
						operationId: id,
					});
					options.onEvent?.({ type: "status", repository });
					const promise = dispatch(
						permit,
						frozen,
						executionWorkspace,
						controller.signal,
						{
							privateBuild: executionWorkspace !== repository,
						},
					).finally(() => {
						if (arbiterKey && invocation)
							releaseInvocation(arbiterKey, id, invocation);
						operationEffects.delete(id);
						if (runs.get(id)?.controller === controller) runs.delete(id);
						liveOutput.delete(id);
						options.onEvent?.({
							type: "operation",
							repository,
							operationId: id,
						});
						options.onEvent?.({ type: "status", repository });
						options.onEvent?.({ type: "git", repository });
						options.onEvent?.({ type: "services", repository });
					});
					runs.set(id, { controller, promise, app: frozen.intent.app });
					return {
						operation: operationView(issued.operation, journal.host),
						receipt: null,
					};
				},
				async executeLaunch(id: string, signal: AbortSignal) {
					if (shuttingDown) throw new OperationRefusal("operation-unavailable");
					const operation = session.read(id);
					if (
						operation.kind !== "launch" ||
						operation.state !== "approved" ||
						operation.host !== journal.host
					)
						return {
							operation: operationView(operation, journal.host),
							receipt: operation.result
								? (JSON.parse(operation.result) as LaunchReceipt)
								: null,
						};
					const stored = JSON.parse(operation.plan) as FrozenLaunch;
					const runExecutable = stored.launch.run.descriptor.executable;
					if (
						runExecutable.kind === "compose" &&
						runExecutable.provider === "podman"
					)
						throw new OperationRefusal("launch-unavailable");
					const scope = session.scope(true);
					const arbiterKey = transitionKey(
						stored.intent.app,
						stored.executionWorkspace,
					);
					const invocation = acquireInvocation(arbiterKey, id, {
						workspace: normalizeInstance(
							stored.intent.app,
							stored.executionWorkspace,
						),
						scope: scopeId,
					});
					const releaseTransition = () =>
						releaseInvocation(arbiterKey, id, invocation);
					if (
						stored.intent.repository !== undefined &&
						stored.intent.repository !== scope.workspace.directory
					) {
						releaseTransition();
						throw new OperationRefusal("repository-unauthorized");
					}
					const admissionDone = trackAdmission();
					const admission = new AbortController();
					launchAdmissions.set(id, admission);
					const admissionSignal = AbortSignal.any([
						signal,
						scopeClosing.signal,
						admission.signal,
					]);
					let releaseProject: (() => void) | undefined;
					try {
						if (stored.dependencies)
							await revalidateFrozen(
								manifest,
								stored.dependencies.dependencies,
								containers,
								admissionSignal,
							);
						admissionSignal.throwIfAborted();
						if (runs.has(id))
							throw new OperationRefusal("operation-unavailable");
						const liveInstance = liveOwnedForInstance(
							stored.intent.app,
							stored.executionWorkspace,
							stored.launch.run.descriptor.executable,
						);
						if (liveInstance.some((item) => item.scope !== scopeId))
							throw new OperationRefusal("operation-in-progress");
						const existing = liveInstance.filter(
							(item) => item.scope === scopeId,
						);
						if (existing.length && !stored.intent.replace)
							throw new OperationRefusal("launch-replace-required");
						if (existing.length) {
							const namespace = projectNamespaceKey(runExecutable);
							// Keep the vacated workload fenced until the replacement settles.
							if (namespace)
								releaseProject = await reserveProject(
									namespace,
									admissionSignal,
								);
							if (namespace && stored.dependencies)
								await revalidateFrozen(
									manifest,
									stored.dependencies.dependencies,
									containers,
									admissionSignal,
								);
							admissionSignal.throwIfAborted();
							const stopped = await this.stop(
								stored.intent.app,
								admissionSignal,
								undefined,
								stored.executionWorkspace,
								{ key: arbiterKey, operationId: id, invocation },
							);
							if (stopped.remaining > 0)
								throw new OperationRefusal("cleanup-unavailable");
						}
						admissionSignal.throwIfAborted();
					} catch (error) {
						releaseProject?.();
						releaseTransition();
						if (scopeClosing.signal.aborted || admission.signal.aborted)
							throw new OperationRefusal("operation-unavailable");
						throw error;
					} finally {
						launchAdmissions.delete(id);
						admissionDone();
					}
					let issued: ReturnType<typeof session.issue>;
					try {
						issued = session.issue(id, operation);
					} catch (error) {
						releaseProject?.();
						releaseTransition();
						throw error;
					}
					const permit = issued.permit;
					if (!permit) {
						releaseProject?.();
						releaseTransition();
						throw new OperationRefusal("operation-unavailable");
					}
					const controller = new AbortController();
					const repository = scope.workspace.directory;
					options.onEvent?.({
						type: "operation",
						repository,
						operationId: id,
					});
					options.onEvent?.({ type: "status", repository });
					const promise = dispatchLaunch(
						permit,
						stored,
						controller.signal,
						releaseProject,
					).finally(() => {
						releaseTransition();
						operationEffects.delete(id);
						if (runs.get(id)?.controller === controller) runs.delete(id);
						liveOutput.delete(id);
						liveLaunchSteps.delete(id);
						options.onEvent?.({
							type: "operation",
							repository,
							operationId: id,
						});
						options.onEvent?.({ type: "status", repository });
						options.onEvent?.({ type: "git", repository });
						options.onEvent?.({ type: "services", repository });
					});
					runs.set(id, { controller, promise, app: stored.intent.app });
					return {
						operation: operationView(issued.operation, journal.host),
						receipt: null,
					};
				},
				async launch(
					requestId: string,
					rawIntent: unknown,
					signal: AbortSignal,
				) {
					if (shuttingDown) throw new OperationRefusal("operation-unavailable");
					const admissionDone = trackAdmission();
					try {
						const { rebuild, ...intent } = launchIntentSchema.parse(rawIntent);
						const identity = JSON.stringify({
							kind: "launch",
							...intent,
							...(rebuild ? { rebuild } : {}),
						});
						const previous = session.find(requestId, identity);
						if (previous) {
							if (
								previous.state === "approved" &&
								previous.host === journal.host
							)
								return await this.executeLaunch(previous.id, signal);
							return {
								operation: operationView(previous, journal.host),
								receipt: previous.result
									? (JSON.parse(previous.result) as LaunchReceipt)
									: null,
							};
						}
						const scope = session.scope(true);
						if (
							intent.repository &&
							intent.repository !== scope.workspace.directory
						)
							throw new OperationRefusal("repository-unauthorized");
						const app = manifest.apps.find(
							(candidate) =>
								candidate.id === intent.app &&
								candidate.repository === scope.workspace.directory,
						);
						const target = app?.targets.find(
							(candidate) => candidate.id === intent.target,
						);
						if (
							!app ||
							!target?.executable ||
							target.action !== "run" ||
							!target.launch
						)
							throw new OperationRefusal("launch-unavailable");
						const reuse = target.launch.reuse && {
							...target.launch.reuse,
							epoch: launchReuseEpoch,
						};
						const worktree = intent.worktree
							? resolveWorktreeContext(app.repository, intent.worktree)
							: undefined;
						const executionWorkspace = worktree?.directory ?? app.repository;
						const selectedCheckout = captureNotificationCheckout(
							scope.workspace.directory,
							worktree?.root ?? executionWorkspace,
						);
						const liveInstance = liveOwnedForInstance(
							app.id,
							executionWorkspace,
							target.executable,
						);
						const foreignInstance = liveInstance.filter(
							(item) => item.scope !== scopeId,
						);
						if (foreignInstance.length)
							throw new OperationRefusal("operation-in-progress");
						const existingInstance = liveInstance.filter(
							(item) => item.scope === scopeId,
						);
						if (existingInstance.length && !intent.replace)
							throw new OperationRefusal("launch-replace-required");
						const arbiterKey = transitionKey(intent.app, executionWorkspace);
						const admission = reserveAdmission(arbiterKey, {
							workspace: normalizeInstance(intent.app, executionWorkspace),
							scope: scopeId,
						});
						let committedId: string | undefined;
						try {
							const descriptorFor = (
								candidate: (typeof app.targets)[number],
							) => {
								if (!candidate.executable)
									throw new OperationRefusal("launch-unavailable");
								return executionDescriptorSchema.parse({
									action: candidate.action,
									executable: structuredClone(candidate.executable),
									prerequisites: [],
									endpoints: {},
									endpointServices: {},
								});
							};
							const prepare =
								target.launch.prepare === undefined
									? undefined
									: (() => {
											if (target.launch.prepare.app !== app.id)
												throw new OperationRefusal("launch-unavailable");
											const candidate = app.targets.find(
												(item) => item.id === target.launch?.prepare?.target,
											);
											if (
												!candidate ||
												(candidate.executable?.kind !== "command" &&
													candidate.executable?.kind !== "docker-build")
											)
												throw new OperationRefusal("launch-unavailable");
											return {
												target: candidate.id,
												descriptor: descriptorFor(candidate),
											};
										})();
							const builds = target.launch.build.map((ref) => {
								if (ref.app !== app.id)
									throw new OperationRefusal("launch-unavailable");
								const candidate = app.targets.find(
									(item) => item.id === ref.target,
								);
								if (
									!candidate?.buildOutput ||
									candidate.executable?.kind !== "docker-build"
								)
									throw new OperationRefusal("launch-unavailable");
								return {
									output: candidate.buildOutput,
									target: candidate.id,
									descriptor: descriptorFor(candidate),
								};
							});
							const outputs = new Set(builds.map((build) => build.output));
							for (const output of [
								...Object.values(target.serviceImages),
								...(target.imageOutput ? [target.imageOutput] : []),
							])
								if (!outputs.has(output))
									throw new OperationRefusal("launch-unavailable");
							const prerequisites = target.prerequisites.map((prerequisite) => {
								const prerequisiteApp = manifest.apps.find(
									(candidate) => candidate.id === prerequisite.app,
								);
								const prerequisiteTarget = prerequisiteApp?.targets.find(
									(candidate) => candidate.id === prerequisite.target,
								);
								if (prerequisiteTarget?.executable?.kind !== "network-only")
									throw new OperationRefusal("operation-unavailable");
								return {
									...prerequisite,
									executable: structuredClone(prerequisiteTarget.executable),
								};
							});
							const runDescriptor = executionDescriptorSchema.parse({
								action: target.action,
								executable: structuredClone(target.executable),
								prerequisites,
								endpoints: target.endpoints,
								endpointServices: target.endpointServices,
							});
							// Docker build-to-Compose/container binding is the supported
							// first-class provider path. Other explicit combinations refuse
							// before dispatch instead of inferring equivalent behavior.
							if (
								(runDescriptor.executable.kind === "compose" &&
									runDescriptor.executable.provider === "podman") ||
								builds.some(
									(build) =>
										build.descriptor.executable.kind !== "docker-build" ||
										build.descriptor.executable.provider !== "docker",
								) ||
								(Object.keys(target.serviceImages).length > 0 &&
									(runDescriptor.executable.kind !== "compose" ||
										runDescriptor.executable.provider !== "docker")) ||
								(target.imageOutput !== undefined &&
									(runDescriptor.executable.kind !== "container-run" ||
										runDescriptor.executable.provider !== "docker"))
							)
								throw new OperationRefusal("launch-unavailable");
							if (worktree) {
								if (
									runDescriptor.executable.kind === "network-only" ||
									prepare?.descriptor.executable.kind === "network-only"
								)
									throw new OperationRefusal("worktree-unsupported");
								rewriteWorktreeExecutable(
									runDescriptor.executable,
									app.repository,
									worktree.directory,
								);
								if (prepare)
									rewriteWorktreeExecutable(
										prepare.descriptor.executable,
										app.repository,
										worktree.directory,
									);
								for (const build of builds)
									rewriteWorktreeExecutable(
										build.descriptor.executable,
										app.repository,
										worktree.directory,
									);
							}
							if (
								runDescriptor.executable.kind === "compose" &&
								runDescriptor.executable.file
							) {
								const file = fs.realpathSync(runDescriptor.executable.file);
								if (!fs.lstatSync(file).isFile())
									throw new OperationRefusal("operation-unavailable");
								runDescriptor.executable.file = file;
							}
							ensureSecrets(runDescriptor.executable);
							if (prepare) ensureSecrets(prepare.descriptor.executable);
							for (const build of builds)
								ensureSecrets(build.descriptor.executable);
							let dependencies: unknown = null;
							if (target.dependsOn.length) {
								const bindings = createDependencyBindingService(
									manifest,
									scope.workspace.directory,
									containers,
								);
								dependencies = JSON.parse(
									(await bindings.prepare(intent.app, intent.target, signal))
										.plan,
								);
								signal.throwIfAborted();
							}
							const head = await gitHead(executionWorkspace);
							const plan = JSON.stringify({
								kind: "launch",
								scope: scope.id,
								principal,
								workspace: scope.workspace,
								executionWorkspace,
								notificationCheckout: currentNotificationCheckout(
									scope.workspace.directory,
									selectedCheckout,
								),
								intent: {
									app: intent.app,
									target: intent.target,
									...(intent.worktree ? { worktree: intent.worktree } : {}),
									...(intent.repository
										? { repository: intent.repository }
										: {}),
									replace: intent.replace,
									...(rebuild ? { rebuild } : {}),
								},
								launch: {
									...(reuse?.epoch === launchReuseEpoch ? { reuse } : {}),
									...(prepare ? { prepare } : {}),
									parallelBuilds: target.launch.parallelBuilds,
									builds,
									run: { target: target.id, descriptor: runDescriptor },
									serviceImages: target.serviceImages,
									...(target.imageOutput
										? { imageOutput: target.imageOutput }
										: {}),
								},
								dependencies,
								repositoryHead: head,
								authority:
									"Execute the configured launch steps, or omit prepare and build only with verified local image reuse. Only recorded build identities may feed declared run bindings; no shared-tag substitution is allowed. Only resources created by this issuance may enter cleanup.",
							});
							if (shuttingDown)
								throw new OperationRefusal("operation-unavailable");
							const operation = session.admit(
								requestId,
								identity,
								plan,
								"launch",
							);
							committedId = operation.id;
							commitAdmission(arbiterKey, admission, operation.id);
							if (operation.state === "approved")
								return await this.executeLaunch(operation.id, signal);
							releaseCommittedAdmission(arbiterKey, admission, operation.id);
							return {
								operation: operationView(operation, journal.host),
								receipt: operation.result
									? (JSON.parse(operation.result) as LaunchReceipt)
									: null,
							};
						} catch (error) {
							if (committedId)
								releaseCommittedAdmission(arbiterKey, admission, committedId);
							releaseAdmission(arbiterKey, admission);
							throw error;
						}
					} finally {
						admissionDone();
					}
				},
				async wait(id: string, waitSec: number, signal: AbortSignal) {
					if (!Number.isInteger(waitSec) || waitSec < 1 || waitSec > 120)
						throw new OperationRefusal("operation-unavailable");
					const pending = runs.get(id);
					if (pending) {
						const timeout = new AbortController();
						const timer = setTimeout(() => timeout.abort(), waitSec * 1000);
						try {
							await Promise.race([
								pending.promise,
								new Promise<void>((resolve) =>
									timeout.signal.addEventListener("abort", () => resolve(), {
										once: true,
									}),
								),
								new Promise<void>((resolve) =>
									signal.addEventListener("abort", () => resolve(), {
										once: true,
									}),
								),
							]);
						} finally {
							clearTimeout(timer);
						}
					}
					const operation = session.read(id);
					const receipt = operation.result
						? (JSON.parse(operation.result) as ExecutionReceipt)
						: null;
					return { operation: operationView(operation, journal.host), receipt };
				},
				taskView(id: string) {
					return operationView(session.read(id), journal.host);
				},
				cancelTask(id: string) {
					const operation = session.read(id);
					if (
						["completed", "interrupted", "rejected"].includes(operation.state)
					)
						return operationView(operation, journal.host);
					const cancelled = session.requestCancel(id);
					launchAdmissions.get(id)?.abort();
					if (cancelled.state === "issued") runs.get(id)?.controller.abort();
					return operationView(cancelled, journal.host);
				},
				async containerStats(
					signal: AbortSignal,
					statsOptions?: { includeSharedServices?: boolean },
				) {
					const targets = new Map<
						string,
						{
							container: string;
							provider: "docker" | "podman";
							socket: string;
							app?: string;
							workspace?: string;
							service?: string;
						}
					>();
					for (const owned of session.owned()) {
						if (owned.kind !== "container") continue;
						try {
							targets.set(owned.runtimeId, {
								container: owned.runtimeId,
								provider: providerOf(owned),
								socket: socketOf(owned),
								app: owned.app,
								...(owned.workspace ? { workspace: owned.workspace } : {}),
							});
						} catch {
							/* An unreadable descriptor remains unobservable. */
						}
					}
					if (statsOptions?.includeSharedServices !== false) {
						for (const service of session.sharedServices()) {
							if (!service.containers.length || service.state === "released")
								continue;
							for (const container of service.containers)
								targets.set(container, {
									container,
									provider: service.provider,
									socket: service.socket,
									service: service.service,
								});
						}
					}
					type ContainerStatEntry = {
						container: string;
						provider: "docker" | "podman";
						app?: string;
						workspace?: string;
						instance?: string;
						service?: string;
						cpuPercent?: number;
						memoryUsageBytes?: number;
						memoryLimitBytes?: number;
						memoryPercent?: number;
						networkRxBytes?: number;
						networkTxBytes?: number;
						pids?: number;
						readAt?: string;
					};
					const list = [...targets.values()].slice(0, 64);
					signal.throwIfAborted();
					const statsPort = options.containerStats;
					if (!statsPort) {
						return {
							containers: [] as ContainerStatEntry[],
							unavailable: list.length,
							note: "Only containers owned by this scope or registered shared services are observed.",
						};
					}
					const results: (ContainerStatEntry | undefined)[] = new Array(
						list.length,
					);
					let unavailable = 0;
					let nextIndex = 0;
					const concurrency = Math.min(12, list.length);
					await Promise.all(
						Array.from({ length: concurrency }, async () => {
							for (;;) {
								const index = nextIndex++;
								if (index >= list.length) break;
								const target = list[index];
								if (!target) break;
								signal.throwIfAborted();
								try {
									const stats = await statsPort.stats(
										target.provider,
										target.socket,
										target.container,
										signal,
									);
									results[index] = {
										container: target.container,
										provider: target.provider,
										...(target.app ? { app: target.app } : {}),
										...(target.workspace
											? {
													workspace: target.workspace,
													instance: target.workspace,
												}
											: {}),
										...(target.service ? { service: target.service } : {}),
										...stats,
									};
								} catch {
									if (signal.aborted) signal.throwIfAborted();
									unavailable++;
								}
							}
						}),
					);
					const containers = results.filter(
						(entry): entry is ContainerStatEntry => entry !== undefined,
					);
					return {
						containers,
						unavailable,
						note: "Only containers owned by this scope or registered shared services are observed.",
					};
				},
				async stop(
					app: string,
					signal: AbortSignal,
					repository?: string,
					workspace?: string,
					heldTransition?: {
						key: string;
						operationId: string;
						invocation: string;
					},
				) {
					requireRepository(repository);
					const allOwned = session.releaseOwned(app);
					const leaseRecords = session
						.sharedServices()
						.flatMap((service) => service.leases)
						.filter((lease) => lease.scope === scopeId && lease.app === app);
					// The same instance can own several handles and leases. Resolve
					// each distinct key once during this synchronous stop preflight.
					const normalizedKeys = new Map<string, string>();
					const normalizeKey = (value: string | undefined) => {
						if (value === undefined) return undefined;
						let key = normalizedKeys.get(value);
						if (key === undefined) {
							key = normalizeInstance(app, value);
							normalizedKeys.set(value, key);
						}
						return key;
					};
					const selector = normalizeKey(workspace);
					const ownedEntries = allOwned.map((item) => ({
						item,
						key: normalizeKey(item.workspace),
					}));
					const leaseEntries = leaseRecords.map((lease) => ({
						lease,
						key: normalizeKey(lease.workspace),
					}));
					const candidateKeys = new Set([
						...ownedEntries.map((entry) => entry.key),
						...leaseEntries.map((entry) => entry.key),
					]);
					let selectedKey: string | undefined;
					if (selector !== undefined) selectedKey = selector;
					else {
						if (candidateKeys.size > 1)
							throw new OperationRefusal("instance-ambiguous");
						selectedKey = candidateKeys.values().next().value;
					}
					const owned = ownedEntries
						.filter((entry) => entry.key === selectedKey)
						.map((entry) => entry.item);
					const selectedLeases = leaseEntries.filter(
						(entry) => entry.key === selectedKey,
					);
					const leaseWorkspace =
						selectedLeases[0]?.lease.workspace ??
						(workspace ? selector : undefined);
					const instance = owned[0]?.workspace ?? leaseWorkspace;
					const controlWorkspace = instance;
					const logKey = observationKey(app, workspace);
					if (
						!owned.length &&
						controlWorkspace !== undefined &&
						liveOwnedForInstance(app, controlWorkspace).some(
							(item) => item.scope !== scopeId,
						)
					)
						throw new OperationRefusal("operation-in-progress");
					const controlKey = transitionKey(
						app,
						controlWorkspace ?? session.scope().workspace.directory,
					);
					let controlAdmission: string | undefined;
					if (heldTransition) {
						const current = instanceTransitions.get(controlKey);
						if (
							heldTransition.key !== controlKey ||
							current?.operationId !== heldTransition.operationId ||
							current.invocation !== heldTransition.invocation
						)
							throw new OperationRefusal("operation-in-progress");
					} else
						controlAdmission = reserveAdmission(controlKey, {
							...(controlWorkspace
								? { workspace: normalizeInstance(app, controlWorkspace) }
								: {}),
							scope: scopeId,
						});
					const capturedTelemetry = telemetryByInstance.get(logKey);
					for (const item of owned) runtimeStops.add(item.id);
					try {
						if (!owned.length) {
							if (
								unresolvedForInstance(app, workspace ?? leaseWorkspace).length
							)
								throw new OperationRefusal("cleanup-unavailable");
							const released = session.releaseSharedLeases(
								app,
								undefined,
								leaseWorkspace,
							);
							for (const service of released)
								try {
									await cleanupShared(service, signal);
								} catch {
									/* Last-release cleanup remains inspection-only. */
								}
							closeTelemetryCaptured(logKey, capturedTelemetry);
							return {
								stopped: [],
								remaining: 0,
								retainedLogsAvailable: retainedLogs.has(logKey),
							};
						}
						const sharedOwners = session.sharedServiceOwners(
							owned.map((item) => item.operation),
						);
						if (sharedOwners.some((service) => service.leases.length > 0))
							throw new OperationRefusal("cleanup-unavailable");
						const processOwned = owned.filter(
							(item) => item.kind === "process",
						);
						const helmOwned = owned.filter(
							(item) => item.kind === "helm-release",
						);
						const networkOwned = owned.filter(
							(item) => item.kind === "network",
						);
						const containerOwned = owned.filter(
							(item) => item.kind === "container",
						);
						const stopped: string[] = [];
						const confirmed: string[] = [];
						const captured: string[] = [];
						for (const item of processOwned) {
							const entry = processHandles.get(item.operation);
							if (!entry) continue;
							const output = redact(entry.handle.output());
							if (output) captured.push(output);
							if (await entry.handle.stop()) {
								entry.telemetry?.close();
								processHandles.delete(item.operation);
								confirmed.push(item.id);
								stopped.push(item.runtimeId);
							}
						}
						for (const item of helmOwned) {
							if (!executor.helmUninstall || !options.configDir) continue;
							try {
								const identity = JSON.parse(item.runtimeId) as {
									cluster?: unknown;
									clusterDigest?: unknown;
									namespace?: unknown;
									release?: unknown;
									revision?: unknown;
									label?: unknown;
								};
								if (
									typeof identity.cluster !== "string" ||
									typeof identity.clusterDigest !== "string" ||
									typeof identity.namespace !== "string" ||
									typeof identity.release !== "string" ||
									typeof identity.revision !== "number" ||
									typeof identity.label !== "string"
								)
									continue;
								const executable = operationDescriptor(item).executable;
								if (executable.kind !== "helm-release") continue;
								const cluster = clusterConnection(
									options.configDir,
									manifest.repositories,
									identity.cluster,
									identity.clusterDigest,
									options.quarantined,
								);
								const released = await executor.helmUninstall({
									executable,
									cluster,
									release: identity.release,
									namespace: identity.namespace,
									revision: identity.revision,
									label: identity.label,
									signal,
									redact,
								});
								if (released) {
									confirmed.push(item.id);
									stopped.push(`${identity.namespace}/${identity.release}`);
								}
							} catch {
								/* Retain the release record for explicit inspection. */
							}
						}
						if (containerOwned.length) {
							const first = containerOwned[0];
							if (!first) throw new OperationRefusal("operation-unavailable");
							const socket = socketOf(first);
							const provider = providerOf(first);
							try {
								const output = await executor.logs({
									containers: containerOwned.map((item) => item.runtimeId),
									socket,
									tail: 200,
									provider,
									redact,
									signal,
								});
								if (output) captured.push(output);
							} catch {
								// Cleanup must still proceed when log capture is unavailable.
							}
							const containerStopped = await executor.stopContainers({
								containers: containerOwned.map((item) => item.runtimeId),
								socket,
								provider,
								signal,
							});
							for (const item of containerOwned)
								if (containerStopped.includes(item.runtimeId)) {
									confirmed.push(item.id);
									stopped.push(item.runtimeId.slice(0, 12));
								}
						}
						for (const item of networkOwned) {
							if (!executor.networkInspect || !executor.networkRemove) continue;
							try {
								const identity = JSON.parse(item.runtimeId) as {
									networkId?: unknown;
									name?: unknown;
									provider?: unknown;
									socket?: unknown;
								};
								if (
									typeof identity.networkId !== "string" ||
									typeof identity.name !== "string" ||
									(identity.provider !== "docker" &&
										identity.provider !== "podman") ||
									typeof identity.socket !== "string"
								)
									continue;
								const current = await executor.networkInspect({
									socket: identity.socket,
									provider: identity.provider,
									name: identity.name,
									signal,
								});
								if (!current) {
									confirmed.push(item.id);
									stopped.push(identity.name);
									continue;
								}
								if (
									current.id !== identity.networkId ||
									current.name !== identity.name ||
									current.containers.length
								)
									continue;
								const removed = await executor.networkRemove({
									socket: identity.socket,
									provider: identity.provider,
									networkId: identity.networkId,
									name: identity.name,
									signal,
									redact,
								});
								if (removed) {
									confirmed.push(item.id);
									stopped.push(identity.name);
								}
							} catch {
								/* Retain the network record for inspection. */
							}
						}
						const remaining = session.confirmReleased(confirmed);
						const remainingHere = remaining.filter(
							(item) => item.app === app && item.workspace === instance,
						);
						if (remainingHere.length === 0) {
							closeTelemetryCaptured(logKey, capturedTelemetry);
							if (unresolvedForInstance(app, instance ?? workspace).length)
								return {
									stopped,
									remaining: 0,
									retainedLogsAvailable: retainedLogs.has(logKey),
									uncertain: "inspection-required",
								};
							const released = session.releaseSharedLeases(
								app,
								undefined,
								instance,
							);
							for (const service of released)
								try {
									await cleanupShared(service, signal);
								} catch {
									/* Last-release cleanup remains inspection-only on failure. */
								}
							for (const service of sharedOwners)
								session.releaseSharedService(service.operation);
						}
						const output = captured.filter(Boolean).join("\n");
						if (output) {
							if (retainedLogs.size >= 128 && !retainedLogs.has(logKey))
								retainedLogs.delete(retainedLogs.keys().next().value as string);
							retainedLogs.set(logKey, { output, retainedAt: Date.now() });
						}
						closeTelemetryCaptured(logKey, capturedTelemetry);
						const repositoryPath = session.scope().workspace.directory;
						options.onEvent?.({ type: "status", repository: repositoryPath });
						options.onEvent?.({ type: "services", repository: repositoryPath });
						return {
							stopped,
							remaining: remainingHere.length,
							retainedLogsAvailable: retainedLogs.has(logKey),
						};
					} finally {
						const retained = new Set(session.owned().map((item) => item.id));
						for (const item of owned) {
							if (!retained.has(item.id)) {
								runtimeObservers.get(item.id)?.abort();
								runtimeStops.delete(item.id);
							}
						}
						if (controlAdmission)
							releaseAdmission(controlKey, controlAdmission);
					}
				},
				async logs(
					app: string,
					tail: number,
					signal: AbortSignal,
					grep?: string,
					repository?: string,
					workspace?: string,
				) {
					requireRepository(repository);
					if (!Number.isInteger(tail) || tail < 1 || tail > 1000)
						throw new OperationRefusal("operation-unavailable");
					if (
						grep !== undefined &&
						(grep.length < 1 || grep.length > 256 || grep.includes("\0"))
					)
						throw new OperationRefusal("operation-unavailable");
					const { owned } = selectInstance(app, workspace);
					const logKey = observationKey(app, workspace);
					if (!owned.length) {
						const retained = retainedLogs.get(logKey);
						if (!retained) throw new OperationRefusal("operation-unavailable");
						return {
							app,
							tail,
							historical: true,
							retainedAt: retained.retainedAt,
							output: filterLogs(
								retained.output.split("\n").slice(-tail).join("\n"),
								grep,
							),
						};
					}
					const parts: string[] = [];
					const processOwned = owned.filter((item) => item.kind === "process");
					for (const item of processOwned) {
						const entry = processHandles.get(item.operation);
						if (entry) parts.push(redact(entry.handle.output()));
					}
					const helmOwned = owned.filter(
						(item) => item.kind === "helm-release",
					);
					const networkOwned = owned.filter((item) => item.kind === "network");
					const containerOwned = owned.filter(
						(item) => item.kind === "container",
					);
					if (!containerOwned.length && helmOwned.length)
						parts.push(
							"Native Helm chart workload logs are unavailable without a separately verified child diagnostic; the release itself is owned.",
						);
					if (
						!containerOwned.length &&
						!helmOwned.length &&
						networkOwned.length
					)
						parts.push(
							"An owned network-only target has no container logs; join it from a member and read that member's logs.",
						);
					if (containerOwned.length) {
						const first = containerOwned[0];
						if (!first) throw new OperationRefusal("operation-unavailable");
						parts.push(
							await executor.logs({
								containers: containerOwned.map((item) => item.runtimeId),
								socket: socketOf(first),
								provider: providerOf(first),
								tail,
								redact,
								signal,
							}),
						);
					}
					const output = parts.filter(Boolean).join("\n");
					if (!output && processOwned.length) {
						const retained = retainedLogs.get(logKey);
						if (retained)
							return {
								app,
								tail,
								historical: true,
								retainedAt: retained.retainedAt,
								output: filterLogs(
									retained.output.split("\n").slice(-tail).join("\n"),
									grep,
								),
							};
					}
					return {
						app,
						tail,
						historical: false,
						output: filterLogs(
							output.split("\n").slice(-tail).join("\n"),
							grep,
						),
					};
				},
				telemetry(
					app: string,
					traceId?: string,
					repository?: string,
					workspace?: string,
				) {
					requireRepository(repository);
					const { workspace: instance } = selectInstance(app, workspace);
					const key = observationKey(app, workspace);
					const entry = telemetryByInstance.get(key);
					if (!entry) throw new OperationRefusal("operation-unavailable");
					return traceId
						? {
								app,
								...(instance ? { workspace: instance } : {}),
								trace: entry.receiver.trace(traceId),
							}
						: {
								...(entry.receiver.snapshot() as Record<string, unknown>),
								...(instance ? { workspace: instance } : {}),
							};
				},
				async shutdown() {
					shuttingDown = true;
					scopeClosing.abort();
					for (const observer of runtimeObservers.values()) observer.abort();
					const pendingRuns = [...runs.values()].map((run) => run.promise);
					for (const { controller } of runs.values()) controller.abort();
					await Promise.allSettled(pendingRuns);
					await waitForAdmissions();
					let uncertain = false;
					const owned = session.owned();
					const unresolved = journal
						.liveSafetyOperations()
						.filter(
							(operation) =>
								operation.scope === scopeId && operation.inspectionRequired,
						);
					if (unresolved.length) uncertain = true;
					const leasedInstances = session
						.sharedServices()
						.flatMap((service) => service.leases)
						.filter((lease) => lease.scope === scopeId)
						.map((lease) => ({ app: lease.app, workspace: lease.workspace }));
					if (leasedInstances.some((lease) => lease.workspace === undefined))
						uncertain = true;
					const networkApps = new Set(
						owned
							.filter((entry) => entry.kind === "network")
							.map((entry) => entry.app),
					);
					const instances = [
						...new Set([
							...owned.map((entry) => `${entry.app}\0${entry.workspace ?? ""}`),
							...leasedInstances
								.filter((lease) => lease.workspace !== undefined)
								.map((lease) => `${lease.app}\0${lease.workspace ?? ""}`),
						]),
					]
						.map((key) => {
							const [app = "", workspace = ""] = key.split("\0");
							return { app, workspace: workspace || undefined };
						})
						.sort(
							(left, right) =>
								Number(networkApps.has(left.app)) -
								Number(networkApps.has(right.app)),
						);
					for (const { app, workspace } of instances)
						try {
							const result = await this.stop(
								app,
								AbortSignal.timeout(10_000),
								undefined,
								workspace,
							);
							if (
								result.remaining > 0 ||
								(result as { uncertain?: string }).uncertain !== undefined
							)
								uncertain = true;
						} catch {
							uncertain = true;
						}
					if (
						session
							.sharedServices()
							.some((service) =>
								service.leases.some((lease) => lease.scope === scopeId),
							)
					)
						uncertain = true;
					for (const [id, { handle, telemetry }] of processHandles) {
						let stopped = false;
						try {
							stopped = await handle.stop();
						} catch {
							/* Process identity remains inspection-only. */
						}
						if (stopped) {
							telemetry?.close();
							processHandles.delete(id);
						} else uncertain = true;
					}
					for (const entry of telemetryByInstance.values())
						entry.receiver.close();
					if (uncertain) throw new OperationRefusal("cleanup-unavailable");
				},
				closeScope(revision: number) {
					for (const { controller } of runs.values()) controller.abort();
					const repository = session.scope().workspace.directory;
					const closed = session.beginClose(revision);
					scopeClosing.abort();
					options.onEvent?.({ type: "status", repository });
					return closed;
				},
				finishClose(revision: number, cleaned: boolean) {
					const repository = session.scope().workspace.directory;
					const closed = session.finishClose(revision, cleaned);
					options.onEvent?.({ type: "status", repository });
					return closed;
				},
			};
		},
	};
}

export type ExecutionSession = ReturnType<
	ReturnType<typeof createExecutionService>["bind"]
>;
