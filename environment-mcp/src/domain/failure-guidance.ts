import * as z from "zod/v4";

// Only source-owned structured facts may select a diagnosis. Output and error
// messages are intentionally not inputs to the rule.
export const diagnosisSchema = z.enum([
	"connection",
	"authorization",
	"configuration",
	"application",
	"unknown",
]);
export type Diagnosis = z.output<typeof diagnosisSchema>;

export const failedActionSchema = z.enum(["build", "test", "run", "launch"]);
export type FailedAction = z.output<typeof failedActionSchema>;

export function failedAction(
	kind: unknown,
	action: unknown,
): FailedAction | undefined {
	if (kind === "launch") return "launch";
	if (
		kind === "executable" &&
		(action === "build" || action === "test" || action === "run")
	)
		return action;
}

const failureLabels: Record<FailedAction, string> = {
	build: "Build failed",
	test: "Test failed",
	run: "Run failed",
	launch: "Launch failed",
};

export function operationFailureLabel(
	action: FailedAction | undefined,
): string {
	return action ? failureLabels[action] : "Operation failed";
}

export const observationalRefusalGuidance = {
	"network-prerequisite-unavailable":
		"Inspect the target's declared network prerequisite and verify its availability with its owner. Do not substitute an unrelated network.",
	"repository-unauthorized":
		"Check that the intended repository is already authorized for this client. If it is not, ask the operator; do not bypass repository authorization.",
	"secret-reference-unavailable":
		"Ask the user to check that the target's named secret reference is configured in the controller. Do not ask for the secret value in chat.",
};

export function isDiagnosticRefusal(code: string): boolean {
	return Object.hasOwn(observationalRefusalGuidance, code);
}

export function failureDiagnosis(evidence: {
	code?: unknown;
	exitCode?: unknown;
}): Diagnosis {
	switch (evidence.code) {
		case "network-prerequisite-unavailable":
			return "connection";
		case "repository-unauthorized":
			return "authorization";
		case "secret-reference-unavailable":
			return "configuration";
	}
	return typeof evidence.exitCode === "number" &&
		Number.isSafeInteger(evidence.exitCode) &&
		evidence.exitCode !== 0
		? "application"
		: "unknown";
}

export function operationFailureDiagnosis(
	result: Record<string, unknown> | undefined,
): Diagnosis {
	const steps =
		result?.kind === "launch" && Array.isArray(result.steps)
			? result.steps.slice(0, 16)
			: [];
	const failedStep = steps
		.map(object)
		.find((step) => step?.status === "failed");
	return failureDiagnosis({
		// Legacy launch failure.code could come from an arbitrary adapter error.
		code: result?.failureCode,
		exitCode:
			result?.exitCode ?? object(result?.run)?.exitCode ?? failedStep?.exitCode,
	});
}

function object(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

export function receiptFailureDiagnosis(result: string | undefined): Diagnosis {
	try {
		return result
			? operationFailureDiagnosis(object(JSON.parse(result)))
			: "unknown";
	} catch {
		return "unknown";
	}
}

const guidance: Record<Diagnosis, string> = {
	connection: `Connection prerequisite unavailable. ${observationalRefusalGuidance["network-prerequisite-unavailable"]}`,
	authorization: `Repository authorization refused. ${observationalRefusalGuidance["repository-unauthorized"]}`,
	configuration: `Configuration reference unavailable. ${observationalRefusalGuidance["secret-reference-unavailable"]}`,
	application:
		"The command reported a nonzero exit. Inspect the operation receipt and available logs.",
	unknown: "Cause unknown. Inspect the operation receipt and available logs.",
};

export function failureGuidance(diagnosis: Diagnosis | undefined): string {
	return guidance[diagnosis ?? "unknown"];
}
