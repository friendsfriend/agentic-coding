import { createAppView } from "./view-kit.ts";

const gitCommon = `
function renderRepoContext(repository, primary) {
	var repo = text(repository);
	if (!repo) return;
	appendContext("Repository", shortId(repo.replace(/^[/]+/, "")) || repo, repo, primary !== false);
}

function noteText(note) {
	var value = text(note);
	if (!value) return "";
	if (value === "unavailable") return "Repository data is unavailable right now.";
	if (value === "no-change") return "No changes are recorded for this path.";
	if (value === "invalid-path") return "The path is not a valid repository-relative path.";
	if (value === "symlink") return "Symlinks are not diffed by this read-only view.";
	if (value === "directory") return "Directories are not diffed by this read-only view.";
	return "Note: " + value + ".";
}

function renderNoteNotice(payload) {
	var message = noteText(payload && payload.note);
	if (message) setNotice(message);
}

function shortSha(value) {
	var sha = text(value);
	return sha ? sha.slice(0, 8) : "";
}

function appendRefBadges(parent, refs) {
	if (!Array.isArray(refs)) return;
	refs.forEach(function (ref) {
		if (text(ref)) appendBadge(parent, text(ref), "accent", "Ref pointing at this commit.");
	});
}

function commitCommitCard(section, commit, extraBadges) {
	var title = element("span", "app-name", text(commit.subject) || "(no subject)");
	var card = makeCard(title, []);
	var badges = card.item.querySelector(".item-title");
	appendBadge(badges, shortSha(commit.sha) || "commit", "", text(commit.sha));
	(extraBadges || []).forEach(function (badge) {
		if (Array.isArray(badge)) appendBadge(badges, badge[0], badge[1], badge[2]);
		else if (badge) appendBadge(badges, badge, "");
	});
	appendRefBadges(badges, commit.refs);
	var meta = [];
	if (text(commit.author)) meta.push(element("span", "mono", text(commit.author)));
	var when = formatWhen(commit.date);
	if (when) meta.push(when);
	if (Array.isArray(commit.parents) && commit.parents.length) {
		meta.push("parents " + commit.parents.map(shortSha).join(", "));
	}
	appendMetaRow(card.main, "Commit", meta);
	section.items.appendChild(card.item);
	return card;
}
`;

function gitScript(script: string) {
	return `${gitCommon}\n${script.trim()}`;
}

export const gitStatusViewHtml = createAppView({
	title: "Repository git status",
	eyebrow: "Git",
	heading: "Repository git status",
	tool: "env_git",
	filterPlaceholder: "Filter repositories",
	script: gitScript(`
view.emptyTitle = "No repository status";
view.emptyDetail = "No authorized local repositories were returned by env_git.";

view.header = function(payload) {
	var repos = Array.isArray(payload.repositories) ? payload.repositories : [];
	var dirty = repos.filter(function (repo) { return repo.state === "dirty"; }).length;
	var unknown = repos.filter(function (repo) { return repo.state === "unknown"; }).length;
	appendContext("Repositories", String(repos.length), "Observed local repositories", true);
	if (dirty > 0) appendContext("Dirty", String(dirty), "Repositories with local changes", false);
	if (unknown > 0) appendContext("Unknown", String(unknown), "Repositories with unavailable status", false);
	setHeaderChip(
		unknown > 0 ? "Unknown" : dirty > 0 ? "Dirty" : repos.length > 0 ? "Clean" : "",
		unknown > 0 ? "error" : dirty > 0 ? "warning" : "success"
	);
};

view.footer = function(payload) {
	if (!payload) { setFooter("", ""); return; }
	var repos = Array.isArray(payload.repositories) ? payload.repositories : [];
	setFooter(
		"Read-only Git status; observation never stages, commits, pushes or checks out.",
		repos.length + (repos.length === 1 ? " repository" : " repositories")
	);
};

view.render = function (payload, query) {
	var repos = Array.isArray(payload.repositories)
		? payload.repositories.filter(function (repo) { return repo && typeof repo === "object"; })
		: [];
	if (!repos.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var dirty = repos.filter(function (repo) { return repo.state === "dirty"; }).length;
	var unknown = repos.filter(function (repo) { return repo.state === "unknown"; }).length;
	var ahead = repos.reduce(function (total, repo) { return total + (finite(repo.ahead) ? repo.ahead : 0); }, 0);
	var behind = repos.reduce(function (total, repo) { return total + (finite(repo.behind) ? repo.behind : 0); }, 0);
	appendMetric(repos.length, "Repositories", "accent");
	appendMetric(dirty, "Dirty", dirty > 0 ? "warning" : "neutral");
	appendMetric(unknown, "Unknown", unknown > 0 ? "error" : "neutral");
	if (ahead > 0) appendMetric(ahead, "Ahead", "accent");
	if (behind > 0) appendMetric(behind, "Behind", "warning");
	var matched = repos.filter(function (repo) {
		return matchesValues([
			text(repo.repository), text(repo.state), text(repo.branch), text(repo.head),
			text(repo.upstream), text(repo.reason)
		], query);
	});
	if (!matched.length) {
		showEmpty("No matching repositories", "No repository matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection(
		"Authorized repositories",
		query.trim() ? matched.length + " of " + repos.length : repos.length + (repos.length === 1 ? " repository" : " repositories")
	);
	matched.forEach(function (repo) {
		var state = text(repo.state) || "unknown";
		var tone = state === "clean" ? "success" : state === "dirty" ? "warning" : "error";
		var title = element("span", "app-name mono-wrap", text(repo.repository) || "Unknown repository");
		var card = makeCard(title, []);
		var badges = card.item.querySelector(".item-title");
		appendBadge(badges, state, tone);
		if (repo.detached) appendBadge(badges, "detached", "warning");
		if (text(repo.branch)) appendBadge(badges, text(repo.branch), "");
		if (finite(repo.ahead) && repo.ahead > 0) appendBadge(badges, "ahead " + repo.ahead, "accent");
		if (finite(repo.behind) && repo.behind > 0) appendBadge(badges, "behind " + repo.behind, "warning");
		if (repo.reason) appendBadge(badges, text(repo.reason), "error", "Status reason: " + text(repo.reason));
		var head = text(repo.head);
		if (head) appendMetaRow(card.main, "HEAD", [element("span", "mono", shortSha(head))]);
		if (text(repo.upstream)) appendMetaRow(card.main, "Upstream", [element("span", "mono", text(repo.upstream))]);
		if (text(repo.branch)) appendMetaRow(card.main, "Branch", [element("span", "mono", text(repo.branch))]);
		appendMetaRow(card.main, "Changes", [
			"modified " + (finite(repo.modified) ? repo.modified : 0),
			"added " + (finite(repo.added) ? repo.added : 0),
			"deleted " + (finite(repo.deleted) ? repo.deleted : 0),
			"changed " + (finite(repo.changed) ? repo.changed : 0)
		]);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`),
});

