import { isIPv4 } from "node:net";
import { OperationRefusal } from "./operation.ts";

/** The runtime rejected the plan before invoking Compose up. */
export class ComposeStartupRefusal extends OperationRefusal {
	constructor(
		code:
			| "operation-unavailable"
			| "compose-model-too-large" = "operation-unavailable",
	) {
		super(code);
	}
}

export const defaultBridgeLabel = "environment-mcp-default-ipam-v1";

export const composeName = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
export const fullContainerId = /^[a-f0-9]{64}$/;

export function composeRecord(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new ComposeStartupRefusal();
	return value as Record<string, unknown>;
}

/** Validate that every implicit dependency is already in the observed set.
 * Docker supplies the provider-resolved model; Podman uses the simple subset
 * of source syntax that we can validate without resolving external models. */
export function checkComposeSelection(
	model: Record<string, unknown>,
	services: readonly string[],
) {
	const definitions = composeRecord(model.services);
	const selected = new Set(services);
	if (
		!selected.size ||
		selected.size !== services.length ||
		model.include !== undefined ||
		model["<<"] !== undefined ||
		Object.keys(model).some((key) => key.includes("$")) ||
		Object.keys(definitions).some((key) => !composeName.test(key))
	)
		throw new ComposeStartupRefusal();
	for (const name of selected) {
		if (!composeName.test(name) || !Object.hasOwn(definitions, name))
			throw new ComposeStartupRefusal();
		const definition = composeRecord(definitions[name]);
		if (
			definition.extends !== undefined ||
			definition["<<"] !== undefined ||
			definition.provider !== undefined ||
			definition.pre_start !== undefined ||
			Object.keys(definition).some((key) => key.includes("$"))
		)
			throw new ComposeStartupRefusal();
		const requireService = (dependency: unknown) => {
			if (typeof dependency !== "string" || !selected.has(dependency))
				throw new ComposeStartupRefusal();
		};
		const depends = definition.depends_on;
		if (depends !== undefined)
			for (const dependency of Array.isArray(depends)
				? depends
				: Object.keys(composeRecord(depends)))
				requireService(dependency);
		for (const field of ["links", "volumes_from"]) {
			const references = definition[field];
			if (references === undefined) continue;
			if (!Array.isArray(references)) throw new ComposeStartupRefusal();
			for (const reference of references) {
				if (typeof reference !== "string" || reference.includes("$"))
					throw new ComposeStartupRefusal();
				if (field === "volumes_from" && reference.startsWith("container:"))
					continue;
				requireService(reference.split(":")[0]);
			}
		}
		for (const field of ["network_mode", "ipc", "pid"]) {
			const reference = definition[field];
			if (reference === undefined) continue;
			if (typeof reference !== "string" || reference.includes("$"))
				throw new ComposeStartupRefusal();
			if (reference.startsWith("service:")) requireService(reference.slice(8));
		}
	}
}

export function verifyDockerResourceCreation(
	kind: "network" | "volume",
	spec: Record<string, unknown>,
) {
	const driver = kind === "network" ? "bridge" : "local";
	const ipamDriver =
		kind === "network" && spec.ipam !== undefined
			? composeRecord(spec.ipam).driver
			: undefined;
	if (
		(spec.driver !== undefined && spec.driver !== driver) ||
		(spec.driver_opts !== undefined &&
			Object.keys(composeRecord(spec.driver_opts)).length) ||
		(ipamDriver !== undefined && ipamDriver !== "default")
	)
		throw new ComposeStartupRefusal();
}

/** Existing explicitly external resources already declare reuse. For managed
 * definitions, only the simple bridge/local shapes can be verified here. */
export function verifyDockerResourceReuse(
	kind: "network" | "volume",
	spec: Record<string, unknown>,
	live: Record<string, unknown>,
	project: string,
	key: string,
) {
	const empty = (value: unknown) =>
		value === undefined ||
		value === null ||
		Object.keys(composeRecord(value)).length === 0;
	if (spec.external === true) {
		if (
			Object.keys(spec).some(
				(field) =>
					!["external", "name"].includes(field) &&
					!(kind === "network" && field === "ipam" && empty(spec.ipam)),
			)
		)
			throw new ComposeStartupRefusal();
		return;
	}
	const labels = composeRecord(live.Labels);
	if (
		labels["com.docker.compose.project"] !== project ||
		labels[`com.docker.compose.${kind}`] !== key
	)
		throw new ComposeStartupRefusal();
	if (kind === "volume") {
		if (
			Object.keys(spec).some(
				(field) =>
					!["name", "external", "driver", "driver_opts", "labels"].includes(
						field,
					),
			) ||
			(spec.driver !== undefined && spec.driver !== "local") ||
			!empty(spec.driver_opts) ||
			!empty(spec.labels) ||
			live.Driver !== "local" ||
			live.Scope !== "local" ||
			!empty(live.Options)
		)
			throw new ComposeStartupRefusal();
		return;
	}
	const ipam = composeRecord(live.IPAM);
	const pools = ipam.Config;
	const pool =
		Array.isArray(pools) && pools.length === 1 ? composeRecord(pools[0]) : {};
	const [subnet, prefix, extra] =
		typeof pool.Subnet === "string" ? pool.Subnet.split("/") : [];
	if (
		labels[defaultBridgeLabel] !== "true" ||
		!subnet ||
		!isIPv4(subnet) ||
		!prefix ||
		!/^\d+$/.test(prefix) ||
		Number(prefix) > 32 ||
		extra !== undefined ||
		typeof pool.Gateway !== "string" ||
		!isIPv4(pool.Gateway) ||
		(pool.IPRange !== undefined && pool.IPRange !== "") ||
		!empty(pool.AuxiliaryAddresses) ||
		Object.keys(spec).some(
			(field) =>
				![
					"name",
					"external",
					"driver",
					"driver_opts",
					"labels",
					"ipam",
					"enable_ipv4",
					"enable_ipv6",
					"internal",
					"attachable",
				].includes(field),
		) ||
		(spec.driver !== undefined && spec.driver !== "bridge") ||
		!empty(spec.driver_opts) ||
		!empty(spec.labels) ||
		!empty(spec.ipam) ||
		(spec.enable_ipv4 !== undefined && spec.enable_ipv4 !== true) ||
		(spec.enable_ipv6 !== undefined && spec.enable_ipv6 !== false) ||
		(spec.internal !== undefined && spec.internal !== false) ||
		(spec.attachable !== undefined && spec.attachable !== false) ||
		live.Driver !== "bridge" ||
		live.Scope !== "local" ||
		(live.EnableIPv4 !== undefined && live.EnableIPv4 !== true) ||
		live.EnableIPv6 !== false ||
		live.Internal !== false ||
		live.Attachable !== false ||
		// Newer engines report these default address-family flags as options.
		Object.entries(composeRecord(live.Options ?? {})).some(
			([key, value]) =>
				!(key === "com.docker.network.enable_ipv4" && value === "true") &&
				!(key === "com.docker.network.enable_ipv6" && value === "false"),
		) ||
		composeRecord(live.IPAM).Driver !== "default" ||
		!empty(composeRecord(live.IPAM).Options)
	)
		throw new ComposeStartupRefusal();
}
