import { createHash } from "node:crypto";
import type { GitWriteRequest } from "./git-actions.ts";

export const validStagePath = (file: string) =>
	Boolean(file) &&
	!file.startsWith("/") &&
	!file.includes("\0") &&
	!file.split("/").includes("..");

export function gitWriteDigest(repository: string, request: GitWriteRequest) {
	const stable: Record<string, unknown> = { ...request };
	delete stable.passphrase;
	return createHash("sha256")
		.update(JSON.stringify([repository, stable]))
		.digest("hex");
}

export function validRemoteName(value: string) {
	return Boolean(
		value &&
			!value.startsWith("-") &&
			!value.includes("\0") &&
			!value.includes("\n") &&
			!value.includes("\r"),
	);
}

export function validRemoteUrl(value: string) {
	if (
		!value ||
		value.length > 4096 ||
		value.startsWith("-") ||
		value.includes("\0") ||
		value.includes("\n") ||
		value.includes("\r")
	)
		return false;
	try {
		const parsed = new URL(value);
		if (
			(parsed.protocol === "https:" || parsed.protocol === "http:") &&
			(parsed.username || parsed.password)
		)
			return false;
	} catch {
		// SSH/scp-like and local paths are allowed.
	}
	return true;
}

export function gitWriteArgs(
	request: GitWriteRequest,
	lease?: string,
): { args: string[]; timeoutMs: number } {
	switch (request.action) {
		case "push":
			return {
				args: [
					"push",
					...(request.setUpstream ? ["-u"] : []),
					request.remote,
					request.branch,
				],
				timeoutMs: 120_000,
			};
		case "push-force":
			return {
				args: [
					"push",
					`--force-with-lease=${request.branch}:${lease ?? ""}`,
					request.remote,
					request.branch,
				],
				timeoutMs: 120_000,
			};
		case "branch-create":
			return {
				args: ["branch", request.name, ...(request.from ? [request.from] : [])],
				timeoutMs: 30_000,
			};
		case "push-tag":
			return {
				args: ["push", request.remote, `refs/tags/${request.name}`],
				timeoutMs: 60_000,
			};
		case "tag":
			return {
				args: request.message
					? [
							"tag",
							"-a",
							request.name,
							"-m",
							request.message,
							...(request.from ? [request.from] : []),
						]
					: ["tag", request.name, ...(request.from ? [request.from] : [])],
				timeoutMs: 30_000,
			};
		case "tag-delete":
			return { args: ["tag", "-d", request.name], timeoutMs: 30_000 };
		case "stash-pop":
			return {
				args: ["stash", "pop", `stash@{${request.index}}`],
				timeoutMs: 60_000,
			};
		case "stash-apply":
			return {
				args: ["stash", "apply", `stash@{${request.index}}`],
				timeoutMs: 60_000,
			};
		case "stash-drop":
			return {
				args: ["stash", "drop", `stash@{${request.index}}`],
				timeoutMs: 30_000,
			};
		case "branch-rename":
			return {
				args: ["branch", "-m", request.branch, request.name],
				timeoutMs: 30_000,
			};
		case "remote-set-url":
			return {
				args: ["remote", "set-url", request.name, request.url],
				timeoutMs: 30_000,
			};
		case "commit":
		case "commit-all":
			return { args: ["commit", "-m", request.message], timeoutMs: 60_000 };
		case "commit-paths":
			return {
				args: ["commit", "-m", request.message, "--", ...request.paths],
				timeoutMs: 60_000,
			};
		case "commit-amend":
		case "commit-amend-paths":
			return {
				args: ["commit", "--amend", "-m", request.message],
				timeoutMs: 60_000,
			};
		case "stash":
			return {
				args: [
					"stash",
					"push",
					...(request.paths?.length ? ["--include-untracked"] : []),
					...(request.message ? ["-m", request.message] : []),
					...(request.paths?.length ? ["--", ...request.paths] : []),
				],
				timeoutMs: 60_000,
			};
		case "discard-paths":
			return {
				args: [
					"restore",
					"--source=HEAD",
					"--staged",
					"--worktree",
					"--",
					...request.paths,
				],
				timeoutMs: 30_000,
			};
		case "merge":
			return {
				args: ["merge", "--no-edit", request.branch],
				timeoutMs: 60_000,
			};
		case "rebase":
			return { args: ["rebase", request.branch], timeoutMs: 60_000 };
		case "rebase-abort":
			return { args: ["rebase", "--abort"], timeoutMs: 60_000 };
		case "reword":
			return {
				args: ["commit", "--amend", "--only", "-m", request.message],
				timeoutMs: 60_000,
			};
		case "rebase-interactive":
			return {
				args:
					request.onto === "--root"
						? ["rebase", "-i", "--root"]
						: ["rebase", "-i", request.onto],
				timeoutMs: 120_000,
			};
		case "revert":
			return {
				args: ["revert", "--no-edit", request.sha],
				timeoutMs: 120_000,
			};
	}
}
