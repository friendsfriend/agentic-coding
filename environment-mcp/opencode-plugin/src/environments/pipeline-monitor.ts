import type { EnvironmentMcpClient } from "./client.ts";
import type {
	ProviderJob,
	ProviderJobLogs,
	ProviderPipeline,
	ProviderRepositoryMatch,
} from "./model.ts";

export type PushMonitorTarget = {
	appId: string;
	repository: string;
	branch: string;
	remote: string;
	startedAt: number;
	session: boolean;
};

export type PipelineFailure = {
	target: PushMonitorTarget;
	provider: string;
	reference: string;
	pipeline: ProviderPipeline;
	jobs: readonly ProviderJob[];
	logs: readonly (ProviderJobLogs & { job: ProviderJob })[];
};

export type PipelineMonitorClient = Pick<
	EnvironmentMcpClient,
	| "providerRepository"
	| "providerPipelines"
	| "providerJobs"
	| "providerJobLogs"
>;

type Watch = {
	target: PushMonitorTarget;
	match?: ProviderRepositoryMatch;
	pipelineId?: number;
	baselineId?: number;
	busy: boolean;
	deadline: number;
};

const failedConclusions = new Set([
	"failure",
	"timed_out",
	"action_required",
	"startup_failure",
]);
const terminalStatuses = new Set([
	"completed",
	"success",
	"failed",
	"canceled",
	"cancelled",
	"skipped",
	"manual",
]);

export function pipelineFailed(pipeline: ProviderPipeline): boolean {
	if (failedConclusions.has((pipeline.conclusion ?? "").toLowerCase()))
		return true;
	return pipeline.status.toLowerCase() === "failed";
}

export function pipelineTerminal(pipeline: ProviderPipeline): boolean {
	const status = pipeline.status.toLowerCase();
	if (terminalStatuses.has(status)) return true;
	return Boolean(pipeline.conclusion);
}

function updatedAt(pipeline: ProviderPipeline) {
	if (!pipeline.updatedAt) return undefined;
	const value = Date.parse(pipeline.updatedAt);
	return Number.isFinite(value) ? value : undefined;
}

function latest(pipelines: readonly ProviderPipeline[]) {
	return pipelines.reduce<ProviderPipeline | undefined>((best, pipeline) => {
		if (!best) return pipeline;
		const left = updatedAt(pipeline) ?? 0;
		const right = updatedAt(best) ?? 0;
		if (left !== right) return left > right ? pipeline : best;
		return pipeline.id > best.id ? pipeline : best;
	}, undefined);
}

function failedJob(job: ProviderJob) {
	const conclusion = (job.conclusion ?? "").toLowerCase();
	return (
		failedConclusions.has(conclusion) || job.status.toLowerCase() === "failed"
	);
}

function clip(value: string, max: number) {
	return value.length <= max ? value : value.slice(value.length - max);
}

export function pipelineFailurePrompt(failure: PipelineFailure) {
	const { target, pipeline, jobs, logs } = failure;
	const failed = jobs.filter(failedJob);
	const jobLines = (failed.length ? failed : jobs)
		.slice(0, 5)
		.map(
			(job) =>
				`- ${job.name}: ${job.status}${job.conclusion ? ` (${job.conclusion})` : ""}${job.url ? ` · ${job.url}` : ""}`,
		)
		.join("\n");
	const logSections = logs
		.map(
			({ job, output, truncated }) =>
				`### ${job.name}${job.url ? ` (${job.url})` : ""}\n${output || "(no log output)"}${truncated ? "\n[log truncated]" : ""}`,
		)
		.join("\n\n");
	return [
		`CI failed for the branch pushed from the environment Git UI.`,
		`Repository: ${target.repository}`,
		`Application: ${target.appId}`,
		`Branch: ${target.branch}`,
		`Remote: ${target.remote}`,
		`Provider: ${failure.provider} · ${failure.reference}`,
		`Pipeline: ${pipeline.name} (#${pipeline.id})`,
		`Status: ${pipeline.status}${pipeline.conclusion ? ` · ${pipeline.conclusion}` : ""}`,
		pipeline.url ? `Pipeline URL: ${pipeline.url}` : "",
		jobLines ? `Failed jobs:\n${jobLines}` : "",
		logSections ? `Bounded failure logs:\n\n${logSections}` : "",
		"Diagnose the failure in this repository, fix the cause, run the relevant tests, and commit and push the fix if appropriate. Do not force-push. If the failure is external or infrastructure-related, explain what is needed instead of changing unrelated code.",
	]
		.filter(Boolean)
		.join("\n\n");
}