export const gitChangesViewHtml = createAppView({
	title: "Repository changes",
	eyebrow: "Git changes",
	heading: "Repository changes",
	tool: "env_git_changes",
	filterPlaceholder: "Filter changed paths",
	script: gitScript(`
view.emptyTitle = "No repository changes";
view.emptyDetail = "The worktree and index are clean for this repository.";

view.header = function (payload) {
	var changes = Array.isArray(payload.changes) ? payload.changes : [];
	renderRepoContext(payload.repository, true);
	appendContext("Changes", String(changes.length), "Changed paths", false);
	setHeaderChip(
		changes.length > 0 ? "Changes" : "Clean",
		changes.length > 0 ? "warning" : "success"
	);
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var changes = Array.isArray(payload.changes) ? payload.changes : [];
	setFooter(
		"Read-only change list; this view never stages or discards files.",
		changes.length + (changes.length === 1 ? " path" : " paths") +
			(payload.truncated ? " · truncated" : "")
	);
};

view.render = function (payload, query) {
	renderNoteNotice(payload);
	var changes = Array.isArray(payload.changes)
		? payload.changes.filter(function (change) { return change && typeof change === "object"; })
		: [];
	if (!changes.length) {
		showEmpty(view.emptyTitle, payload.note ? noteText(payload.note) : view.emptyDetail);
		return;
	}
	var staged = changes.filter(function (change) { return change.staged; }).length;
	var worktree = changes.filter(function (change) { return change.worktree; }).length;
	var additions = changes.reduce(function (total, change) { return total + (finite(change.additions) ? change.additions : 0); }, 0);
	var deletions = changes.reduce(function (total, change) { return total + (finite(change.deletions) ? change.deletions : 0); }, 0);
	appendMetric(changes.length, "Paths", "accent");
	appendMetric(staged, "Staged", staged > 0 ? "success" : "neutral");
	appendMetric(worktree, "Worktree", worktree > 0 ? "warning" : "neutral");
	appendMetric("+" + additions, "Additions", "success");
	appendMetric("-" + deletions, "Deletions", "error");
	var matched = changes.filter(function (change) {
		return matchesValues([
			text(change.path), text(change.originalPath), text(change.kind),
			change.staged ? "staged" : "unstaged",
			change.worktree ? "worktree" : ""
		], query);
	});
	if (!matched.length) {
		showEmpty("No matching changes", "No changed path matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection(
		"Changed paths",
		query.trim() ? matched.length + " of " + changes.length : changes.length + (changes.length === 1 ? " path" : " paths")
	);
	matched.forEach(function (change) {
		var kind = text(change.kind) || "changed";
		var tone = kind === "deleted" || kind === "conflicted" ? "error" : kind === "added" || kind === "untracked" ? "success" : kind === "renamed" || kind === "copied" ? "accent" : "warning";
		var card = makeCard(element("span", "app-name mono-wrap", text(change.path) || "Unknown path"), []);
		var badges = card.item.querySelector(".item-title");
		appendBadge(badges, kind, tone);
		if (change.staged) appendBadge(badges, "staged", "success");
		if (change.worktree) appendBadge(badges, "worktree", "accent");
		if (finite(change.additions) || finite(change.deletions)) {
			appendBadge(badges, "+" + (finite(change.additions) ? change.additions : 0) + " −" + (finite(change.deletions) ? change.deletions : 0), "");
		}
		if (text(change.originalPath)) {
			appendMetaRow(card.main, "Original", [element("span", "mono-wrap", text(change.originalPath))]);
		}
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`),
});

