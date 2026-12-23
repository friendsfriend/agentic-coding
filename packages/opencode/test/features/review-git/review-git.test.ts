import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "../../../src/features/review-git/server.ts";

test("review Git reads a candidate and refuses commands and environment-file contents", async () => {
	const previousNoSystem = process.env.GIT_CONFIG_NOSYSTEM;
	const previousGlobal = process.env.GIT_CONFIG_GLOBAL;
	process.env.GIT_CONFIG_NOSYSTEM = "1";
	process.env.GIT_CONFIG_GLOBAL = "/dev/null";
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
		writeFileSync(join(directory, "bin.dat"), Buffer.from([0, 1, 2]));
		git("add", "--", "code.txt", ".env", "bin.dat");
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
		const show = await tool.execute(
			{ operation: "show", base, path: "code.txt" },
			context,
		);
		expect(show.content).toContain("before");
		expect(show.content).not.toContain("after");
		expect(show.content).toContain(`Base: ${base}`);
		const tree = git("rev-parse", "HEAD^{tree}");
		await expect(
			tool.execute({ operation: "show", base, path: ".env" }, context),
		).rejects.toThrow();
		await expect(
			tool.execute(
				{ operation: "show", base, path: "config/prod.env" },
				context,
			),
		).rejects.toThrow();
		await expect(
			tool.execute(
				{ operation: "show", base, path: "config/prod.env.local" },
				context,
			),
		).rejects.toThrow();
		await expect(
			tool.execute({ operation: "show", base, path: ".env/config" }, context),
		).rejects.toThrow();
		await expect(
			tool.execute({ operation: "show", base, path: "../code.txt" }, context),
		).rejects.toThrow();
		await expect(
			tool.execute({ operation: "show", base, path: "/code.txt" }, context),
		).rejects.toThrow();
		await expect(
			tool.execute({ operation: "show", base, path: "-code.txt" }, context),
		).rejects.toThrow();
		await expect(
			tool.execute({ operation: "show", base, path: ".git/config" }, context),
		).rejects.toThrow();
		await expect(
			tool.execute({ operation: "show", base, path: "missing.txt" }, context),
		).rejects.toThrow();
		await expect(
			tool.execute({ operation: "show", base, path: "bin.dat" }, context),
		).rejects.toThrow(/binary/);
		await expect(
			tool.execute(
				{ operation: "show", base: tree, path: "code.txt" },
				context,
			),
		).rejects.toThrow(/commit/);
		await expect(
			tool.execute(
				{ operation: "show", base: base.slice(0, 12), path: "code.txt" },
				context,
			),
		).rejects.toThrow();
		await expect(
			tool.execute({ operation: "diff", base, path: "code.txt" }, context),
		).rejects.toThrow();
		await expect(
			tool.execute({ operation: "status", base }, context),
		).rejects.toThrow();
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
		if (previousNoSystem === undefined) delete process.env.GIT_CONFIG_NOSYSTEM;
		else process.env.GIT_CONFIG_NOSYSTEM = previousNoSystem;
		if (previousGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
		else process.env.GIT_CONFIG_GLOBAL = previousGlobal;
		rmSync(directory, { recursive: true, force: true });
	}
});
