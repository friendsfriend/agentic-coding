import fs from "node:fs";
import path from "node:path";
import { importV2CatalogMetadata } from "../compatibility/v2-catalog.ts";
import { readConfigurationJson } from "../configuration/read-json.ts";
import { serverManifestSchema } from "../configuration/server-manifest.ts";
import {
	provisioningCheckoutMatches,
	readV2ConfigurationSnapshot,
} from "../configuration/v2-configuration.ts";

export type CatalogSourceOptions = {
	file: string;
	format: "manifest" | "v2-catalog" | "v2-config";
	repositories: string[];
	committedRepositories?: readonly string[];
	quarantined?: ReadonlySet<string>;
};

function statKey(file: string): string | undefined {
	try {
		const lstat = fs.lstatSync(file);
		if (lstat.isSymbolicLink()) {
			const target = fs.readlinkSync(file);
			const stat = fs.statSync(file);
			if (!stat.isFile()) return undefined;
			return `s:${lstat.dev}:${lstat.ino}:${lstat.ctimeMs}:${target}->${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
		}
		if (!lstat.isFile()) return undefined;
		return `f:${lstat.dev}:${lstat.ino}:${lstat.size}:${lstat.mtimeMs}:${lstat.ctimeMs}`;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return "missing";
		return undefined;
	}
}

function externalFileKeys(
	manifest: ReturnType<typeof readV2ConfigurationSnapshot>["manifest"],
	configDir: string,
	clustersKey: string,
): [string, string][] | undefined {
	const files = new Set<string>();
	for (const app of manifest.apps) {
		for (const target of app.targets) {
			if (target.executionIssue !== undefined) return undefined;
			const executable = target.executable;
			if (!executable) continue;
			if (
				executable.kind === "helm-release" ||
				executable.kind === "network-only"
			)
				return undefined;
			if (executable.kind === "compose" && executable.file)
				files.add(executable.file);
		}
	}
	if (clustersKey !== "missing") {
		try {
			const raw = JSON.parse(
				fs.readFileSync(path.join(configDir, "clusters.json"), "utf8"),
			) as { clusters?: Record<string, { kubeconfig?: unknown }> };
			for (const entry of Object.values(raw.clusters ?? {})) {
				if (typeof entry?.kubeconfig === "string")
					files.add(path.resolve(configDir, entry.kubeconfig));
			}
		} catch {
			return undefined;
		}
	}
	const entries: [string, string][] = [];
	for (const file of files) {
		const key = statKey(file);
		if (key === undefined) return undefined;
		entries.push([file, key]);
	}
	return entries;
}

export function createCatalogService(options: CatalogSourceOptions) {
	if (!path.isAbsolute(options.file))
		throw new Error("Absolute configuration path required");
	const configDir = path.dirname(options.file);
	const allowlistKey = JSON.stringify(options.repositories);
	const loadV2 = () =>
		readV2ConfigurationSnapshot(
			configDir,
			options.repositories,
			undefined,
			options.quarantined,
		);
	const metadataKey = () => {
		const primary = statKey(options.file);
		if (primary === undefined || primary === "missing") return undefined;
		const committedKey = options.committedRepositories
			? JSON.stringify(options.committedRepositories)
			: "";
		const quarantinedKey = options.quarantined
			? [...options.quarantined].sort().join("\0")
			: "";
		if (options.format !== "v2-config")
			return {
				key: `${primary}\0${allowlistKey}\0${committedKey}\0${quarantinedKey}`,
				clustersKey: "missing",
			};
		const configKey = options.repositories.length
			? ""
			: statKey(path.join(configDir, "config.json"));
		const clustersKey = statKey(path.join(configDir, "clusters.json"));
		const dotEnvKey = statKey(path.join(configDir, ".env"));
		if (
			configKey === undefined ||
			clustersKey === undefined ||
			dotEnvKey === undefined
		)
			return undefined;
		const baseDirEnv = process.env.ENVIRONMENT_MCP_BASE_DIR ?? "";
		return {
			key: `${primary}\0${configKey}\0${clustersKey}\0${dotEnvKey}\0${baseDirEnv}\0${allowlistKey}\0${committedKey}\0${quarantinedKey}`,
			clustersKey,
		};
	};
	const startupKeyBefore =
		options.format === "v2-config" ? metadataKey() : undefined;
	const startupSnapshot = options.format === "v2-config" ? loadV2() : undefined;
	const v2Full = startupSnapshot?.manifest;
	const startupKeyAfter =
		options.format === "v2-config" ? metadataKey() : undefined;
	const configuredRoots =
		v2Full?.repositories ??
		(options.format === "manifest"
			? serverManifestSchema.parse(readConfigurationJson(options.file))
					.repositories
			: options.repositories);
	if (
		!configuredRoots.length ||
		configuredRoots.length > 64 ||
		configuredRoots.some((root) => !path.isAbsolute(root))
	)
		throw new Error("Explicit repository allowlist required");
	const initialRoots = configuredRoots.map((root) => {
		const canonical = fs.realpathSync(root);
		if (!fs.statSync(canonical).isDirectory())
			throw new Error("Invalid repository");
		return { declared: root, canonical };
	});
	if (
		new Set(initialRoots.map((root) => root.canonical)).size !==
		initialRoots.length
	)
		throw new Error("Duplicate repository identity");
	const mapManifest = (
		manifest: ReturnType<typeof readV2ConfigurationSnapshot>["manifest"],
		quarantined?: ReadonlySet<string>,
	) => {
		const allowed = (options.committedRepositories ?? configuredRoots).filter(
			(repository) => !quarantined?.has(repository),
		);
		const roots = allowed.map(
			(repository) =>
				initialRoots.find(
					(entry) =>
						entry.canonical === repository || entry.declared === repository,
				) ?? { declared: repository, canonical: repository },
		);
		// Rereading configuration may not add authority after startup.
		if (JSON.stringify(manifest.repositories) !== JSON.stringify(allowed))
			throw new Error("Repository allowlist changed");
		const apps = manifest.apps.map((app) => {
			const root = roots.find(
				(root) =>
					root.declared === app.repository || root.canonical === app.repository,
			);
			if (!root) throw new Error("Repository not authorized");
			return { ...app, repository: root.canonical };
		});
		const services = manifest.services.map((service) => ({
			id: service.id,
			runtime: service.runtime,
			...(service.binding?.start ? { start: service.binding.start } : {}),
			...(service.binding ? { readiness: service.binding.readiness } : {}),
		}));
		return { roots, apps, services };
	};
	const startupExternal =
		startupSnapshot &&
		startupKeyBefore !== undefined &&
		startupKeyAfter !== undefined &&
		startupKeyBefore.key === startupKeyAfter.key
			? externalFileKeys(
					startupSnapshot.manifest,
					configDir,
					startupKeyAfter.clustersKey,
				)
			: undefined;
	let cached:
		| {
				key: string;
				externalKeys: readonly [string, string][];
				grantStates: readonly [
					ReturnType<typeof readV2ConfigurationSnapshot>["grants"][number],
					boolean,
				][];
				value: ReturnType<typeof mapManifest>;
		  }
		| undefined =
		startupSnapshot &&
		startupKeyBefore !== undefined &&
		startupExternal !== undefined
			? {
					key: startupKeyBefore.key,
					externalKeys: startupExternal,
					grantStates: startupSnapshot.grants.map((grant) => [
						grant,
						provisioningCheckoutMatches(grant),
					]),
					value: mapManifest(
						startupSnapshot.manifest,
						startupSnapshot.quarantined,
					),
				}
			: undefined;
	return {
		list(
			{
				repository,
				offset,
				limit,
			}: {
				repository?: string;
				offset: number;
				limit: number;
			},
			visible: (repository: string) => boolean = () => true,
		) {
			const keyBefore = metadataKey();
			let resolved: ReturnType<typeof mapManifest>;
			if (
				cached &&
				keyBefore !== undefined &&
				cached.key === keyBefore.key &&
				cached.externalKeys.every(([file, key]) => statKey(file) === key) &&
				cached.grantStates.every(
					([grant, matched]) => provisioningCheckoutMatches(grant) === matched,
				)
			) {
				resolved = cached.value;
			} else {
				const snapshot = options.format === "v2-config" ? loadV2() : undefined;
				const manifest =
					snapshot?.manifest ??
					serverManifestSchema.parse(
						options.format === "manifest"
							? readConfigurationJson(options.file)
							: importV2CatalogMetadata(
									readConfigurationJson(options.file),
									configuredRoots,
								),
					);
				resolved = mapManifest(manifest, snapshot?.quarantined);
				const keyAfter = metadataKey();
				const externalKeys =
					options.format === "v2-config" && keyAfter !== undefined
						? externalFileKeys(manifest, configDir, keyAfter.clustersKey)
						: [];
				cached =
					keyBefore !== undefined &&
					keyAfter !== undefined &&
					keyBefore.key === keyAfter.key &&
					externalKeys !== undefined
						? {
								key: keyBefore.key,
								externalKeys,
								grantStates: (snapshot?.grants ?? []).map((grant) => [
									grant,
									provisioningCheckoutMatches(grant),
								]),
								value: resolved,
							}
						: undefined;
			}
			for (const root of resolved.roots)
				if (
					fs.realpathSync(root.declared) !== root.canonical ||
					!fs.lstatSync(root.canonical).isDirectory()
				)
					throw new Error("Repository changed");
			// Legacy inspection formats cannot admit execution. Keep their old
			// records visible for reconciliation; the native reader is strict.
			if (
				repository !== undefined &&
				(!visible(repository) ||
					!resolved.roots.some((root) => root.canonical === repository))
			)
				throw new Error("Repository not authorized");
			const selected = resolved.apps.filter(
				(app) =>
					visible(app.repository) &&
					(repository === undefined || app.repository === repository),
			);
			return {
				mode: "inspection-only",
				format: options.format,
				executionAvailable: false,
				runtimeChecked: false,
				validation:
					options.format === "v2-config"
						? "v2-config-native"
						: options.format === "manifest"
							? "manifest-only"
							: "v2-catalog-metadata-only",
				dependencyDeclarations:
					options.format === "v2-config"
						? "configured"
						: options.format === "manifest"
							? "declared-only"
							: "not-imported",
				repositories: resolved.roots
					.map((root) => root.canonical)
					.filter(visible),
				services: resolved.services.map((service) => ({ ...service })),
				apps: selected.slice(offset, offset + limit),
				total: selected.length,
				nextOffset: offset + limit < selected.length ? offset + limit : null,
			};
		},
	};
}
