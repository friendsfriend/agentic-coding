import { expect, test } from "bun:test";
import {
	containerRunExecutableSchema,
	dockerBuildExecutableSchema,
} from "../src/domain/execution.ts";
import { buildArgs, containerRunArgs } from "../src/domain/runtime-commands.ts";

test("build commands select the engine socket and private build inputs", () => {
	const executable = dockerBuildExecutableSchema.parse({
		kind: "docker-build",
		provider: "podman",
		socket: "/engine.sock",
		context: "/source",
		image: "example:build",
		dockerfileSource: "FROM scratch\n",
	});
	const files = {
		imageId: "/private/image-id",
		dockerfile: "/private/Dockerfile",
		secrets: [{ id: "token", file: "/private/token" }],
	};
	expect(buildArgs(executable, files)).toEqual([
		"--url",
		"unix:///engine.sock",
		"build",
		"-t",
		"example:build",
		"--iidfile",
		"/private/image-id",
		"-f",
		"/private/Dockerfile",
		"--secret",
		"id=token,src=/private/token",
		"/source",
	]);
	expect(buildArgs({ ...executable, provider: "docker" }, files)[0]).toBe(
		"build",
	);
});

test("container argv preserves loopback bindings and passes secrets only via environment", () => {
	const executable = containerRunExecutableSchema.parse({
		kind: "container-run",
		socket: "/engine.sock",
		image: "example:latest",
		name: "environment-mcp-test",
		ports: [
			{ host: 8075, container: 80, address: "127.0.0.1" },
			{ host: 8076, container: 80, address: "::1" },
		],
		env: { LITERAL: "public" },
	});
	const command = containerRunArgs(
		executable,
		{ TOKEN: "secret-value" },
		{ certificate: "/private/ca.pem" },
	);
	expect(command.args).toEqual([
		"run",
		"-d",
		"--name",
		"environment-mcp-test",
		"-p",
		"127.0.0.1:8075:80",
		"-p",
		"[::1]:8076:80",
		"--add-host",
		"host.docker.internal:host-gateway",
		"-v",
		"/private/ca.pem:/environment-mcp-otel-ca.pem:ro",
		"-e",
		"LITERAL",
		"-e",
		"TOKEN",
		"example:latest",
	]);
	expect(command.env).toEqual({ LITERAL: "public", TOKEN: "secret-value" });
	expect(() => containerRunArgs(executable, { LITERAL: "conflict" })).toThrow(
		"container-environment-conflict",
	);
	expect(() =>
		containerRunArgs(executable, {}, { certificate: "/private/ca.pem,bad" }),
	).toThrow("container-telemetry-mount-unavailable");
});
