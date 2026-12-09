import { expect, test } from "bun:test";
import {
	failedAction,
	failureGuidance,
	operationFailureLabel,
	receiptFailureDiagnosis,
} from "../src/domain/failure-guidance.ts";

test("failure guidance uses structured evidence without inferring a cause from output", () => {
	for (const [result, category, nextStep] of [
		[
			{ failureCode: "network-prerequisite-unavailable" },
			"connection",
			"declared network prerequisite",
		],
		[
			{ kind: "launch", failureCode: "repository-unauthorized" },
			"authorization",
			"already authorized",
		],
		[
			{ failureCode: "secret-reference-unavailable" },
			"configuration",
			"named secret reference",
		],
		[
			{ kind: "launch", failure: { code: "repository-unauthorized" } },
			"unknown",
			"Cause unknown",
		],
		[{ exitCode: 2 }, "application", "nonzero exit"],
		[
			{ output: "repository-unauthorized", error: "connection refused" },
			"unknown",
			"Cause unknown",
		],
	] as const) {
		const diagnosis = receiptFailureDiagnosis(JSON.stringify(result));
		expect(diagnosis).toBe(category);
		expect(failureGuidance(diagnosis)).toContain(nextStep);
	}
	expect(operationFailureLabel(failedAction("executable", "build"))).toBe(
		"Build failed",
	);
	expect(
		operationFailureLabel(failedAction("executable", "adapter text")),
	).toBe("Operation failed");
	expect(failureGuidance(undefined)).toContain("Cause unknown");
});
