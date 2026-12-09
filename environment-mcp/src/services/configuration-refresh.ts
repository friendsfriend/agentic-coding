import fs from "node:fs";
import type { ServerManifest } from "../configuration/server-manifest.ts";
import { readV2Configuration } from "../configuration/v2-configuration.ts";
import {
	type ConfigurationBlocker,
	ConfigurationBusyRefusal,
	configurationExecutionBlockers,
} from "../domain/configuration-busy.ts";
import { OperationRefusal } from "../domain/operation.ts";

export function sharedConfigurationBlockers(
	bindings: Iterable<{
		scopeId: string;
		execution: { isBusy(): boolean; status(): { owned: readonly unknown[] } };
	}>,
	scopeHasOpenWork: (scopeId: string) => boolean,
) {
	function* checks() {
		for (const binding of bindings) {
			yield [
				"active-work",
				() => scopeHasOpenWork(binding.scopeId) || binding.execution.isBusy(),
			] as const;
			yield [
				"owned-workloads",
				() => binding.execution.status().owned.length !== 0,
			] as const;
		}
	}
	return configurationExecutionBlockers(checks());
}

/** Synchronous validation and publication: no admission can interleave between
 * the idle check and the swap. Authorization is fixed for the server lifetime. */
export function createConfigurationRefresh(options: {
	configDir: string;
	repositories: readonly string[];
	blockers(): readonly ConfigurationBlocker[];
	apply(manifest: ServerManifest): void;
}) {
	return (validated?: ServerManifest) => {
		const blockers = options.blockers();
		if (blockers.length) throw new ConfigurationBusyRefusal(blockers);
		let next: ServerManifest;
		try {
			// A configuration write already validated the exact manifest it confirmed.
			// A standalone refresh still loads the current files itself.
			next = validated ?? readV2Configuration(options.configDir);
			if (
				JSON.stringify(next.repositories) !==
					JSON.stringify(options.repositories) ||
				next.repositories.some(
					(root) =>
						fs.realpathSync(root) !== root || !fs.lstatSync(root).isDirectory(),
				)
			)
				throw new Error("Authorization changed");
		} catch {
			throw new OperationRefusal("configuration-refresh-invalid");
		}
		options.apply(next);
		return {
			refreshed: true,
			applications: next.apps.length,
			runtimeChecked: false,
			authorizationChanged: false,
			secretsReloaded: false,
		};
	};
}
