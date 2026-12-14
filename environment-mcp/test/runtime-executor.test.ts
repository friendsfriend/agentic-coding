import { expect, test } from "bun:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {
	createRuntimeExecutor,
	helmDeployments,
	parseContainerInspection,
} from "../src/adapters/process/runtime-executor.ts";

test("container inspection requires a complete running and health row", () => {
	expect(parseContainerInspection("false\tnone\n", 1)).toEqual([
		{ running: false, health: "none" },
	]);
	expect(parseContainerInspection("true\thealthy\n", 1)).toEqual([
		{ running: true, health: "healthy" },
	]);
	expect(
		parseContainerInspection(
			`true\thealthy\t"postgres"\ntrue\tnone\t""\ntrue\thealthy\t"${"a".repeat(129)}"\n`,
			3,
			true,
		),
	).toEqual([
		{ running: true, health: "healthy", service: "postgres" },
		{ running: true, health: "none" },
		{ running: true, health: "healthy" },
	]);
	for (const malformed of ["false\n", "true\tunsupported\n", "false\tnone\t\n"])
		expect(() => parseContainerInspection(malformed, 1)).toThrow(
			"inspect-unavailable",
		);
});

test("mixed Compose readiness waits only for healthchecks that exist", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-mixed-health-"));
	const docker = path.join(root, "docker");
	const inspectOutput = path.join(root, "inspect.tsv");
	fs.writeFileSync(docker, `#!/bin/sh\nexec cat "\${0%/*}/inspect.tsv"\n`, {
		mode: 0o700,
	});
	const executor = createRuntimeExecutor({ docker });
	const options = {
		socket: path.join(root, "docker.sock"),
		containers: ["a".repeat(64), "b".repeat(64)],
		signal: new AbortController().signal,
	};
	try {
		fs.writeFileSync(inspectOutput, "true\tstarting\ntrue\tnone\n");
		expect(await executor.containersReady(options)).toEqual({
			readiness: "waiting",
			source: "docker-health",
		});
		fs.writeFileSync(inspectOutput, "true\thealthy\ntrue\tnone\n");
		expect(await executor.containersReady(options)).toEqual({
			readiness: "ready",
			source: "docker-health",
		});
		expect(
			await executor.containersReady({ ...options, requireHealth: true }),
		).toEqual({ readiness: "waiting", source: "docker-health" });
		fs.writeFileSync(inspectOutput, "true\thealthy\nfalse\tnone\n");
		expect(await executor.containersReady(options)).toEqual({
			readiness: "waiting",
			source: "docker-running",
		});
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("application endpoint readiness requires an HTTP success response", async () => {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(request) {
			return new URL(request.url).pathname === "/health"
				? new Response("ok")
				: new Response("missing", { status: 404 });
		},
	});
	const executor = createRuntimeExecutor();
	const probe = executor.probeEndpoints;
	if (!probe) throw new Error("Endpoint probe unavailable");
	try {
		expect(
			await probe({
				endpoints: [
					{ name: "app", url: `http://127.0.0.1:${server.port}/health` },
					{ name: "missing", url: `http://127.0.0.1:${server.port}/absent` },
				],
				signal: new AbortController().signal,
			}),
		).toEqual({ app: "ready", missing: "unreachable" });
	} finally {
		await server.stop(true);
	}
});

test("process handles observe readiness text and stop the process group", async () => {
	const executor = createRuntimeExecutor();
	const start = executor.processStart;
	if (!start) throw new Error("Process runtime unavailable");
	const handle = await start({
		executable: {
			kind: "process",
			program: "/bin/sh",
			args: ["-lc", "printf ready; exec sleep 30"],
			env: {},
			envRefs: {},
			readyText: "ready",
			timeoutSec: 5,
		},
		cwd: "/tmp",
		env: {},
		signal: new AbortController().signal,
	});
	expect(await handle.ready(new AbortController().signal)).toBe(true);
	expect(handle.output()).toContain("ready");
	expect(handle.pid).toBeGreaterThan(0);
	const observed = handle.waitForExit?.(new AbortController().signal);
	expect(await handle.stop()).toBe(true);
	expect(await observed).toHaveProperty("exitCode");
	expect(handle.exited()).toBe(true);
});

