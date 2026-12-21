import fs from "node:fs";
import path from "node:path";
import { importV2CatalogMetadata } from "../compatibility/v2-catalog.ts";
import { readConfigurationJson } from "../configuration/read-json.ts";
import { serverManifestSchema } from "../configuration/server-manifest.ts";
import { readV2ConfigurationSnapshot } from "../configuration/v2-configuration.ts";

export type CatalogSourceOptions = {
	file: string;
	format: "manifest" | "v2-catalog" | "v2-config";
	repositories: string[];
	committedRepositories?: readonly string[];
	quarantined?: ReadonlySet<string>;
};

export function createCatalogService(options: CatalogSourceOptions) {
	if (!path.isAbsolute(options.file))
		throw new Error("Absolute configuration path required");
	const loadV2 = () =>
		readV2ConfigurationSnapshot(
			path.dirname(options.file),
			options.repositories,
			undefined,
			options.quarantined,
		);
	const v2Full = options.format === "v2-config" ? loadV2().manifest : undefined;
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
			const snapshot = options.format === "v2-config" ? loadV2() : undefined;
			const allowed = (options.committedRepositories ?? configuredRoots).filter(
				(repository) => !snapshot?.quarantined.has(repository),
			);
			const roots = allowed.map(
				(repository) =>
					initialRoots.find(
						(entry) =>
							entry.canonical === repository || entry.declared === repository,
					) ?? { declared: repository, canonical: repository },
			);
			for (const root of roots)
				if (
					fs.realpathSync(root.declared) !== root.canonical ||
					!fs.lstatSync(root.canonical).isDirectory()
				)
					throw new Error("Repository changed");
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
			// Rereading configuration may not add authority after startup.
			if (JSON.stringify(manifest.repositories) !== JSON.stringify(allowed))
				throw new Error("Repository allowlist changed");
			const apps = manifest.apps.map((app) => {
				const root = roots.find(
					(root) =>
						root.declared === app.repository ||
						root.canonical === app.repository,
				);
				if (!root) throw new Error("Repository not authorized");
				return { ...app, repository: root.canonical };
			});
			// Legacy inspection formats cannot admit execution. Keep their old
			// records visible for reconciliation; the native reader is strict.
			if (
				repository !== undefined &&
				(!visible(repository) ||
					!roots.some((root) => root.canonical === repository))
			)
				throw new Error("Repository not authorized");
			const selected = apps.filter(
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
				repositories: roots.map((root) => root.canonical).filter(visible),
				services: manifest.services.map((service) => ({
					id: service.id,
					runtime: service.runtime,
					...(service.binding?.start ? { start: service.binding.start } : {}),
					...(service.binding ? { readiness: service.binding.readiness } : {}),
				})),
				apps: selected.slice(offset, offset + limit),
				total: selected.length,
				nextOffset: offset + limit < selected.length ? offset + limit : null,
			};
		},
	};
}
