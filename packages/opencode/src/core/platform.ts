export type SupportedTarget =
	| "darwin-arm64"
	| "darwin-x64"
	| "linux-arm64"
	| "linux-x64";

export type TargetInfo = {
	readonly target: SupportedTarget;
	readonly os: "darwin" | "linux";
	readonly cpu: "arm64" | "x64";
	readonly bunTarget: string;
	readonly packageName: string;
	readonly packageDirectory: string;
};

export const SUPPORTED_TARGETS: Readonly<Record<SupportedTarget, TargetInfo>> =
	{
		"darwin-arm64": {
			target: "darwin-arm64",
			os: "darwin",
			cpu: "arm64",
			bunTarget: "bun-darwin-arm64",
			packageName: "@agentic-coding/environment-mcp-darwin-arm64",
			packageDirectory: "environment-mcp-darwin-arm64",
		},
		"darwin-x64": {
			target: "darwin-x64",
			os: "darwin",
			cpu: "x64",
			bunTarget: "bun-darwin-x64",
			packageName: "@agentic-coding/environment-mcp-darwin-x64",
			packageDirectory: "environment-mcp-darwin-x64",
		},
		"linux-arm64": {
			target: "linux-arm64",
			os: "linux",
			cpu: "arm64",
			bunTarget: "bun-linux-arm64",
			packageName: "@agentic-coding/environment-mcp-linux-arm64",
			packageDirectory: "environment-mcp-linux-arm64",
		},
		"linux-x64": {
			target: "linux-x64",
			os: "linux",
			cpu: "x64",
			bunTarget: "bun-linux-x64",
			packageName: "@agentic-coding/environment-mcp-linux-x64",
			packageDirectory: "environment-mcp-linux-x64",
		},
	};

export const RELEASE_REPOSITORY = "friendsfriend/agentic-coding";

export function releaseTag(version: string): string {
	return `opencode-v${version}`;
}

export function releaseAssetName(target: SupportedTarget): string {
	return `environment-mcp-${target}`;
}

export function releaseAssetUrl(
	version: string,
	target: SupportedTarget,
	repository: string = RELEASE_REPOSITORY,
): string {
	return `https://github.com/${repository}/releases/download/${releaseTag(version)}/${releaseAssetName(target)}`;
}

export function targetForPlatform(
	platform: string = process.platform,
	arch: string = process.arch,
): TargetInfo | undefined {
	const key = `${platform}-${arch}`;
	return SUPPORTED_TARGETS[key as SupportedTarget];
}

export function hostTarget(): TargetInfo {
	const info = targetForPlatform();
	if (!info)
		throw new Error(
			`Unsupported platform ${process.platform}-${process.arch}; supported targets: ${Object.keys(SUPPORTED_TARGETS).join(", ")}`,
		);
	return info;
}

export function parseTarget(value: string): TargetInfo {
	const info = SUPPORTED_TARGETS[value as SupportedTarget];
	if (!info)
		throw new Error(
			`Unsupported target ${value}; supported targets: ${Object.keys(SUPPORTED_TARGETS).join(", ")}`,
		);
	return info;
}

export function repoRootFrom(sourceFile: string): string {
	const marker = `${"/"}packages${"/"}opencode${"/"}`;
	const path = sourceFile.replaceAll("\\", "/");
	const index = path.indexOf(marker);
	if (index < 0)
		throw new Error(`Cannot locate repository root from ${sourceFile}`);
	return path.slice(0, index) || "/";
}
