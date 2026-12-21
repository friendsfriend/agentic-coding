import * as z from "zod/v4";
import { action, identifier } from "../configuration/primitives.ts";

const envName = z.string().regex(/^[A-Z_][A-Z0-9_]{0,127}$/);
/** Container environment names follow the v2 Compose service-reference key
 * grammar; they are never used as host process environment names. */
const containerEnvName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/);
const commandName = z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/);

export const commandExecutableSchema = z.strictObject({
	kind: z.literal("command"),
	program: z.string().min(1).max(4096),
	args: z
		.array(z.string().max(65536))
		.max(64)
		.refine(
			(args) =>
				args.reduce((bytes, arg) => bytes + Buffer.byteLength(arg), 0) <=
				131072,
		)
		.default([]),
	env: z.record(envName, z.string().max(16000)).default({}),
	envRefs: z.record(envName, envName).default({}),
	timeoutSec: z.number().int().min(1).max(7200).default(600),
});

const loopbackReadiness = (value: string) => {
	try {
		const url = new URL(value);
		return (
			["http:", "https:"].includes(url.protocol) &&
			["127.0.0.1", "[::1]"].includes(url.hostname) &&
			!url.username &&
			!url.password &&
			!url.hash
		);
	} catch {
		return false;
	}
};

export const processExecutableSchema = z
	.strictObject({
		kind: z.literal("process"),
		program: z
			.string()
			.min(1)
			.max(4096)
			.refine((value) => value.startsWith("/")),
		args: z
			.array(z.string().max(65536))
			.max(64)
			.refine(
				(args) =>
					args.reduce((bytes, arg) => bytes + Buffer.byteLength(arg), 0) <=
					131072,
			)
			.default([]),
		env: z.record(envName, z.string().max(16000)).default({}),
		envRefs: z.record(envName, envName).default({}),
		readyText: z.string().min(1).max(512).optional(),
		readyUrl: z.string().min(1).max(4096).refine(loopbackReadiness).optional(),
		telemetry: z.literal("otlp-http-json").optional(),
		timeoutSec: z.number().int().min(1).max(7200).default(300),
	})
	.refine((value) => !(value.readyText && value.readyUrl), {
		message: "Choose one process readiness signal",
	});

export const containerRunExecutableSchema = z.strictObject({
	kind: z.literal("container-run"),
	provider: z.enum(["docker", "podman"]).default("docker"),
	socket: z
		.string()
		.min(1)
		.max(4096)
		.refine((value) => value.startsWith("/")),
	image: z.string().min(1).max(512),
	name: z.string().regex(/^environment-mcp-[a-z0-9][a-z0-9_.-]{0,120}$/),
	ports: z
		.array(
			z.strictObject({
				host: z.number().int().min(1).max(65535),
				container: z.number().int().min(1).max(65535),
				address: z.enum(["127.0.0.1", "::1"]).default("127.0.0.1"),
			}),
		)
		.max(16)
		.default([]),
	env: z.record(envName, z.string().max(16000)).default({}),
	envRefs: z.record(envName, envName).default({}),
	readiness: z.enum(["running", "healthy"]).default("running"),
	/** External OTLP/HTTP JSON capture through the controller host gateway. */
	telemetry: z.literal("otlp-http-json").optional(),
	timeoutSec: z.number().int().min(1).max(7200).default(300),
});

