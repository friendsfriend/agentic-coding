import { AppRepositoryFamilyRefusal } from "../configuration/app-repository-family.ts";
import {
	type ConfigurationBlocker,
	ConfigurationBusyRefusal,
} from "../domain/configuration-busy.ts";
import { ConfigurationRepositoryRefusal } from "../domain/configuration-write.ts";
import { DependencyBindingRefusal } from "../domain/dependency-binding.ts";
import { observationalRefusalGuidance } from "../domain/failure-guidance.ts";
import { OperationRefusal } from "../domain/operation.ts";

export type McpToolResult = {
	content: { type: "text"; text: string }[];
	structuredContent?: Record<string, unknown>;
	isError?: boolean;
};

/** The single ordinary tool-result shape used by MCP transports. It is also
 * the `result` inside a completed Tasks extension task. */
export function toolResult(
	structuredContent: Record<string, unknown>,
): McpToolResult {
	return {
		content: [{ type: "text", text: JSON.stringify(structuredContent) }],
		structuredContent,
	};
}

const refusalGuidance: Record<
	OperationRefusal["code"] | DependencyBindingRefusal["code"],
	string
> = {
	...observationalRefusalGuidance,
	"journal-unavailable":
		"The controller cannot access its operation journal. Ask the operator to restore it and reconcile any earlier attempt before retrying.",
	"notifications-unavailable":
		"Do not wait for a notification from this call. If an operation ID is already known, inspect its receipt with env_operation.",
	"scope-unavailable":
		"Check the intended repository and execution scope. If the expected scope remains unavailable, ask the controller operator to inspect it.",
	"operation-unavailable":
		"This response does not establish why the request failed or whether earlier work ran. Check the inputs and any existing receipt before retrying a write.",
	"compose-model-too-large":
		"The Compose model exceeds the inspection limit. Review the configured Compose inputs and narrow the model with the user's approval before retrying.",
	"journal-capacity":
		"The journal cannot accept more work. Inspect outstanding receipts and ask the operator to resolve the capacity issue; do not delete journal records to force a retry.",
	"configuration-refresh-invalid":
		"The reload did not apply. Have the operator validate and correct the local configuration before attempting another refresh.",
	"worktree-unsupported":
		"Check whether this action is supported from the selected worktree. Do not switch to another checkout without confirming that it is the intended target.",
	"force-lease-missing":
		"Stop the write. Verify the exact destination and its current tip or absence and obtain approval for the exact update. Never fall back to an unguarded push.",
	"provider-not-configured":
		"Verify the intended provider and ask the operator to check its configuration. Do not silently switch providers.",
	"provider-token-unavailable":
		"Ask the operator to check the provider's local token reference. Do not request the token value in chat.",
	"provider-unauthorized":
		"The provider did not accept authentication. Ask the operator to check the configured credentials without sharing their values.",
	"provider-forbidden":
		"The provider denied access. Verify the intended resource and ask the operator to check existing permissions; do not broaden them or use alternate credentials.",
	"provider-not-found":
		"Check the exact host, project, and resource identity. The provider may also hide resources this client cannot access; do not assume the resource was deleted.",
	"provider-rate-limited":
		"Do not retry immediately. Respect the provider's retry window if known, and reconcile any earlier write before submitting another.",
	"provider-unavailable":
		"Check provider connectivity or service status. If a write was attempted, verify its outcome read-only before considering a retry.",
	"provider-invalid":
		"Check the provider, resource identifiers, and operation arguments. If those are correct, report the refusal rather than guessing or repeating the call.",
	"provider-response-too-large":
		"Try a narrower read or a smaller page if supported. Do not treat the refused response as a complete inventory.",
	"kubernetes-cluster-unavailable":
		"Check the configured cluster and namespace with the operator. Do not switch contexts or deploy to another cluster as a fallback.",
	"provider-write-unavailable":
		"Do not repeat the write or switch transports. Check the intended provider operation and reconcile its remote state read-only if a write may have been attempted.",
	"provider-write-in-progress":
		"Reconcile the existing provider write before starting another. Check the receipt if known and verify remote state read-only.",
	"git-write-in-progress":
		"Inspect the existing Git operation and wait for it to finish or for its owner to resolve it. Do not clear locks or start a competing write.",
	"config-invalid":
		"Recheck the proposed configuration against the supported schema and current inventory. For Git apps use the authorized primary checkout; ask the operator to run the local configuration doctor if needed. Correct the proposal and preview it again before confirming.",
	"config-repository-family":
		"Use the authorized primary checkout and one app per Git family. Ask the operator to run the local configuration doctor.",
	"config-write-unavailable":
		"Check the current configuration read-only before retrying. If the controller still cannot save it, ask the operator to investigate rather than editing around the refusal.",
	"app-not-found":
		"Use env_list to check the app ID and repository. Ask if the intended app is unclear.",
	"app-exists":
		"Inspect the existing app with env_list. Do not overwrite it or choose another ID without confirming the intended change.",
	"app-has-targets":
		"Inspect the app's targets with env_list and ask before removing them. Do not treat app deletion as approval to remove its targets.",
	"target-not-found":
		"Use env_list to verify the app and target IDs. Do not substitute the default target without confirmation.",
	"target-exists":
		"Inspect the existing target with env_list. Confirm whether the user intended to update it or create a distinct target.",
	"artifact-binding-required":
		"Identify the expected artifact producer and supply the required binding. Do not substitute an unverified artifact.",
	"artifact-unavailable":
		"Check the expected producer's receipt and artifact identity. Confirm any rebuild or replacement before using it.",
	"artifact-verification-unavailable":
		"Do not use the artifact until its verification can be completed. Check the verification prerequisites with the operator.",
	"launch-unavailable":
		"Check the selected app, target, and worktree, and inspect any existing launch receipt. Do not assume the instance is absent or start a duplicate.",
	"runtime-identity-conflict":
		"Inspect the controller's ownership records and confirm the identity with the resource owner. Do not adopt, stop, or overwrite the conflicting resource.",
	"retirement-blocked":
		"Use env_workspace_retirement to inspect blockers. Do not remove the worktree or discard work while retirement is blocked.",
	"dependency-observation-unavailable":
		"Check the declared dependency and its observation path. Do not treat unknown state as ready or start a replacement on that basis.",
	"dependency-identity-mismatch":
		"Verify the declared dependency identity with its owner. Do not reuse or stop the mismatched resource.",
	"dependency-not-ready":
		"Check the dependency's declared readiness evidence and any startup receipt. Do not proceed until readiness is confirmed.",
	"dependency-binding-required":
		"Inspect the target's dependency declarations and resolve the required binding. Do not substitute an unrelated resource.",
	"dependency-start-required":
		"Identify the declared prerequisite and confirm whether it should be started before retrying. Do not start an undeclared substitute.",
	"external-unavailable":
		"Ask the external resource owner to verify availability. Do not start, stop, or reconfigure the external resource as a fallback.",
	"dependency-owner-unavailable":
		"Have the expected dependency owner or controller operator restore access. Do not take over the resource or assume cleanup authority.",
	"dependency-generation-changed":
		"Re-observe the dependency and resolve a fresh binding. Do not proceed using the previous identity or readiness evidence.",
	"dependency-preparation-unavailable":
		"Inspect the declared prerequisites and any preparation receipt. Resolve the blocker before retrying; do not bypass dependency preparation.",
	"configuration-busy":
		"Retry once the controller is idle, or ask the controller operator to investigate.",
	"config-stale":
		"Read the current configuration, regenerate the preview, and review the new diff before confirming. Do not reuse the old digest or confirmation.",
	"operation-in-progress":
		"Check the existing operation with env_operation if you have its ID, or look for its receipt in env_history. Do not submit a duplicate while the outcome is pending or unknown.",
	"request-conflict":
		"This request identity was already used with different inputs. Reconcile the original request before deciding whether this is a separate intended action. Do not generate a new ID just to bypass the conflict.",
	"instance-ambiguous":
		"Use env_status to identify the owned instances and retry with the exact worktree. If the intended instance is unclear, ask the user rather than guessing.",
	"repository-ambiguous":
		"Use env_status to identify the repository scopes and retry with the exact repository. If the intended repository is unclear, ask the user rather than guessing.",
	"launch-replace-required":
		"Inspect the existing instance with env_status and ask the user before replacing it. Replacement can interrupt a running target.",
	"cleanup-unavailable":
		"Cleanup could not be confirmed. Check the operation receipt if available and inspect owned resources with env_status. Do not assume resources are gone or remove them outside the controller. If the receipt is interrupted and no owned resource remains, preview env_inspection_resolve and apply only its exact confirmation digest.",
	"provider-head-changed":
		"Read the current remote head and prepare a new proposal. Do not automatically retry against the new head; get fresh approval for the updated action.",
	"target-is-default":
		"Inspect the app's defaults with env_list and ask the user before changing the default to allow deletion.",
	"target-referenced":
		"Inspect target dependencies with env_list and ask the user before changing or removing references to allow deletion.",
};