test("a controller crash makes the detached supervisor stop the process group", async () => {
	const root = fs.mkdtempSync(
		path.join(os.tmpdir(), "mcp-process-supervisor-"),
	);
	const socketPath = path.join(root, "app.sock");
	const app = path.join(root, "app.ts");
	const connected = Promise.withResolvers<number>();
	const disconnected = Promise.withResolvers<void>();
	const server = net.createServer((socket) => {
		let text = "";
		socket.on("data", (chunk) => {
			text += chunk.toString();
			if (text.includes("\n")) connected.resolve(Number(text.trim()));
		});
		socket.on("end", () => disconnected.resolve());
		socket.on("error", (error) => disconnected.reject(error));
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(socketPath, resolve);
	});
	fs.writeFileSync(
		app,
		`import net from "node:net";
const socket = net.createConnection(${JSON.stringify(socketPath)}, () => {
  socket.write(String(process.pid) + "\\n");
  console.log("ready");
});
`,
	);
	const script = path.join(root, "controller.ts");
	const runtime = new URL(
		"../src/adapters/process/runtime-executor.ts",
		import.meta.url,
	).pathname;
	fs.writeFileSync(
		script,
		`import { createRuntimeExecutor } from ${JSON.stringify(runtime)};
const start = createRuntimeExecutor().processStart;
if (!start) throw new Error("missing process runtime");
const handle = await start({
  executable: {
    kind: "process",
    program: ${JSON.stringify(process.execPath)},
    args: [${JSON.stringify(app)}],
    env: {}, envRefs: {}, timeoutSec: 5, readyText: "ready",
  },
  cwd: ${JSON.stringify(root)},
  env: {},
  signal: new AbortController().signal,
});
if (!(await handle.ready(new AbortController().signal))) throw new Error("app did not connect");
console.log(handle.pid);
process.exit(0);
`,
	);
	const child = Bun.spawn([process.execPath, script], {
		cwd: root,
		stdout: "pipe",
		stderr: "pipe",
	});
	let appPid: number | undefined;
	let supervisorPid: number | undefined;
	try {
		expect(await child.exited).toBe(0);
		appPid = await connected.promise;
		supervisorPid = Number((await new Response(child.stdout).text()).trim());
		expect(supervisorPid).toBeGreaterThan(0);
		expect(appPid).toBeGreaterThan(0);
		// The fixture keeps this connection open for its entire lifetime. EOF is
		// observable process cleanup, without racing the OS's PID-reaping step.
		await disconnected.promise;
	} finally {
		if (child.exitCode === null) child.kill("SIGKILL");
		await child.exited;
		try {
			if (supervisorPid) process.kill(-supervisorPid, "SIGKILL");
		} catch {
			/* Already stopped by the supervisor. */
		}
		try {
			if (appPid) process.kill(appPid, "SIGKILL");
		} catch {
			/* Already stopped by the supervisor. */
		}
		await new Promise<void>((resolve) => server.close(() => resolve()));
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("the build adapter selects Podman, reads its image identity and removes private inputs", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-build-adapter-"));
	const podman = path.join(root, "podman");
	const directoryFile = path.join(root, "directory");
	const imageId = `sha256:${"a".repeat(64)}`;
	fs.writeFileSync(
		podman,
		`#!/bin/sh
[ "$CONTAINER_HOST" = unix:///fixture/podman.sock ] || exit 2
while [ "$#" -gt 0 ]; do
  if [ "$1" = --iidfile ]; then
    shift
    printf '%s' '${imageId}' > "$1"
    dirname "$1" > '${directoryFile}'
  fi
  shift
done
`,
		{ mode: 0o700 },
	);
	try {
		const result = await createRuntimeExecutor({ podman }).dockerBuild({
			executable: {
				kind: "docker-build",
				provider: "podman",
				socket: "/fixture/podman.sock",
				context: root,
				dockerfileSource: "FROM scratch\n",
				image: "fixture:latest",
				secrets: [],
				timeoutSec: 5,
			},
			cwd: root,
			secrets: {},
			redact: (value) => value,
			signal: new AbortController().signal,
		});
		expect(result).toMatchObject({ exitCode: 0, imageId });
		expect(fs.existsSync(fs.readFileSync(directoryFile, "utf8").trim())).toBe(
			false,
		);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("Docker Compose launches with verified external resources and a closed service selection", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-compose-safe-up-"));
	const docker = path.join(root, "docker");
	const source = path.join(root, "compose.yaml");
	fs.writeFileSync(
		source,
		"services: {api: {image: example}, redis: {image: redis}}\n",
	);
	const launched = path.join(root, "launched.json");
	const network = path.join(root, "network.json");
	const model = path.join(root, "model.json");
	const id = "b".repeat(64);
	const sibling = "a".repeat(64);
	const labels = { "environment-mcp-compose-startup": "fixture-startup" };
	fs.writeFileSync(
		docker,
		`#!/bin/sh
case "$1 $2" in
  'ps --all') printf '%s\n' '${sibling}'; exit 0 ;;
  'container inspect') printf '%s\t%s\n' '${sibling}' '{"com.docker.compose.project":"environment-mcp","com.docker.compose.service":"sibling"}'; exit 0 ;;
  'compose version') echo 2.39.4; exit 0 ;;
  'network ls') printf '%s\t%s\n' '${id}' 'environment-mcp_default' '${"d".repeat(64)}' 'devenv-local'; exit 0 ;;
  'network inspect')
    if [ "$5" = '${"d".repeat(64)}' ]; then echo '{"Id":"${"d".repeat(64)}","Name":"devenv-local"}'; else cat '${network}'; fi
    exit 0 ;;
  'volume ls') echo environment-mcp_cache; exit 0 ;;
  'volume inspect') echo '{"Name":"environment-mcp_cache","Driver":"local","Scope":"local","Labels":{"com.docker.compose.project":"environment-mcp","com.docker.compose.volume":"cache"}}'; exit 0 ;;
esac
previous=
for arg in "$@"; do
  if [ "$previous" = "-f" ]; then file="$arg"; fi
  case "$arg" in
    config) grep -Fq 'private-$$value' "$file" || exit 2; cat '${model}'; exit 0 ;;
    up) [ "$COMPOSE_REMOVE_ORPHANS" = false ] || exit 2; cp "$file" '${launched}'; exit 0 ;;
  esac
  previous="$arg"
done
exit 1
`,
		{ mode: 0o700 },
	);
	const compose = {
		name: "environment-mcp",
		services: {
			api: {
				image: "example:latest",
				labels,
				volumes: [{ type: "volume", source: "cache", target: "/cache" }],
				networks: { default: null },
				depends_on: { redis: { condition: "service_healthy" } },
				environment: { "API-TOKEN": "private-$$value" },
			},
			redis: { image: "redis:latest", labels, networks: { local: null } },
			worker: { image: "example:latest", networks: { absent: null } },
		},
		networks: {
			default: { name: "environment-mcp_default" },
			local: { name: "devenv-local", external: true, ipam: {} },
			absent: { name: "absent", external: true },
		},
		volumes: { cache: { name: "environment-mcp_cache" } },
	};
	const bridge = {
		Id: id,
		Name: "environment-mcp_default",
		Driver: "bridge",
		Scope: "local",
		Internal: false,
		Attachable: false,
		EnableIPv4: true,
		EnableIPv6: false,
		Options: {
			"com.docker.network.enable_ipv4": "true",
			"com.docker.network.enable_ipv6": "false",
		},
		IPAM: {
			Driver: "default",
			Config: [{ Subnet: "172.19.0.0/16", Gateway: "172.19.0.1" }],
		},
		Labels: {
			"com.docker.compose.project": "environment-mcp",
			"com.docker.compose.network": "default",
			"environment-mcp-default-ipam-v1": "true",
		},
	};
	const executor = createRuntimeExecutor({ docker });
	const input: Parameters<typeof executor.composeUp>[0] = {
		executable: {
			kind: "compose",
			provider: "docker",
			socket: "/tmp/docker.sock",
			file: source,
			project: "environment-mcp",
			services: ["api", "redis"],
			envRefs: {},
			serviceEnvRefs: {},
			timeoutSec: 5,
		},
		cwd: root,
		startupId: "fixture-startup",
		env: {},
		serviceEnv: { api: { "API-TOKEN": "private-$value" } },
		redact: (value) => value,
		signal: new AbortController().signal,
	};
	try {
		fs.writeFileSync(
			model,
			JSON.stringify({ ...compose, "x-large-fixture": "x".repeat(80_000) }),
		);
		fs.writeFileSync(network, JSON.stringify(bridge));
		const timings: Record<string, number> = {};
		expect(
			await executor.composeUp({
				...input,
				onTiming: (phase, durationMs) => {
					timings[phase] = durationMs;
				},
			}),
		).toMatchObject({ exitCode: 0 });
		expect(timings).toEqual({
			preflight: expect.any(Number),
			up: expect.any(Number),
		});
		expect(JSON.parse(fs.readFileSync(launched, "utf8"))).toMatchObject({
			networks: {
				default: { name: "environment-mcp_default", external: true },
				local: { name: "devenv-local", external: true },
			},
			volumes: { cache: { name: "environment-mcp_cache", external: true } },
			services: { api: compose.services.api, redis: compose.services.redis },
		});
		fs.rmSync(launched);
		const signal = AbortSignal.abort();
		await expect(executor.composeUp({ ...input, signal })).rejects.toThrow(
			"operation-unavailable",
		);
		fs.writeFileSync(
			network,
			JSON.stringify({
				...bridge,
				Labels: {
					...bridge.Labels,
					"environment-mcp-default-ipam-v1": undefined,
				},
			}),
		);
		await expect(executor.composeUp(input)).rejects.toThrow(
			"operation-unavailable",
		);
		fs.writeFileSync(network, JSON.stringify(bridge));
		await expect(
			executor.composeUp({
				...input,
				executable: { ...input.executable, services: ["api"] },
			}),
		).rejects.toThrow("operation-unavailable");
		fs.writeFileSync(network, JSON.stringify({ ...bridge, Internal: true }));
		await expect(executor.composeUp(input)).rejects.toThrow(
			"operation-unavailable",
		);
		expect(fs.existsSync(launched)).toBe(false);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("rendered Helm manifests identify only namespaced Deployments", () => {
	const manifest = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: default
---
apiVersion: v1
kind: Service
metadata:
  name: api
  namespace: default
`;
	expect(helmDeployments(manifest, "default")).toEqual(["api"]);
	expect(() =>
		helmDeployments(
			manifest.replace("namespace: default", "namespace: other"),
			"default",
		),
	).toThrow("another namespace");
	expect(() =>
		helmDeployments(
			`apiVersion: v1
kind: Namespace
metadata:
  name: escape
`,
			"default",
		),
	).toThrow("cluster-scoped");
	expect(() =>
		helmDeployments(
			`apiVersion: v1
kind: List
metadata:
  name: batch
items: []
`,
			"default",
		),
	).toThrow("cluster-scoped or list");
});

test("helm execution freezes the rendered deployment set and verifies cleanup identity", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-helm-"));
	const helmArgs = path.join(root, "helm-args.txt");
	const kubectlArgs = path.join(root, "kubectl-args.txt");
	const helm = path.join(root, "helm");
	const kubectl = path.join(root, "kubectl");
	const manifest = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: default
`;
	fs.writeFileSync(
		helm,
		`#!/bin/sh
printf '%s\\n' "$@" >> ${JSON.stringify(helmArgs)}
while [ "$1" = "--kube-context" ] || [ "$1" = "--kubeconfig" ]; do
  shift 2
done
case "$1" in
  list) printf '[]\\n' ;;
  template) cat <<'YAML'
${manifest}YAML
    ;;
  install) printf '{"name":"fixture","namespace":"default","version":1,"info":{"status":"deployed"}}\\n' ;;
  get)
    if [ "$2" = "metadata" ]; then
      printf '{"name":"fixture","namespace":"default","revision":1,"status":"deployed","labels":{"environment-mcp-run":"run-label"}}\\n'
    else
      cat <<'YAML'
${manifest}YAML
    fi
    ;;
  uninstall) exit 0 ;;
  *) exit 2 ;;
esac
`,
		{ mode: 0o700 },
	);
	fs.writeFileSync(
		kubectl,
		`#!/bin/sh
printf '%s\\n' "$@" >> ${JSON.stringify(kubectlArgs)}
cat <<'JSON'
{"items":[{"metadata":{"name":"api","namespace":"default","generation":1,"annotations":{"meta.helm.sh/release-name":"fixture","meta.helm.sh/release-namespace":"default"}},"status":{"observedGeneration":1,"conditions":[{"type":"Available","status":"True"}]}}]}
JSON
`,
		{ mode: 0o700 },
	);
	try {
		const executor = createRuntimeExecutor({ helm, kubectl });
		const executable = {
			kind: "helm-release" as const,
			cluster: "devenv",
			clusterDigest: "a".repeat(64),
			namespace: "default",
			release: "fixture",
			chart: root,
			chartDigest: "b".repeat(64),
			values: [],
			setString: {},
			timeoutSec: 10,
		};
		const cluster = {
			context: "kind-devenv",
			environment: { PATH: process.env.PATH ?? "/usr/bin" },
		};
		const result = await executor.helmInstall?.({
			executable,
			cluster,
			runLabel: "run-label",
			signal: new AbortController().signal,
			redact: (value) => value,
		});
		expect(result).toMatchObject({
			exitCode: 0,
			readiness: "ready",
			deployments: ["api"],
			created: {
				release: "fixture",
				namespace: "default",
				revision: 1,
				label: "run-label",
			},
		});
		const installArgs = fs.readFileSync(helmArgs, "utf8");
		expect(installArgs).toContain("template");
		expect(installArgs).toContain("install");
		expect(installArgs).toContain("environment-mcp-run=run-label");
		expect(installArgs).not.toContain("--all");
		expect(fs.readFileSync(kubectlArgs, "utf8")).toContain("deployment");
		expect(
			await executor.helmUninstall?.({
				executable,
				cluster,
				release: "fixture",
				namespace: "default",
				revision: 1,
				label: "run-label",
				signal: new AbortController().signal,
				redact: (value) => value,
			}),
		).toBe(true);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("network-only execution creates, inspects, joins and removes the exact bridge", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-network-"));
	const argsFile = path.join(root, "args.txt");
	const removedFile = path.join(root, "removed");
	const docker = path.join(root, "docker");
	fs.writeFileSync(
		docker,
		`#!/bin/sh
printf '%s\\n' "$@" >> ${JSON.stringify(argsFile)}
case "$2" in
  create) printf '%064d\\n' 0 | tr '0' 'a' ;;
  inspect)
    if [ -f ${JSON.stringify(removedFile)} ]; then exit 1; fi
    printf '{"Id":"%s","Name":"environment-mcp-network-api-abc","Labels":{"environment-mcp":"true","environment-mcp-app":"api","environment-mcp-target":"run"},"Containers":{}}\\n' "$(printf '%064d' 0 | tr '0' 'b')"
    ;;
  connect) exit 0 ;;
  rm) touch ${JSON.stringify(removedFile)}; exit 0 ;;
  *) exit 2 ;;
esac
`,
		{ mode: 0o700 },
	);
	try {
		const executor = createRuntimeExecutor({ docker });
		const executable = {
			kind: "network-only" as const,
			provider: "docker" as const,
			socket: "/tmp/docker.sock",
			network: "environment-mcp-network-api-abc",
			app: "api",
			target: "run",
			timeoutSec: 5,
		};
		const signal = new AbortController().signal;
		const created = await executor.networkCreate?.({
			executable,
			signal,
			redact: (value) => value,
		});
		expect(created).toMatchObject({ networkId: "a".repeat(64) });
		const inspected = await executor.networkInspect?.({
			socket: "/tmp/docker.sock",
			name: executable.network,
			signal,
		});
		expect(inspected).toMatchObject({
			id: "b".repeat(64),
			name: executable.network,
			labels: { "environment-mcp-app": "api" },
			containers: [],
		});
		expect(
			await executor.networkConnect?.({
				socket: "/tmp/docker.sock",
				networkId: inspected?.id ?? "",
				containers: ["c".repeat(64)],
				signal,
			}),
		).toEqual(["c".repeat(64)]);
		expect(
			await executor.networkRemove?.({
				socket: "/tmp/docker.sock",
				networkId: inspected?.id ?? "",
				name: executable.network,
				signal,
				redact: (value) => value,
			}),
		).toBe(true);
		const args = fs.readFileSync(argsFile, "utf8");
		expect(args).toContain("environment-mcp-app=api");
		expect(args).toContain("connect");
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("network removal refuses a bridge that still has attached containers", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-network-attached-"));
	const argsFile = path.join(root, "args.txt");
	const removedFile = path.join(root, "removed");
	const docker = path.join(root, "docker");
	fs.writeFileSync(
		docker,
		`#!/bin/sh
printf '%s\\n' "$@" >> ${JSON.stringify(argsFile)}
case "$2" in
  inspect) printf '{"Id":"%s","Name":"environment-mcp-network-api-abc","Containers":{"%s":{}}}\\n' "$(printf '%064d' 0 | tr '0' 'b')" "$(printf '%064d' 0 | tr '0' 'c')" ;;
  rm) touch ${JSON.stringify(removedFile)}; exit 0 ;;
  *) exit 2 ;;
esac
`,
		{ mode: 0o700 },
	);
	try {
		const removed = await createRuntimeExecutor({ docker }).networkRemove?.({
			socket: "/tmp/docker.sock",
			networkId: "b".repeat(64),
			name: "environment-mcp-network-api-abc",
			signal: new AbortController().signal,
			redact: (value) => value,
		});
		expect(removed).toBe(false);
		expect(fs.existsSync(removedFile)).toBe(false);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("Podman project observation excludes verified siblings and refuses a populated startup", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-podman-ps-"));
	const podman = path.join(root, "podman");
	const podmanCompose = path.join(root, "podman-compose");
	const launched = path.join(root, "launched");
	const unknown = path.join(root, "unknown");
	const empty = path.join(root, "empty");
	const selected = "a".repeat(64);
	const sibling = "b".repeat(64);
	fs.writeFileSync(
		podman,
		`#!/bin/sh
shift 2
case "$1 $2" in
  'ps --all')
    if [ ! -f '${empty}' ]; then printf '%s\n' '${selected}' '${sibling}'
    elif [ -f '${launched}' ]; then printf '%s\n' '${selected}'; fi ;;
  'container inspect')
    printf '%s\t%s\n' '${selected}' '{"io.podman.compose.project":"environment-mcp","com.docker.compose.service":"api","environment-mcp-compose-startup":"owned"}'
    if [ -f '${unknown}' ]; then printf '%s\t%s\n' '${sibling}' '{invalid'; exit 1; fi
    if [ ! -f '${empty}' ]; then printf '%s\t%s\n' '${sibling}' '{"io.podman.compose.project":"environment-mcp","com.docker.compose.service":"sibling"}'; fi ;;
  *) exit 2 ;;
esac
`,
		{ mode: 0o700 },
	);
	fs.writeFileSync(
		podmanCompose,
		`#!/bin/sh
if [ "$1" = --version ]; then echo 'podman-compose version 1.5.0'; exit 0; fi
case " $* " in
  *' -p environment-mcp '*' up '*' --no-start '*) touch '${launched}' ;;
  *) exit 2 ;;
esac
`,
		{ mode: 0o700 },
	);
	const executor = createRuntimeExecutor({ podman, podmanCompose });
	const input: Parameters<typeof executor.composeUp>[0] = {
		executable: {
			kind: "compose",
			provider: "podman",
			socket: "/tmp/podman.sock",
			source: "services:\n  api:\n    image: example:latest\n",
			project: "environment-mcp",
			services: ["api"],
			envRefs: {},
			serviceEnvRefs: {},
			timeoutSec: 5,
		},
		cwd: root,
		env: {},
		redact: (value) => value,
		signal: new AbortController().signal,
	};
	try {
		expect(
			await executor.composeContainers({ ...input, startupId: "owned" }),
		).toEqual([selected]);
		expect(
			await executor.composeContainers({ ...input, startupId: "other" }),
		).toEqual({ verified: [], uncertain: true });
		await expect(
			executor.composeUp({
				...input,
				executable: {
					...input.executable,
					source: "services: {new: {image: example}}",
					services: ["new"],
				},
			}),
		).rejects.toThrow("operation-unavailable");
		expect(fs.existsSync(launched)).toBe(false);
		fs.writeFileSync(unknown, "");
		expect(
			await executor.composeContainers({ ...input, startupId: "owned" }),
		).toEqual({ verified: [selected], uncertain: true });
		await expect(
			executor.composeContainers({ ...input, allowEmpty: true }),
		).rejects.toThrow("compose-identity-unavailable");
		fs.writeFileSync(empty, "");
		await expect(
			executor.composeUp({ ...input, startupId: "owned" }),
		).rejects.toThrow("operation-unavailable");
		expect(fs.existsSync(launched)).toBe(false);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("command execution streams output before settling", async () => {
	const executor = createRuntimeExecutor();
	const chunks: string[] = [];
	const result = await executor.command({
		executable: {
			kind: "command",
			program: "/bin/sh",
			args: ["-lc", "printf 'first\\nsecond\\n'"],
			env: {},
			envRefs: {},
			timeoutSec: 5,
		},
		cwd: "/tmp",
		env: {},
		redact: (value) => value,
		onOutput: (chunk) => chunks.push(chunk),
		signal: new AbortController().signal,
	});
	expect(result.exitCode).toBe(0);
	expect(chunks.join("")).toContain("first");
	expect(chunks.join("")).toContain("second");
});