export const composeExecutableSchema = z
	.strictObject({
		kind: z.literal("compose"),
		provider: z.enum(["docker", "podman"]).default("docker"),
		socket: z
			.string()
			.min(1)
			.max(4096)
			.refine((value) => value.startsWith("/")),
		file: z
			.string()
			.min(1)
			.max(4096)
			.refine((value) => value.startsWith("/"))
			.optional(),
		source: z.string().min(1).max(65536).optional(),
		project: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,62}$/),
		/** v2-generated grouping does not receive a worktree suffix. */
		sharedProject: z.literal(true).optional(),
		services: z.array(commandName).min(1).max(16),
		readinessService: commandName.optional(),
		/** Compose interpolation references; these become the Compose process
		 * environment, never container environment automatically. */
		envRefs: z.record(envName, envName).default({}),
		/** Per-service container environment references. Resolved only at
		 * dispatch and injected through a private Compose override file. */
		serviceEnvRefs: z
			.record(commandName, z.record(containerEnvName, envName))
			.default({}),
		/** Compose collector telemetry is only valid for a selected collector
		 * service; the executor owns the live receiver identity. */
		telemetry: z
			.strictObject({
				protocol: z.literal("otlp-http-json"),
				collectorService: commandName,
				transport: z.literal("tls-host-gateway-v1"),
			})
			.optional(),
		/** Join a network created by an exact configured network-only target. The
		 * member never owns or removes that network. */
		networkFrom: z
			.strictObject({
				app: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
				target: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
				network: z
					.string()
					.regex(/^environment-mcp-[a-z0-9][a-z0-9_.-]{0,120}$/),
			})
			.optional(),
		timeoutSec: z.number().int().min(1).max(7200).default(300),
	})
	.refine((value) => Boolean(value.file) !== Boolean(value.source), {
		message: "Choose one Compose file source",
	})
	.refine(
		(value) =>
			!value.telemetry ||
			value.services.includes(value.telemetry.collectorService),
		{ message: "Telemetry collector must be a selected service" },
	);

export const networkOnlyExecutableSchema = z.strictObject({
	kind: z.literal("network-only"),
	provider: z.enum(["docker", "podman"]).default("docker"),
	socket: z
		.string()
		.min(1)
		.max(4096)
		.refine((value) => value.startsWith("/")),
	network: z.string().regex(/^environment-mcp-[a-z0-9][a-z0-9_.-]{0,120}$/),
	app: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
	target: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
	timeoutSec: z.number().int().min(1).max(7200).default(300),
});

export const dockerBuildExecutableSchema = z
	.strictObject({
		kind: z.literal("docker-build"),
		provider: z.enum(["docker", "podman"]).default("docker"),
		socket: z
			.string()
			.min(1)
			.max(4096)
			.refine((value) => value.startsWith("/")),
		context: z
			.string()
			.min(1)
			.max(4096)
			.refine((value) => value.startsWith("/")),
		dockerfile: z
			.string()
			.min(1)
			.max(4096)
			.refine((value) => value.startsWith("/"))
			.optional(),
		dockerfileSource: z.string().min(1).max(65536).optional(),
		image: z.string().min(1).max(512),
		secrets: z
			.array(
				z.discriminatedUnion("kind", [
					z.strictObject({
						kind: z.literal("template"),
						id: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
						template: z.string().min(1).max(32768),
						encoding: z.enum(["xml", "text"]).default("text"),
						refs: z.record(envName, envName).default({}),
					}),
					z.strictObject({
						kind: z.literal("file"),
						id: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
						file: z
							.string()
							.min(1)
							.max(4096)
							.refine((value) => value.startsWith("/")),
					}),
					z.strictObject({
						kind: z.literal("env"),
						id: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
						env: envName,
					}),
				]),
			)
			.max(4)
			.default([]),
		timeoutSec: z.number().int().min(1).max(7200).default(3600),
	})
	.refine(
		(value) => Boolean(value.dockerfile) !== Boolean(value.dockerfileSource),
		{ message: "Choose one Dockerfile source" },
	);

export const helmReleaseExecutableSchema = z.strictObject({
	kind: z.literal("helm-release"),
	/** Cluster identifier and the immutable configuration digest resolved at
	 * dispatch; the kubeconfig itself never enters the plan or catalog. */
	cluster: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
	clusterDigest: z.string().regex(/^[a-f0-9]{64}$/),
	namespace: z
		.string()
		.regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/)
		.refine((value) => !value.startsWith("kube-"), {
			message: "Kubernetes system namespaces are not supported",
		}),
	release: z
		.string()
		.max(53)
		.regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/),
	chart: z
		.string()
		.min(1)
		.max(4096)
		.refine((value) => value.startsWith("/")),
	chartDigest: z.string().regex(/^[a-f0-9]{64}$/),
	values: z.array(z.string().min(1).max(4096)).max(8).default([]),
	setString: z
		.record(
			z
				.string()
				.regex(/^[A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z_][A-Za-z0-9_-]*){0,15}$/),
			z.string().max(1024),
		)
		.default({}),
	timeoutSec: z.number().int().min(1).max(7200).default(300),
});

export const executableSchema = z.discriminatedUnion("kind", [
	commandExecutableSchema,
	processExecutableSchema,
	containerRunExecutableSchema,
	composeExecutableSchema,
	networkOnlyExecutableSchema,
	dockerBuildExecutableSchema,
	helmReleaseExecutableSchema,
]);
export type Executable = z.output<typeof executableSchema>;