export const gitDiffViewHtml = createAppView({
	title: "Repository diff",
	eyebrow: "Git diff",
	heading: "Repository diff",
	tool: "env_git_diff",
	filterPlaceholder: "Filter diff lines",
	script: gitScript(`
view.emptyTitle = "No diff available";
view.emptyDetail = "Open env_git_diff for a changed path to inspect its bounded unified diff.";

view.header = function (payload) {
	renderRepoContext(payload.repository, true);
	if (text(payload.path)) appendContext("Path", text(payload.path), text(payload.path), false);
	if (text(payload.side)) appendContext("Side", text(payload.side), "Diff scope", false);
	var diff = text(payload.diff);
	setHeaderChip(
		payload.binary ? "Binary" : payload.note && payload.note !== "no-change" ? "Unavailable" : diff ? "Diff" : "No change",
		payload.binary || (payload.note && payload.note !== "no-change") ? "warning" : diff ? "accent" : "success"
	);
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var diff = text(payload.diff);
	var lines = diff ? diff.split("\\n").length : 0;
	setFooter(
		"Read-only unified diff; this view never stages, reverts or edits files.",
		(payload.binary ? "binary" : lines + (lines === 1 ? " line" : " lines")) +
			(payload.truncated ? " · truncated" : "")
	);
};

view.render = function (payload, query) {
	renderNoteNotice(payload);
	if (payload.binary) {
		showEmpty("Binary diff", "This path is binary; the environment server does not include binary diff contents.");
		return;
	}
	if (!text(payload.diff)) {
		showEmpty(payload.note === "no-change" ? "No changes" : "No diff available", noteText(payload.note) || "The server returned an empty diff.");
		return;
	}
	var section = makeSection("Unified diff", text(payload.path) || "");
	section.items.appendChild(diffElement(payload.diff, query));
	els.content.appendChild(section.root);
};
`),
});

export const gitBranchesViewHtml = createAppView({
	title: "Repository branches",
	eyebrow: "Git branches",
	heading: "Repository branches",
	tool: "env_git_branches",
	filterPlaceholder: "Filter branches",
	script: gitScript(`
view.emptyTitle = "No branches recorded";
view.emptyDetail = "The repository returned no local or remote-tracking branch rows.";

view.header = function (payload) {
	var branches = Array.isArray(payload.branches) ? payload.branches : [];
	var remoteBranches = Array.isArray(payload.remoteBranches) ? payload.remoteBranches : [];
	renderRepoContext(payload.repository, true);
	if (text(payload.current)) appendContext("Current", text(payload.current), "Current local branch", false);
	appendContext("Branches", String(branches.length), "Local branches", false);
	appendContext("Remote", String(remoteBranches.length), "Remote-tracking branches", false);
	setHeaderChip(payload.note ? "Unavailable" : "Branches", payload.note ? "warning" : "accent");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var branches = Array.isArray(payload.branches) ? payload.branches : [];
	var remoteBranches = Array.isArray(payload.remoteBranches) ? payload.remoteBranches : [];
	setFooter(
		"Read-only branch list; this view never checks out or deletes branches.",
		branches.length + " local · " + remoteBranches.length + " remote"
	);
};

view.render = function (payload, query) {
	renderNoteNotice(payload);
	if (payload.remoteNote) setNotice("Remote-tracking branches are unavailable right now.");
	var branches = Array.isArray(payload.branches) ? payload.branches : [];
	var remoteBranches = Array.isArray(payload.remoteBranches) ? payload.remoteBranches : [];
	if (!branches.length && !remoteBranches.length) {
		showEmpty(view.emptyTitle, payload.note ? noteText(payload.note) : view.emptyDetail);
		return;
	}
	var matchedLocal = branches.filter(function (branch) {
		return matchesValues([text(branch.name), text(branch.upstream), branch.current ? "current" : "", branch.gone ? "gone" : ""], query);
	});
	var matchedRemote = remoteBranches.filter(function (branch) {
		return matchesValues([text(branch.name), text(branch.remote), text(branch.branch)], query);
	});
	if (!matchedLocal.length && !matchedRemote.length) {
		showEmpty("No matching branches", "No branch matches “" + text(query).trim() + "”.");
		return;
	}
	if (matchedLocal.length) {
		var localSection = makeSection("Local branches", query.trim() ? matchedLocal.length + " of " + branches.length : String(branches.length));
		matchedLocal.forEach(function (branch) {
			var card = makeCard(text(branch.name) || "unnamed branch", []);
			var badges = card.item.querySelector(".item-title");
			if (branch.current) appendBadge(badges, "current", "success");
			if (branch.gone) appendBadge(badges, "upstream gone", "warning");
			if (finite(branch.ahead) && branch.ahead > 0) appendBadge(badges, "ahead " + branch.ahead, "accent");
			if (finite(branch.behind) && branch.behind > 0) appendBadge(badges, "behind " + branch.behind, "warning");
			if (text(branch.upstream)) appendMetaRow(card.main, "Upstream", [element("span", "mono", text(branch.upstream))]);
			localSection.items.appendChild(card.item);
		});
		els.content.appendChild(localSection.root);
	}
	if (matchedRemote.length) {
		var remoteSection = makeSection("Remote-tracking branches", query.trim() ? matchedRemote.length + " of " + remoteBranches.length : String(remoteBranches.length));
		matchedRemote.forEach(function (branch) {
			var card = makeCard(text(branch.name) || "remote branch", []);
			var badges = card.item.querySelector(".item-title");
			if (text(branch.remote)) appendBadge(badges, text(branch.remote), "");
			appendMetaRow(card.main, "Remote branch", [element("span", "mono", text(branch.branch))]);
			remoteSection.items.appendChild(card.item);
		});
		els.content.appendChild(remoteSection.root);
	}
};
`),
});

