import type { GitOperationState } from "./model.ts";

const continuations: Record<GitOperationState["operation"], string> = {
	"cherry-pick": "git cherry-pick --continue",
	rebase: "git rebase --continue",
	merge: "git commit --no-edit",
};

export function gitConflictPrompt(
	repository: string,
	operation: GitOperationState,
): string {
	const branches = [
		operation.current ? `Current branch: ${operation.current}` : "",
		operation.source ? `Source branch: ${operation.source}` : "",
		operation.onto ? `Rebase onto: ${operation.onto}` : "",
	].filter(Boolean);
	return [
		`You are resolving an in-progress git ${operation.operation} in ${repository}.`,
		...branches,
		operation.commits.length
			? `Remaining commits:\n${operation.commits.map((sha) => `- ${sha}`).join("\n")}`
			: "",
		operation.conflicts.length
			? `Unmerged files:\n${operation.conflicts.map((path) => `- ${path}`).join("\n")}`
			: "Unmerged files: none reported; run git status to confirm.",
		operation.status ? `Working tree status:\n${operation.status}` : "",
		operation.diff ? `Conflict diff:\n${operation.diff}` : "",
		[
			"Goal:",
			"1. Resolve every conflict correctly, preserving both sides' intent.",
			"2. Stage each resolved file.",
			`3. Continue the operation with \`${continuations[operation.operation]}\` and handle any further conflicts or commits until it completes.`,
			"4. Run the repository's relevant tests and checks, and fix regressions you introduced.",
			"5. Do not push, do not abort the operation, and do not rewrite unrelated history.",
			"Report the resolved files and the final operation state when done.",
		].join("\n"),
	]
		.filter(Boolean)
		.join("\n\n");
}
