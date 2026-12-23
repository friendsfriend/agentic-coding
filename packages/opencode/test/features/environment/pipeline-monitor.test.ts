import { describe, expect, test } from "bun:test";
import type {
	ProviderJob,
	ProviderJobLogs,
	ProviderPipeline,
	ProviderRepositoryMatch,
} from "../../../src/features/environment/views/model.ts";
import {
	createPipelineMonitor,
	type PipelineFailure,
	pipelineFailed,
	pipelineFailurePrompt,
	pipelineTerminal,
} from "../../../src/features/environment/views/pipeline-monitor.ts";

const match: ProviderRepositoryMatch = {
	provider: "github-fixture",
	type: "github",
	reference: "org/repo",
	host: "github.example.invalid",
	url: "https://github.example.invalid/org/repo",
};
const failedPipeline: ProviderPipeline = {
	id: 11,
	name: "CI",
	status: "completed",
	conclusion: "failure",
	ref: "feature",
	url: "https://github.example.invalid/org/repo/actions/runs/11",
	updatedAt: new Date("2026-12-01T12:00:00Z").toISOString(),
};
const failedJob: ProviderJob = {
	id: 12,
	name: "test",
	status: "completed",
	conclusion: "failure",
	url: "https://github.example.invalid/jobs/12",
};
const logs: ProviderJobLogs = { output: "assertion failed", truncated: false };

function fakeClient(pipeline: ProviderPipeline) {
	return {
		providerRepository: async () => [match],
		providerPipelines: async () => [pipeline],
		providerJobs: async () => [failedJob],
		providerJobLogs: async () => logs,
	};
}

describe("pipeline monitor", () => {
	test("classifies terminal failures", () => {
		expect(pipelineFailed(failedPipeline)).toBe(true);
		expect(pipelineTerminal(failedPipeline)).toBe(true);
		expect(
			pipelineFailed({
				...failedPipeline,
				status: "in_progress",
				conclusion: undefined,
			}),
		).toBe(false);
		expect(
			pipelineTerminal({
				...failedPipeline,
				status: "success",
				conclusion: "success",
			}),
		).toBe(true);
	});

	test("builds a bounded failure prompt", () => {
		const failure: PipelineFailure = {
			target: {
				appId: "fixture",
				repository: "/repo",
				branch: "feature",
				remote: "origin",
				startedAt: 0,
				session: false,
			},
			provider: "github-fixture",
			reference: "org/repo",
			pipeline: failedPipeline,
			jobs: [failedJob],
			logs: [{ job: failedJob, ...logs }],
		};
		const prompt = pipelineFailurePrompt(failure);
		expect(prompt).toContain("Branch: feature");
		expect(prompt).toContain("Pipeline: CI (#11)");
		expect(prompt).toContain("test: completed (failure)");
		expect(prompt).toContain("assertion failed");
		expect(prompt).toContain("Do not force-push");
	});

	test("starts one agent for a failed pushed branch", async () => {
		const started = Promise.withResolvers<PipelineFailure>();
		const monitor = createPipelineMonitor({
			client: fakeClient(failedPipeline),
			startAgent: async (failure) => {
				started.resolve(failure);
			},
			pollMs: 60_000,
			now: () => Date.parse("2026-12-01T12:00:01Z"),
		});
		try {
			monitor.watch({
				appId: "fixture",
				repository: "/repo",
				branch: "feature",
				remote: "origin",
				startedAt: Date.parse("2026-12-01T11:59:59Z"),
				session: false,
			});
			const failure = await started.promise;
			expect(failure.pipeline.id).toBe(11);
			expect(failure.logs[0]?.output).toBe("assertion failed");
			expect(monitor.size()).toBe(0);
		} finally {
			monitor.stop();
		}
	});
});