export const gitWorktreesViewHtml = createAppView({
	title: "Repository worktrees",
	eyebrow: "Git worktrees",
	heading: "Repository worktrees",
	tool: "env_git_worktrees",
	filterPlaceholder: "Filter worktrees",
	script: gitScript(`
view.emptyTitle = "No worktrees recorded";
view.emptyDetail = "The repository returned no worktree rows.";

view.header = function (payload) {
	var worktrees = Array.isArray(payload.worktrees) ? payload.worktrees : [];
	renderRepoContext(payload.repository, true);
	appendContext("Worktrees", String(worktrees.length), "Known worktrees", false);
	var locked = worktrees.filter(function (item) { return item.locked; }).length;
	var prunable = worktrees.filter(function (item) { return item.prunable; }).length;
	if (locked) appendContext("Locked", String(locked), "Locked worktrees", false);
	if (prunable) appendContext("Prunable", String(prunable), "Prunable worktrees", false);
	setHeaderChip(payload.note ? "Unavailable" : "Worktrees", payload.note ? "warning" : "accent");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var worktrees = Array.isArray(payload.worktrees) ? payload.worktrees : [];
	setFooter(
		"Read-only worktree overview; removal is a guarded env_git_action.",
		worktrees.length + (worktrees.length === 1 ? " worktree" : " worktrees")
	);
};

view.render = function (payload, query) {
	renderNoteNotice(payload);
	var worktrees = Array.isArray(payload.worktrees) ? payload.worktrees : [];
	if (!worktrees.length) {
		showEmpty(view.emptyTitle, payload.note ? noteText(payload.note) : view.emptyDetail);
		return;
	}
	var matched = worktrees.filter(function (item) {
		return matchesValues([
			text(item.path), text(item.branch), text(item.head),
			item.main ? "main" : "", item.current ? "current" : "",
			item.detached ? "detached" : "", item.bare ? "bare" : "",
			item.locked ? "locked" : "", item.prunable ? "prunable" : ""
		], query);
	});
	if (!matched.length) {
		showEmpty("No matching worktrees", "No worktree matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection("Worktrees", query.trim() ? matched.length + " of " + worktrees.length : String(worktrees.length));
	matched.forEach(function (item) {
		var card = makeCard(element("span", "app-name mono-wrap", text(item.path) || "Unknown path"), []);
		var badges = card.item.querySelector(".item-title");
		if (item.current) appendBadge(badges, "current", "success");
		if (item.main) appendBadge(badges, "main", "accent");
		if (text(item.branch)) appendBadge(badges, text(item.branch), "");
		if (item.detached) appendBadge(badges, "detached", "warning");
		if (item.bare) appendBadge(badges, "bare", "warning");
		if (item.locked) appendBadge(badges, "locked", "warning", text(item.locked));
		if (item.prunable) appendBadge(badges, "prunable", "warning", text(item.prunable));
		if (text(item.head)) appendMetaRow(card.main, "HEAD", [element("span", "mono", shortSha(item.head))]);
		if (item.locked) appendMetaRow(card.main, "Lock", [text(item.locked)]);
		if (item.prunable) appendMetaRow(card.main, "Prunable", [text(item.prunable)]);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`),
});

export const gitRemotesViewHtml = createAppView({
	title: "Repository remotes",
	eyebrow: "Git remotes",
	heading: "Repository remotes",
	tool: "env_git_remotes",
	filterPlaceholder: "Filter remotes",
	script: gitScript(`
view.emptyTitle = "No remotes configured";
view.emptyDetail = "The repository has no configured remote fetch or push URLs.";

view.header = function (payload) {
	var remotes = Array.isArray(payload.remotes) ? payload.remotes : [];
	renderRepoContext(payload.repository, true);
	appendContext("Remotes", String(remotes.length), "Configured remotes", false);
	setHeaderChip(payload.note ? "Unavailable" : "Remotes", payload.note ? "warning" : "accent");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var remotes = Array.isArray(payload.remotes) ? payload.remotes : [];
	setFooter(
		"Read-only remote list; URLs are sanitized by the server.",
		remotes.length + (remotes.length === 1 ? " remote" : " remotes")
	);
};

view.render = function (payload, query) {
	renderNoteNotice(payload);
	var remotes = Array.isArray(payload.remotes) ? payload.remotes : [];
	if (!remotes.length) {
		showEmpty(view.emptyTitle, payload.note ? noteText(payload.note) : view.emptyDetail);
		return;
	}
	var matched = remotes.filter(function (remote) {
		return matchesValues([text(remote.name), text(remote.fetchUrl), text(remote.pushUrl)], query);
	});
	if (!matched.length) {
		showEmpty("No matching remotes", "No remote matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection("Configured remotes", query.trim() ? matched.length + " of " + remotes.length : String(remotes.length));
	matched.forEach(function (remote) {
		var card = makeCard(text(remote.name) || "unnamed remote", []);
		var badges = card.item.querySelector(".item-title");
		if (text(remote.pushUrl) && text(remote.pushUrl) !== text(remote.fetchUrl)) appendBadge(badges, "separate push URL", "warning");
		appendMetaRow(card.main, "Fetch", [element("span", "mono-wrap", text(remote.fetchUrl) || "Not recorded")]);
		if (text(remote.pushUrl)) appendMetaRow(card.main, "Push", [element("span", "mono-wrap", text(remote.pushUrl))]);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`),
});

