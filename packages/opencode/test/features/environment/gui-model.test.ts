import { describe, expect, test } from "bun:test";
import {
	applyOwnedStatus,
	buildGitGraphRows,
	buildPathTree,
	classifyGitRef,
	collectLinearRebaseRange,
	detectAgentGitToolPart,
	extractFileDiffFromPatch,
	filesInFolder,
	filterApps,
	filterGitBranches,
	filterGitFiles,
	filterTelemetryAppOptions,
	filterTelemetryMetrics,
	filterTelemetryTraces,
	firstOpenUrlForApp,
	formatBytes,
	formatDurationMs,
	formatMetricHeadlineValue,
	formatMetricLatestMeta,
	formatMetricPointReading,
	formatMetricRange,
	formatTelemetryErrorRate,
	formatUrlPortLabel,
	gitFileLineSummary,
	gitKindGlyph,
	gitWriteNeedsConfirmation,
	isJsonDocument,
	isPushHealthy,
	orderedCherryPickShas,
	parseContainerStats,
	parseGitCherryPlan,
	parseGitCommitDetail,
	parseGitDiff,
	parseGitLog,
	parseGitOperation,
	parseGitRemotes,
	parseGitStashes,
	parseGitStatus,
	parseGitTags,
	parseGitWorktrees,
	parseGitWriteOutcome,
	parseHistory,
	parseListPage,
	parseOwnedFromStatus,
	parseProviderItems,
	parseProviderMatches,
	parsePushHealth,
	parseStartedTargetsFromHistory,
	parseTelemetrySnapshot,
	parseTelemetryTraceDetail,
	summarizeTelemetryMetric,
	summarizeTelemetryMetrics,
	summarizeTelemetryTraces,
	summarizeWorkloads,
	tokenizeLogLine,
	validateRebasePlan,
} from "../../../gui/model";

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

	test("parses git diff, log, commit, tags, stashes, worktrees, remotes, operation, and guarded write outcomes", () => {
		const status = parseGitStatus(
			"/repo/api",
			{
				repository: "/repo/api",
				changes: [
					{
						path: "src/app.ts",
						kind: "modified",
						staged: true,
						worktree: true,
						additions: 5,
						deletions: 2,
					},
					{
						path: "README.md",
						kind: "untracked",
						staged: false,
						worktree: true,
					},
				],
			},
			{
				current: "main",
				branches: [
					{
						name: "main",
						current: true,
						upstream: "origin/main",
						ahead: 2,
						behind: 1,
					},
				],
				remoteBranches: [
					{ name: "origin/feat", remote: "origin", branch: "feat" },
				],
			},
		);
		expect(status.upstream).toBe("origin/main");
		expect(status.localBranches[0]?.ahead).toBe(2);
		expect(status.remoteBranches[0]?.name).toBe("origin/feat");
		expect(gitKindGlyph(status.files[0]?.status ?? "")).toBe("M");
		expect(status.files[0] ? gitFileLineSummary(status.files[0]) : "").toBe(
			"+5 -2",
		);
		expect(filterGitFiles(status.files, "readme").map((f) => f.path)).toEqual([
			"README.md",
		]);
		expect(
			filterGitBranches(status.remoteBranches, "feat").map((b) => b.name),
		).toEqual(["origin/feat"]);

		const diff = parseGitDiff({
			path: "src/app.ts",
			side: "staged",
			diff: "diff --git a/src/app.ts b/src/app.ts\n@@ -1 +1 @@\n-old\n+new\n",
			binary: false,
			truncated: false,
		});
		expect(diff?.side).toBe("staged");
		expect(diff?.diff).toContain("+new");

		const commits = parseGitLog({
			commits: [
				{
					sha: "0123456789abcdef",
					shortSha: "0123456",
					subject: "Add git sidebar",
					author: "dev",
					refs: ["HEAD -> main"],
				},
			],
		});
		expect(commits[0]?.shortSha).toBe("0123456");
		expect(commits[0]?.refs).toEqual(["HEAD -> main"]);

		const detail = parseGitCommitDetail({
			sha: "0123456789abcdef",
			shortSha: "0123456",
			subject: "Add git sidebar",
			author: "dev",
			body: "details",
			diff: "diff --git a/a b/a",
			truncated: false,
			files: [{ path: "a", additions: 1, deletions: 0 }],
		});
		expect(detail?.files[0]?.path).toBe("a");

		expect(
			parseGitTags({
				tags: [{ name: "v1.0.0", sha: "abc1234", annotated: true }],
			})[0]?.name,
		).toBe("v1.0.0");
		expect(
			parseGitStashes({
				stashes: [{ index: 0, ref: "stash@{0}", message: "wip" }],
			})[0]?.ref,
		).toBe("stash@{0}");
		expect(
			parseGitWorktrees({
				worktrees: [
					{
						path: "/repo/api",
						branch: "main",
						detached: false,
						bare: false,
						main: true,
						current: true,
						updatedAt: "2026-12-23T10:00:00.000Z",
						merged: true,
					},
				],
			})[0],
		).toMatchObject({
			current: true,
			updatedAt: "2026-12-23T10:00:00.000Z",
			merged: true,
		});
		expect(
			parseGitRemotes({
				remotes: [{ name: "origin", fetchUrl: "git@github.com:org/repo.git" }],
			})[0]?.name,
		).toBe("origin");
		expect(
			parseGitOperation({
				operation: { operation: "rebase", conflicts: ["src/a.ts"] },
			})?.conflicts,
		).toEqual(["src/a.ts"]);

		const preview = parseGitWriteOutcome({
			status: "confirmation-required",
			digest: "deadbeef",
			intent: { repository: "/repo/api", action: "stash-drop", target: "0" },
		});
		expect(preview?.status).toBe("confirmation-required");
		expect(gitWriteNeedsConfirmation("stash-drop")).toBe(true);
		expect(gitWriteNeedsConfirmation("discard-paths")).toBe(true);
		expect(gitWriteNeedsConfirmation("commit")).toBe(false);
		expect(
			filesInFolder(
				[
					{ path: "src/ui/a.ts" },
					{ path: "src/ui2/b.ts" },
					{ path: "src/ui/c.ts" },
				],
				(item) => item.path,
				"src/ui",
			).map((item) => item.path),
		).toEqual(["src/ui/a.ts", "src/ui/c.ts"]);

		const tree = buildPathTree(
			[{ path: "src/ui/a.ts" }, { path: "src/ui/b.ts" }, { path: "README.md" }],
			(item) => item.path,
			new Set(),
		);
		expect(tree.map((e) => `${e.kind}:${e.name}:${e.depth}`)).toEqual([
			"folder:src/ui:0",
			"item:a.ts:1",
			"item:b.ts:1",
			"item:README.md:0",
		]);
		const collapsedTree = buildPathTree(
			[{ path: "feat/ui/git" }, { path: "main" }],
			(item) => item.path,
			new Set(["feat/ui"]),
		);
		expect(collapsedTree.map((e) => `${e.kind}:${e.name}`)).toEqual([
			"folder:feat/ui",
			"item:main",
		]);

		const plan = parseGitCherryPlan({
			repository: "/repo/api",
			target: "main",
			source: "feat/ui",
			targetCommits: [{ sha: "aaaa111", subject: "base" }],
			sourceCommits: [
				{ sha: "cccc333", subject: "newest" },
				{ sha: "mmmm000", subject: "merge commit" },
				{ sha: "bbbb222", subject: "oldest" },
			],
			missing: ["cccc333", "mmmm000", "bbbb222"],
			present: [],
			merges: ["mmmm000"],
			targetOnly: ["aaaa111"],
		});
		expect(plan?.source).toBe("feat/ui");
		expect(
			plan
				? orderedCherryPickShas(
						plan,
						new Set(["cccc333", "mmmm000", "bbbb222"]),
					)
				: [],
		).toEqual(["bbbb222", "cccc333"]);

		expect(classifyGitRef("HEAD -> main")).toEqual({
			label: "main",
			kind: "head",
		});
		expect(classifyGitRef("feat/ui")).toEqual({
			label: "feat/ui",
			kind: "local",
		});
		expect(classifyGitRef("origin/main")).toEqual({
			label: "origin/main",
			kind: "remote",
		});
		expect(classifyGitRef("tag: v1.0")).toEqual({
			label: "v1.0",
			kind: "tag",
		});
		const graph = buildGitGraphRows([
			{
				sha: "m1",
				shortSha: "m1",
				subject: "merge feat",
				author: "dev",
				refs: ["HEAD -> main"],
				parents: ["c2", "f1"],
			},
			{
				sha: "f1",
				shortSha: "f1",
				subject: "feat commit",
				author: "dev",
				refs: ["feat/ui"],
				parents: ["c1"],
			},
			{
				sha: "c2",
				shortSha: "c2",
				subject: "main commit",
				author: "dev",
				refs: [],
				parents: ["c1"],
			},
			{
				sha: "c1",
				shortSha: "c1",
				subject: "base",
				author: "dev",
				refs: [],
				parents: [],
			},
		]);
		expect(
			graph.map((r) => ({
				sha: r.commit.sha,
				lane: r.lane,
				isMerge: r.isMerge,
				hasTop: r.hasTop,
				hasBottom: r.hasBottom,
				laneCount: r.laneCount,
				incoming: r.incoming.map((e) => `${e.fromCol}->${e.toCol}`),
				outgoing: r.outgoing.map((e) => `${e.fromCol}->${e.toCol}`),
				passThrough: r.passThrough.map((l) => l.col),
				branch: r.branch,
			})),
		).toEqual([
			{
				sha: "m1",
				lane: 0,
				isMerge: true,
				hasTop: false,
				hasBottom: true,
				laneCount: 2,
				incoming: [],
				outgoing: ["0->1"],
				passThrough: [],
				branch: "main",
			},
			{
				sha: "f1",
				lane: 1,
				isMerge: false,
				hasTop: true,
				hasBottom: true,
				laneCount: 2,
				incoming: [],
				outgoing: [],
				passThrough: [0],
				branch: "feat/ui",
			},
			{
				sha: "c2",
				lane: 0,
				isMerge: false,
				hasTop: true,
				hasBottom: true,
				laneCount: 2,
				incoming: [],
				outgoing: [],
				passThrough: [1],
				branch: "main",
			},
			{
				sha: "c1",
				lane: 0,
				isMerge: false,
				hasTop: true,
				hasBottom: false,
				laneCount: 2,
				incoming: ["1->0"],
				outgoing: [],
				passThrough: [],
				branch: "main",
			},
		]);
		const squashGraph = buildGitGraphRows([
			{
				sha: "sq1",
				shortSha: "sq1",
				subject: "squash feat",
				author: "dev",
				refs: ["HEAD -> main"],
				parents: ["c1"],
				squashParents: ["f1"],
			},
			{
				sha: "f1",
				shortSha: "f1",
				subject: "feat commit",
				author: "dev",
				refs: ["feat/squash"],
				parents: ["c1"],
			},
			{
				sha: "c1",
				shortSha: "c1",
				subject: "base",
				author: "dev",
				refs: [],
				parents: [],
			},
		]);
		expect(squashGraph[0]?.isMerge).toBe(false);
		expect(squashGraph[0]?.isSquashMerge).toBe(true);
		expect(squashGraph[0]?.outgoing).toEqual([
			{ fromCol: 0, toCol: 1, colorIdx: 1, dashed: true },
		]);
		expect(squashGraph[1]?.lane).toBe(1);
		expect(squashGraph[1]?.hasTop).toBe(true);
		expect(squashGraph[1]?.hasBottom).toBe(true);
		expect(squashGraph[2]?.incoming).toEqual([
			{ fromCol: 1, toCol: 0, colorIdx: 1 },
		]);
		expect(
			extractFileDiffFromPatch(
				[
					"diff --git a/src/a.ts b/src/a.ts",
					"--- a/src/a.ts",
					"+++ b/src/a.ts",
					"@@ -1 +1 @@",
					"-old",
					"+new",
					"diff --git a/src/b.ts b/src/b.ts",
					"--- a/src/b.ts",
					"+++ b/src/b.ts",
					"@@ -1 +1 @@",
					"-x",
					"+y",
				].join("\n"),
				"src/b.ts",
			),
		).toBe(
			[
				"diff --git a/src/b.ts b/src/b.ts",
				"--- a/src/b.ts",
				"+++ b/src/b.ts",
				"@@ -1 +1 @@",
				"-x",
				"+y",
			].join("\n"),
		);
		expect(
			extractFileDiffFromPatch(
				[
					"diff --git a/src/old.ts b/src/sub/new.ts",
					"similarity index 100%",
					"rename from src/old.ts",
					"rename to src/sub/new.ts",
				].join("\n"),
				"src/{old.ts => sub/new.ts}",
			),
		).toContain("rename to src/sub/new.ts");
		expect(gitWriteNeedsConfirmation("revert")).toBe(true);
		expect(gitWriteNeedsConfirmation("rebase-interactive")).toBe(true);
		const range = collectLinearRebaseRange(
			[
				{
					sha: "c3",
					shortSha: "c3",
					subject: "head",
					author: "dev",
					refs: ["HEAD -> main"],
					parents: ["c2"],
				},
				{
					sha: "c2",
					shortSha: "c2",
					subject: "mid",
					author: "dev",
					refs: [],
					parents: ["c1"],
				},
				{
					sha: "c1",
					shortSha: "c1",
					subject: "base",
					author: "dev",
					refs: [],
					parents: [],
				},
			],
			"c2",
		);
		expect(range?.onto).toBe("c1");
		expect(range?.commits.map((c) => c.sha)).toEqual(["c2", "c3"]);
		expect(
			validateRebasePlan("c1", [
				{
					sha: "c2",
					shortSha: "c2",
					subject: "mid",
					author: "dev",
					action: "squash",
				},
			]),
		).toBe("First kept commit cannot be squash or fixup.");
		expect(
			validateRebasePlan("c1", [
				{
					sha: "c2",
					shortSha: "c2",
					subject: "mid",
					author: "dev",
					action: "reword",
					message: "updated mid",
				},
				{
					sha: "c3",
					shortSha: "c3",
					subject: "head",
					author: "dev",
					action: "fixup",
				},
			]),
		).toBeNull();
	});

	test("resolves first open browser URL from endpoints, container-run ports, and compose services", () => {
		const page = parseListPage({
			apps: [
				{
					id: "customer-external-mw",
					kind: "app",
					repository: "/repo/mw",
					defaults: { run: "run-compose" },
					targets: [
						{
							id: "run-compose",
							action: "run",
							runtime: "compose",
							endpoints: {},
							executable: {
								kind: "compose",
								source:
									"{services: {redis: {ports: [6379:6379]}, postgres: {ports: [5433:5432]}, customer-external-mw: {ports: [8090:8080]}}}",
							},
						},
					],
				},
				{
					id: "frontend",
					kind: "app",
					repository: "/repo/fe",
					defaults: { run: "run-docker" },
					targets: [
						{
							id: "run-docker",
							action: "run",
							runtime: "docker",
							endpoints: {},
							executable: {
								kind: "container-run",
								ports: [{ host: 8075, container: 80, address: "127.0.0.1" }],
							},
						},
					],
				},
				{
					id: "explicit-ep",
					kind: "app",
					repository: "/repo/ep",
					targets: [
						{
							id: "dev",
							action: "run",
							runtime: "shell",
							endpoints: { web: "http://localhost:3000/app" },
						},
					],
				},
				{
					id: "ipv6-app",
					kind: "app",
					repository: "/repo/ipv6",
					defaults: { run: "run-docker" },
					targets: [
						{
							id: "run-docker",
							action: "run",
							runtime: "docker",
							endpoints: {},
							executable: {
								kind: "container-run",
								ports: [{ host: 8081, container: 8080, address: "::1" }],
							},
						},
					],
				},
				{
					id: "grid-allocation-frontend",
					kind: "app",
					repository: "/repo/grid-fe",
					defaults: { run: "run-compose-default" },
					targets: [
						{
							id: "run-compose-default",
							action: "run",
							runtime: "compose",
							endpoints: {},
							executable: {
								kind: "compose",
								source: JSON.stringify({
									services: {
										"grid-allocation-frontend": {
											ports: ["127.0.0.1:5173:8080"],
										},
									},
								}),
							},
						},
					],
				},
				{
					id: "vite-proc",
					kind: "app",
					repository: "/repo/vite",
					targets: [
						{
							id: "run-shell",
							action: "run",
							runtime: "shell",
							executable: {
								kind: "process",
								readyUrl: "http://127.0.0.1:5174/",
							},
						},
					],
				},
				{
					id: "no-ports",
					kind: "app",
					repository: "/repo/worker",
					targets: [{ id: "run", action: "run", runtime: "shell" }],
				},
			],
			nextOffset: null,
		});

		const apps = applyOwnedStatus(page.apps, [
			{ id: "r1", app: "customer-external-mw", kind: "compose" },
			{ id: "r2", app: "frontend", kind: "container" },
			{ id: "r3", app: "explicit-ep", kind: "process" },
			{ id: "r4", app: "ipv6-app", kind: "container" },
			{ id: "r5", app: "grid-allocation-frontend", kind: "compose" },
			{ id: "r6", app: "vite-proc", kind: "process" },
		]);

		const mwUrl = apps[0] ? firstOpenUrlForApp(apps[0]) : null;
		expect(mwUrl).toBe("http://localhost:8090");
		expect(mwUrl ? formatUrlPortLabel(mwUrl) : null).toBe(":8090");

		const feUrl = apps[1] ? firstOpenUrlForApp(apps[1]) : null;
		expect(feUrl).toBe("http://127.0.0.1:8075");
		expect(feUrl ? formatUrlPortLabel(feUrl) : null).toBe(":8075");

		const epUrl = apps[2] ? firstOpenUrlForApp(apps[2]) : null;
		expect(epUrl).toBe("http://localhost:3000/app");
		expect(epUrl ? formatUrlPortLabel(epUrl) : null).toBe(":3000");

		const ipv6Url = apps[3] ? firstOpenUrlForApp(apps[3]) : null;
		expect(ipv6Url).toBe("http://[::1]:8081");
		expect(ipv6Url ? formatUrlPortLabel(ipv6Url) : null).toBe(":8081");

		const gridUrl = apps[4] ? firstOpenUrlForApp(apps[4]) : null;
		expect(gridUrl).toBe("http://127.0.0.1:5173");
		expect(gridUrl ? formatUrlPortLabel(gridUrl) : null).toBe(":5173");

		const viteUrl = apps[5] ? firstOpenUrlForApp(apps[5]) : null;
		expect(viteUrl).toBe("http://127.0.0.1:5174/");
		expect(viteUrl ? formatUrlPortLabel(viteUrl) : null).toBe(":5174");

		expect(apps[6] ? firstOpenUrlForApp(apps[6]) : null).toBeNull();
	});

	test("marks only the actually started/compatible run target as running for untargeted owned resources", () => {
		const page = parseListPage({
			apps: [
				{
					id: "grid-allocation-frontend",
					kind: "app",
					repository: "/repo/grid-fe",
					defaults: {
						build: "build-docker-default",
						test: "test-shell",
						run: "run-compose-default",
					},
					targets: [
						{ id: "build-shell", action: "build", runtime: "shell" },
						{ id: "test-shell", action: "test", runtime: "shell" },
						{ id: "run-shell-default", action: "run", runtime: "shell" },
						{ id: "build-docker-default", action: "build", runtime: "docker" },
						{ id: "run-compose-default", action: "run", runtime: "compose" },
						{ id: "run-guided-poc", action: "run", runtime: "shell" },
					],
				},
			],
			nextOffset: null,
		});
		const owned = parseOwnedFromStatus({
			owned: [
				{ id: "owned-1", app: "grid-allocation-frontend", kind: "container" },
			],
		});
		const started = parseStartedTargetsFromHistory({
			operations: [
				{
					id: "op-build",
					kind: "executable",
					state: "completed",
					historical: false,
					createdAt: 200,
					subject: {
						app: "grid-allocation-frontend",
						target: "build-docker-default",
						action: "build",
					},
				},
				{
					id: "op-launch",
					kind: "launch",
					state: "completed",
					historical: false,
					createdAt: 100,
					subject: {
						app: "grid-allocation-frontend",
						target: "run-compose-default",
					},
				},
			],
		});
		expect(started).toEqual({
			"grid-allocation-frontend": "run-compose-default",
		});

		const apps = applyOwnedStatus(page.apps, owned, started);
		const runningIds = (apps[0]?.targets ?? [])
			.filter((t) => t.status === "running")
			.map((t) => t.id);
		expect(runningIds).toEqual(["run-compose-default"]);

		// Process owned resource with history pointing to a non-default shell run target
		const processOwned = parseOwnedFromStatus({
			owned: [
				{ id: "owned-2", app: "grid-allocation-frontend", kind: "process" },
			],
		});
		const processApps = applyOwnedStatus(page.apps, processOwned, {
			"grid-allocation-frontend": "run-guided-poc",
		});
		expect(
			(processApps[0]?.targets ?? [])
				.filter((t) => t.status === "running")
				.map((t) => t.id),
		).toEqual(["run-guided-poc"]);
	});

	test("tokenizes log lines for syntax highlighting and detects JSON documents", () => {
		expect(isJsonDocument('{"status":"completed"}')).toBe(true);
		expect(isJsonDocument("2026/12/22 12:53:01 [error] boom")).toBe(false);

		const errorTokens = tokenizeLogLine(
			'2026/12/22 12:53:01 [error] 29#29: upstream: "http://192.168.65.254:8083/api"',
		);
		expect(errorTokens.some((t) => t.kind === "timestamp")).toBe(true);
		expect(
			errorTokens.some((t) => t.kind === "error" && t.text === "[error]"),
		).toBe(true);
		expect(
			errorTokens.some((t) => t.kind === "key" && t.text === "upstream:"),
		).toBe(true);
		expect(errorTokens.some((t) => t.kind === "string")).toBe(true);

		const accessTokens = tokenizeLogLine(
			'172.20.0.1 - - [22/Dec/2026:12:53:01 +0000] "GET /api HTTP/1.1" 502 559',
		);
		expect(accessTokens.some((t) => t.kind === "timestamp")).toBe(true);
		expect(
			accessTokens.some((t) => t.kind === "error" && t.text === "502"),
		).toBe(true);
	});

	test("parses OTel telemetry snapshots, filters traces/metrics by app & search, and builds stacked waterfall rows", () => {
		const apiSnap = parseTelemetrySnapshot(
			{
				app: "api",
				transport: "loopback",
				bytes: 1024,
				traces: [
					{
						traceId: "a".repeat(32),
						root: "GET /orders",
						serviceName: "orders-api",
						spanCount: 3,
						startTime: 1000,
						endTime: 1200,
						durationMs: 200,
						errors: 1,
					},
				],
				metrics: [
					{
						name: "http.server.duration",
						description: "HTTP request duration",
						unit: "ms",
						type: "histogram",
						serviceName: "orders-api",
						dataPoints: [
							{
								time: 1200,
								count: 4,
								sum: 100,
								min: 10,
								max: 45,
								attributes: { route: "/orders" },
							},
						],
					},
				],
			},
			"api",
		);
		const webSnap = parseTelemetrySnapshot(
			{
				app: "web",
				transport: "loopback",
				bytes: 512,
				traces: [
					{
						traceId: "b".repeat(32),
						root: "render /home",
						spanCount: 1,
						startTime: 1100,
						endTime: 1150,
						errors: 0,
					},
				],
				metrics: [
					{
						name: "ui.renders",
						type: "sum",
						unit: "1",
						dataPoints: [{ time: 1150, value: 12, attributes: {} }],
					},
				],
			},
			"web",
		);

		const allTraces = [...apiSnap.traces, ...webSnap.traces];
		expect(filterTelemetryTraces(allTraces, "all", "")).toHaveLength(2);
		expect(
			filterTelemetryTraces(allTraces, "api", "").map((t) => t.app),
		).toEqual(["api"]);
		expect(
			filterTelemetryTraces(allTraces, "all", "orders").map((t) => t.root),
		).toEqual(["GET /orders"]);
		expect(
			filterTelemetryTraces(allTraces, "all", "", true).map((t) => t.app),
		).toEqual(["api"]);

		const allMetrics = [...apiSnap.metrics, ...webSnap.metrics];
		expect(filterTelemetryMetrics(allMetrics, "web", "")).toHaveLength(1);
		expect(
			filterTelemetryMetrics(allMetrics, "all", "/orders").map((m) => m.name),
		).toEqual(["http.server.duration"]);
		expect(apiSnap.metrics[0]?.latestValueDisplay).toBe(
			"n=4 · avg=25 ms · 10–45 ms",
		);
		expect(webSnap.metrics[0]?.latestValueDisplay).toBe("12");

		const detail = parseTelemetryTraceDetail(
			{
				app: "api",
				trace: {
					traceId: "a".repeat(32),
					tree: [
						{
							spanId: "1".repeat(16),
							name: "GET /orders",
							kind: "server",
							status: "1",
							startTime: 1000,
							endTime: 1200,
							durationMs: 200,
							attributes: { "http.method": "GET" },
							children: [
								{
									spanId: "2".repeat(16),
									parentSpanId: "1".repeat(16),
									name: "SELECT orders",
									kind: "client",
									status: "2",
									statusMessage: "timeout",
									startTime: 1050,
									endTime: 1150,
									durationMs: 100,
									attributes: { "db.system": "postgres" },
									events: [{ time: 1140, name: "exception", attributes: {} }],
									children: [],
								},
							],
						},
					],
				},
			},
			"api",
		);
		expect(detail?.totalDurationMs).toBe(200);
		expect(detail?.errorCount).toBe(1);
		expect(detail?.rows).toHaveLength(2);
		expect(detail?.rows[0]).toMatchObject({
			depth: 0,
			offsetPct: 0,
			widthPct: 100,
			isError: false,
		});
		expect(detail?.rows[1]).toMatchObject({
			depth: 1,
			offsetMs: 50,
			offsetPct: 25,
			widthPct: 50,
			isError: true,
		});
		expect(
			filterTelemetryAppOptions(["web", "api", "api", "worker"], ""),
		).toEqual([
			{ value: "all", label: "All apps" },
			{ value: "api", label: "api" },
			{ value: "web", label: "web" },
			{ value: "worker", label: "worker" },
		]);
		expect(filterTelemetryAppOptions(["web", "api", "worker"], "wo")).toEqual([
			{ value: "worker", label: "worker" },
		]);

		expect(formatDurationMs(1250)).toBe("1.25s");

		const traceStats = summarizeTelemetryTraces(allTraces, "all");
		expect(traceStats.total).toBe(2);
		expect(traceStats.errorTraces).toBe(1);
		expect(traceStats.errorRatePct).toBe(50);
		expect(traceStats.p95DurationMs).toBe(200);
		expect(formatTelemetryErrorRate(traceStats.errorRatePct)).toBe("50%");
		expect(formatTelemetryErrorRate((2 / 42) * 100)).toBe("4.8%");
		expect(formatTelemetryErrorRate(0)).toBe("0%");
		expect(summarizeTelemetryTraces(allTraces, "web")).toMatchObject({
			total: 1,
			errorTraces: 0,
			errorRatePct: 0,
			p95DurationMs: 50,
		});

		const metricOverview = summarizeTelemetryMetrics(allMetrics, "all");
		expect(metricOverview).toEqual({ total: 2, points: 2, apps: 2 });
		expect(summarizeTelemetryMetrics(allMetrics, "api")).toEqual({
			total: 1,
			points: 1,
			apps: 1,
		});

		const histogram = apiSnap.metrics[0];
		expect(histogram).toBeDefined();
		if (!histogram) return;
		expect(formatMetricHeadlineValue(histogram)).toBe("25 ms avg");
		expect(formatMetricLatestMeta(histogram)).toBe("n=4 · 10–45 ms");
		expect(formatMetricRange(10, 45, "ms")).toBe("10–45 ms");
		expect(formatMetricRange(1, 2, "1")).toBe("1–2");
		expect(summarizeTelemetryMetric(histogram)).toEqual({
			seriesValues: [25],
			latestValue: 25,
			averageValue: 25,
			minValue: 10,
			maxValue: 45,
			pointCount: 1,
		});
		const histogramPoint = histogram.dataPoints[0];
		expect(histogramPoint).toBeDefined();
		if (histogramPoint) {
			expect(formatMetricPointReading(histogramPoint, "histogram", "ms")).toBe(
				"25 ms",
			);
		}
		const sum = webSnap.metrics[0];
		expect(sum).toBeDefined();
		if (!sum) return;
		expect(formatMetricHeadlineValue(sum)).toBe("12");
		expect(formatMetricLatestMeta(sum)).toBe("");

		const multiHistogram = {
			...histogram,
			dataPoints: [
				{ time: 1000, count: 2, sum: 20, min: 5, max: 15, attributes: {} },
				{ time: 2000, count: 4, sum: 100, min: 10, max: 45, attributes: {} },
			],
			latestValueDisplay: "n=4 · avg=25 ms · 10–45 ms",
			latestTime: 2000,
		};
		expect(formatMetricHeadlineValue(multiHistogram)).toBe("25 ms avg");
		expect(formatMetricLatestMeta(multiHistogram)).toBe("n=4 · 10–45 ms");
		expect(summarizeTelemetryMetric(multiHistogram)).toEqual({
			seriesValues: [10, 25],
			latestValue: 25,
			averageValue: 17.5,
			minValue: 5,
			maxValue: 45,
			pointCount: 2,
		});
	});

	test("detects active and completed agent Git operations from MCP and shell tool parts", () => {
		expect(
			detectAgentGitToolPart({
				type: "tool",
				callID: "call-1",
				tool: "environment-mcp_env_git_write",
				state: { status: "running", input: { action: "push" } },
			}),
		).toEqual({
			id: "call-1",
			active: true,
			label: "Agent: Git push",
		});
		expect(
			detectAgentGitToolPart({
				type: "tool",
				callID: "call-1",
				tool: "environment-mcp_env_git_write",
				state: { status: "completed", input: { action: "push" } },
			}),
		).toEqual({
			id: "call-1",
			active: false,
			label: "Agent: Git push",
		});
		expect(
			detectAgentGitToolPart({
				type: "tool",
				callID: "call-2",
				tool: "shell",
				state: {
					status: "running",
					input: { command: "git add -A && git commit -m 'msg'" },
				},
			}),
		).toEqual({
			id: "call-2",
			active: true,
			label: "Agent: git add",
		});
		expect(
			detectAgentGitToolPart({
				type: "tool",
				callID: "call-3",
				tool: "shell",
				state: { status: "running", input: { command: "git status --short" } },
			}),
		).toBeNull();
	});
});
