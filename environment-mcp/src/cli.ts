#!/usr/bin/env bun

const safeOptionErrors = new Set([
	"Missing option value",
	"Invalid config directory",
	"Absolute configuration path required",
	"Invalid option",
	"Invalid configuration mode",
	"Explicit configuration required",
	"Explicit shared mode required",
	"Invalid shared server option",
	"Explicit absolute paths required",
	"Invalid shared server port",
	"Invalid idle timeout",
	"Explicit doctor mode required",
	"Invalid doctor option",
	"Doctor requires an absolute config directory",
	"Explicit bridge mode required",
	"Invalid bridge option",
	"Bridge URL and one credential source required",
	"Bridge URL must target /mcp",
	"Invalid bridge token reference",
	"Missing bridge credential",
	"Bridge token file must be absolute",
	"Bridge token file is not private",
	"Invalid bridge credential",
	"Explicit UI mode required",
	"Invalid UI option",
	"UI URL and token reference required",
	"Invalid UI token reference",
	"Missing UI credential",
	"UI requires an http loopback URL",
]);

class CliOptionError extends Error {}

function parseCliOptions<T>(
	parse: () => T,
	policy: { url?: boolean; credentialFile?: boolean } = {},
): T {
	try {
		return parse();
	} catch (error) {
		if (policy.url && error instanceof TypeError)
			throw new CliOptionError("Invalid loopback URL");
		if (error instanceof Error) {
			if (safeOptionErrors.has(error.message))
				throw new CliOptionError(error.message);
			if (policy.credentialFile) {
				const code = (error as NodeJS.ErrnoException).code;
				if (code === "ENOENT" || code === "EACCES" || code === "EISDIR")
					throw new CliOptionError("Credential file is missing or unreadable");
			}
		}
		throw error;
	}
}

const helpText = [
	"Usage:",
	"  environment-mcp --config-dir /absolute/v2-config-dir",
	"  environment-mcp --config /absolute/manifest.json",
	"  environment-mcp --format v2-catalog --config /absolute/environments.json --repository /absolute/repo [--repository ...]",
	"  environment-mcp --serve --config-dir /absolute/v2-config-dir --state-dir /absolute/private-state --clients /absolute/clients.json [--provider-env-file /absolute/.env] [--port N] [--idle-timeout-sec N]",
	"  environment-mcp --doctor --config-dir /absolute/v2-config-dir",
	"  environment-mcp --connect --url http://127.0.0.1:PORT/mcp (--token-file /absolute/token | --token-env ENV_NAME)",
	"  environment-mcp --ui --url http://127.0.0.1:PORT/mcp --token-env ENV_NAME [--title TEXT]",
].join("\n");