export const gitLogViewHtml = createAppView({
	title: "Repository commit log",
	eyebrow: "Git log",
	heading: "Repository commit log",
	tool: "env_git_log",
	filterPlaceholder: "Filter commits",
	script: gitScript(`
view.emptyTitle = "No commits recorded";
view.emptyDetail = "The current HEAD history returned no commits.";

view.header = function (payload) {
	var commits = Array.isArray(payload.commits) ? payload.commits : [];
	renderRepoContext(payload.repository, true);
	appendContext("Commits", String(commits.length), "Commits from current HEAD", false);
	setHeaderChip(payload.note ? "Unavailable" : "History", payload.note ? "warning" : "accent");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var commits = Array.isArray(payload.commits) ? payload.commits : [];
	setFooter(
		"Read-only commit log; this view never changes HEAD, branches or refs.",
		commits.length + (commits.length === 1 ? " commit" : " commits")
	);
};

view.render = function (payload, query) {
	renderNoteNotice(payload);
	var commits = Array.isArray(payload.commits) ? payload.commits : [];
	if (!commits.length) {
		showEmpty(view.emptyTitle, payload.note ? noteText(payload.note) : view.emptyDetail);
		return;
	}
	var matched = commits.filter(function (commit) {
		return matchesValues([
			text(commit.sha), text(commit.subject), text(commit.author), text(commit.date),
			Array.isArray(commit.refs) ? commit.refs.join(" ") : ""
		], query);
	});
	if (!matched.length) {
		showEmpty("No matching commits", "No commit matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection("Commits", query.trim() ? matched.length + " of " + commits.length : commits.length + (commits.length === 1 ? " commit" : " commits"));
	matched.forEach(function (commit) { commitCommitCard(section, commit); });
	els.content.appendChild(section.root);
};
`),
});

export const gitReflogViewHtml = createAppView({
	title: "Repository reflog",
	eyebrow: "Git reflog",
	heading: "Repository reflog",
	tool: "env_git_reflog",
	filterPlaceholder: "Filter reflog entries",
	script: gitScript(`
view.emptyTitle = "No reflog entries";
view.emptyDetail = "The current HEAD reflog returned no entries.";

view.header = function (payload) {
	var entries = Array.isArray(payload.entries) ? payload.entries : [];
	renderRepoContext(payload.repository, true);
	appendContext("Entries", String(entries.length), "Current HEAD reflog entries", false);
	setHeaderChip(payload.note ? "Unavailable" : "Reflog", payload.note ? "warning" : "accent");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var entries = Array.isArray(payload.entries) ? payload.entries : [];
	setFooter(
		"Read-only reflog; this view never resets, checks out or rewrites HEAD.",
		entries.length + (entries.length === 1 ? " entry" : " entries")
	);
};

view.render = function (payload, query) {
	renderNoteNotice(payload);
	var entries = Array.isArray(payload.entries) ? payload.entries : [];
	if (!entries.length) {
		showEmpty(view.emptyTitle, payload.note ? noteText(payload.note) : view.emptyDetail);
		return;
	}
	var matched = entries.filter(function (entry) {
		return matchesValues([
			text(entry.selector), text(entry.sha), text(entry.subject), text(entry.author), text(entry.date)
		], query);
	});
	if (!matched.length) {
		showEmpty("No matching reflog entries", "No reflog entry matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection("HEAD reflog", query.trim() ? matched.length + " of " + entries.length : String(entries.length));
	matched.forEach(function (entry) {
		commitCommitCard(section, entry, [[text(entry.selector) || "reflog", "accent"]]);
	});
	els.content.appendChild(section.root);
};
`),
});

