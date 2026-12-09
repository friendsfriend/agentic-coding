import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "../opencode/plugins/review-git.ts";

test("review Git reads a candidate and refuses commands and environment-file contents", async () => {
	const directory = mkdtempSync(join(tmpdir(), "review-git-"));
	try {
		const git = (...args: string[]) => {
			const result = Bun.spawnSync(["git", ...args], { cwd: directory });
			if (result.exitCode !== 0) throw new Error(result.stderr.toString());
			return result.stdout.toString().trim();
		};
		git("init", "-q");
		writeFileSync(join(directory, "code.txt"), "before\n");
		writeFileSync(join(directory, ".env"), "placeholder\n");
		git("add", "--", "code.txt", ".env");
		git(
			"-c",
			"user.name=Test",
			"-c",
			"user.email=test@example.test",
			"-c",
			"commit.gpgsign=false",
			"-c",
			"core.hooksPath=/dev/null",
			"commit",
			"-qm",
			"Baseline",
		);
		const base = git("rev-parse", "HEAD");
		writeFileSync(join(directory, "code.txt"), "after\n");
		writeFileSync(join(directory, ".env"), "not-for-output\n");
		type Context = Parameters<typeof plugin.setup>[0];
		type Editor = Parameters<Parameters<Context["tool"]["transform"]>[0]>[0];
		let tool: Parameters<Editor["add"]>[0] | undefined;
		await plugin.setup({
			location: { directory },
			tool: {
				async transform(fn) {
					fn({
						add: (value) => {
							tool = value;
						},
					});
				},
			},
		});
		if (!tool) throw new Error("review_git was not registered");
		const context = { signal: new AbortController().signal };
		const diff = await tool.execute({ operation: "diff", base }, context);
		expect(diff.content).toContain("+after");
		expect(diff.content).not.toContain("not-for-output");
		expect(
			(await tool.execute({ operation: "status" }, context)).content,
		).toContain("code.txt");
		expect(
			(await tool.execute({ operation: "log" }, context)).content,
		).toContain(`${base} Baseline`);
		await expect(
			tool.execute({ operation: "reset" }, context),
		).rejects.toThrow();
		await expect(
			tool.execute({ operation: "diff", base: "--output=result" }, context),
		).rejects.toThrow();
		git("config", "filter.test.clean", "false");
		await expect(
			tool.execute({ operation: "diff", base }, context),
		).rejects.toThrow("Git filters");
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});
