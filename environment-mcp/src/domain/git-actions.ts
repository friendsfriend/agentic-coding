import type { RepositoryFamily } from "./workspace.ts";

export type GitBranch = {
	name: string;
	current: boolean;
	upstream?: string;
	ahead: number;
	behind: number;
	gone?: boolean;
};

export type GitRemoteBranch = {
	name: string;
	remote: string;
	branch: string;
};

export type GitBranches = {
	repository: string;
	branches: readonly GitBranch[];
	remoteBranches: readonly GitRemoteBranch[];
	current?: string;
	note?: "unavailable";
	remoteNote?: "unavailable";
};

export type GitWorktree = {
	path: string;
	head?: string;
	branch?: string;
	detached: boolean;
	bare: boolean;
	main: boolean;
	current: boolean;
	locked?: string;
	prunable?: string;
	/** Latest commit time for this worktree's HEAD, when Git can resolve it. */
	updatedAt?: string;
	/** The checked-out branch is reachable from the primary worktree's HEAD. */
	merged?: boolean;
};

export type GitWorktrees = {
	repository: string;
	worktrees: readonly GitWorktree[];
	note?: "unavailable";
};

export type GitCommit = {
	sha: string;
	shortSha: string;
	subject: string;
	author: string;
	date?: string;
	refs?: readonly string[];
	parents?: readonly string[];
	squashParents?: readonly string[];
};

export type GitCommitFile = {
	path: string;
	additions?: number;
	deletions?: number;
	binary?: boolean;
};

export type GitCommitDetail = GitCommit & {
	email?: string;
	parents: readonly string[];
	body: string;
	files: readonly GitCommitFile[];
	diff: string;
	truncated: boolean;
	note?: "unavailable";
};

export type GitLog = {
	repository: string;
	commits: readonly GitCommit[];
	note?: "unavailable";
};

export type GitReflogEntry = GitCommit & {
	selector: string;
};

export type GitReflog = {
	repository: string;
	entries: readonly GitReflogEntry[];
	note?: "unavailable";
};

export type GitCherryPlan = {
	repository: string;
	target?: string;
	source: string;
	targetCommits: readonly GitCommit[];
	sourceCommits: readonly GitCommit[];
	missing: readonly string[];
	present: readonly string[];
	merges: readonly string[];
	targetOnly: readonly string[];
	note?: "unavailable";
};

export type GitOperationState = {
	operation: "cherry-pick" | "rebase" | "merge" | "revert";
	current?: string;
	source?: string;
	onto?: string;
	commits: readonly string[];
	conflicts: readonly string[];
	status: string;
	diff: string;
	truncated: boolean;
};

export type GitRemote = {
	name: string;
	fetchUrl: string;
	pushUrl?: string;
};

export type GitRemotes = {
	repository: string;
	remotes: readonly GitRemote[];
	note?: "unavailable";
};

export type GitActionRequest =
	| { action: "fetch"; passphrase?: string }
	| { action: "pull"; passphrase?: string }
	| { action: "checkout"; branch: string }
	| { action: "checkout-remote"; branch: string; local?: string }
	| { action: "branch-delete"; branch: string }
	| { action: "remote-add"; name: string; url: string }
	| { action: "remote-remove"; name: string }
	| { action: "stage"; path: string }
	| { action: "unstage"; path: string }
	| { action: "stage-all" }
	| { action: "unstage-all" }
	| {
			action: "worktree-add";
			path: string;
			branch: string;
			create: boolean;
	  }
	| { action: "worktree-remove"; path: string }
	| {
			action: "cherry-pick";
			branch: string;
			commits: readonly string[];
	  }
	| { action: "conflict-abort" };

export type GitTag = {
	name: string;
	sha: string;
	annotated: boolean;
	date?: string;
	subject?: string;
};

export type GitTags = {
	repository: string;
	tags: readonly GitTag[];
	note?: "unavailable";
};

export type GitStash = {
	index: number;
	ref: string;
	branch?: string;
	message: string;
	date?: string;
};

