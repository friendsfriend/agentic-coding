import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	ComposeStartupRefusal,
	checkComposeSelection,
	composeName,
	composeRecord,
	defaultBridgeLabel,
	fullContainerId,
	verifyDockerResourceCreation,
	verifyDockerResourceReuse,
} from "../../domain/compose-workload.ts";
import type { Executable, ExecutionPort } from "../../domain/execution.ts";
import { parseLaunchDigest } from "../../domain/launch-rules.ts";
import {
	buildArgs,
	containerRunArgs,
	enginePrefix,
} from "../../domain/runtime-commands.ts";

const startupLabel = "environment-mcp-compose-startup";
const dockerProjectLabel = "com.docker.compose.project";
const podmanProjectLabel = "io.podman.compose.project";

const outputLimit = 64 * 1024;
const composeModelLimit = 4 * 1024 * 1024;
const inherited = ["PATH", "HOME", "LANG", "TMPDIR", "TERM", "TZ"] as const;
const clusterScopedHelmKinds = new Set([
	"Namespace",
	"Node",
	"PersistentVolume",
	"StorageClass",
	"PriorityClass",
	"RuntimeClass",
	"IngressClass",
	"GatewayClass",
	"ClusterRole",
	"ClusterRoleBinding",
	"CustomResourceDefinition",
	"APIService",
	"MutatingWebhookConfiguration",
	"ValidatingWebhookConfiguration",
	"ValidatingAdmissionPolicy",
	"ValidatingAdmissionPolicyBinding",
	"CSIDriver",
	"CSINode",
	"VolumeSnapshotClass",
	"ClusterIssuer",
	"ClusterSecretStore",
	"ClusterExternalSecret",
	"ClusterTriggerAuthentication",
]);
const object = (value: unknown): Record<string, unknown> =>
	value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};

/** Parse the inspect format, with an optional quoted Compose service label. */
export function parseContainerInspection(
	output: string,
	count: number,
	includeService = false,
) {
	// Remove only the transport newline, not field whitespace or extra rows.
	const lines = output.replace(/\r?\n$/, "").split(/\r?\n/);
	if (lines.length !== count) throw new Error("inspect-unavailable");
	return lines.map((line) => {
		const fields = line.split("\t");
		const [running, health, label] = fields;
		if (
			fields.length !== (includeService ? 3 : 2) ||
			(running !== "true" && running !== "false") ||
			(health !== "none" &&
				health !== "healthy" &&
				health !== "unhealthy" &&
				health !== "starting")
		)
			throw new Error("inspect-unavailable");
		const service = label?.match(
			/^"([A-Za-z0-9_][A-Za-z0-9_.-]{0,127})"$/,
		)?.[1];
		return {
			running: running === "true",
			health,
			...(service ? { service } : {}),
		};
	});
}

/** Rendered Helm manifest → the apps/v1 Deployments readiness may wait for.
 * Cross-namespace, cluster-scoped and list objects refuse before installation. */
export function helmDeployments(manifest: string, namespace: string) {
	let parsed: unknown;
	try {
		parsed = Bun.YAML.parse(manifest);
	} catch {
		throw new Error("Rendered Helm manifest is not valid YAML");
	}
	const documents = (Array.isArray(parsed) ? parsed : [parsed]).filter(
		(value) => value !== null && value !== undefined,
	);
	if (!documents.length || documents.length > 256)
		throw new Error("Rendered Helm manifest needs 1 to 256 objects");
	const deployments = new Set<string>();
	for (const raw of documents) {
		const document = object(raw);
		const metadata = object(document.metadata);
		if (
			typeof document.kind !== "string" ||
			typeof document.apiVersion !== "string" ||
			typeof metadata.name !== "string"
		)
			throw new Error("Rendered Helm object lacks kind/apiVersion/name");
		if (
			clusterScopedHelmKinds.has(document.kind) ||
			document.kind.endsWith("List")
		)
			throw new Error(
				"Rendered Helm manifest contains a cluster-scoped or list object",
			);
		if (
			metadata.namespace !== undefined &&
			metadata.namespace !== null &&
			metadata.namespace !== "" &&
			metadata.namespace !== namespace
		)
			throw new Error(
				"Rendered Helm object targets another namespace than the release",
			);
		if (document.kind === "Deployment" && document.apiVersion === "apps/v1")
			deployments.add(metadata.name);
	}
	if (!deployments.size)
		throw new Error(
			"Rendered Helm release has no apps/v1 Deployment to wait for",
		);
	return [...deployments].sort();
}

/** A detached supervisor owns the app's process group. If the controller dies
 * without a graceful stop, the supervisor kills the group instead of leaving an
 * orphan. The supervisor is not a cleanup authority after a controller restart;
 * the journal still never adopts a saved PID. */
const supervisorSource = `
const { spawn } = require("node:child_process");
const spec = JSON.parse(process.argv[1]);
const child = spawn(spec.file, spec.args, {
  cwd: spec.cwd,
  env: process.env,
  detached: false,
  stdio: ["ignore", "inherit", "inherit"],
});
const parent = process.ppid;
const timer = setInterval(() => {
  try {
    process.kill(parent, 0);
  } catch {
    try { process.kill(-process.pid, "SIGKILL"); }
    catch { try { child.kill("SIGKILL"); } catch {} }
    process.exit(0);
  }
}, 250);
child.on("exit", (code, signal) => {
  clearInterval(timer);
  process.exit(code ?? (signal ? 1 : 0));
});
for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => {
    try { child.kill(sig); } catch {}
  });
}
`;

type RunResult = {
	exitCode: number | null;
	timedOut: boolean;
	output: string;
	truncated: boolean;
};

/** Fixed-argv process boundary: no shell interpolation, caller URL, model command
 * or arbitrary environment. Docker CLI use is limited to the declared project's
 * explicit services and exact container IDs already recorded as owned. */