export const gitCommitViewHtml = createAppView({
	title: "Repository commit",
	eyebrow: "Git commit",
	heading: "Repository commit",
	tool: "env_git_commit",
	filterPlaceholder: "Filter files and diff",
	script: gitScript(`
view.emptyTitle = "Commit unavailable";
view.emptyDetail = "Open env_git_commit with a full commit SHA or stash ref.";

view.header = function (payload) {
	renderRepoContext(payload.repository, true);
	appendContext("Commit", shortSha(payload.sha), text(payload.sha), false);
	var refs = Array.isArray(payload.refs) ? payload.refs : [];
	refs.slice(0, 4).forEach(function (ref) { appendContext("Ref", text(ref), "Ref pointing at this commit", false); });
	setHeaderChip(payload.note ? "Unavailable" : payload.subject ? "Commit" : "Unknown", payload.note ? "warning" : "accent");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var files = Array.isArray(payload.files) ? payload.files : [];
	setFooter(
		"Read-only commit detail; this view never checks out, resets or cherry-picks.",
		files.length + (files.length === 1 ? " file" : " files") + (payload.truncated ? " · truncated" : "")
	);
};

view.render = function (payload, query) {
	renderNoteNotice(payload);
	if (payload.note === "unavailable") {
		showEmpty(view.emptyTitle, noteText(payload.note));
		return;
	}
	var files = Array.isArray(payload.files) ? payload.files : [];
	var additions = files.reduce(function (total, file) { return total + (finite(file.additions) ? file.additions : 0); }, 0);
	var deletions = files.reduce(function (total, file) { return total + (finite(file.deletions) ? file.deletions : 0); }, 0);
	appendMetric(files.length, "Files", "accent");
	appendMetric("+" + additions, "Additions", "success");
	appendMetric("-" + deletions, "Deletions", "error");
	appendMetric(Array.isArray(payload.parents) ? payload.parents.length : 0, "Parents", "neutral");
	var metaSection = makeSection("Commit metadata", "");
	var card = makeCard(text(payload.subject) || "(no subject)", []);
	var badges = card.item.querySelector(".item-title");
	appendBadge(badges, shortSha(payload.sha) || "commit", "", text(payload.sha));
	appendRefBadges(badges, payload.refs);
	card.main.appendChild(makeKv([
		["SHA", element("span", "mono-wrap", text(payload.sha) || "Not recorded")],
		["Author", text(payload.author) || "Not recorded"],
		["Email", text(payload.email) || "Not recorded"],
		["Date", formatWhen(payload.date) || "Not recorded"],
		["Parents", Array.isArray(payload.parents) && payload.parents.length ? payload.parents.join(", ") : "None recorded"]
	]));
	if (text(payload.body)) {
		metaSection.items.appendChild(card.item);
		metaSection.items.appendChild(element("pre", "body-text", text(payload.body)));
	} else {
		metaSection.items.appendChild(card.item);
	}
	els.content.appendChild(metaSection.root);

	if (files.length) {
		var fileSection = makeSection("Changed files", String(files.length));
		var matchedFiles = files.filter(function (file) {
			return matchesValues([text(file.path), file.binary ? "binary" : "", "+" + (finite(file.additions) ? file.additions : 0), "-" + (finite(file.deletions) ? file.deletions : 0)], query);
		});
		if (matchedFiles.length) {
			matchedFiles.forEach(function (file) {
				var row = element("div", "item");
				var top = element("div", "item-title");
				top.appendChild(element("span", "app-name mono-wrap", text(file.path) || "Unknown path"));
				if (file.binary) appendBadge(top, "binary", "warning");
				else appendBadge(top, "+" + (finite(file.additions) ? file.additions : 0) + " −" + (finite(file.deletions) ? file.deletions : 0), "");
				row.appendChild(top);
				fileSection.items.appendChild(row);
			});
		} else {
			fileSection.items.appendChild(element("div", "item muted-text", "No changed file matches “" + text(query).trim() + "”."));
		}
		els.content.appendChild(fileSection.root);
	}

	var diffSection = makeSection("Diff", payload.truncated ? "Truncated" : "");
	if (text(payload.diff)) {
		diffSection.items.appendChild(diffElement(payload.diff, query));
	} else {
		diffSection.items.appendChild(element("div", "item muted-text", query.trim() ? "No diff lines match “" + text(query).trim() + "”." : "No diff recorded."));
	}
	els.content.appendChild(diffSection.root);
};
`),
});