export const executionIntentSchema = z.strictObject({
	app: identifier.describe("Configured application identifier."),
	target: identifier.describe(
		"Configured build, test, or run target identifier.",
	),
	/** Canonical repository path when the same client is authorized for more
	 * than one repository. Omit only when the app identity is unambiguous. */
	repository: z
		.string()
		.min(1)
		.max(4096)
		.optional()
		.describe(
			"Absolute local repository path; omit when the app identifier is unambiguous.",
		),
	/** Optional linked-worktree root. Supported for shell/process commands,
	 * Docker builds, Compose, container-run and Helm releases. Compose files and
	 * Helm charts must be repository-local; network-only targets refuse. */
	worktree: z
		.string()
		.min(1)
		.max(4096)
		.optional()
		.describe(
			"Optional absolute path to a linked Git worktree root for this app repository.",
		),
});
export type ExecutionIntent = z.output<typeof executionIntentSchema>;

export const launchIntentSchema = executionIntentSchema.extend({
	/** Restarting an existing instance requires explicit replacement intent. */
	replace: z
		.boolean()
		.default(false)
		.describe(
			"Set true to replace an existing owned instance in the same workspace.",
		),
	/** Force the ordinary build path for this launch. */
	rebuild: z
		.boolean()
		.optional()
		.describe(
			"Set true to bypass local image reuse and force prepare/build steps.",
		),
});
export type LaunchIntent = z.output<typeof launchIntentSchema>;

export const executionDescriptorSchema = z.strictObject({
	action,
	executable: executableSchema,
	/** Exact configured run prerequisites. Only network-only prerequisites are
	 * auto-started today; other kinds remain explicit operations. */
	prerequisites: z
		.array(
			z.strictObject({
				app: identifier,
				target: identifier,
				executable: executableSchema,
			}),
		)
		.max(8)
		.default([]),
	/** Loopback application endpoints and their Compose service selectors. */
	endpoints: z.record(z.string(), z.string().max(4096)).default({}),
	endpointServices: z.record(z.string(), z.string()).default({}),
});
export type ExecutionDescriptor = z.output<typeof executionDescriptorSchema>;

export type ExecutionReceipt =
	| {
			status: "completed" | "failed";
			kind: "command";
			exitCode: number | null;
			timedOut: boolean;
			output: string;
			truncated: boolean;
	  }
	| {
			status: "completed" | "failed";
			kind: "docker-build";
			exitCode: number | null;
			timedOut: boolean;
			output: string;
			truncated: boolean;
			image: string;
			/** Private build reference actually published for this invocation. */
			imageRef?: string;
			/** Immutable engine identity observed for this exact build. */
			imageId?: string;
	  }
	| {
			status: "completed" | "failed" | "starting";
			kind: "container";
			containerId: string;
			readiness: "ready" | "waiting" | "unknown";
			readinessSource:
				| "docker-health"
				| "docker-running"
				| "podman-health"
				| "podman-running";
			output: string;
			truncated: boolean;
	  }
	| {
			status: "completed" | "failed" | "starting";
			kind: "process";
			pid: number;
			readiness: "ready" | "failed";
			readinessSource: "process" | "text" | "endpoint";
			exitCode: number | null;
			output: string;
			truncated: boolean;
	  }
	| {
			status: "completed" | "failed" | "starting";
			kind: "compose";
			services: string[];
			containers: string[];
			readiness: "ready" | "waiting" | "unknown";
			/** What established readiness: application endpoint, engine health, or
			 * only the engine's running state. Running-only is not app health. */
			readinessSource:
				| "endpoint"
				| "docker-health"
				| "docker-running"
				| "podman-health"
				| "podman-running";
			endpoints?: {
				name: string;
				url: string;
				status: "ready" | "unreachable";
			}[];
			output: string;
			truncated: boolean;
			/** Partial startup left effects that could not be attributed exactly. */
			inspectionRequired?: boolean;
	  }
	| {
			status: "completed" | "failed" | "starting";
			kind: "helm";
			release: string;
			namespace: string;
			deployments: string[];
			readiness: "ready" | "waiting" | "unknown";
			readinessSource: "helm-deployments";
			output: string;
			truncated: boolean;
	  }
	| {
			status: "completed" | "failed";
			kind: "network";
			networkId: string;
			name: string;
			readiness: "ready";
			readinessSource: "docker-network" | "podman-network";
			output: string;
			truncated: boolean;
	  };

