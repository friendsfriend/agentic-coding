import { createHash } from "node:crypto";
import {
	chmodSync,
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import type { TargetInfo } from "../src/platform.ts";
import {
	hostTarget,
	parseTarget,
	RELEASE_REPOSITORY,
	releaseAssetName,
	releaseTag,
	SUPPORTED_TARGETS,
} from "../src/platform.ts";
import { build } from "./build.ts";

const packageRoot = resolve(import.meta.dir, "..");
const repoRoot = resolve(packageRoot, "../..");

type PackOptions = {
	readonly targets: TargetInfo[];
	readonly skipBuild: boolean;
	readonly outDir: string;
	readonly repository: string;
};

function parseArgs(args: readonly string[]): PackOptions {
	const targets: TargetInfo[] = [];
	let allTargets = false;
	let skipBuild = false;
	let outDir = join(repoRoot, "pack");
	let repository = RELEASE_REPOSITORY;
	for (let index = 0; index < args.length; index++) {
		const arg = args[index];
		if (!arg) continue;
		if (arg === "--all-targets") {
			allTargets = true;
		} else if (arg === "--skip-build") {
			skipBuild = true;
		} else if (arg === "--target") {
			const value = args[index + 1];
			if (!value) throw new Error("Expected a target after --target");
			targets.push(parseTarget(value));
			index++;
		} else if (arg.startsWith("--target=")) {
			targets.push(parseTarget(arg.slice("--target=".length)));
		} else if (arg === "--out-dir") {
			const value = args[index + 1];
			if (!value) throw new Error("Expected a directory after --out-dir");
			outDir = resolve(value);
			index++;
		} else if (arg.startsWith("--out-dir=")) {
			outDir = resolve(arg.slice("--out-dir=".length));
		} else if (arg === "--repository") {
			const value = args[index + 1];
			if (!value) throw new Error("Expected owner/repo after --repository");
			repository = value;
			index++;
		} else if (arg.startsWith("--repository=")) {
			repository = arg.slice("--repository=".length);
		} else if (arg === "--help" || arg === "-h") {
			console.log(
				[
					"Usage: bun packages/opencode/scripts/pack.ts [options]",
					"  --target <target>     Stage one platform binary (repeatable; default host target)",
					"  --all-targets         Stage all supported platform binaries",
					"  --skip-build          Reuse existing dist and platform binaries",
					"  --out-dir <dir>       Output directory (default: <repo>/pack)",
					"  --repository <slug>   GitHub owner/repo for release downloads",
				].join("\n"),
			);
			process.exit(0);
		} else {
			throw new Error(`Unknown pack option: ${arg}`);
		}
	}
	const selected = allTargets
		? Object.values(SUPPORTED_TARGETS)
		: targets.length
			? [...new Map(targets.map((target) => [target.target, target])).values()]
			: [hostTarget()];
	return { targets: selected, skipBuild, outDir, repository };
}

function sha256File(file: string): string {
	return createHash("sha256").update(readFileSync(file)).digest("hex");
}

export async function packRelease(options: PackOptions) {
	if (!options.skipBuild) {
		await build({
			targets: options.targets.map((target) => target.target),
			binaries: true,
		});
	}
	const manifest = JSON.parse(
		readFileSync(join(packageRoot, "package.json"), "utf8"),
	) as {
		readonly name: string;
		readonly version: string;
		readonly description?: string;
		readonly license?: string;
		readonly type?: string;
		readonly exports?: Record<string, string>;
		readonly peerDependencies?: Record<string, string>;
	};
	const distDir = join(packageRoot, "dist");
	if (!existsSync(join(distDir, "server.js")))
		throw new Error(`Missing ${join(distDir, "server.js")}; run build first.`);

	mkdirSync(options.outDir, { recursive: true });
	const sha256: Record<string, string> = {};
	const assets: {
		readonly target: string;
		readonly asset: string;
		readonly file: string;
		readonly sha256: string;
	}[] = [];

	for (const target of options.targets) {
		const source = join(
			repoRoot,
			"packages",
			target.packageDirectory,
			"bin/environment-mcp",
		);
		if (!existsSync(source))
			throw new Error(
				`Missing ${source}; rebuild without --skip-build for ${target.target}.`,
			);
		const asset = releaseAssetName(target.target);
		const destination = join(options.outDir, asset);
		cpSync(source, destination);
		chmodSync(destination, 0o755);
		const digest = sha256File(destination);
		sha256[asset] = digest;
		assets.push({
			target: target.target,
			asset,
			file: destination,
			sha256: digest,
		});
	}

	const checksumsPayload = {
		version: manifest.version,
		repository: options.repository,
		tag: releaseTag(manifest.version),
		sha256,
	};
	const checksumsJson = `${JSON.stringify(checksumsPayload, null, 2)}\n`;
	writeFileSync(join(options.outDir, "release-checksums.json"), checksumsJson);
	writeFileSync(
		join(options.outDir, "SHA256SUMS.txt"),
		`${assets.map((item) => `${item.sha256}  ${item.asset}`).join("\n")}\n`,
	);

	// Stage clean prebuilt plugin tree for GitHub branch/tag installation
	const pluginDir = join(options.outDir, "plugin");
	rmSync(pluginDir, { recursive: true, force: true });
	mkdirSync(pluginDir, { recursive: true });
	const releaseManifest = {
		name: manifest.name,
		version: manifest.version,
		description: manifest.description,
		license: manifest.license,
		type: manifest.type ?? "module",
		exports: manifest.exports,
		peerDependencies: manifest.peerDependencies,
	};
	writeFileSync(
		join(pluginDir, "package.json"),
		`${JSON.stringify(releaseManifest, null, 2)}\n`,
	);
	writeFileSync(join(pluginDir, "release-checksums.json"), checksumsJson);
	for (const file of ["README.md", "LICENSE"]) {
		const source = join(packageRoot, file);
		if (existsSync(source)) cpSync(source, join(pluginDir, file));
	}
	cpSync(distDir, join(pluginDir, "dist"), { recursive: true });
	const guiDir = join(packageRoot, "gui");
	if (existsSync(guiDir))
		cpSync(guiDir, join(pluginDir, "gui"), { recursive: true });

	const result = {
		version: manifest.version,
		tag: releaseTag(manifest.version),
		repository: options.repository,
		pluginDir,
		assets,
	};
	writeFileSync(
		join(options.outDir, "manifest.json"),
		`${JSON.stringify(result, null, 2)}\n`,
	);
	return result;
}

if (import.meta.main) {
	try {
		const result = await packRelease(parseArgs(process.argv.slice(2)));
		console.log(
			[
				...result.assets.map(
					(item) =>
						`Staged ${item.asset} (${item.sha256.slice(0, 12)}…) -> ${item.file}`,
				),
				`Staged GitHub plugin tree -> ${result.pluginDir}`,
				`GitHub install: opencode plugin add 'github:${result.repository}#${result.tag}'`,
			].join("\n"),
		);
	} catch (error) {
		console.error(error instanceof Error ? error.message : "Packaging failed.");
		process.exitCode = 1;
	}
}