if (process.argv.slice(2).length === 1 && process.argv[2] === "--help") {
	process.stderr.write(`${helpText}\n`);
} else if (process.argv[2] === "--serve") {
	const [
		{ parseSharedServerOptions },
		{ startSharedServer },
		{ JournalLockRefusal },
	] = await Promise.all([
		import("./cli/shared-options.ts"),
		import("./services/shared-server.ts"),
		import("./persistence/journal-lock.ts"),
	]);
	try {
		const options = parseCliOptions(() =>
			parseSharedServerOptions(process.argv.slice(2)),
		);
		const shared = await startSharedServer(options);
		const stopped = Promise.withResolvers<void>();
		const stop = () => {
			void shared.stop().then(stopped.resolve, stopped.reject);
		};
		process.once("SIGINT", stop);
		process.once("SIGTERM", stop);
		process.stderr.write(`Environment MCP: ${shared.url}\n`);
		try {
			await stopped.promise;
		} finally {
			process.removeListener("SIGINT", stop);
			process.removeListener("SIGTERM", stop);
			await shared.stop();
		}
	} catch (error) {
		process.stderr.write(
			error instanceof JournalLockRefusal
				? `Shared environment MCP failed: ${error.guidance}\n`
				: error instanceof CliOptionError
					? `Shared environment MCP failed: ${error.message}. Run with --help for usage.\n`
					: "Shared environment MCP failed; verify explicit configuration, private state and credential references. Details withheld.\n",
		);
		process.exitCode = 1;
	}
} else if (process.argv[2] === "--doctor") {
	const [
		{ parseDoctorOptions },
		{ createDoctorReport },
		{ readV2Configuration },
		{ loadSecretSource },
		{ AppRepositoryFamilyError },
		{ RepositoryReferenceError },
	] = await Promise.all([
		import("./cli/doctor-options.ts"),
		import("./configuration/doctor.ts"),
		import("./configuration/v2-configuration.ts"),
		import("./configuration/secrets.ts"),
		import("./configuration/app-repository-family.ts"),
		import("./configuration/repository-reference.ts"),
	]);
	try {
		const options = parseCliOptions(() =>
			parseDoctorOptions(process.argv.slice(2)),
		);
		const report = createDoctorReport(readV2Configuration(options.configDir), {
			secrets: loadSecretSource(options.configDir),
		});
		process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
	} catch (error) {
		if (error instanceof AppRepositoryFamilyError) {
			process.stdout.write(
				`${JSON.stringify(
					{
						status: "invalid",
						issues: error.issues.slice(0, 16),
						truncated: error.issues.length > 16,
						hint: "Back up the configuration, retain one app at the primary checkout, move distinct settings into explicit targets/profiles and update references before removing conflicting records.",
					},
					null,
					2,
				)}\n`,
			);
		} else if (error instanceof RepositoryReferenceError) {
			process.stdout.write(
				`${JSON.stringify({
					status: "invalid",
					issues: [
						{ issue: "repository-reference-invalid", detail: error.message },
					],
				})}\n`,
			);
		} else {
			process.stderr.write(
				error instanceof CliOptionError
					? `Environment configuration doctor failed: ${error.message}. Run with --help for usage.\n`
					: "Environment configuration doctor failed; verify the absolute config directory and repository authorization. Details withheld.\n",
			);
		}
		process.exitCode = 1;
	}
} else if (process.argv[2] === "--connect") {
	try {
		const { parseConnectOptions } = await import("./cli/connect-options.ts");
		const options = parseCliOptions(
			() => parseConnectOptions(process.argv.slice(2)),
			{ url: true, credentialFile: true },
		);
		const { runStdioBridge } = await import("./proxy/stdio-bridge.ts");
		await runStdioBridge(options);
	} catch (error) {
		process.stderr.write(
			error instanceof CliOptionError
				? `Environment stdio bridge failed: ${error.message}. Run with --help for usage.\n`
				: "Environment stdio bridge failed; verify the loopback MCP URL and private credential. Details withheld.\n",
		);
		process.exitCode = 1;
	}
} else if (process.argv[2] === "--ui") {
	try {
		const { parseUiOptions } = await import("./cli/ui-options.ts");
		const options = parseCliOptions(
			() => parseUiOptions(process.argv.slice(2)),
			{ url: true },
		);
		const [{ createHttpUiCapabilityApi }, { runEnvironmentTui }] =
			await Promise.all([
				import("./ui/http-capability-api.ts"),
				import("./ui/opentui.ts"),
			]);
		await runEnvironmentTui(
			createHttpUiCapabilityApi({
				url: options.url,
				token: options.token,
			}),
			{ title: options.title },
		);
	} catch (error) {
		process.stderr.write(
			error instanceof CliOptionError
				? `Environment UI failed: ${error.message}. Run with --help for usage.\n`
				: "Environment UI failed; verify the loopback URL and credential reference. Details withheld.\n",
		);
		process.exitCode = 1;
	}
} else {
	try {
		const [
			{ StdioServerTransport, serveStdio },
			{ parseServerOptions },
			{ createCatalogService },
			{ createCapabilities },
			{ createMcpServer },
			{ createGitStatusService },
			{ createGitActionService },
			{ createEnvironmentAuthoringSkills },
		] = await Promise.all([
			import("@modelcontextprotocol/server/stdio"),
			import("./cli/options.ts"),
			import("./services/catalog-service.ts"),
			import("./interface/capabilities.ts"),
			import("./mcp/create-server.ts"),
			import("./services/git-status-service.ts"),
			import("./services/git-action-service.ts"),
			import("./skills/environment-authoring.ts"),
		]);
		const options = parseCliOptions(() =>
			parseServerOptions(process.argv.slice(2)),
		);
		const catalog = createCatalogService(options);
		const capabilities = createCapabilities({
			catalog,
			repositories: catalog.list({ offset: 0, limit: 1 }).repositories,
			git: createGitStatusService(),
			gitActions: createGitActionService(),
		});
		const skills = await createEnvironmentAuthoringSkills();
		const server = serveStdio(() => createMcpServer(capabilities, [skills]), {
			maxSubscriptions: 8,
			transport: new StdioServerTransport(undefined, undefined, {
				maxBufferSize: 65536,
			}),
		});
		const closed = Promise.withResolvers<void>();
		const stop = () => {
			void server.close().finally(() => closed.resolve());
		};
		process.once("SIGINT", stop);
		process.once("SIGTERM", stop);
		process.stdin.once("end", stop);
		process.stdin.once("close", stop);
		if (process.stdin.readableEnded || process.stdin.destroyed) stop();
		try {
			await closed.promise;
		} finally {
			process.removeListener("SIGINT", stop);
			process.removeListener("SIGTERM", stop);
			process.stdin.removeListener("end", stop);
			process.stdin.removeListener("close", stop);
			await server.close();
		}
	} catch (error) {
		process.stderr.write(
			error instanceof CliOptionError
				? `Environment MCP startup failed: ${error.message}. Run with --help for usage.\n`
				: "Environment MCP startup failed; check configuration, format and explicit repository paths. Details withheld.\n",
		);
		process.exitCode = 1;
	}
}

export {};