export type ComposeLaunchTimingsMs = Partial<
	Record<
		"existingContainers" | "preflight" | "up" | "ownership" | "readiness",
		number
	>
>;

export type LaunchStepReceipt = {
	durationMs?: number;
	step: "prepare" | "build" | "run";
	status: "completed" | "failed" | "starting";
	kind: string;
	output: string;
	truncated: boolean;
	exitCode?: number | null;
	image?: string;
	imageId?: string;
	outputName?: string;
	readiness?: "ready" | "waiting" | "unknown" | "failed";
	readinessSource?: string;
	endpoints?: { name: string; url: string; status: "ready" | "unreachable" }[];
};

export type LaunchReceipt = {
	status: "completed" | "failed";
	kind: "launch";
	steps: readonly LaunchStepReceipt[];
	composeTimingsMs?: ComposeLaunchTimingsMs;
	artifacts: readonly {
		output: string;
		image: string;
		imageId: string;
		reused?: true;
	}[];
	run?: ExecutionReceipt;
	readiness?: "ready" | "waiting" | "unknown";
	readinessSource?: string;
	endpoints?: { name: string; url: string; status: "ready" | "unreachable" }[];
	provenance: {
		repositoryHead: string;
		sourceState: "head-recorded-dirty-source-unknown";
	};
	isolation: {
		state: "not-guaranteed";
		notes: readonly string[];
	};
	/** A failed step may have left resources that only the original operation
	 * can identify; no automatic resend or broader cleanup is implied. */
	inspectionRequired?: boolean;
	failure?: {
		step: "prepare" | "build" | "run";
		code: string;
	};
	replaced: boolean;
};

