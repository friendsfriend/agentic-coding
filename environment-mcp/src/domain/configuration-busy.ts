import { OperationRefusal } from "./operation.ts";

export type ConfigurationBlocker =
	| "active-work"
	| "owned-workloads"
	| "concurrent-invocations";

export class ConfigurationBusyRefusal extends OperationRefusal {
	constructor(
		readonly blockers: readonly ConfigurationBlocker[],
		code:
			| "configuration-busy"
			| "configuration-refresh-invalid" = "configuration-busy",
	) {
		super(code);
	}
}

/** Probe in gate order. Once refusal is established, further observations
 * are diagnostic only and must not replace that refusal if they fail. */
export function configurationExecutionBlockers(
	checks: Iterable<readonly ["active-work" | "owned-workloads", () => boolean]>,
): readonly ConfigurationBlocker[] {
	const blockers = new Set<ConfigurationBlocker>();
	try {
		for (const [category, blocked] of checks) {
			if (blockers.has(category)) continue;
			try {
				if (blocked()) blockers.add(category);
			} catch (error) {
				if (!blockers.size) throw error;
			}
			if (blockers.size === 2) break;
		}
	} catch (error) {
		if (!blockers.size) throw error;
	}
	return [...blockers];
}
