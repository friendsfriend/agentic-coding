import { chmodSync, cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { createSolidTransformPlugin } from "@opentui/solid/bun-plugin";
import type { TargetInfo } from "../src/platform.ts";
import { hostTarget, parseTarget } from "../src/platform.ts";
import { generateAssets } from "./generate-assets.ts";

const packageRoot = resolve(import.meta.dir, "..");
const repoRoot = resolve(packageRoot, "../..");

function targetsFromArgs(args: string[]): TargetInfo[] {
	const requested: string[] = [];
	for (let index = 0; index < args.length; index++) {
		const arg = args[index];
		if (arg === "--target") {
			const value = args[index + 1];
			if (!value) throw new Error("Expected a target after --target");
			requested.push(value);
			index++;
		} else if (arg?.startsWith("--target=")) {
			requested.push(arg.slice("--target=".length));
		} else {
			throw new Error(`Unknown build option: ${arg}`);
		}
	}
	if (!requested.length) return [hostTarget()];
	return [
		...new Map(requested.map((value) => [value, parseTarget(value)])).values(),
	];
}

const serverExternals = [
	"effect",
	"effect/*",
	"@opencode/plugin",
	"@opencode/plugin/*",
	"@opencode/plugin/rpc",
	"@opencode/plugin/tui",
];

const tuiExternals = [
	"effect",
	"effect/*",
	"@opencode/plugin",
	"@opencode/plugin/*",
	"@opencode/plugin/rpc",
	"@opencode/plugin/tui",
	"@opentui/core",
	"@opentui/solid",
	"@opentui/solid/*",
	"solid-js",
	"solid-js/*",
	"zod",
	"zod/*",
];

async function bundle(
	entry: string,
	naming: string,
	external: string[],
	plugins: unknown[] = [],
) {
	const result = await Bun.build({
		entrypoints: [join(packageRoot, entry)],
		outdir: join(packageRoot, "dist"),
		naming,
		target: "bun",
		format: "esm",
		external,
		plugins: plugins as never,
	});
	if (!result.success) {
		throw new Error(
			`Failed to build ${entry}:\n${result.logs.map(String).join("\n")}`,
		);
	}
	const output = result.outputs.find((item) => item.kind === "entry-point");
	if (!output) throw new Error(`Missing build output for ${entry}`);
	return output.path;
}

async function compileBinary(target: TargetInfo) {
	const directory = join(repoRoot, "packages", target.packageDirectory, "bin");
	mkdirSync(directory, { recursive: true });
	const outfile = join(directory, "environment-mcp");
	const result = await Bun.build({
		entrypoints: [join(repoRoot, "environment-mcp/src/cli.ts")],
		compile: {
			target: target.bunTarget as never,
			outfile,
		},
		plugins: [
			{
				name: "strip-standalone-opentui",
				setup(builder) {
					builder.onLoad(
						{ filter: /environment-mcp[/\\]src[/\\]ui[/\\]opentui\.ts$/ },
						() => ({
							contents:
								'export async function runEnvironmentTui() { throw new Error("Standalone --ui mode is not included in the headless OpenCode plugin binary."); }\n',
							loader: "ts",
						}),
					);
				},
			},
		],
	});
	if (!result.success)
		throw new Error(
			`Failed to compile environment-mcp for ${target.target}:\n${result.logs.map(String).join("\n")}`,
		);
	chmodSync(outfile, 0o755);
	return outfile;
}

export async function build(
	options: { targets?: string[]; binaries?: boolean } = {},
) {
	generateAssets();
	const targets = targetsFromArgs(options.targets ?? []);
	const dist = join(packageRoot, "dist");
	rmSync(dist, { recursive: true, force: true });
	mkdirSync(dist, { recursive: true });

	const serverPath = await bundle(
		"src/server.ts",
		"server.js",
		serverExternals,
	);
	const tuiPath = await bundle("src/tui.tsx", "tui.js", tuiExternals, [
		createSolidTransformPlugin(),
	]);
	const guiTarget = join(packageRoot, "gui");
	rmSync(guiTarget, { recursive: true, force: true });
	cpSync(join(repoRoot, "environment-mcp/opencode-plugin/gui"), guiTarget, {
		recursive: true,
	});

	const binaries: string[] = [];
	if (options.binaries !== false)
		for (const target of targets) binaries.push(await compileBinary(target));

	return {
		server: serverPath,
		tui: tuiPath,
		binaries,
		targets: targets.map((target) => target.target),
	};
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	const skipBinary = args.includes("--skip-binary");
	const filtered = args.filter((arg) => arg !== "--skip-binary");
	const result = await build({ targets: filtered, binaries: !skipBinary });
	if (!existsSync(result.server) || !existsSync(result.tui))
		throw new Error("Build outputs are missing");
	console.log(
		[
			`Built ${result.server}`,
			`Built ${result.tui}`,
			...result.binaries.map((binary) => `Built ${binary}`),
		].join("\n"),
	);
}