export type ProcessHandle = {
	readonly pid: number;
	ready(signal: AbortSignal): Promise<boolean>;
	output(): string;
	exited(): boolean;
	exitCode(): number | null;
	/** Exact live child handle only; never reconstructed from a saved PID. */
	waitForExit?(
		signal: AbortSignal,
	): Promise<{ exitCode: number | null } | null>;
	stop(): Promise<boolean>;
};
export type ExecutionPort = {
	launchEquivalenceKey?(input: {
		program: string;
		cwd: string;
		signal: AbortSignal;
	}): Promise<string | null>;
	dockerImageId?(input: {
		socket: string;
		imageId: string;
		signal: AbortSignal;
	}): Promise<string | null>;
	/** Read-only wait for the exact created immutable container ID. Null means
	 * observation unavailable/cancelled, never proof of application failure. */
	waitContainerExit?(input: {
		provider: "docker" | "podman";
		socket: string;
		container: string;
		signal: AbortSignal;
	}): Promise<{ exitCode: number | null } | null>;
	containerRun?(input: {
		executable: Extract<Executable, { kind: "container-run" }>;
		cwd: string;
		env: Record<string, string>;
		telemetry?: { certificate: string };
		noPull?: true;
		signal: AbortSignal;
		redact: (value: string) => string;
	}): Promise<{
		containerId: string | null;
		output: string;
		timedOut: boolean;
		truncated: boolean;
	}>;
	processStart?(input: {
		executable: Extract<Executable, { kind: "process" }>;
		cwd: string;
		env: Record<string, string>;
		signal: AbortSignal;
	}): Promise<ProcessHandle>;
	command(input: {
		executable: Extract<Executable, { kind: "command" }>;
		cwd: string;
		env: Record<string, string>;
		redact: (value: string) => string;
		onOutput?: (chunk: string) => void;
		signal: AbortSignal;
	}): Promise<{
		exitCode: number | null;
		timedOut: boolean;
		output: string;
		truncated: boolean;
	}>;
	dockerBuild(input: {
		executable: Extract<Executable, { kind: "docker-build" }>;
		cwd: string;
		secrets: Record<string, string>;
		redact: (value: string) => string;
		onOutput?: (chunk: string) => void;
		signal: AbortSignal;
	}): Promise<{
		exitCode: number | null;
		timedOut: boolean;
		output: string;
		truncated: boolean;
		imageId?: string;
	}>;
	/** Observe created container image identity and optional Compose service. */
	containerIdentities?(input: {
		provider: "docker" | "podman";
		socket: string;
		containers: string[];
		signal: AbortSignal;
	}): Promise<{ container: string; imageId: string; service?: string }[]>;
	composeUp(input: {
		executable: Extract<Executable, { kind: "compose" }>;
		cwd: string;
		env: Record<string, string>;
		serviceEnv?: Record<string, Record<string, string>>;
		serviceMounts?: Record<string, { source: string; target: string }[]>;
		/** Explicit operation-specific image references, never a shared tag. */
		serviceImages?: Record<string, string>;
		/** Prevent Compose from rebuilding or substituting an image. */
		noBuild?: boolean;
		redact: (value: string) => string;
		/** Operation-specific label used to verify post-start identity. */
		startupId?: string;
		signal: AbortSignal;
		onTiming?: (phase: "preflight" | "up", durationMs: number) => void;
	}): Promise<{
		exitCode: number | null;
		timedOut: boolean;
		output: string;
		truncated: boolean;
	}>;
	composeContainers(input: {
		executable: Extract<Executable, { kind: "compose" }>;
		cwd: string;
		env: Record<string, string>;
		/** Includes stopped containers; returns only verified workload IDs. */
		allowEmpty?: boolean;
		/** Operation-specific label used to verify post-start identity. */
		startupId?: string;
		signal: AbortSignal;
	}): Promise<string[] | { verified: string[]; uncertain: true }>;
	helmInstall?(input: {
		executable: Extract<Executable, { kind: "helm-release" }>;
		cluster: {
			context: string;
			kubeconfig?: string;
			environment: Record<string, string>;
		};
		runLabel: string;
		signal: AbortSignal;
		redact: (value: string) => string;
	}): Promise<{
		exitCode: number | null;
		timedOut: boolean;
		output: string;
		truncated: boolean;
		created?: {
			release: string;
			namespace: string;
			revision: number;
			label: string;
		};
		deployments: string[];
		readiness: "ready" | "waiting" | "unknown";
	}>;
	helmUninstall?(input: {
		executable: Extract<Executable, { kind: "helm-release" }>;
		cluster: {
			context: string;
			kubeconfig?: string;
			environment: Record<string, string>;
		};
		release: string;
		namespace: string;
		revision: number;
		label: string;
		signal: AbortSignal;
		redact: (value: string) => string;
	}): Promise<boolean>;
	networkCreate?(input: {
		executable: Extract<Executable, { kind: "network-only" }>;
		signal: AbortSignal;
		redact: (value: string) => string;
	}): Promise<{
		networkId: string | null;
		output: string;
		truncated: boolean;
	}>;
	networkInspect?(input: {
		socket: string;
		provider?: "docker" | "podman";
		name: string;
		signal: AbortSignal;
	}): Promise<{
		id: string;
		name: string;
		labels: Record<string, string>;
		containers: string[];
	} | null>;
	networkConnect?(input: {
		socket: string;
		provider?: "docker" | "podman";
		networkId: string;
		containers: string[];
		signal: AbortSignal;
	}): Promise<string[]>;
	networkRemove?(input: {
		socket: string;
		provider?: "docker" | "podman";
		networkId: string;
		name: string;
		signal: AbortSignal;
		redact: (value: string) => string;
	}): Promise<boolean>;
	containersReady(input: {
		socket: string;
		provider?: "docker" | "podman";
		containers: string[];
		requireHealth?: boolean;
		includeService?: boolean;
		signal: AbortSignal;
	}): Promise<{
		readiness: "ready" | "waiting" | "unknown";
		service?: string;
		source:
			| "docker-health"
			| "docker-running"
			| "podman-health"
			| "podman-running";
	}>;
	/** Application-level GET probes for configured loopback endpoints. */
	probeEndpoints?(input: {
		endpoints: { name: string; url: string }[];
		signal: AbortSignal;
	}): Promise<Record<string, "ready" | "unreachable">>;
	stopContainers(input: {
		containers: string[];
		socket: string;
		provider?: "docker" | "podman";
		signal: AbortSignal;
	}): Promise<string[]>;
	logs(input: {
		containers: string[];
		socket: string;
		provider?: "docker" | "podman";
		tail: number;
		redact: (value: string) => string;
		signal: AbortSignal;
	}): Promise<string>;
};
