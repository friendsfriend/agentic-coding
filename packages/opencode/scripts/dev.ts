import { existsSync, watch } from "node:fs";
import { join, relative, resolve } from "node:path";
import { hostTarget, parseTarget, type TargetInfo } from "../src/platform.ts";
import { build } from "./build.ts";
import { stageLocalPackage } from "./install.ts";

const packageRoot = resolve(import.meta.dir, "..");
const repoRoot = resolve(packageRoot, "../..");

type DevOptions = {
	readonly targets: string[];
	readonly skipBuild: boolean;
	readonly compileBinary: boolean;
	readonly skipBinary: boolean;
	readonly stage: boolean;
	readonly watch: boolean;
};

function parseArgs(args: readonly string[]): DevOptions {
	const targets: string[] = [];
	let skipBuild = false;
	let compileBinary = false;
	let skipBinary = false;
	let stage = true;
	let watchMode = false;
	for (let index = 0; index < args.length; index++) {
		const arg = args[index];
		if (!arg) continue;
		if (arg === "--skip-build") skipBuild = true;
		else if (arg === "--binary") compileBinary = true;
		else if (arg === "--skip-binary") skipBinary = true;
		else if (arg === "--no-stage") stage = false;
		else if (arg === "--watch") watchMode = true;
		else if (arg === "--target") {
			const value = args[index + 1];
			if (!value) throw new Error("Expected a target after --target");
			targets.push(parseTarget(value).target);
			index++;
		} else if (arg.startsWith("--target=")) {
			targets.push(parseTarget(arg.slice("--target=".length)).target);
		} else if (arg === "--help" || arg === "-h") {
			console.log(
				[
					"Usage: bun packages/opencode/scripts/dev.ts [options]",
					"  --target <target>  Build a specific platform target (repeatable)",
					"  --binary           Recompile the Environment MCP binary",
					"  --skip-binary      Never compile the binary",
					"  --skip-build       Only stage the existing build",
					"  --no-stage         Build without staging into the OpenCode cache",
					"  --watch            Rebuild and restage when sources change",
					"",
					"Staging targets the OpenCode plugin cache used by plugin:install.",
				].join("\n"),
			);
			process.exit(0);
		} else {
			throw new Error(`Unknown dev option: ${arg}`);
		}
	}
	return {
		targets,
		skipBuild,
		compileBinary,
		skipBinary,
		stage,
		watch: watchMode,
	};
}

function binaryTargets(targets: readonly string[]): TargetInfo[] {
	return (targets.length ? targets : [hostTarget().target]).map((name) =>
		parseTarget(name),
	);
}

async function runOnce(options: DevOptions) {
	if (!options.skipBuild) {
		const targets = binaryTargets(options.targets);
		const existing = targets.every((target) =>
			existsSync(
				join(
					repoRoot,
					"packages",
					target.packageDirectory,
					"bin/environment-mcp",
				),
			),
		);
		const compile = options.compileBinary || (!options.skipBinary && !existing);
		await build({
			targets: options.targets,
			binaries: !options.skipBinary && compile,
		});
	}
	if (!options.stage) return undefined;
	return stageLocalPackage();
}

const WATCH_ROOTS = [
	join(packageRoot, "src"),
	join(packageRoot, "scripts"),
	join(repoRoot, "opencode", "agent"),
	join(repoRoot, "opencode", "skills"),
	join(repoRoot, "opencode", "plugins"),
	join(repoRoot, "opencode", "plugin"),
	join(repoRoot, "environment-mcp", "opencode-plugin"),
];

function ignored(path: string): boolean {
	const normalized = path.replaceAll("\\", "/");
	return (
		normalized.includes("/node_modules/") ||
		normalized.includes("/dist/") ||
		normalized.includes("/gui/") ||
		normalized.includes("/src/generated/") ||
		normalized.includes("/test/") ||
		normalized.endsWith("/src/generated")
	);
}

async function main() {
	const options = parseArgs(process.argv.slice(2));
	let running = false;
	let pending = false;
	const rebuild = async () => {
		if (running) {
			pending = true;
			return;
		}
		running = true;
		do {
			pending = false;
			try {
				const result = await runOnce(options);
				console.log(
					result
						? `Development package staged: ${result.stage}`
						: "Development build completed.",
				);
			} catch (error) {
				console.error(
					error instanceof Error ? error.message : "Development build failed.",
				);
				if (!options.watch) process.exitCode = 1;
			}
		} while (pending && options.watch);
		running = false;
	};
	await rebuild();
	if (!options.watch) return;
	if (process.exitCode) return;

	let timer: ReturnType<typeof setTimeout> | undefined;
	const schedule = () => {
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => void rebuild(), 150);
	};
	for (const root of WATCH_ROOTS) {
		if (!existsSync(root)) continue;
		try {
			const watcher = watch(root, { recursive: true }, (_event, filename) => {
				if (filename) {
					const path = join(root, filename.toString());
					if (ignored(path)) return;
					console.log(`Changed: ${relative(repoRoot, path)}`);
				}
				schedule();
			});
			watcher.on("error", (error) => {
				console.error(`Watcher stopped for ${root}: ${error.message}`);
			});
		} catch (error) {
			console.error(
				`Cannot watch ${root}: ${error instanceof Error ? error.message : "unknown error"}`,
			);
		}
	}
	console.log("Watching for changes. Press Ctrl+C to stop.");
}

await main();
