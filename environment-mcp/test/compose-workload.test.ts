import { expect, test } from "bun:test";
import {
	defaultBridgeLabel,
	verifyDockerResourceReuse,
} from "../src/domain/compose-workload.ts";

test("managed bridge reuse accepts only compatible engine-generated options", () => {
	const project = "environment-mcp";
	const live = {
		Driver: "bridge",
		Scope: "local",
		EnableIPv4: true,
		EnableIPv6: false,
		Internal: false,
		Attachable: false,
		IPAM: {
			Driver: "default",
			Config: [{ Subnet: "172.19.0.0/16", Gateway: "172.19.0.1" }],
		},
		Labels: {
			"com.docker.compose.project": project,
			"com.docker.compose.network": "default",
			[defaultBridgeLabel]: "true",
		},
	};
	const defaults = {
		"com.docker.network.enable_ipv4": "true",
		"com.docker.network.enable_ipv6": "false",
	};
	const verify = (Options: Record<string, unknown>) =>
		verifyDockerResourceReuse(
			"network",
			{ name: `${project}_default` },
			{ ...live, Options },
			project,
			"default",
		);
	expect(() => verify({})).not.toThrow();
	expect(() => verify(defaults)).not.toThrow();
	for (const options of [
		{ ...defaults, "com.docker.network.enable_ipv4": "false" },
		{ ...defaults, "com.docker.network.enable_ipv6": "true" },
		{ ...defaults, "com.docker.network.enable_ipv4": true },
		{ ...defaults, "com.docker.network.bridge.name": "custom" },
	])
		expect(() => verify(options)).toThrow("operation-unavailable");
});