export function createPipelineMonitor(options: {
	client: PipelineMonitorClient;
	startAgent(failure: PipelineFailure): Promise<void>;
	pollMs?: number;
	discoveryMs?: number;
	maxRunMs?: number;
	maxMonitors?: number;
	now?: () => number;
}) {
	const pollMs = options.pollMs ?? 20_000;
	const discoveryMs = options.discoveryMs ?? 10 * 60_000;
	const maxRunMs = options.maxRunMs ?? 60 * 60_000;
	const maxMonitors = options.maxMonitors ?? 8;
	const now = options.now ?? Date.now;
	const watches = new Map<string, Watch>();

	const remove = (key: string) => {
		watches.delete(key);
	};

	const collectFailure = async (
		watch: Watch,
		match: ProviderRepositoryMatch,
		pipeline: ProviderPipeline,
	): Promise<PipelineFailure> => {
		let jobs: readonly ProviderJob[] = [];
		try {
			jobs = await options.client.providerJobs(
				match.provider,
				match.reference,
				pipeline.id,
			);
		} catch {
			jobs = [];
		}
		const selected = jobs.filter(failedJob).slice(0, 3);
		const logs: (ProviderJobLogs & { job: ProviderJob })[] = [];
		let remaining = 12_000;
		for (const job of selected) {
			if (remaining <= 0) break;
			try {
				const result = await options.client.providerJobLogs(
					match.provider,
					match.reference,
					job.id,
				);
				const output = clip(result.output, Math.min(4_000, remaining));
				remaining -= output.length;
				logs.push({ job, output, truncated: result.truncated });
			} catch {
				// A missing job log does not suppress the failure handoff.
			}
		}
		return {
			target: watch.target,
			provider: match.provider,
			reference: match.reference,
			pipeline,
			jobs,
			logs,
		};
	};

	const poll = async (key: string, watch: Watch) => {
		if (watch.busy) return;
		if (now() > watch.deadline) {
			remove(key);
			return;
		}
		watch.busy = true;
		try {
			if (!watch.match) {
				const matches = await options.client.providerRepository(
					watch.target.repository,
					watch.target.session,
				);
				watch.match = matches[0];
				if (!watch.match) {
					remove(key);
					return;
				}
			}
			const match = watch.match;
			const pipelines = await options.client.providerPipelines(
				match.provider,
				match.reference,
				watch.target.branch,
			);
			const candidates = pipelines.filter(
				(pipeline) => !pipeline.ref || pipeline.ref === watch.target.branch,
			);
			if (!candidates.length) {
				if (now() > watch.target.startedAt + discoveryMs) remove(key);
				return;
			}
			const fresh = candidates.filter((pipeline) => {
				const time = updatedAt(pipeline);
				return time === undefined || time >= watch.target.startedAt - 120_000;
			});
			let pipeline =
				watch.pipelineId !== undefined
					? candidates.find((entry) => entry.id === watch.pipelineId)
					: undefined;
			pipeline ??= latest(fresh);
			if (!pipeline) {
				if (watch.baselineId === undefined) {
					watch.baselineId = candidates.reduce(
						(max, entry) => Math.max(max, entry.id),
						0,
					);
				}
				const newer = candidates.filter(
					(entry) => entry.id > (watch.baselineId ?? 0),
				);
				pipeline = latest(newer);
			}
			if (!pipeline) {
				if (now() > watch.target.startedAt + discoveryMs) remove(key);
				return;
			}
			watch.pipelineId = pipeline.id;
			if (!pipelineTerminal(pipeline)) return;
			if (pipelineFailed(pipeline)) {
				const failure = await collectFailure(watch, match, pipeline);
				remove(key);
				try {
					await options.startAgent(failure);
				} catch {
					// The failure remains visible in the provider; do not retry the agent.
				}
				return;
			}
			remove(key);
		} catch {
			// Provider reads are best-effort and silent; the next poll retries.
		} finally {
			watch.busy = false;
		}
	};

	const timer = setInterval(() => {
		for (const [key, watch] of watches) void poll(key, watch);
	}, pollMs);
	(timer as { unref?: () => void }).unref?.();

	return {
		watch(target: PushMonitorTarget) {
			const key = `${target.repository}\0${target.branch}`;
			watches.delete(key);
			if (watches.size >= maxMonitors) {
				const oldest = watches.keys().next().value;
				if (oldest) watches.delete(oldest);
			}
			const watch: Watch = {
				target,
				busy: false,
				deadline: now() + maxRunMs,
			};
			watches.set(key, watch);
			void poll(key, watch);
		},
		stop() {
			clearInterval(timer);
			watches.clear();
		},
		size() {
			return watches.size;
		},
	};
}
