import { expect, test } from "bun:test";
import type {
	ExecutionReceipt,
	LaunchReceipt,
} from "../src/domain/execution.ts";
import {
	launchArtifact,
	launchReceiptText,
	verifyComposeArtifacts,
} from "../src/domain/launch-rules.ts";

test("launch artifacts require an immutable build identity", () => {
	const imageId = `sha256:${"a".repeat(64)}`;
	const receipt: ExecutionReceipt = {
		status: "completed",
		kind: "docker-build",
		exitCode: 0,
		timedOut: false,
		output: "built",
		truncated: false,
		image: "fixture:latest",
		imageId,
	};
	expect(launchArtifact(receipt)).toEqual({
		image: receipt.image,
		imageId,
	});
	expect(() => launchArtifact({ ...receipt, imageId: undefined })).toThrow(
		"artifact-unavailable",
	);
});

test("all selected replicas must be attributable and match their service artifact", () => {
	const images = { api: "sha256:expected" };
	const one = { container: "one", service: "api", imageId: images.api };
	const two = { container: "two", service: "api", imageId: images.api };
	const identities = [one, two];
	expect(() =>
		verifyComposeArtifacts(["one", "two"], ["api"], identities, images),
	).not.toThrow();
	for (const observed of [
		[{ ...one, imageId: "sha256:wrong" }],
		[one, { ...two, imageId: "sha256:wrong" }],
	]) {
		// Supported observations above ensure refusal cannot hide a broken fixture.
		expect(() =>
			verifyComposeArtifacts(
				observed.map((item) => item.container),
				["api"],
				observed,
				images,
			),
		).toThrow("artifact-unavailable");
	}
	expect(() =>
		verifyComposeArtifacts(
			["one", "two"],
			["api"],
			identities.slice(0, 1),
			images,
		),
	).toThrow("artifact-verification-unavailable");
});

test("launch receipt output stays bounded without losing artifact or failure attribution", () => {
	const output = "x".repeat(100_000);
	const receipt: LaunchReceipt = {
		status: "failed",
		kind: "launch",
		steps: [
			{
				step: "build",
				kind: "docker-build",
				status: "completed",
				output,
				truncated: false,
			},
		],
		artifacts: [
			{ output: "api", image: "fixture:latest", imageId: "sha256:built" },
		],
		run: {
			kind: "command",
			status: "failed",
			exitCode: 1,
			timedOut: false,
			output,
			truncated: false,
		},
		failure: { step: "run", code: "run-failed" },
		provenance: {
			repositoryHead: "fixture-head",
			sourceState: "head-recorded-dirty-source-unknown",
		},
		isolation: { state: "not-guaranteed", notes: [] },
		replaced: false,
	};
	const text = launchReceiptText(receipt);
	expect(Buffer.byteLength(text)).toBeLessThanOrEqual(32 * 1024);
	expect(JSON.parse(text)).toMatchObject({
		status: "failed",
		artifacts: receipt.artifacts,
		failure: receipt.failure,
	});
	expect(receipt.run?.output).toBe(output);
});
