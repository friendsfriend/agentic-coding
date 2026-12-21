import { describe, expect, test } from "bun:test";
import {
	applyOwnedStatus,
	filterApps,
	formatBytes,
	isPushHealthy,
	parseContainerStats,
	parseGitStatus,
	parseHistory,
	parseListPage,
	parseOwnedFromStatus,
	parseProviderItems,
	parseProviderMatches,
	parsePushHealth,
	summarizeWorkloads,
} from "../gui/model";

describe("environment-mcp gui model", () => {
	test("parses registry payloads for apps, status, push health, history, stats, git, and provider items", () => {
		const page = parseListPage({
			apps: [
				{
					id: "api",
					kind: "app",
					repository: "/repo/api",
					targets: [
						{
							id: "dev",
							action: "run",
							runtime: "compose",
							endpoints: { http: "http://127.0.0.1:8080" },
						},
					],
				},
				{
					id: "worker",
					kind: "app",
					repository: "/repo/worker",
					targets: [{ id: "build", action: "build", runtime: "shell" }],
				},
			],
			nextOffset: null,
		});
		const owned = parseOwnedFromStatus({
			owned: [{ id: "res_1", app: "api", target: "dev", kind: "compose" }],
		});
		const apps = applyOwnedStatus(page.apps, owned);

		expect(apps).toHaveLength(2);
		expect(apps[0]?.status).toBe("running");
		expect(apps[0]?.endpoints).toEqual(["http://127.0.0.1:8080"]);
		expect(apps[1]?.status).toBe("stopped");
		expect(filterApps(apps, "api").map((a) => a.id)).toEqual(["api"]);
		expect(summarizeWorkloads(apps)).toEqual({
			total: 2,
			running: 1,
			ownedResources: 1,
		});

		expect(parsePushHealth({ bad: true })).toBeNull();
		const healthy = parsePushHealth({
			completion: { lifecycle: "connected", replay: "no-gap-observed" },
			runtimeExit: { lifecycle: "connected", replay: "reconciled" },
		});
		expect(isPushHealthy(healthy)).toBe(true);
		expect(
			isPushHealthy({
				completion: { lifecycle: "failed", replay: "gap" },
				runtimeExit: { lifecycle: "connected", replay: "no-gap-observed" },
			}),
		).toBe(false);

		const history = parseHistory({
			operations: [
				{
					id: "op_1",
					kind: "executable",
					state: "succeeded",
					createdAt: 1700000000000,
					subject: { app: "api", target: "dev", action: "run" },
				},
			],
		});
		expect(history).toHaveLength(1);
		expect(history[0]?.target).toBe("api:dev");

		const stats = parseContainerStats({
			containers: [
				{
					container: "api-1",
					app: "api",
					cpuPercent: 12.5,
					memoryUsageBytes: 256 * 1024 * 1024,
					memoryLimitBytes: 1024 * 1024 * 1024,
				},
			],
		});
		expect(stats[0]?.cpuPercent).toBe(12.5);
		expect(formatBytes(stats[0]?.memoryBytes ?? 0)).toBe("256 MiB");

		const git = parseGitStatus(
			"/repo/api",
			{
				repository: "/repo/api",
				changes: [
					{ path: "a.ts", kind: "modified", staged: true, worktree: false },
				],
			},
			{
				current: "main",
				branches: [
					{ name: "main", current: true, ahead: 1, behind: 0 },
					{ name: "feat/ui", current: false, ahead: 0, behind: 0 },
				],
			},
		);
		expect(git.branch).toBe("main");
		expect(git.ahead).toBe(1);
		expect(git.clean).toBe(false);
		expect(git.branches).toEqual(["main", "feat/ui"]);

		const matches = parseProviderMatches({
			matches: [
				{
					provider: "github",
					reference: "friendsfriend/agentic-coding",
					type: "github",
					host: "github.com",
					url: "https://github.com/friendsfriend/agentic-coding",
				},
			],
		});
		expect(matches[0]?.provider).toBe("github");
		expect(matches[0]?.reference).toBe("friendsfriend/agentic-coding");

		const issues = parseProviderItems(
			{
				issues: [{ number: 42, title: "Fix", state: "open", author: "dev" }],
			},
			"issues",
		);
		expect(issues[0]?.id).toBe("42");
		expect(issues[0]?.author).toBe("dev");
	});
});