export const gitOperationViewHtml = createAppView({
	title: "In-progress Git operation",
	eyebrow: "Git operation",
	heading: "In-progress Git operation",
	tool: "env_git_operation",
	filterPlaceholder: "Filter conflict diff",
	script: gitScript(`
view.emptyTitle = "No in-progress Git operation";
view.emptyDetail = "No cherry-pick, rebase, merge or revert is currently recorded for this repository.";

view.header = function (payload) {
	renderRepoContext(payload.repository, true);
	var operation = text(payload.operation);
	if (operation) appendContext("Operation", operation, "In-progress operation", false);
	if (text(payload.current)) appendContext("Current", text(payload.current), "Current branch or commit", false);
	setHeaderChip(operation ? "In progress" : "None", operation ? "warning" : "success");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var conflicts = Array.isArray(payload.conflicts) ? payload.conflicts : [];
	setFooter(
		"Read-only operation state; resolving or aborting uses guarded env_git_action.",
		payload.operation ? conflicts.length + (conflicts.length === 1 ? " conflict" : " conflicts") : "No operation in progress"
	);
};

view.render = function (payload, query) {
	if (!text(payload.operation)) {
		showEmpty(view.emptyTitle, query.trim() ? "No operation details match “" + text(query).trim() + "”." : view.emptyDetail);
		return;
	}
	var commits = Array.isArray(payload.commits) ? payload.commits : [];
	var conflicts = Array.isArray(payload.conflicts) ? payload.conflicts : [];
	appendMetric(conflicts.length, "Conflicts", conflicts.length > 0 ? "error" : "success");
	appendMetric(commits.length, "Commits", commits.length > 0 ? "warning" : "neutral");
	var matchAll = matchesValues([
		payload.operation, payload.current, payload.source, payload.onto, payload.status,
		commits.join(" "), conflicts.join(" "), text(payload.diff)
	], query);
	if (!matchAll) {
		showEmpty("No matching operation details", "No operation detail or diff line matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection("Operation state", text(payload.operation));
	section.items.appendChild(makeKv([
		["Operation", text(payload.operation)],
		["Current", text(payload.current) || "Not recorded"],
		["Source", text(payload.source) || "Not recorded"],
		["Onto", text(payload.onto) || "Not recorded"],
		["Status", text(payload.status) || "Not recorded"]
	]));
	if (commits.length) {
		var commitRow = element("div", "chip-row");
		commits.forEach(function (sha) { commitRow.appendChild(element("span", "id-chip mono", shortSha(sha) || text(sha))); });
		section.items.appendChild(element("div", "item-sub field-label", "Commits"));
		section.items.appendChild(commitRow);
	}
	if (conflicts.length) {
		var conflictRow = element("div", "chip-row");
		conflicts.forEach(function (path) { conflictRow.appendChild(element("span", "id-chip mono-wrap", text(path))); });
		section.items.appendChild(element("div", "item-sub field-label", "Conflicts"));
		section.items.appendChild(conflictRow);
	}
	els.content.appendChild(section.root);

	var diffSection = makeSection("Conflict diff", payload.truncated ? "Truncated" : "");
	diffSection.items.appendChild(diffElement(payload.diff, query));
	els.content.appendChild(diffSection.root);
};
`),
});

export const gitCherryPlanViewHtml = createAppView({
	title: "Cherry-pick plan",
	eyebrow: "Cherry-pick",
	heading: "Cherry-pick plan",
	tool: "env_git_cherry_plan",
	filterPlaceholder: "Filter commits",
	script: gitScript(`
view.emptyTitle = "Cherry-pick plan unavailable";
view.emptyDetail = "Open env_git_cherry_plan with a source branch to inspect commits.";

view.header = function (payload) {
	renderRepoContext(payload.repository, true);
	if (text(payload.source)) appendContext("Source", text(payload.source), "Source branch", false);
	if (text(payload.target)) appendContext("Target", text(payload.target), "Target branch", false);
	var missing = Array.isArray(payload.missing) ? payload.missing : [];
	var present = Array.isArray(payload.present) ? payload.present : [];
	appendContext("Missing", String(missing.length), "Commits absent from target", false);
	appendContext("Present", String(present.length), "Patch-equivalent commits in target", false);
	setHeaderChip(payload.note ? "Unavailable" : "Plan", payload.note ? "warning" : "accent");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var missing = Array.isArray(payload.missing) ? payload.missing : [];
	setFooter(
		"Read-only cherry-pick plan; this view never cherry-picks or rewrites history.",
		missing.length + (missing.length === 1 ? " missing commit" : " missing commits")
	);
};

view.render = function (payload, query) {
	renderNoteNotice(payload);
	var sourceCommits = Array.isArray(payload.sourceCommits) ? payload.sourceCommits : [];
	var targetCommits = Array.isArray(payload.targetCommits) ? payload.targetCommits : [];
	var missing = new Set(Array.isArray(payload.missing) ? payload.missing : []);
	var present = new Set(Array.isArray(payload.present) ? payload.present : []);
	var merges = new Set(Array.isArray(payload.merges) ? payload.merges : []);
	var targetOnly = new Set(Array.isArray(payload.targetOnly) ? payload.targetOnly : []);
	if (!sourceCommits.length && !targetCommits.length && payload.note) {
		showEmpty(view.emptyTitle, noteText(payload.note));
		return;
	}
	appendMetric(sourceCommits.length, "Source", "accent");
	appendMetric(missing.size, "Missing", missing.size > 0 ? "warning" : "success");
	appendMetric(present.size, "Present", present.size > 0 ? "success" : "neutral");
	appendMetric(merges.size, "Merges", merges.size > 0 ? "mauve" : "neutral");
	appendMetric(targetOnly.size, "Target only", targetOnly.size > 0 ? "accent" : "neutral");
	var matchedSource = sourceCommits.filter(function (commit) {
		return matchesValues([text(commit.sha), text(commit.subject), text(commit.author), text(commit.date)], query);
	});
	if (matchedSource.length) {
		var sourceSection = makeSection("Source commits", query.trim() ? matchedSource.length + " of " + sourceCommits.length : String(sourceCommits.length));
		matchedSource.forEach(function (commit) {
			var sha = text(commit.sha);
			var badges = [];
			if (missing.has(sha)) badges.push(["missing", "warning", "Not present in target history or patch-equivalent candidates."]);
			if (present.has(sha)) badges.push(["present", "success", "Patch-equivalent presence found in target."]);
			if (merges.has(sha)) badges.push(["merge", "mauve", "Merge commit marker."]);
			if (targetOnly.has(sha)) badges.push(["target only", "accent", "Commit belongs only to target history."]);
			commitCommitCard(sourceSection, commit, badges);
		});
		els.content.appendChild(sourceSection.root);
	}
	var matchedTarget = targetCommits.filter(function (commit) {
		return matchesValues([text(commit.sha), text(commit.subject), text(commit.author), text(commit.date)], query);
	});
	if (matchedTarget.length) {
		var targetSection = makeSection("Target commits", query.trim() ? matchedTarget.length + " of " + targetCommits.length : String(targetCommits.length));
		matchedTarget.forEach(function (commit) {
			commitCommitCard(targetSection, commit, targetOnly.has(text(commit.sha)) ? [["target only", "accent"]] : []);
		});
		els.content.appendChild(targetSection.root);
	}
	if (sourceCommits.length && !matchedSource.length && targetCommits.length && !matchedTarget.length) {
		showEmpty("No matching commits", "No commit matches “" + text(query).trim() + "”.");
	}
};
`),
});

