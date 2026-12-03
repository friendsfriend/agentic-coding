import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readGitChanges } from "../src/adapters/process/git-status.ts";
import { createGitActionService } from "../src/services/git-action-service.ts";

function git(cwd: string, ...args: string[]) {
	const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
		stdout: "ignore",
		stderr: "ignore",
	});
	if (child.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed`);
}

test("ordinary checkout app subdirectories and linked worktrees resolve the same Git family", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-family-")),
	);
	const repository = path.join(root, "repo");
	const appDirectory = path.join(repository, "apps", "api");
	const linked = path.join(root, "linked");
	fs.mkdirSync(appDirectory, { recursive: true });
	fs.writeFileSync(path.join(appDirectory, "file.txt"), "fixture\n");
	git(repository, "init", "--quiet");
	git(repository, "config", "user.name", "Fixture");
	git(repository, "config", "user.email", "fixture@example.invalid");
	git(repository, "add", ".");
	git(repository, "commit", "--quiet", "-m", "fixture");
	git(repository, "worktree", "add", "--quiet", "-b", "linked", linked);
	const signal = AbortSignal.timeout(10_000);
	const service = createGitActionService();
	try {
		const checkout = await service.family(appDirectory, signal);
		expect(checkout).toMatchObject({
			root: repository,
			directory: appDirectory,
			commonDirectory: path.join(repository, ".git"),
			prefix: "apps/api",
		});
		const linkedRoot = await service.family(linked, signal);
		expect(linkedRoot).toMatchObject({
			root: linked,
			directory: linked,
			commonDirectory: checkout.commonDirectory,
			prefix: "",
		});
		const linkedApp = await service.family(
			path.join(linked, "apps", "api"),
			signal,
		);
		expect(linkedApp).toMatchObject({
			root: linked,
			directory: path.join(linked, "apps", "api"),
			commonDirectory: checkout.commonDirectory,
			prefix: "apps/api",
		});
		fs.writeFileSync(path.join(appDirectory, "file.txt"), "changed\n");
		expect((await readGitChanges(appDirectory, signal)).changes).toContainEqual(
			expect.objectContaining({ path: "file.txt", kind: "modified" }),
		);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