export type GitStashes = {
	repository: string;
	stashes: readonly GitStash[];
	note?: "unavailable";
};

export type GitRebaseTodoAction =
	| "pick"
	| "reword"
	| "squash"
	| "fixup"
	| "drop";

export type GitRebaseTodoEntry = {
	action: GitRebaseTodoAction;
	sha: string;
	message?: string;
};

export type GitWriteRequest =
	| {
			action: "push";
			branch: string;
			remote: string;
			setUpstream: boolean;
			passphrase?: string;
	  }
	| {
			action: "push-force";
			branch: string;
			remote: string;
			/** Resolved from the local remote-tracking ref; never client-supplied. */
			lease?: string;
			passphrase?: string;
	  }
	| { action: "branch-create"; name: string; from?: string }
	| { action: "push-tag"; name: string; remote: string; passphrase?: string }
	| { action: "tag"; name: string; message?: string; from?: string }
	| { action: "tag-delete"; name: string }
	| { action: "stash-pop"; index: number }
	| { action: "stash-apply"; index: number }
	| { action: "stash-drop"; index: number }
	| { action: "branch-rename"; branch: string; name: string }
	| { action: "remote-set-url"; name: string; url: string }
	| { action: "commit"; message: string }
	| { action: "commit-all"; message: string }
	| {
			action: "commit-paths";
			paths: readonly string[];
			message: string;
	  }
	| { action: "commit-amend"; message: string }
	| {
			action: "commit-amend-paths";
			paths: readonly string[];
			message: string;
	  }
	| { action: "stash"; message?: string; paths?: readonly string[] }
	| { action: "discard-paths"; paths: readonly string[] }
	| { action: "merge"; branch: string }
	| { action: "rebase"; branch: string }
	| { action: "rebase-abort" }
	| { action: "reword"; message: string }
	| {
			action: "rebase-interactive";
			onto: string;
			entries: readonly GitRebaseTodoEntry[];
	  }
	| { action: "revert"; sha: string };

export type GitWriteOutcome =
	| {
			status: "confirmation-required";
			digest: string;
			intent: {
				repository: string;
				action: GitWriteRequest["action"];
				target: string;
			};
	  }
	| {
			status: "completed" | "replayed";
			digest: string;
			outcome: GitActionOutcome;
	  };

export type GitActionOutcome = {
	repository: string;
	action: string;
	status: "completed" | "refused" | "failed";
	output: string;
	truncated: boolean;
	reason?: string;
	branch?: string;
	path?: string;
	head?: string;
	operation?: GitOperationState["operation"];
	conflicts?: readonly string[];
};

export interface GitActionPort {
	/** Canonical repository family for a requested directory. Read-only; returns
	 * an unavailable note for a non-repository rather than throwing. */
	family(directory: string, signal: AbortSignal): Promise<RepositoryFamily>;
	branches(repository: string, signal: AbortSignal): Promise<GitBranches>;
	worktrees(repository: string, signal: AbortSignal): Promise<GitWorktrees>;
	remotes(repository: string, signal: AbortSignal): Promise<GitRemotes>;
	log(repository: string, signal: AbortSignal): Promise<GitLog>;
	reflog(repository: string, signal: AbortSignal): Promise<GitReflog>;
	cherryPlan(
		repository: string,
		source: string,
		signal: AbortSignal,
	): Promise<GitCherryPlan>;
	operation(
		repository: string,
		signal: AbortSignal,
	): Promise<GitOperationState | undefined>;
	commit(
		repository: string,
		sha: string,
		signal: AbortSignal,
	): Promise<GitCommitDetail>;
	tags(repository: string, signal: AbortSignal): Promise<GitTags>;
	stashes(repository: string, signal: AbortSignal): Promise<GitStashes>;
	run(
		repository: string,
		request: GitActionRequest,
		signal: AbortSignal,
	): Promise<GitActionOutcome>;
	write(
		repository: string,
		request: GitWriteRequest,
		requestId: string,
		confirm: string | undefined,
		signal: AbortSignal,
	): Promise<GitWriteOutcome>;
}
