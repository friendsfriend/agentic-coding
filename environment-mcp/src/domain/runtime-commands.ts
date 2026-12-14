import type { Executable } from "./execution.ts";

export const enginePrefix = (provider: "docker" | "podman", socket: string) =>
	provider === "podman" ? ["--url", `unix://${socket}`] : [];

/** Fixed argv only; secret values travel through private files, never arguments. */
export function buildArgs(
	executable: Extract<Executable, { kind: "docker-build" }>,
	files: {
		imageId: string;
		dockerfile?: string;
		secrets: { id: string; file: string }[];
	},
) {
	return [
		...enginePrefix(executable.provider ?? "docker", executable.socket),
		"build",
		"-t",
		executable.image,
		"--iidfile",
		files.imageId,
		...(files.dockerfile ? ["-f", files.dockerfile] : []),
		...files.secrets.flatMap(({ id, file }) => [
			"--secret",
			`id=${id},src=${file}`,
		]),
		executable.context,
	];
}

export function containerRunArgs(
	executable: Extract<Executable, { kind: "container-run" }>,
	env: Record<string, string>,
	telemetry?: { certificate: string },
	noPull?: true,
) {
	if (Object.keys(executable.env).some((key) => Object.hasOwn(env, key)))
		throw new Error("container-environment-conflict");
	const values = { ...executable.env, ...env };
	const args = [
		...(noPull && executable.provider === "docker"
			? ["--host", `unix://${executable.socket}`]
			: enginePrefix(executable.provider ?? "docker", executable.socket)),
		"run",
		"-d",
		...(noPull ? ["--pull=never"] : []),
		"--name",
		executable.name,
	];
	for (const port of executable.ports)
		args.push(
			"-p",
			`${port.address === "::1" ? "[::1]" : port.address}:${port.host}:${port.container}`,
		);
	if (telemetry) {
		if (
			!telemetry.certificate.startsWith("/") ||
			/[\0\r\n,]/.test(telemetry.certificate)
		)
			throw new Error("container-telemetry-mount-unavailable");
		args.push(
			"--add-host",
			"host.docker.internal:host-gateway",
			"-v",
			`${telemetry.certificate}:/environment-mcp-otel-ca.pem:ro`,
		);
	}
	for (const key of Object.keys(values)) args.push("-e", key);
	args.push(executable.image);
	return { args, env: values };
}