export const gitTagsViewHtml = createAppView({
	title: "Repository tags",
	eyebrow: "Git tags",
	heading: "Repository tags",
	tool: "env_git_tags",
	filterPlaceholder: "Filter tags",
	script: gitScript(`
view.emptyTitle = "No tags recorded";
view.emptyDetail = "The repository returned no tags.";

view.header = function (payload) {
	var tags = Array.isArray(payload.tags) ? payload.tags : [];
	renderRepoContext(payload.repository, true);
	appendContext("Tags", String(tags.length), "Repository tags", false);
	setHeaderChip(payload.note ? "Unavailable" : "Tags", payload.note ? "warning" : "accent");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var tags = Array.isArray(payload.tags) ? payload.tags : [];
	setFooter(
		"Read-only tag list; this view never creates, deletes or pushes tags.",
		tags.length + (tags.length === 1 ? " tag" : " tags")
	);
};

view.render = function (payload, query) {
	renderNoteNotice(payload);
	var tags = Array.isArray(payload.tags) ? payload.tags : [];
	if (!tags.length) {
		showEmpty(view.emptyTitle, payload.note ? noteText(payload.note) : view.emptyDetail);
		return;
	}
	var matched = tags.filter(function (tag) {
		return matchesValues([text(tag.name), text(tag.sha), text(tag.date), text(tag.subject), tag.annotated ? "annotated" : "lightweight"], query);
	});
	if (!matched.length) {
		showEmpty("No matching tags", "No tag matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection("Tags", query.trim() ? matched.length + " of " + tags.length : String(tags.length));
	matched.forEach(function (tag) {
		var card = makeCard(text(tag.name) || "unnamed tag", []);
		var badges = card.item.querySelector(".item-title");
		appendBadge(badges, tag.annotated ? "annotated" : "lightweight", tag.annotated ? "accent" : "");
		appendBadge(badges, shortSha(tag.sha) || "sha", "", text(tag.sha));
		appendMetaRow(card.main, "Commit", [element("span", "mono", shortSha(tag.sha) || "Not recorded")]);
		if (text(tag.date)) appendMetaRow(card.main, "Date", [formatWhen(tag.date)]);
		if (text(tag.subject)) appendMetaRow(card.main, "Subject", [text(tag.subject)]);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`),
});

export const gitStashesViewHtml = createAppView({
	title: "Repository stashes",
	eyebrow: "Git stashes",
	heading: "Repository stashes",
	tool: "env_git_stashes",
	filterPlaceholder: "Filter stashes",
	script: gitScript(`
view.emptyTitle = "No stashes recorded";
view.emptyDetail = "No stash entries are retained for this repository.";

view.header = function (payload) {
	var stashes = Array.isArray(payload.stashes) ? payload.stashes : [];
	renderRepoContext(payload.repository, true);
	appendContext("Stashes", String(stashes.length), "Stored stash entries", false);
	setHeaderChip(payload.note ? "Unavailable" : "Stashes", payload.note ? "warning" : "accent");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var stashes = Array.isArray(payload.stashes) ? payload.stashes : [];
	setFooter(
		"Read-only stash list; this view never pops, applies or drops stashes.",
		stashes.length + (stashes.length === 1 ? " stash" : " stashes")
	);
};

view.render = function (payload, query) {
	renderNoteNotice(payload);
	var stashes = Array.isArray(payload.stashes) ? payload.stashes : [];
	if (!stashes.length) {
		showEmpty(view.emptyTitle, payload.note ? noteText(payload.note) : view.emptyDetail);
		return;
	}
	var matched = stashes.filter(function (stash) {
		return matchesValues([text(stash.ref), text(stash.branch), text(stash.message), text(stash.date), String(stash.index)], query);
	});
	if (!matched.length) {
		showEmpty("No matching stashes", "No stash matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection("Stashes", query.trim() ? matched.length + " of " + stashes.length : String(stashes.length));
	matched.forEach(function (stash) {
		var card = makeCard(text(stash.ref) || "stash", []);
		var badges = card.item.querySelector(".item-title");
		appendBadge(badges, "index " + (finite(stash.index) ? stash.index : "?"), "");
		if (text(stash.branch)) appendBadge(badges, text(stash.branch), "accent");
		appendMetaRow(card.main, "Message", [element("span", "mono-wrap", text(stash.message) || "No message")]);
		if (text(stash.date)) appendMetaRow(card.main, "Date", [formatWhen(stash.date)]);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`),
});