export function createRuntimeExecutor(
	options: {
		docker?: string;
		podman?: string;
		podmanCompose?: string;
		helm?: string;
		kubectl?: string;
	} = {},
): ExecutionPort {
	const docker = options.docker ?? Bun.which("docker");
	const podman = options.podman ?? Bun.which("podman");
	const podmanCompose = options.podmanCompose ?? Bun.which("podman-compose");
	const helm = options.helm ?? Bun.which("helm");
	const kubectl = options.kubectl ?? Bun.which("kubectl");
	const run = async (
		program: string,
		args: string[],
		options: {
			cwd?: string;
			env: Record<string, string>;
			timeoutSec: number;
			signal: AbortSignal;
			redact: (value: string) => string;
			onOutput?: (chunk: string) => void;
			stdoutOnly?: boolean;
			captureLimit?: number;
			isolated?: true;
		},
	): Promise<RunResult> => {
		const timeout = AbortSignal.timeout(options.timeoutSec * 1000);
		const signal = AbortSignal.any([options.signal, timeout]);
		signal.throwIfAborted();
		const child = Bun.spawn([program, ...args], {
			cwd: options.cwd,
			detached: options.isolated === true,
			env: options.isolated
				? {}
				: {
						...Object.fromEntries(
							inherited.flatMap((key) =>
								process.env[key] ? [[key, process.env[key] as string]] : [],
							),
						),
						...options.env,
					},
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
		});
		const stop = () => {
			if (options.isolated)
				try {
					process.kill(-child.pid, "SIGKILL");
				} catch {
					// The child may already have exited.
				}
			child.kill("SIGKILL");
		};
		signal.addEventListener("abort", stop, { once: true });
		if (signal.aborted) stop();
		const captureLimit = options.captureLimit ?? outputLimit;
		const chunks: Uint8Array[] = [];
		let totalBytes = 0;
		let truncated = false;
		const collect = async (
			stream: ReadableStream<Uint8Array>,
			include = true,
		) => {
			const decoder = new TextDecoder();
			const reader = stream.getReader();
			const cancel = () => void reader.cancel().catch(() => undefined);
			if (options.isolated)
				signal.addEventListener("abort", cancel, { once: true });
			if (options.isolated && signal.aborted) cancel();
			try {
				for (;;) {
					const { done, value: chunk } = await reader.read();
					if (done) break;
					if (!include) continue;
					chunks.push(chunk);
					totalBytes += chunk.length;
					if (totalBytes > captureLimit * 2) {
						const compacted = Buffer.concat(chunks, totalBytes);
						const tail = compacted.subarray(compacted.length - captureLimit);
						chunks.length = 0;
						chunks.push(tail);
						totalBytes = tail.length;
						truncated = true;
					}
					options.onOutput?.(decoder.decode(chunk, { stream: true }));
				}
			} finally {
				signal.removeEventListener("abort", cancel);
				reader.releaseLock();
			}
			const tail = decoder.decode();
			if (tail) options.onOutput?.(tail);
		};
		try {
			await Promise.all([
				collect(child.stdout),
				collect(child.stderr, !options.stdoutOnly),
				child.exited,
			]);
		} finally {
			signal.removeEventListener("abort", stop);
		}
		let buffer = chunks.length
			? Buffer.concat(chunks, totalBytes)
			: Buffer.alloc(0);
		if (buffer.length > captureLimit) {
			buffer = buffer.subarray(buffer.length - captureLimit);
			truncated = true;
		}
		return {
			exitCode: child.exitCode,
			timedOut: timeout.aborted,
			output: options.redact(buffer.toString("utf8")),
			truncated,
		};
	};
	const startProcess = async ({
		executable,
		cwd,
		env,
		signal,
	}: {
		executable: Extract<Executable, { kind: "process" }>;
		cwd: string;
		env: Record<string, string>;
		signal: AbortSignal;
	}) => {
		signal.throwIfAborted();
		const child = spawn(
			process.execPath,
			[
				"-e",
				supervisorSource,
				JSON.stringify({
					file: executable.program,
					args: executable.args,
					cwd,
				}),
			],
			{
				cwd,
				env: {
					...Object.fromEntries(
						inherited.flatMap((key) =>
							process.env[key] ? [[key, process.env[key] as string]] : [],
						),
					),
					...env,
				},
				detached: true,
				stdio: ["ignore", "pipe", "pipe"],
			},
		);
		if (!child.pid) throw new Error("process-start-unavailable");
		const pid = child.pid;
		let output = "";
		const outputWaiters = new Set<() => void>();
		const notifyOutput = () => {
			for (const waiter of outputWaiters) waiter();
			outputWaiters.clear();
		};
		const capture = (chunk: Buffer) => {
			output += chunk.toString("utf8");
			if (output.length > 64 * 1024)
				output = output.slice(output.length - 64 * 1024);
			notifyOutput();
		};
		child.stdout?.on("data", capture);
		child.stderr?.on("data", capture);
		let hasExited = false;
		const exited = new Promise<void>((resolve) =>
			child.once("exit", () => {
				hasExited = true;
				notifyOutput();
				resolve();
			}),
		);
		const timed = (ms: number) =>
			Promise.race([
				exited,
				new Promise<void>((resolve) => setTimeout(resolve, ms)),
			]);
		const waitForOutputOrDeadline = (ms: number, readySignal: AbortSignal) =>
			new Promise<void>((resolve) => {
				let settled = false;
				const done = () => {
					if (settled) return;
					settled = true;
					clearTimeout(timer);
					outputWaiters.delete(done);
					readySignal.removeEventListener("abort", done);
					resolve();
				};
				const timer = setTimeout(done, Math.max(0, ms));
				outputWaiters.add(done);
				readySignal.addEventListener("abort", done, { once: true });
				void exited.then(done);
			});
		return {
			pid,
			output: () => output,
			exited: () => hasExited,
			exitCode: () => child.exitCode,
			async waitForExit(signal: AbortSignal) {
				if (signal.aborted) return null;
				let cancel: () => void = () => {};
				try {
					return await Promise.race([
						exited.then(() => ({ exitCode: child.exitCode })),
						new Promise<null>((resolve) => {
							cancel = () => resolve(null);
							signal.addEventListener("abort", cancel, { once: true });
							if (signal.aborted) cancel();
						}),
					]);
				} finally {
					signal.removeEventListener("abort", cancel);
				}
			},
			async ready(readySignal: AbortSignal) {
				const deadline = Date.now() + executable.timeoutSec * 1000;
				if (!executable.readyText && !executable.readyUrl) {
					if (hasExited) return false;
					return true;
				}
				for (;;) {
					readySignal.throwIfAborted();
					if (hasExited) return false;
					if (executable.readyText && output.includes(executable.readyText))
						return true;
					if (executable.readyUrl) {
						const timeout = new AbortController();
						const timer = setTimeout(() => timeout.abort(), 1000);
						try {
							const response = await fetch(executable.readyUrl, {
								method: "GET",
								redirect: "manual",
								signal: AbortSignal.any([readySignal, timeout.signal]),
							});
							await response.body?.cancel();
							if (response.status >= 200 && response.status < 400) return true;
						} catch {
							readySignal.throwIfAborted();
						} finally {
							clearTimeout(timer);
						}
					}
					if (Date.now() >= deadline) return false;
					const remaining = deadline - Date.now();
					if (executable.readyText && !executable.readyUrl)
						await waitForOutputOrDeadline(remaining, readySignal);
					else
						await waitForOutputOrDeadline(
							Math.min(100, remaining),
							readySignal,
						);
				}
			},
			async stop() {
				if (hasExited) return true;
				try {
					process.kill(-pid, "SIGTERM");
				} catch {
					child.kill("SIGTERM");
				}
				await timed(5000);
				if (!hasExited) {
					try {
						process.kill(-pid, "SIGKILL");
					} catch {
						child.kill("SIGKILL");
					}
					await timed(2000);
				}
				return hasExited;
			},
		};
	};
	const engine = (provider: "docker" | "podman") =>
		provider === "podman" ? podman : docker;
	const engineEnv = (
		provider: "docker" | "podman",
		socket: string,
	): Record<string, string> =>
		provider === "podman"
			? {
					DOCKER_HOST: `unix://${socket}`,
					CONTAINER_HOST: `unix://${socket}`,
				}
			: { DOCKER_HOST: `unix://${socket}` };
	const helmClusterArgs = (cluster: {
		context: string;
		kubeconfig?: string;
	}) => [
		"--kube-context",
		cluster.context,
		...(cluster.kubeconfig ? ["--kubeconfig", cluster.kubeconfig] : []),
	];
	const kubectlClusterArgs = (cluster: {
		context: string;
		kubeconfig?: string;
	}) => [
		"--context",
		cluster.context,
		...(cluster.kubeconfig ? ["--kubeconfig", cluster.kubeconfig] : []),
	];
	const composeProgram = (provider: "docker" | "podman") =>
		provider === "podman" ? podmanCompose : docker;
	const composeArgs = (
		provider: "docker" | "podman",
		files: readonly string[],
		project: string,
		args: string[],
	) => {
		const selected = files.flatMap((file) => ["-f", file]);
		return provider === "podman"
			? ["-p", project, ...selected, ...args]
			: ["compose", "-p", project, ...selected, ...args];
	};
	const withComposeFiles = async <T>(
		executable: Extract<Executable, { kind: "compose" }>,
		serviceEnv: Record<string, Record<string, string>> | undefined,
		serviceMounts:
			| Record<string, { source: string; target: string }[]>
			| undefined,
		action: (files: string[], temp: string) => Promise<T>,
		serviceImages?: Record<string, string>,
		startupId?: string,
	) => {
		let temp: string | undefined;
		const files: string[] = [];
		try {
			temp = fs.mkdtempSync(path.join(os.tmpdir(), "environment-mcp-compose-"));
			fs.chmodSync(temp, 0o700);
			if (executable.file) files.push(executable.file);
			else {
				const file = path.join(temp, "compose.yaml");
				fs.writeFileSync(file, executable.source ?? "", { mode: 0o600 });
				files.push(file);
			}
			const services = new Set([
				...Object.keys(serviceEnv ?? {}),
				...Object.keys(serviceMounts ?? {}),
				...Object.keys(serviceImages ?? {}),
				...(startupId ? executable.services : []),
			]);
			if (services.size) {
				const selected: Record<
					string,
					{
						image?: string;
						labels?: Record<string, string>;
						pull_policy?: "never";
						environment?: Record<string, string>;
						volumes?: {
							type: "bind";
							source: string;
							target: string;
							read_only: true;
						}[];
					}
				> = {};
				for (const service of services) {
					if (!executable.services.includes(service))
						throw new Error("compose-service-override-unavailable");
					const environment = Object.fromEntries(
						Object.entries(serviceEnv?.[service] ?? {}).map(([key, value]) => [
							key,
							value.replaceAll("$", () => "$$"),
						]),
					);
					const mounts = serviceMounts?.[service] ?? [];
					const image = serviceImages?.[service];
					if (image !== undefined && (!image || /[\0\r\n]/.test(image)))
						throw new Error("compose-image-override-unavailable");
					if (
						!Object.keys(environment).length &&
						!mounts.length &&
						image === undefined &&
						!startupId
					)
						continue;
					for (const mount of mounts)
						if (
							!mount.source.startsWith("/") ||
							!mount.target.startsWith("/") ||
							/[\0\r\n]/.test(mount.source) ||
							/[\0\r\n]/.test(mount.target)
						)
							throw new Error("compose-mount-unavailable");
					selected[service] = {
						...(startupId ? { labels: { [startupLabel]: startupId } } : {}),
						...(image !== undefined
							? { image, pull_policy: "never" as const }
							: {}),
						...(Object.keys(environment).length ? { environment } : {}),
						...(mounts.length
							? {
									volumes: mounts.map((mount) => ({
										type: "bind" as const,
										source: mount.source,
										target: mount.target,
										read_only: true as const,
									})),
								}
							: {}),
					};
				}
				if (Object.keys(selected).length) {
					const override = path.join(temp, "override.yaml");
					fs.writeFileSync(override, JSON.stringify({ services: selected }), {
						mode: 0o600,
					});
					files.push(override);
				}
			}
		} catch {
			if (temp) {
				try {
					fs.rmSync(temp, { recursive: true, force: true });
				} catch {
					/* Do not expose private paths. */
				}
			}
			throw new ComposeStartupRefusal();
		}
		const cleanup = () => {
			try {
				fs.rmSync(temp, { recursive: true, force: true });
				return true;
			} catch {
				return false;
			}
		};
		let result: T;
		try {
			result = await action(files, temp);
		} catch (error) {
			// Cleanup must not mask the action's refusal or expose a private path.
			cleanup();
			throw error;
		}
		if (!cleanup()) throw new Error("compose-private-cleanup-unavailable");
		return result;
	};
	const composeProjectContainers = async (
		executable: Extract<Executable, { kind: "compose" }>,
		signal: AbortSignal,
		allowPartial = false,
	) => {
		const { provider, socket, project } = executable;
		const command = engine(provider);
		if (!command) throw new Error("compose-identity-unavailable");
		const observe = (args: string[], stdoutOnly = false) =>
			run(command, [...enginePrefix(provider, socket), ...args], {
				env: engineEnv(provider, socket),
				timeoutSec: 30,
				stdoutOnly,
				signal,
				redact: (value) => value,
			});
		const ids = new Set<string>();
		for (const label of provider === "docker"
			? [dockerProjectLabel]
			: [podmanProjectLabel, dockerProjectLabel]) {
			const result = await observe([
				"ps",
				"--all",
				"--no-trunc",
				"--filter",
				`label=${label}=${project}`,
				"--format",
				"{{.ID}}",
			]);
			if (result.exitCode !== 0 || result.truncated)
				throw new Error("compose-identity-unavailable");
			for (const id of result.output.trim()
				? result.output.trim().split("\n")
				: []) {
				if (!fullContainerId.test(id))
					throw new Error("compose-identity-unavailable");
				ids.add(id);
			}
		}
		if (!ids.size) return { observed: [], uncertain: false };
		if (ids.size > 128) throw new Error("compose-identity-unavailable");
		const result = await observe(
			[
				"container",
				"inspect",
				"--format",
				"{{.Id}}\t{{json .Config.Labels}}",
				...ids,
			],
			true,
		);
		let uncertain =
			result.exitCode !== 0 || result.truncated || result.timedOut;
		const observed = new Map<
			string,
			{ id: string; service: string; startupId: unknown }
		>();
		const seen = new Set<string>();
		// A truncated capture may begin mid-row. Do not treat that fragment
		// as a complete engine observation.
		const rows = result.output.trimEnd().split("\n");
		if (result.truncated) rows.shift();
		for (const line of rows) {
			const fields = line.split("\t");
			const [id = "", rawLabels = ""] = fields;
			if (!ids.has(id) || seen.has(id) || fields.length !== 2) {
				uncertain = true;
				if (ids.has(id)) {
					seen.add(id);
					observed.delete(id);
				}
				continue;
			}
			seen.add(id);
			try {
				const labels = object(JSON.parse(rawLabels));
				const dockerProject = labels[dockerProjectLabel];
				const podmanProject =
					provider === "podman" ? labels[podmanProjectLabel] : undefined;
				const service = labels["com.docker.compose.service"];
				if (
					(dockerProject !== project && podmanProject !== project) ||
					(dockerProject !== undefined && dockerProject !== project) ||
					(podmanProject !== undefined && podmanProject !== project) ||
					typeof service !== "string" ||
					!composeName.test(service)
				) {
					uncertain = true;
					continue;
				}
				observed.set(id, { id, service, startupId: labels[startupLabel] });
			} catch {
				uncertain = true;
			}
		}
		uncertain ||= observed.size !== ids.size;
		if (uncertain && !allowPartial)
			throw new Error("compose-identity-unavailable");
		return { observed: [...observed.values()], uncertain };
	};

	const composeVersionCache = new Map<string, boolean>();
	const recentEmptyCompose = new Map<string, number>();
	const composeEmptyKey = (
		executable: Extract<Executable, { kind: "compose" }>,
	) =>
		`${executable.provider ?? "docker"}\0${executable.socket}\0${executable.project}\0${executable.services.join(",")}`;

	const prepareDockerCompose = async (
		command: string,
		executable: Extract<Executable, { kind: "compose" }>,
		files: string[],
		temp: string,
		projectDirectory: string,
		attribution: string,
		options: { cwd: string; env: Record<string, string>; signal: AbortSignal },
	) => {
		const observe = async (
			args: string[],
			stdoutOnly = false,
			captureLimit?: number,
		) => {
			const result = await run(command, args, {
				...options,
				timeoutSec: 30,
				stdoutOnly,
				captureLimit,
				redact: (value) => value,
			});
			if (captureLimit && result.truncated)
				throw new ComposeStartupRefusal("compose-model-too-large");
			if (result.exitCode !== 0 || result.truncated || result.timedOut)
				throw new ComposeStartupRefusal();
			return result.output.trim();
		};
		let versionSupported = composeVersionCache.get(command);
		if (versionSupported === undefined) {
			const version = /^v?(\d+)\.(\d+)\.(\d+)(?:-desktop\.\d+)?$/.exec(
				await observe(["compose", "version", "--short"], true),
			);
			const [, major, minor, patch] = version?.map(Number) ?? [];
			versionSupported =
				major === 5 ||
				(major === 2 &&
					(Number(minor) > 39 || (minor === 39 && Number(patch) >= 4)));
			composeVersionCache.set(command, versionSupported);
		}
		if (!versionSupported) throw new ComposeStartupRefusal();
		const prefix = ["--project-directory", projectDirectory, "--profile", "*"];
		const model = composeRecord(
			JSON.parse(
				await observe(
					composeArgs("docker", files, executable.project, [
						...prefix,
						"config",
						"--format",
						"json",
					]),
					true,
					composeModelLimit,
				),
			),
		);
		if (
			model.name !== executable.project ||
			Object.keys(model).some(
				(key) =>
					![
						"name",
						"services",
						"networks",
						"volumes",
						"configs",
						"secrets",
					].includes(key) && !key.startsWith("x-"),
			)
		)
			throw new ComposeStartupRefusal();
		checkComposeSelection(model, executable.services);
		// Use the checked, interpolated model, not a second read of mutable
		// Compose YAML / .env. Retain the original directory for relative paths.
		const definitions = composeRecord(model.services);
		const references = {
			networks: new Set<string>(),
			volumes: new Set<string>(),
			configs: new Set<string>(),
			secrets: new Set<string>(),
		};
		const add = (kind: keyof typeof references, source: unknown) => {
			if (
				typeof source !== "string" ||
				!Object.hasOwn(composeRecord(model[kind] ?? {}), source)
			)
				throw new ComposeStartupRefusal();
			references[kind].add(source);
		};
		const list = (value: unknown) => {
			if (value === undefined) return [];
			if (!Array.isArray(value)) throw new ComposeStartupRefusal();
			return value;
		};
		for (const service of executable.services) {
			const definition = composeRecord(definitions[service]);
			if (composeRecord(definition.labels)[startupLabel] !== attribution)
				throw new ComposeStartupRefusal();
			if (definition.network_mode === undefined) {
				const names = Object.keys(composeRecord(definition.networks));
				if (!names.length) throw new ComposeStartupRefusal();
				for (const name of names) add("networks", name);
			}
			for (const raw of list(definition.volumes)) {
				const mount = composeRecord(raw);
				if (mount.type === "volume" && mount.source !== undefined)
					add("volumes", mount.source);
			}
			for (const kind of ["configs", "secrets"] as const)
				for (const raw of list(definition[kind]))
					add(kind, composeRecord(raw).source);
			for (const raw of list(object(definition.build).secrets))
				add("secrets", composeRecord(raw).source);
		}
		for (const kind of ["networks", "volumes", "configs", "secrets"] as const) {
			const declared = composeRecord(model[kind] ?? {});
			model[kind] = Object.fromEntries(
				[...references[kind]].map((name) => [name, declared[name]]),
			);
		}
		model.services = Object.fromEntries(
			executable.services.map((service) => [service, definitions[service]]),
		);
		for (const kind of ["configs", "secrets"] as const) {
			// Local file/inline definitions are materialized by Docker Compose
			// for these containers; do not allow external/driver-backed mutation.
			for (const definition of Object.values(
				composeRecord(model[kind] ?? {}),
			)) {
				const fields = composeRecord(definition);
				if (
					Object.keys(fields).some(
						(key) => !["name", "file", "environment", "content"].includes(key),
					)
				)
					throw new ComposeStartupRefusal();
			}
		}
		await Promise.all(
			(["network", "volume"] as const).map(async (kind) => {
				const resources = composeRecord(model[`${kind}s`] ?? {});
				if (!Object.keys(resources).length) return;
				const listing = await observe([
					kind,
					"ls",
					"--format",
					kind === "network" ? "{{.ID}}\t{{.Name}}" : "{{.Name}}",
					...(kind === "network" ? ["--no-trunc"] : []),
				]);
				const listed = new Map<string, string[]>();
				for (const line of listing ? listing.split("\n") : []) {
					const fields = line.split("\t");
					const [id, name] = kind === "network" ? fields : [line, line];
					if (
						!name ||
						!composeName.test(name) ||
						!id ||
						(kind === "network" &&
							(fields.length !== 2 || !fullContainerId.test(id)))
					)
						throw new ComposeStartupRefusal();
					listed.set(name, [...(listed.get(name) ?? []), id]);
				}
				const seen = new Set<string>();
				const toInspect: {
					key: string;
					name: string;
					id: string;
					spec: Record<string, unknown>;
				}[] = [];
				for (const [key, raw] of Object.entries(resources)) {
					const spec = composeRecord(raw);
					const name = spec.name;
					if (
						typeof name !== "string" ||
						!composeName.test(name) ||
						seen.has(name)
					)
						throw new ComposeStartupRefusal();
					seen.add(name);
					const matches = listed.get(name) ?? [];
					if (!matches.length && spec.external !== true) {
						verifyDockerResourceCreation(kind, spec);
						if (kind === "network") {
							const labels = composeRecord(spec.labels ?? {});
							if (Object.hasOwn(labels, defaultBridgeLabel))
								throw new ComposeStartupRefusal();
							if (!Object.keys(composeRecord(spec.ipam ?? {})).length)
								spec.labels = { ...labels, [defaultBridgeLabel]: "true" };
						}
						continue;
					}
					const [id] = matches;
					if (matches.length !== 1 || !id) throw new ComposeStartupRefusal();
					toInspect.push({ key, name, id, spec });
				}
				await Promise.all(
					toInspect.map(async ({ key, name, id, spec }) => {
						const live = composeRecord(
							JSON.parse(
								await observe([kind, "inspect", "--format", "{{json .}}", id]),
							),
						);
						if (live.Name !== name || (kind === "network" && live.Id !== id))
							throw new ComposeStartupRefusal();
						verifyDockerResourceReuse(
							kind,
							spec,
							live,
							executable.project,
							key,
						);
						if (kind === "network") {
							// Default addressing works without changing the existing network.
							// We do not prove compatibility for static endpoint requests.
							for (const service of executable.services) {
								const definition = composeRecord(definitions[service]);
								const attachment = object(object(definition.networks)[key]);
								if (
									[
										"ipv4_address",
										"ipv6_address",
										"link_local_ips",
										"mac_address",
										"driver_opts",
									].some((field) => attachment[field] !== undefined)
								)
									throw new ComposeStartupRefusal();
							}
						}
						// Match the unique exact name and verify its current ID above.
						// Use the exact name for broad Compose v2 external resolution.
						resources[key] = { name, external: true };
					}),
				);
			}),
		);
		const file = path.join(temp, "verified.json");
		// Supported Compose releases escape dollars in the interpolated
		// `config` output for round-tripping. Do not escape them a second time.
		fs.writeFileSync(file, JSON.stringify(model), { mode: 0o600 });
		return [file];
	};
	const inspect = async (
		provider: "docker" | "podman",
		socket: string,
		ids: string[],
		signal: AbortSignal,
		includeService: boolean,
	) => {
		const command = engine(provider);
		if (!command) throw new Error(`${provider}-unavailable`);
		const result = await run(
			command,
			[
				...enginePrefix(provider, socket),
				"inspect",
				"--format",
				"{{.State.Running}}\t{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}" +
					(includeService
						? '\t{{$service := index .Config.Labels "com.docker.compose.service"}}{{if and $service (le (len $service) 128)}}{{printf "%q" $service}}{{else}}""{{end}}'
						: ""),
				...ids,
			],
			{
				env: engineEnv(provider, socket),
				timeoutSec: 15,
				signal,
				redact: (value) => value,
			},
		);
		if (result.exitCode !== 0 || result.truncated)
			throw new Error("inspect-unavailable");
		return parseContainerInspection(result.output, ids.length, includeService);
	};
	return {
		processStart: startProcess,
		async waitContainerExit({ provider, socket, container, signal }) {
			// The service supplies only controller-recorded immutable IDs. No name
			// lookup, adopted container or command that mutates the workload.
			if (!/^[0-9a-f]{64}$/.test(container) || signal.aborted) return null;
			const command = engine(provider);
			if (!command) return null;
			const child = Bun.spawn(
				[command, ...enginePrefix(provider, socket), "wait", container],
				{
					env: {
						...Object.fromEntries(
							inherited.flatMap((key) =>
								process.env[key] ? [[key, process.env[key] as string]] : [],
							),
						),
						...engineEnv(provider, socket),
					},
					stdin: "ignore",
					stdout: "pipe",
					stderr: "ignore",
				},
			);
			const cancel = () => child.kill("SIGKILL");
			signal.addEventListener("abort", cancel, { once: true });
			if (signal.aborted) cancel();
			try {
				let output = "";
				for await (const chunk of child.stdout) {
					output += new TextDecoder().decode(chunk);
					if (output.length > 256) {
						cancel();
						return null;
					}
				}
				const code = await child.exited;
				if (signal.aborted || code !== 0 || !/^\d+$/.test(output.trim()))
					return null;
				const exitCode = Number(output.trim());
				return Number.isSafeInteger(exitCode) ? { exitCode } : null;
			} catch {
				return null;
			} finally {
				signal.removeEventListener("abort", cancel);
				cancel();
				await child.exited;
			}
		},
		containerIdentities: async ({ provider, socket, containers, signal }) => {
			const command = engine(provider);
			if (!command) throw new Error(`${provider}-unavailable`);
			const result = await run(
				command,
				[
					...enginePrefix(provider, socket),
					"inspect",
					"--format",
					'{{.Id}}\t{{.Image}}\t{{index .Config.Labels "com.docker.compose.service"}}',
					...containers,
				],
				{
					env: engineEnv(provider, socket),
					timeoutSec: 15,
					signal,
					redact: (value) => value,
				},
			);
			if (result.exitCode !== 0)
				throw new Error("container-identity-unavailable");
			return result.output
				.split("\n")
				.map((line) => line.trim())
				.filter(Boolean)
				.flatMap((line) => {
					const [container = "", imageId = "", service = ""] = line.split("\t");
					if (!container || !imageId) return [];
					return [
						{
							container,
							imageId,
							...(service ? { service } : {}),
						},
					];
				});
		},
		launchEquivalenceKey: async ({ program, cwd, signal }) => {
			const result = await run(program, [], {
				cwd,
				env: {},
				isolated: true,
				timeoutSec: 3,
				signal,
				redact: (value) => value,
				stdoutOnly: true,
				captureLimit: 72,
			});
			return result.exitCode === 0 &&
				!result.timedOut &&
				!result.truncated &&
				!signal.aborted
				? parseLaunchDigest(result.output)
				: null;
		},
		dockerImageId: async ({ socket, imageId, signal }) => {
			if (!docker) return null;
			const result = await run(
				docker,
				[
					"--host",
					`unix://${socket}`,
					"image",
					"inspect",
					"--format",
					"{{.Id}}",
					imageId,
				],
				{
					env: {},
					timeoutSec: 3,
					signal,
					redact: (value) => value,
					stdoutOnly: true,
					captureLimit: 72,
				},
			);
			return result.exitCode === 0 &&
				!result.timedOut &&
				!result.truncated &&
				!signal.aborted
				? parseLaunchDigest(result.output)
				: null;
		},
		containerRun: async ({
			executable,
			cwd,
			env,
			telemetry,
			noPull,
			signal,
			redact,
		}) => {
			const provider = executable.provider ?? "docker";
			const command = engine(provider);
			if (!command)
				return {
					containerId: null,
					timedOut: false,
					output: `${provider}-unavailable`,
					truncated: false,
				};
			const { args, env: values } = containerRunArgs(
				executable,
				env,
				telemetry,
				noPull,
			);
			const result = await run(command, args, {
				cwd,
				env: { ...engineEnv(provider, executable.socket), ...values },
				timeoutSec: executable.timeoutSec,
				signal,
				redact,
			});
			const containerId =
				result.output
					.split("\n")
					.map((line) => line.trim())
					.find((line) => /^[a-f0-9]{12,64}$/.test(line)) ?? null;
			return {
				containerId: result.exitCode === 0 ? containerId : null,
				timedOut: result.timedOut,
				output: result.output,
				truncated: result.truncated,
			};
		},
		command: ({ executable, cwd, env, redact, onOutput, signal }) =>
			run(executable.program, executable.args, {
				cwd,
				env,
				timeoutSec: executable.timeoutSec,
				signal,
				redact,
				onOutput,
			}),
		dockerBuild: async ({
			executable,
			cwd,
			secrets,
			redact,
			onOutput,
			signal,
		}) => {
			const provider = executable.provider ?? "docker";
			const command = engine(provider);
			if (!command)
				return {
					exitCode: null,
					timedOut: false,
					output: `${provider}-unavailable`,
					truncated: false,
				};
			const temp = fs.mkdtempSync(
				path.join(os.tmpdir(), "environment-mcp-build-"),
			);
			try {
				fs.chmodSync(temp, 0o700);
				const iidFile = path.join(temp, "image-id");
				let dockerfile = executable.dockerfile;
				if (executable.dockerfileSource) {
					const file = path.join(temp, "Dockerfile");
					fs.writeFileSync(file, executable.dockerfileSource, { mode: 0o600 });
					dockerfile = file;
				}
				const secretFiles: { id: string; file: string }[] = [];
				for (const secret of executable.secrets) {
					const file = path.join(temp, `secret-${secret.id}`);
					fs.writeFileSync(file, secrets[secret.id] ?? "", { mode: 0o600 });
					secretFiles.push({ id: secret.id, file });
				}
				const args = buildArgs(executable, {
					imageId: iidFile,
					dockerfile,
					secrets: secretFiles,
				});
				const result = await run(command, args, {
					cwd,
					env: {
						...engineEnv(provider, executable.socket),
						DOCKER_BUILDKIT: "1",
					},
					timeoutSec: executable.timeoutSec,
					signal,
					redact,
					onOutput,
				});
				let imageId: string | undefined;
				if (result.exitCode === 0)
					try {
						const value = fs.readFileSync(iidFile, "utf8").trim();
						if (/^sha256:[a-f0-9]{64}$/.test(value)) imageId = value;
					} catch {
						/* The caller can still observe the configured tag. */
					}
				return { ...result, ...(imageId ? { imageId } : {}) };
			} finally {
				fs.rmSync(temp, { recursive: true, force: true });
			}
		},
		composeUp: async ({
			executable,
			cwd,
			env,
			serviceEnv,
			serviceMounts,
			serviceImages,
			noBuild,
			startupId,
			redact,
			signal,
			onTiming,
		}) => {
			const preflightStarted = performance.now();
			const { provider, socket, project } = executable;
			const command = composeProgram(provider);
			if (
				provider !== "docker" ||
				!command ||
				Object.keys(env).some((key) =>
					/^(COMPOSE|DOCKER|CONTAINER|PODMAN)_/.test(key),
				)
			)
				throw new ComposeStartupRefusal();
			const attribution = startupId ?? crypto.randomUUID();
			return withComposeFiles(
				executable,
				serviceEnv,
				serviceMounts,
				async (files, temp) => {
					const options = {
						cwd,
						env: {
							...env,
							...engineEnv(provider, socket),
							COMPOSE_REMOVE_ORPHANS: "false",
						},
						signal,
					};
					const common = [
						"up",
						"-d",
						"--no-recreate",
						...(noBuild ? ["--no-build"] : []),
					];
					let args: string[];
					try {
						const emptyKey = composeEmptyKey(executable);
						const verifiedEmptyAt = recentEmptyCompose.get(emptyKey);
						recentEmptyCompose.delete(emptyKey);
						if (
							verifiedEmptyAt === undefined ||
							Date.now() - verifiedEmptyAt > 2000
						) {
							const { observed: candidates } = await composeProjectContainers(
								executable,
								signal,
							);
							if (
								candidates.some(({ service }) =>
									executable.services.includes(service),
								)
							)
								throw new ComposeStartupRefusal();
						}
						const projectDirectory = executable.file
							? path.dirname(executable.file)
							: cwd;
						const verified = await prepareDockerCompose(
							command,
							executable,
							files,
							temp,
							projectDirectory,
							attribution,
							options,
						);
						args = composeArgs(provider, verified, project, [
							"--project-directory",
							projectDirectory,
							"--profile",
							"*",
							...common,
							...executable.services,
						]);
						signal.throwIfAborted();
					} catch (error) {
						if (error instanceof ComposeStartupRefusal) throw error;
						throw new ComposeStartupRefusal();
					} finally {
						onTiming?.(
							"preflight",
							Math.round(performance.now() - preflightStarted),
						);
					}
					const upStarted = performance.now();
					try {
						return await run(command, args, {
							...options,
							timeoutSec: executable.timeoutSec,
							redact,
						});
					} finally {
						onTiming?.("up", Math.round(performance.now() - upStarted));
					}
				},
				serviceImages,
				attribution,
			);
		},
		composeContainers: async ({
			executable,
			allowEmpty,
			startupId,
			signal,
		}) => {
			const { observed: candidates, uncertain } =
				await composeProjectContainers(
					executable,
					signal,
					startupId !== undefined,
				);
			const selected = candidates.filter(({ service }) =>
				executable.services.includes(service),
			);
			const verified = selected
				.filter(
					(item) => startupId === undefined || item.startupId === startupId,
				)
				.map(({ id }) => id);
			if (uncertain || verified.length !== selected.length)
				return { verified, uncertain: true };
			if (!allowEmpty && !verified.length)
				throw new Error("compose-identity-unavailable");
			if (startupId === undefined && allowEmpty && !verified.length)
				recentEmptyCompose.set(composeEmptyKey(executable), Date.now());
			return verified;
		},
		networkCreate: async ({ executable, signal, redact }) => {
			const provider = executable.provider;
			const command = engine(provider);
			if (!command)
				return {
					networkId: null,
					output: `${provider}-unavailable`,
					truncated: false,
				};
			const result = await run(
				command,
				[
					...enginePrefix(provider, executable.socket),
					"network",
					"create",
					"--driver",
					"bridge",
					"--label",
					"environment-mcp=true",
					"--label",
					`environment-mcp-app=${executable.app}`,
					"--label",
					`environment-mcp-target=${executable.target}`,
					executable.network,
				],
				{
					env: engineEnv(provider, executable.socket),
					timeoutSec: executable.timeoutSec,
					signal,
					redact,
				},
			);
			if (result.exitCode !== 0)
				return {
					networkId: null,
					output: result.output,
					truncated: result.truncated,
				};
			const created = result.output
				.trim()
				.split("\n")
				.map((line) => line.trim())
				.filter(Boolean)
				.at(-1);
			let networkId =
				created && /^[a-f0-9]{12,64}$/.test(created) ? created : undefined;
			if (provider === "podman" || !networkId) {
				const inspected = await (async () => {
					const inspectResult = await run(
						command,
						[
							...enginePrefix(provider, executable.socket),
							"network",
							"inspect",
							executable.network,
						],
						{
							env: engineEnv(provider, executable.socket),
							timeoutSec: 15,
							signal,
							redact,
						},
					);
					if (inspectResult.exitCode !== 0) return undefined;
					try {
						const parsed = JSON.parse(inspectResult.output) as unknown;
						const item = Array.isArray(parsed) ? parsed[0] : parsed;
						if (!item || typeof item !== "object") return undefined;
						const id =
							(item as { Id?: unknown; id?: unknown }).Id ??
							(item as { Id?: unknown; id?: unknown }).id;
						return typeof id === "string" ? id : undefined;
					} catch {
						return undefined;
					}
				})();
				networkId = inspected;
			}
			if (!networkId)
				return {
					networkId: null,
					output: result.output,
					truncated: result.truncated,
				};
			return {
				networkId,
				output: result.output,
				truncated: result.truncated,
			};
		},
		networkInspect: async ({ socket, provider = "docker", name, signal }) => {
			const command = engine(provider);
			if (!command) throw new Error(`${provider}-unavailable`);
			const result = await run(
				command,
				[...enginePrefix(provider, socket), "network", "inspect", name],
				{
					env: engineEnv(provider, socket),
					timeoutSec: 15,
					signal,
					redact: (value) => value,
				},
			);
			if (result.exitCode !== 0) return null;
			try {
				const parsed = JSON.parse(result.output) as unknown;
				const item = Array.isArray(parsed) ? parsed[0] : parsed;
				if (!item || typeof item !== "object") return null;
				const value = item as Record<string, unknown>;
				const id = value.Id ?? value.id;
				const actualName = value.Name ?? value.name;
				if (typeof id !== "string" || typeof actualName !== "string")
					return null;
				const rawLabels = value.Labels ?? value.labels;
				const labels =
					rawLabels &&
					typeof rawLabels === "object" &&
					!Array.isArray(rawLabels)
						? Object.fromEntries(
								Object.entries(rawLabels).filter(
									(entry): entry is [string, string] =>
										typeof entry[1] === "string",
								),
							)
						: {};
				const rawContainers = value.Containers ?? value.containers;
				const containers = Array.isArray(rawContainers)
					? rawContainers
							.map((container) =>
								container && typeof container === "object"
									? ((container as { Id?: unknown; id?: unknown }).Id ??
										(container as { Id?: unknown; id?: unknown }).id)
									: undefined,
							)
							.filter((entry): entry is string => typeof entry === "string")
					: rawContainers && typeof rawContainers === "object"
						? Object.keys(rawContainers)
						: [];
				return { id, name: actualName, labels, containers };
			} catch {
				return null;
			}
		},
		networkConnect: async ({
			socket,
			provider = "docker",
			networkId,
			containers,
			signal,
		}) => {
			const command = engine(provider);
			if (!command) throw new Error(`${provider}-unavailable`);
			const connected: string[] = [];
			for (const container of containers) {
				const result = await run(
					command,
					[
						...enginePrefix(provider, socket),
						"network",
						"connect",
						networkId,
						container,
					],
					{
						env: engineEnv(provider, socket),
						timeoutSec: 30,
						signal,
						redact: (value) => value,
					},
				);
				if (result.exitCode === 0) connected.push(container);
			}
			return connected;
		},
		networkRemove: async ({
			socket,
			provider = "docker",
			networkId,
			name,
			signal,
			redact,
		}) => {
			const command = engine(provider);
			if (!command) return false;
			const before = await run(
				command,
				[...enginePrefix(provider, socket), "network", "inspect", name],
				{
					env: engineEnv(provider, socket),
					timeoutSec: 15,
					signal,
					redact,
				},
			);
			if (before.exitCode !== 0) return true;
			try {
				const parsed = JSON.parse(before.output) as unknown;
				const item = Array.isArray(parsed) ? parsed[0] : parsed;
				const containers =
					item && typeof item === "object"
						? ((item as { Containers?: unknown; containers?: unknown })
								.Containers ??
							(item as { Containers?: unknown; containers?: unknown })
								.containers)
						: undefined;
				if (
					(Array.isArray(containers) && containers.length > 0) ||
					(containers &&
						typeof containers === "object" &&
						Object.keys(containers).length > 0)
				)
					return false;
			} catch {
				return false;
			}
			const removed = await run(
				command,
				[...enginePrefix(provider, socket), "network", "rm", networkId],
				{
					env: engineEnv(provider, socket),
					timeoutSec: 30,
					signal,
					redact,
				},
			);
			if (removed.exitCode !== 0) return false;
			const inspected = await run(
				command,
				[...enginePrefix(provider, socket), "network", "inspect", name],
				{
					env: engineEnv(provider, socket),
					timeoutSec: 15,
					signal,
					redact,
				},
			);
			return inspected.exitCode !== 0;
		},
		helmInstall: async ({ executable, cluster, runLabel, signal, redact }) => {
			const outputs: string[] = [];
			let timedOut = false;
			let truncated = false;
			const finish = (
				exitCode: number | null,
				extra: {
					created?: {
						release: string;
						namespace: string;
						revision: number;
						label: string;
					};
					deployments?: string[];
					readiness?: "ready" | "waiting" | "unknown";
				} = {},
			) => {
				const output = outputs.filter(Boolean).join("\n");
				return {
					exitCode,
					timedOut,
					output:
						output.length > outputLimit
							? `[truncated]\n${output.slice(-outputLimit)}`
							: output,
					truncated: truncated || output.length > outputLimit,
					created: extra.created,
					deployments: extra.deployments ?? [],
					readiness: extra.readiness ?? ("unknown" as const),
				};
			};
			const command = helm;
			if (!command) return finish(null, { readiness: "unknown" });
			const helmRun = async (args: string[], timeoutSec: number) => {
				const result = await run(
					command,
					[...helmClusterArgs(cluster), ...args],
					{
						env: cluster.environment,
						timeoutSec,
						signal,
						redact,
					},
				);
				outputs.push(result.output);
				timedOut ||= result.timedOut;
				truncated ||= result.truncated;
				return result;
			};
			const namespace = executable.namespace;
			const release = executable.release;
			const occupied = await helmRun(
				[
					"list",
					"--namespace",
					namespace,
					"--filter",
					`^${release}$`,
					"-o",
					"json",
				],
				30,
			);
			if (occupied.exitCode !== 0)
				return finish(occupied.exitCode, { readiness: "unknown" });
			try {
				const listed = JSON.parse(occupied.output) as unknown;
				if (!Array.isArray(listed))
					return finish(null, { readiness: "unknown" });
				if (listed.length) return finish(1, { readiness: "unknown" });
			} catch {
				return finish(null, { readiness: "unknown" });
			}
			const inputs = [
				"--namespace",
				namespace,
				...executable.values.flatMap((file) => [
					"--values",
					path.join(executable.chart, file),
				]),
				...Object.entries(executable.setString).flatMap(([key, value]) => [
					"--set-string",
					`${key}=${value}`,
				]),
			];
			const rendered = await helmRun(
				["template", release, executable.chart, ...inputs, "--skip-crds"],
				Math.min(executable.timeoutSec, 120),
			);
			if (rendered.exitCode !== 0)
				return finish(rendered.exitCode, { readiness: "unknown" });
			let planned: string[];
			try {
				planned = helmDeployments(rendered.output, namespace);
			} catch {
				return finish(1, { readiness: "unknown" });
			}
			const installed = await helmRun(
				[
					"install",
					release,
					executable.chart,
					...inputs,
					"--labels",
					`environment-mcp-run=${runLabel}`,
					"--skip-crds",
					"--no-hooks",
				],
				executable.timeoutSec,
			);
			if (installed.exitCode !== 0)
				return finish(installed.exitCode, { readiness: "unknown" });
			const metadata = await helmRun(
				["get", "metadata", release, "--namespace", namespace, "-o", "json"],
				30,
			);
			if (metadata.exitCode !== 0)
				return finish(null, { readiness: "unknown" });
			let revision: number;
			try {
				const parsed = object(JSON.parse(metadata.output));
				const labels = object(parsed.labels);
				if (
					parsed.name !== release ||
					parsed.namespace !== namespace ||
					parsed.revision !== 1 ||
					parsed.status !== "deployed" ||
					labels["environment-mcp-run"] !== runLabel ||
					!Number.isSafeInteger(parsed.revision)
				)
					return finish(null, { readiness: "unknown" });
				revision = Number(parsed.revision);
			} catch {
				return finish(null, { readiness: "unknown" });
			}
			const created = {
				release,
				namespace,
				revision,
				label: runLabel,
			};
			const manifest = await helmRun(
				["get", "manifest", release, "--namespace", namespace],
				30,
			);
			if (manifest.exitCode !== 0)
				return finish(null, {
					created,
					deployments: planned,
					readiness: "unknown",
				});
			try {
				const installedDeployments = helmDeployments(
					manifest.output,
					namespace,
				);
				if (JSON.stringify(installedDeployments) !== JSON.stringify(planned))
					return finish(null, {
						created,
						deployments: planned,
						readiness: "unknown",
					});
				if (!kubectl)
					return finish(null, {
						created,
						deployments: planned,
						readiness: "unknown",
					});
				const deadline =
					Date.now() + Math.min(60_000, executable.timeoutSec * 1000);
				let readiness: "ready" | "waiting" | "unknown" = "waiting";
				while (Date.now() < deadline) {
					const current = await run(
						kubectl,
						[
							...kubectlClusterArgs(cluster),
							"get",
							"deployment",
							...installedDeployments,
							"--namespace",
							namespace,
							"-o",
							"json",
						],
						{
							env: cluster.environment,
							timeoutSec: 10,
							signal,
							redact,
						},
					);
					outputs.push(current.output);
					timedOut ||= current.timedOut;
					truncated ||= current.truncated;
					if (current.exitCode !== 0) {
						readiness = "unknown";
						break;
					}
					try {
						const data = object(JSON.parse(current.output));
						const items = Array.isArray(data.items)
							? data.items.map(object)
							: [object(data)];
						if (items.length !== installedDeployments.length) {
							readiness = "waiting";
						} else {
							const ready = items.every((item) => {
								const metadata = object(item.metadata);
								const annotations = object(metadata.annotations);
								const status = object(item.status);
								const conditions = Array.isArray(status.conditions)
									? status.conditions.map(object)
									: [];
								return (
									installedDeployments.includes(String(metadata.name)) &&
									metadata.namespace === namespace &&
									annotations["meta.helm.sh/release-name"] === release &&
									annotations["meta.helm.sh/release-namespace"] === namespace &&
									Number.isSafeInteger(metadata.generation) &&
									Number(status.observedGeneration) >=
										Number(metadata.generation) &&
									conditions.some(
										(condition) =>
											condition.type === "Available" &&
											condition.status === "True",
									)
								);
							});
							readiness = ready ? "ready" : "waiting";
						}
					} catch {
						readiness = "unknown";
						break;
					}
					if (readiness === "ready") break;
					await Bun.sleep(500);
					signal.throwIfAborted();
				}
				return finish(0, {
					created,
					deployments: installedDeployments,
					readiness,
				});
			} catch {
				return finish(null, {
					created,
					deployments: planned,
					readiness: "unknown",
				});
			}
		},
		helmUninstall: async ({
			cluster,
			release,
			namespace,
			revision,
			label,
			signal,
			redact,
		}) => {
			const command = helm;
			if (!command) return false;
			const helmRun = (args: string[], timeoutSec: number) =>
				run(command, [...helmClusterArgs(cluster), ...args], {
					env: cluster.environment,
					timeoutSec,
					signal,
					redact,
				});
			const list = () =>
				helmRun(
					[
						"list",
						"--namespace",
						namespace,
						"--filter",
						`^${release}$`,
						"-o",
						"json",
					],
					30,
				);
			const metadata = await helmRun(
				["get", "metadata", release, "--namespace", namespace, "-o", "json"],
				30,
			);
			if (metadata.exitCode !== 0) {
				const absent = await list();
				if (absent.exitCode !== 0) return false;
				try {
					const listed = JSON.parse(absent.output) as unknown;
					return Array.isArray(listed) && listed.length === 0;
				} catch {
					return false;
				}
			}
			try {
				const parsed = object(JSON.parse(metadata.output));
				const labels = object(parsed.labels);
				if (
					parsed.name !== release ||
					parsed.namespace !== namespace ||
					parsed.revision !== revision ||
					labels["environment-mcp-run"] !== label
				)
					return false;
			} catch {
				return false;
			}
			const removed = await helmRun(
				["uninstall", release, "--namespace", namespace, "--wait"],
				60,
			);
			if (removed.exitCode !== 0) return false;
			const absent = await list();
			if (absent.exitCode !== 0) return false;
			try {
				const listed = JSON.parse(absent.output) as unknown;
				return Array.isArray(listed) && listed.length === 0;
			} catch {
				return false;
			}
		},
		containersReady: async ({
			socket,
			provider = "docker",
			containers,
			requireHealth = false,
			includeService = false,
			signal,
		}) => {
			if (!containers.length)
				return {
					readiness: "unknown" as const,
					source: `${provider}-running` as const,
				};
			try {
				const states = await inspect(
					provider,
					socket,
					containers,
					signal,
					includeService,
				);
				const attachBatch = <T extends Record<string, unknown>>(value: T) => {
					if (!includeService || states.length !== containers.length)
						return value;
					const byContainer: Record<
						string,
						{
							readiness: "ready" | "waiting" | "unknown";
							source:
								| `${typeof provider}-health`
								| `${typeof provider}-running`;
							service?: string;
						}
					> = {};
					for (let index = 0; index < containers.length; index++) {
						const id = containers[index];
						const state = states[index];
						if (!id || !state) continue;
						const meta = state.service ? { service: state.service } : {};
						if (!state.running) {
							byContainer[id] = {
								readiness: "waiting",
								source: `${provider}-running`,
								...meta,
							};
						} else if (state.health === "none") {
							byContainer[id] = requireHealth
								? {
										readiness: "unknown",
										source: `${provider}-health`,
										...meta,
									}
								: {
										readiness: "ready",
										source: `${provider}-running`,
										...meta,
									};
						} else {
							byContainer[id] = {
								readiness: state.health === "healthy" ? "ready" : "waiting",
								source: `${provider}-health`,
								...meta,
							};
						}
					}
					Object.defineProperty(
						value,
						Symbol.for("environment-mcp.containersReadyByContainer"),
						{ value: byContainer, enumerable: false },
					);
					return value;
				};
				const service = states.length === 1 ? states[0]?.service : undefined;
				const metadata = service ? { service } : {};
				if (states.some((state) => !state.running))
					return attachBatch({
						readiness: "waiting" as const,
						source: `${provider}-running` as const,
					});
				if (states.every((state) => state.health === "none")) {
					if (requireHealth)
						return attachBatch({
							readiness: "unknown" as const,
							source: `${provider}-health` as const,
						});
					return attachBatch({
						readiness: "ready" as const,
						source: `${provider}-running` as const,
						...metadata,
					});
				}
				return attachBatch({
					readiness: states.some(
						(state) =>
							state.health !== "healthy" &&
							(requireHealth || state.health !== "none"),
					)
						? ("waiting" as const)
						: ("ready" as const),
					source: `${provider}-health` as const,
					...metadata,
				});
			} catch {
				return {
					readiness: "unknown" as const,
					source: `${provider}-running` as const,
				};
			}
		},
		probeEndpoints: async ({ endpoints, signal }) => {
			const statuses: Record<string, "ready" | "unreachable"> = {};
			await Promise.all(
				endpoints.slice(0, 8).map(async ({ name, url }) => {
					const timeout = new AbortController();
					const timer = setTimeout(() => timeout.abort(), 1000);
					try {
						const response = await fetch(url, {
							method: "GET",
							redirect: "manual",
							signal: AbortSignal.any([signal, timeout.signal]),
						});
						await response.body?.cancel();
						statuses[name] =
							response.status >= 200 && response.status < 400
								? "ready"
								: "unreachable";
					} catch {
						signal.throwIfAborted();
						statuses[name] = "unreachable";
					} finally {
						clearTimeout(timer);
					}
				}),
			);
			return statuses;
		},
		stopContainers: async ({
			containers,
			socket,
			provider = "docker",
			signal,
		}) => {
			const command = engine(provider);
			if (!command) throw new Error(`${provider}-unavailable`);
			const targets = containers.slice(0, 32);
			const prefix = enginePrefix(provider, socket);
			const env = engineEnv(provider, socket);
			const results: (string | undefined)[] = new Array(targets.length);
			let nextIndex = 0;
			const concurrency = Math.min(8, targets.length);
			await Promise.all(
				Array.from({ length: concurrency }, async () => {
					for (;;) {
						if (signal.aborted) break;
						const index = nextIndex++;
						if (index >= targets.length) break;
						const id = targets[index];
						if (!id) break;
						try {
							const result = await run(command, [...prefix, "rm", "-f", id], {
								env,
								timeoutSec: 30,
								signal,
								redact: (value) => value,
							});
							if (result.exitCode === 0) results[index] = id;
						} catch (error) {
							if (signal.aborted) break;
							throw error;
						}
					}
				}),
			);
			return results.filter((id): id is string => id !== undefined);
		},
		logs: async ({
			containers,
			socket,
			provider = "docker",
			tail,
			redact,
			signal,
		}) => {
			const command = engine(provider);
			if (!command) throw new Error(`${provider}-unavailable`);
			const prefix = enginePrefix(provider, socket);
			const env = engineEnv(provider, socket);
			const parts = await Promise.all(
				containers.slice(0, 8).map(async (id) => {
					const result = await run(
						command,
						[...prefix, "logs", "--tail", String(tail), id],
						{
							env,
							timeoutSec: 20,
							signal,
							redact,
						},
					);
					return `== ${id.slice(0, 12)} ==\n${result.output}`;
				}),
			);
			const text = parts.join("\n");
			return text.slice(0, 48 * 1024);
		},
	};
}

/** Resolve only declared environment references; never expand an empty or
 * caller-authored name. Missing references refuse before issuance. */
export function resolveExecutionEnvironment(refs: Record<string, string>) {
	const values: Record<string, string> = {};
	for (const [key, reference] of Object.entries(refs)) {
		const value = process.env[reference];
		if (!value) throw new Error("execution-credential-reference-unavailable");
		values[key] = value;
	}
	return values;
}

export function redactValues(values: readonly string[]) {
	return (text: string) =>
		values
			.filter((value) => value.length >= 4)
			.reduce(
				(current, value) => current.split(value).join("[REDACTED]"),
				text,
			);
}