const blockerGuidance: Record<ConfigurationBlocker, string> = {
	"owned-workloads":
		"Owned workloads are present. Use env_status to inspect workloads in your own scope; coordinate with the controller operator if the blocker is outside your scope.",
	"active-work":
		"Execution work is active or unresolved. Wait for active work to settle, check receipts you can access with env_operation or env_history, or ask the controller operator to reconcile unresolved work.",
	"concurrent-invocations":
		"Concurrent tool activity is in progress. Retry after that activity settles.",
};

export function toolRefusal(error: unknown): McpToolResult {
	const code =
		error instanceof OperationRefusal ||
		error instanceof DependencyBindingRefusal
			? error.code
			: "operation-unavailable";
	const guidance =
		error instanceof ConfigurationBusyRefusal
			? [
					...(code === "configuration-refresh-invalid"
						? [
								"The write was rolled back because configuration refresh was busy.",
							]
						: []),
					...error.blockers.map((blocker) => blockerGuidance[blocker]),
				].join(" ")
			: error instanceof AppRepositoryFamilyRefusal
				? error.guidance
				: refusalGuidance[code];
	return {
		isError: true,
		content: [
			{
				type: "text",
				text: `Environment request refused: ${code}. ${error instanceof ConfigurationRepositoryRefusal ? `${error.detail}. ` : ""}${guidance}`,
			},
		],
	};
}

/** The 2026-07-28 CallToolResult discriminator. The SDK stamps this for normal
 * tools; intercepted task-admission paths must stamp it themselves. */
export function modernToolResult(result: McpToolResult) {
	return { ...result, resultType: "complete" as const };
}
