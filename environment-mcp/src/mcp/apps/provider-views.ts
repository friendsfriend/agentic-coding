import { createAppView } from "./view-kit.ts";

const providerCommon = `
function providerContext(payload, primary) {
	var provider = text(payload.provider);
	if (provider) appendContext("Provider", provider, "Configured Git provider", primary !== false);
	var repository = text(payload.repository);
	if (repository) appendContext("Repository", repository, "Provider repository slug", !provider);
}

function shortSha(value) {
	var sha = text(value);
	return sha ? sha.slice(0, 8) : "";
}

function hasTimestamp(value) {
	return finite(value) || Boolean(text(value));
}

function itemStateTone(state) {
	var value = text(state).toLowerCase();
	if (value === "open" || value === "opened") return "success";
	if (value === "merged") return "mauve";
	if (value === "draft") return "warning";
	if (value === "closed") return "";
	return "";
}

function pipelineTone(value) {
	var status = text(value).toLowerCase();
	if (status === "success" || status === "completed" || status === "passed" || status === "succeeded") return "success";
	if (status === "failure" || status === "failed" || status === "timed_out" || status === "error" || status === "cancelled" || status === "canceled" || status === "action_required") return "error";
	if (status === "in_progress" || status === "running" || status === "queued" || status === "pending" || status === "waiting") return "warning";
	return "";
}

function appendUrlRow(main, label, url) {
	if (!text(url)) return;
	appendMetaRow(main, label || "URL", [element("span", "mono-wrap", text(url))]);
}

function appendLabelRow(main, label, values) {
	if (!Array.isArray(values) || !values.length) return;
	appendMetaRow(main, label, values.map(function (value) {
		return element("span", "kind-badge", text(value));
	}));
}
`;

export const providersViewHtml = createAppView({
	title: "Configured providers",
	eyebrow: "Providers",
	heading: "Configured providers",
	tool: "env_providers",
	filterPlaceholder: "Filter providers",
	script: `
view.emptyTitle = "No providers configured";
view.emptyDetail = "No GitHub or GitLab provider is configured for this environment server.";

view.header = function (payload) {
	var providers = Array.isArray(payload.providers) ? payload.providers : [];
	var resolved = providers.filter(function (provider) { return provider && provider.hasToken; }).length;
	appendContext("Providers", String(providers.length), "Configured Git providers", true);
	if (resolved > 0) appendContext("Tokens", String(resolved), "Providers whose token reference resolves", false);
	setHeaderChip(
		providers.length === 0 ? "None" : resolved === providers.length ? "Ready" : "Incomplete",
		providers.length === 0 ? "" : resolved === providers.length ? "success" : "warning"
	);
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var providers = Array.isArray(payload.providers) ? payload.providers : [];
	setFooter(
		"Read-only provider configuration; token values are never exposed to this view.",
		providers.length + (providers.length === 1 ? " provider" : " providers")
	);
};

view.render = function (payload, query) {
	var providers = Array.isArray(payload.providers)
		? payload.providers.filter(function (provider) { return provider && typeof provider === "object"; })
		: [];
	if (!providers.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var resolved = providers.filter(function (provider) { return provider.hasToken; }).length;
	appendMetric(providers.length, "Providers", "accent");
	appendMetric(resolved, "Tokens resolved", resolved === providers.length ? "success" : "warning");
	var matched = providers.filter(function (provider) {
		return matchesValues([text(provider.name), text(provider.type), text(provider.baseUrl), text(provider.username)], query);
	});
	if (!matched.length) {
		showEmpty("No matching providers", "No provider matches “" + text(query).trim() + "”. Try a name, type, host or username.");
		return;
	}
	var section = makeSection(
		"Configured providers",
		query.trim() ? matched.length + " of " + providers.length : String(providers.length)
	);
	matched.forEach(function (provider) {
		var title = element("span", "app-name mono", text(provider.name) || "Unnamed provider");
		var card = makeCard(title, []);
		var badges = card.item.querySelector(".item-title");
		if (text(provider.type)) appendBadge(badges, text(provider.type), text(provider.type) === "github" ? "accent" : "mauve");
		if (provider.hasToken) appendBadge(badges, "token resolved", "success");
		else appendBadge(badges, "token unavailable", "warning", "The configured token reference does not resolve.");
		appendMetaRow(card.main, "Base URL", [element("span", "mono-wrap", text(provider.baseUrl) || "Not recorded")]);
		appendMetaRow(card.main, "Username", [element("span", "mono", text(provider.username) || "Not recorded")]);
		appendMetaRow(card.main, "Authentication", [
			provider.hasToken ? "Token reference resolves" : "Token reference does not resolve"
		]);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const providerReposViewHtml = createAppView({
	title: "Provider repositories",
	eyebrow: "Provider repositories",
	heading: "Provider repositories",
	tool: "env_provider_repos",
	filterPlaceholder: "Filter repositories",
	script: `${providerCommon}
view.emptyTitle = "No repositories found";
view.emptyDetail = "The provider search returned no repositories.";

view.header = function (payload) {
	providerContext(payload, true);
	var repositories = Array.isArray(payload.repositories) ? payload.repositories : [];
	if (text(payload.query)) appendContext("Search", text(payload.query), "Server-side repository search query", false);
	appendContext("Results", String(repositories.length), "Returned repositories", false);
	setHeaderChip(repositories.length > 0 ? "Results" : "None", repositories.length > 0 ? "accent" : "");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var repositories = Array.isArray(payload.repositories) ? payload.repositories : [];
	setFooter(
		"Read-only provider repository search; at most 20 repositories are returned.",
		repositories.length + (repositories.length === 1 ? " repository" : " repositories")
	);
};

view.render = function (payload, query) {
	var repositories = Array.isArray(payload.repositories)
		? payload.repositories.filter(function (repository) { return repository && typeof repository === "object"; })
		: [];
	if (!repositories.length) {
		showEmpty(view.emptyTitle, "No repository matched the provider search" + (text(payload.query) ? " for “" + text(payload.query) + "”." : "."));
		return;
	}
	appendMetric(repositories.length, "Repositories", "accent");
	var matched = repositories.filter(function (repository) {
		return matchesValues([text(repository.reference), text(repository.name), text(repository.description), text(repository.defaultBranch), text(repository.url)], query);
	});
	if (!matched.length) {
		showEmpty("No matching repositories", "No returned repository matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection(
		"Returned repositories",
		query.trim() ? matched.length + " of " + repositories.length : String(repositories.length)
	);
	matched.forEach(function (repository) {
		var title = element("span", "app-name mono-wrap", text(repository.reference) || text(repository.name) || "Unnamed repository");
		var card = makeCard(title, []);
		var badges = card.item.querySelector(".item-title");
		if (text(repository.defaultBranch)) appendBadge(badges, "default " + text(repository.defaultBranch), "accent");
		if (text(repository.name) && text(repository.name) !== text(repository.reference)) appendBadge(badges, text(repository.name), "");
		if (text(repository.description)) appendMetaRow(card.main, "Description", [element("span", "body-text", text(repository.description))]);
		appendUrlRow(card.main, "URL", repository.url);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const providerCheckoutSourceViewHtml = createAppView({
	title: "Provider checkout source",
	eyebrow: "Checkout source",
	heading: "Provider checkout source",
	tool: "env_provider_checkout_source",
	filterPlaceholder: "Filter branches",
	script: `${providerCommon}
view.emptyTitle = "Checkout source unavailable";
view.emptyDetail = "Open env_provider_checkout_source with a provider and repository reference.";

view.header = function (payload) {
	providerContext(payload, true);
	if (text(payload.reference)) appendContext("Reference", text(payload.reference), "Provider repository reference", false);
	if (text(payload.defaultBranch)) appendContext("Default", text(payload.defaultBranch), "Default branch", false);
	var branches = Array.isArray(payload.branches) ? payload.branches : [];
	appendContext("Branches", String(branches.length), "Available branch choices", false);
	setHeaderChip(branches.length > 0 ? "Source" : "No branches", branches.length > 0 ? "accent" : "warning");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var branches = Array.isArray(payload.branches) ? payload.branches : [];
	setFooter(
		"Read-only checkout source inspection; this view never configures a checkout or fetches refs.",
		branches.length + (branches.length === 1 ? " branch" : " branches")
	);
};

view.render = function (payload, query) {
	var reference = text(payload.reference);
	var remote = text(payload.remote);
	var branches = Array.isArray(payload.branches) ? payload.branches.map(text).filter(Boolean) : [];
	if (!reference && !remote && !branches.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var repoMatched = matchesValues([reference, remote, text(payload.defaultBranch)], query);
	var matchedBranches = branches.filter(function (branch) {
		return matchesValues([branch], query);
	});
	if (!repoMatched && !matchedBranches.length) {
		showEmpty("No matching checkout source", "No branch or repository detail matches “" + text(query).trim() + "”.");
		return;
	}
	appendMetric(branches.length, "Branches", "accent");
	if (text(payload.defaultBranch)) appendMetric(text(payload.defaultBranch), "Default", "success");
	if (repoMatched) {
		var repoSection = makeSection("Repository source", "");
		var card = makeCard(element("span", "app-name mono-wrap", reference || remote), []);
		var badges = card.item.querySelector(".item-title");
		if (text(payload.defaultBranch)) appendBadge(badges, "default " + text(payload.defaultBranch), "accent");
		appendMetaRow(card.main, "Reference", [element("span", "mono-wrap", reference || "Not recorded")]);
		appendMetaRow(card.main, "Remote", [element("span", "mono-wrap", remote || "Not recorded")]);
		appendMetaRow(card.main, "Default branch", [element("span", "mono", text(payload.defaultBranch) || "Not recorded")]);
		repoSection.items.appendChild(card.item);
		els.content.appendChild(repoSection.root);
	}
	var branchSection = makeSection(
		"Branch choices",
		query.trim() ? matchedBranches.length + " of " + branches.length : String(branches.length)
	);
	if (matchedBranches.length) {
		matchedBranches.forEach(function (branch) {
			var row = element("article", "item");
			var main = element("div", "item-main");
			var title = element("div", "item-title");
			title.appendChild(element("span", "app-name mono", branch));
			if (branch === text(payload.defaultBranch)) appendBadge(title, "default", "accent");
			main.appendChild(title);
			row.appendChild(main);
			branchSection.items.appendChild(row);
		});
	} else if (!branches.length) {
		branchSection.items.appendChild(element("div", "item muted-text", "No branches were returned for this source."));
	} else {
		branchSection.items.appendChild(element("div", "item muted-text", "No branch matches “" + text(query).trim() + "”."));
	}
	els.content.appendChild(branchSection.root);
};
`,
});

export const providerRepositoryViewHtml = createAppView({
	title: "Resolved provider repository",
	eyebrow: "Provider repository",
	heading: "Resolved provider repository",
	tool: "env_provider_repository",
	filterPlaceholder: "Filter matches",
	script: `${providerCommon}
view.emptyTitle = "No provider repository match";
view.emptyDetail = "No configured provider matched this repository's git remotes.";

view.header = function (payload) {
	var repository = text(payload.repository);
	if (repository) appendContext("Repository", repository, "Local repository path", true);
	var matches = Array.isArray(payload.matches) ? payload.matches : [];
	appendContext("Matches", String(matches.length), "Configured provider matches", false);
	setHeaderChip(matches.length > 0 ? "Resolved" : "No match", matches.length > 0 ? "success" : "warning");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var matches = Array.isArray(payload.matches) ? payload.matches : [];
	setFooter(
		"Read-only local remote resolution; no network request was made.",
		matches.length + (matches.length === 1 ? " match" : " matches")
	);
};

view.render = function (payload, query) {
	var matches = Array.isArray(payload.matches)
		? payload.matches.filter(function (match) { return match && typeof match === "object"; })
		: [];
	if (!matches.length) {
		showEmpty(view.emptyTitle, "No configured provider matched the git remotes of " + (text(payload.repository) || "this repository") + ".");
		return;
	}
	appendMetric(matches.length, "Matches", "accent");
	var matched = matches.filter(function (match) {
		return matchesValues([text(match.provider), text(match.type), text(match.reference), text(match.host), text(match.url)], query);
	});
	if (!matched.length) {
		showEmpty("No matching repositories", "No provider match matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection(
		"Provider matches",
		query.trim() ? matched.length + " of " + matches.length : String(matches.length)
	);
	matched.forEach(function (match) {
		var title = element("span", "app-name mono-wrap", text(match.reference) || "Unnamed reference");
		var card = makeCard(title, []);
		var badges = card.item.querySelector(".item-title");
		if (text(match.provider)) appendBadge(badges, text(match.provider), "accent");
		if (text(match.type)) appendBadge(badges, text(match.type), "");
		if (text(match.host)) appendBadge(badges, text(match.host), "");
		appendMetaRow(card.main, "Provider", [element("span", "mono", text(match.provider) || "Not recorded")]);
		appendMetaRow(card.main, "Reference", [element("span", "mono-wrap", text(match.reference) || "Not recorded")]);
		appendUrlRow(card.main, "URL", match.url);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const providerChangesViewHtml = createAppView({
	title: "Provider changes",
	eyebrow: "Changes",
	heading: "Provider changes",
	tool: "env_provider_changes",
	filterPlaceholder: "Filter changes",
	script: `${providerCommon}
view.emptyTitle = "No provider changes";
view.emptyDetail = "No pull requests or merge requests were returned for this repository and state.";

view.header = function (payload) {
	providerContext(payload, true);
	var changes = Array.isArray(payload.changes) ? payload.changes : [];
	if (text(payload.state)) appendContext("State", text(payload.state), "State filter", false);
	appendContext("Changes", String(changes.length), "Returned pull requests or merge requests", false);
	var attention = changes.some(function (change) {
		var state = text(change.state).toLowerCase();
		return state === "open" || state === "opened";
	});
	setHeaderChip(changes.length > 0 ? (attention ? "Open" : "Changes") : "None", changes.length > 0 ? "accent" : "");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var changes = Array.isArray(payload.changes) ? payload.changes : [];
	setFooter(
		"Read-only change list; comments, approval and merging use guarded provider write tools.",
		changes.length + (changes.length === 1 ? " change" : " changes")
	);
};

view.render = function (payload, query) {
	var changes = Array.isArray(payload.changes)
		? payload.changes.filter(function (change) { return change && typeof change === "object"; })
		: [];
	if (!changes.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var open = changes.filter(function (change) {
		var state = text(change.state).toLowerCase();
		return state === "open" || state === "opened";
	}).length;
	appendMetric(changes.length, "Changes", "accent");
	appendMetric(open, "Open", open > 0 ? "success" : "neutral");
	var matched = changes.filter(function (change) {
		return matchesValues([text(change.number), text(change.title), text(change.state), text(change.sourceBranch), text(change.targetBranch), text(change.author)], query);
	});
	if (!matched.length) {
		showEmpty("No matching changes", "No change matches “" + text(query).trim() + "”. Try a number, title, branch, state or author.");
		return;
	}
	var section = makeSection(
		"Pull requests and merge requests",
		query.trim() ? matched.length + " of " + changes.length : String(changes.length)
	);
	matched.forEach(function (change) {
		var number = finite(change.number) ? "#" + change.number : "";
		var title = element("span", "app-name", ((number ? number + " " : "") + (text(change.title) || "(no title)")).trim());
		var card = makeCard(title, []);
		var badges = card.item.querySelector(".item-title");
		if (text(change.state)) appendBadge(badges, text(change.state), itemStateTone(change.state));
		if (text(change.author)) appendBadge(badges, text(change.author), "");
		var branchPair = text(change.sourceBranch) || text(change.targetBranch)
			? (text(change.sourceBranch) || "?") + " → " + (text(change.targetBranch) || "?")
			: "";
		if (branchPair) appendMetaRow(card.main, "Branches", [element("span", "mono", branchPair)]);
		appendUrlRow(card.main, "URL", change.url);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const providerChangeViewHtml = createAppView({
	title: "Provider change",
	eyebrow: "Change detail",
	heading: "Provider change",
	tool: "env_provider_change",
	script: `${providerCommon}
view.emptyTitle = "Change unavailable";
view.emptyDetail = "Open env_provider_change with a provider, repository and change number.";

view.header = function (payload) {
	providerContext(payload, true);
	var change = payload.change && typeof payload.change === "object" ? payload.change : null;
	if (change && text(change.state)) appendContext("State", text(change.state), "Change state", false);
	if (finite(payload.number)) appendContext("Number", "#" + payload.number, "Change number", false);
	setHeaderChip(
		change ? (change.draft ? "Draft" : text(change.state) || "Change") : "Unavailable",
		change ? (change.draft ? "warning" : itemStateTone(change.state) || "accent") : "warning"
	);
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var change = payload.change && typeof payload.change === "object" ? payload.change : null;
	setFooter(
		"Read-only change detail; comments, approval and merging use guarded provider write tools.",
		change ? "+" + (finite(change.additions) ? change.additions : 0) + " −" + (finite(change.deletions) ? change.deletions : 0) : "No change"
	);
};

view.render = function (payload) {
	var change = payload.change && typeof payload.change === "object" ? payload.change : null;
	if (!change) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var additions = finite(change.additions) ? change.additions : 0;
	var deletions = finite(change.deletions) ? change.deletions : 0;
	appendMetric("+" + additions, "Additions", "success");
	appendMetric("−" + deletions, "Deletions", "error");
	if (finite(change.changedFiles)) appendMetric(change.changedFiles, "Files", "neutral");
	var card = makeCard(text(change.title) || "(no title)", []);
	var badges = card.item.querySelector(".item-title");
	if (finite(change.number)) appendBadge(badges, "#" + change.number, "");
	if (text(change.state)) appendBadge(badges, text(change.state), itemStateTone(change.state));
	if (change.draft) appendBadge(badges, "draft", "warning");
	if (typeof change.mergeable === "boolean") appendBadge(badges, change.mergeable ? "mergeable" : "not mergeable", change.mergeable ? "success" : "warning");
	if (text(change.author)) appendBadge(badges, text(change.author), "");
	var branchPair = (text(change.sourceBranch) || "?") + " → " + (text(change.targetBranch) || "?");
	appendMetaRow(card.main, "Branches", [element("span", "mono", branchPair)]);
	if (text(change.headSha)) appendMetaRow(card.main, "Head", [element("span", "mono", shortSha(change.headSha))]);
	if (text(change.checksStatus)) appendMetaRow(card.main, "Checks", [element("span", "mono", text(change.checksStatus))]);
	if (text(change.mergeStatus)) appendMetaRow(card.main, "Merge status", [text(change.mergeStatus)]);
	if (hasTimestamp(change.createdAt)) appendMetaRow(card.main, "Created", [formatWhen(change.createdAt)]);
	if (hasTimestamp(change.updatedAt)) appendMetaRow(card.main, "Updated", [formatWhen(change.updatedAt)]);
	if (hasTimestamp(change.mergedAt)) appendMetaRow(card.main, "Merged", [formatWhen(change.mergedAt)]);
	appendLabelRow(card.main, "Labels", change.labels);
	appendLabelRow(card.main, "Assignees", change.assignees);
	appendLabelRow(card.main, "Reviewers", change.reviewers);
	appendUrlRow(card.main, "URL", change.url);
	if (text(change.body)) card.main.appendChild(element("pre", "body-text", text(change.body)));
	var section = makeSection("Change details", "");
	section.items.appendChild(card.item);
	els.content.appendChild(section.root);
	if (text(change.checksUrl)) {
		var checksSection = makeSection("Checks", "");
		checksSection.items.appendChild(element("div", "item mono-wrap", text(change.checksUrl)));
		els.content.appendChild(checksSection.root);
	}
};
`,
});

export const providerChangeFilesViewHtml = createAppView({
	title: "Provider change files",
	eyebrow: "Change files",
	heading: "Provider change files",
	tool: "env_provider_change_files",
	filterPlaceholder: "Filter files and patches",
	script: `${providerCommon}
view.emptyTitle = "No changed files";
view.emptyDetail = "The provider returned no changed files for this change.";

view.header = function (payload) {
	providerContext(payload, true);
	if (finite(payload.number)) appendContext("Change", "#" + payload.number, "Change number", false);
	var files = Array.isArray(payload.files) ? payload.files : [];
	appendContext("Files", String(files.length), "Changed files", false);
	setHeaderChip(
		payload.truncated || payload.note === "overflow" ? "Truncated" : files.length > 0 ? "Files" : "Empty",
		payload.truncated || payload.note === "overflow" ? "warning" : files.length > 0 ? "accent" : ""
	);
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var files = Array.isArray(payload.files) ? payload.files : [];
	setFooter(
		"Read-only provider file list; at most 100 files and 48 KiB of aggregate patch text are shown.",
		files.length + (files.length === 1 ? " file" : " files") + (payload.truncated ? " · truncated" : "")
	);
};

view.render = function (payload, query) {
	var files = Array.isArray(payload.files)
		? payload.files.filter(function (file) { return file && typeof file === "object"; })
		: [];
	if (!files.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	if (payload.truncated || payload.note === "overflow") {
		setNotice("The provider file list or aggregate patch text was truncated; only bounded results are shown.");
	}
	var additions = files.reduce(function (total, file) { return total + (finite(file.additions) ? file.additions : 0); }, 0);
	var deletions = files.reduce(function (total, file) { return total + (finite(file.deletions) ? file.deletions : 0); }, 0);
	appendMetric(files.length, "Files", "accent");
	appendMetric("+" + additions, "Additions", "success");
	appendMetric("−" + deletions, "Deletions", "error");
	var matched = files.filter(function (file) {
		return matchesValues([text(file.path), text(file.status), text(file.patch)], query);
	});
	if (!matched.length) {
		showEmpty("No matching files", "No file path, status or patch line matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection(
		"Changed files",
		query.trim() ? matched.length + " of " + files.length : String(files.length)
	);
	matched.forEach(function (file) {
		var status = text(file.status) || "changed";
		var card = makeCard(element("span", "app-name mono-wrap", text(file.path) || "Unknown path"), []);
		var badges = card.item.querySelector(".item-title");
		appendBadge(badges, status, status === "removed" ? "error" : status === "added" ? "success" : status === "renamed" ? "accent" : "warning");
		if (finite(file.additions) || finite(file.deletions)) {
			appendBadge(badges, "+" + (finite(file.additions) ? file.additions : 0) + " −" + (finite(file.deletions) ? file.deletions : 0), "");
		}
		if (text(file.patch)) card.main.appendChild(diffElement(file.patch, query));
		else card.main.appendChild(element("div", "item-sub muted-text", "No patch text returned for this file."));
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const providerChangeVersionsViewHtml = createAppView({
	title: "Provider change versions",
	eyebrow: "Change versions",
	heading: "Provider change versions",
	tool: "env_provider_change_versions",
	filterPlaceholder: "Filter commits",
	script: `${providerCommon}
view.emptyTitle = "No change commits";
view.emptyDetail = "The provider returned no commits or versions for this change.";

view.header = function (payload) {
	providerContext(payload, true);
	if (finite(payload.number)) appendContext("Change", "#" + payload.number, "Change number", false);
	var versions = Array.isArray(payload.versions) ? payload.versions : [];
	appendContext("Versions", String(versions.length), "Commits or versions in this change", false);
	setHeaderChip(versions.length > 0 ? "Versions" : "Empty", versions.length > 0 ? "accent" : "");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var versions = Array.isArray(payload.versions) ? payload.versions : [];
	setFooter(
		"Read-only change version list; at most 100 commits or versions are shown.",
		versions.length + (versions.length === 1 ? " version" : " versions")
	);
};

view.render = function (payload, query) {
	var versions = Array.isArray(payload.versions)
		? payload.versions.filter(function (version) { return version && typeof version === "object"; })
		: [];
	if (!versions.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	appendMetric(versions.length, "Versions", "accent");
	var matched = versions.filter(function (version) {
		return matchesValues([text(version.sha), text(version.message), text(version.author), formatWhen(version.date)], query);
	});
	if (!matched.length) {
		showEmpty("No matching commits", "No change commit matches “" + text(query).trim() + "”.");
		return;
	}
	var section = makeSection(
		"Commits",
		query.trim() ? matched.length + " of " + versions.length : String(versions.length)
	);
	matched.forEach(function (version) {
		var title = element("span", "app-name", text(version.message) || "(no message)");
		var card = makeCard(title, []);
		var badges = card.item.querySelector(".item-title");
		if (text(version.sha)) appendBadge(badges, shortSha(version.sha), "", text(version.sha));
		appendMetaRow(card.main, "Commit", [element("span", "mono", shortSha(version.sha) || "Not recorded")]);
		if (text(version.author)) appendMetaRow(card.main, "Author", [element("span", "mono", text(version.author))]);
		if (finite(version.date) || text(version.date)) appendMetaRow(card.main, "Date", [formatWhen(version.date) || text(version.date)]);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const providerIssuesViewHtml = createAppView({
	title: "Provider issues",
	eyebrow: "Issues",
	heading: "Provider issues",
	tool: "env_provider_issues",
	filterPlaceholder: "Filter issues",
	script: `${providerCommon}
view.emptyTitle = "No provider issues";
view.emptyDetail = "No issues were returned for this repository and state.";

view.header = function (payload) {
	providerContext(payload, true);
	var issues = Array.isArray(payload.issues) ? payload.issues : [];
	if (text(payload.state)) appendContext("State", text(payload.state), "State filter", false);
	appendContext("Issues", String(issues.length), "Returned issues", false);
	var open = issues.some(function (issue) { return text(issue.state).toLowerCase() === "open"; });
	setHeaderChip(issues.length > 0 ? (open ? "Open" : "Issues") : "None", issues.length > 0 ? "accent" : "");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var issues = Array.isArray(payload.issues) ? payload.issues : [];
	setFooter(
		"Read-only issue list; comments, labels and state changes use guarded provider write tools.",
		issues.length + (issues.length === 1 ? " issue" : " issues")
	);
};

view.render = function (payload, query) {
	var issues = Array.isArray(payload.issues)
		? payload.issues.filter(function (issue) { return issue && typeof issue === "object"; })
		: [];
	if (!issues.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var open = issues.filter(function (issue) { return text(issue.state).toLowerCase() === "open"; }).length;
	appendMetric(issues.length, "Issues", "accent");
	appendMetric(open, "Open", open > 0 ? "success" : "neutral");
	var matched = issues.filter(function (issue) {
		return matchesValues([text(issue.number), text(issue.title), text(issue.state), text(issue.author), Array.isArray(issue.labels) ? issue.labels.join(" ") : ""], query);
	});
	if (!matched.length) {
		showEmpty("No matching issues", "No issue matches “" + text(query).trim() + "”. Try a number, title, state, label or author.");
		return;
	}
	var section = makeSection(
		"Issues",
		query.trim() ? matched.length + " of " + issues.length : String(issues.length)
	);
	matched.forEach(function (issue) {
		var number = finite(issue.number) ? "#" + issue.number : "";
		var title = element("span", "app-name", ((number ? number + " " : "") + (text(issue.title) || "(no title)")).trim());
		var card = makeCard(title, []);
		var badges = card.item.querySelector(".item-title");
		if (text(issue.state)) appendBadge(badges, text(issue.state), itemStateTone(issue.state));
		if (text(issue.author)) appendBadge(badges, text(issue.author), "");
		if (Array.isArray(issue.labels)) issue.labels.forEach(function (label) { appendBadge(badges, text(label), "mauve"); });
		appendUrlRow(card.main, "URL", issue.url);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const providerIssueViewHtml = createAppView({
	title: "Provider issue",
	eyebrow: "Issue detail",
	heading: "Provider issue",
	tool: "env_provider_issue",
	script: `${providerCommon}
view.emptyTitle = "Issue unavailable";
view.emptyDetail = "Open env_provider_issue with a provider, repository and issue number.";

view.header = function (payload) {
	providerContext(payload, true);
	var issue = payload.issue && typeof payload.issue === "object" ? payload.issue : null;
	if (issue && text(issue.state)) appendContext("State", text(issue.state), "Issue state", false);
	if (finite(payload.number)) appendContext("Number", "#" + payload.number, "Issue number", false);
	setHeaderChip(issue ? text(issue.state) || "Issue" : "Unavailable", issue ? itemStateTone(issue.state) || "accent" : "warning");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var issue = payload.issue && typeof payload.issue === "object" ? payload.issue : null;
	setFooter(
		"Read-only issue detail; comments, labels and state changes use guarded provider write tools.",
		issue && Array.isArray(issue.labels) ? issue.labels.length + (issue.labels.length === 1 ? " label" : " labels") : "No issue"
	);
};

view.render = function (payload) {
	var issue = payload.issue && typeof payload.issue === "object" ? payload.issue : null;
	if (!issue) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	appendMetric(finite(issue.number) ? "#" + issue.number : "Issue", "Number", "accent");
	if (Array.isArray(issue.labels)) appendMetric(issue.labels.length, "Labels", "neutral");
	if (Array.isArray(issue.assignees)) appendMetric(issue.assignees.length, "Assignees", "neutral");
	var card = makeCard(text(issue.title) || "(no title)", []);
	var badges = card.item.querySelector(".item-title");
	if (finite(issue.number)) appendBadge(badges, "#" + issue.number, "");
	if (text(issue.state)) appendBadge(badges, text(issue.state), itemStateTone(issue.state));
	if (text(issue.author)) appendBadge(badges, text(issue.author), "");
	appendLabelRow(card.main, "Labels", issue.labels);
	appendLabelRow(card.main, "Assignees", issue.assignees);
	if (hasTimestamp(issue.createdAt)) appendMetaRow(card.main, "Created", [formatWhen(issue.createdAt)]);
	if (hasTimestamp(issue.updatedAt)) appendMetaRow(card.main, "Updated", [formatWhen(issue.updatedAt)]);
	appendUrlRow(card.main, "URL", issue.url);
	if (text(issue.body)) card.main.appendChild(element("pre", "body-text", text(issue.body)));
	var section = makeSection("Issue details", "");
	section.items.appendChild(card.item);
	els.content.appendChild(section.root);
};
`,
});

function discussionListView(options: {
	title: string;
	eyebrow: string;
	heading: string;
	tool: string;
	filterPlaceholder: string;
	listKey: "discussions" | "comments";
	label: string;
	emptyTitle: string;
	emptyDetail: string;
	footer: string;
}) {
	const listKey = options.listKey;
	return createAppView({
		title: options.title,
		eyebrow: options.eyebrow,
		heading: options.heading,
		tool: options.tool,
		filterPlaceholder: options.filterPlaceholder,
		script: `${providerCommon}
var LIST_KEY = "${listKey}";

view.emptyTitle = "${options.emptyTitle}";
view.emptyDetail = "${options.emptyDetail}";

view.header = function (payload) {
	providerContext(payload, true);
	if (finite(payload.number)) appendContext("Item", "#" + payload.number, "Change or issue number", false);
	var list = Array.isArray(payload[LIST_KEY]) ? payload[LIST_KEY] : [];
	appendContext("${options.label}", String(list.length), "Returned ${options.label.toLowerCase()}", false);
	var unresolved = list.filter(function (entry) { return entry && entry.resolved === false; }).length;
	setHeaderChip(
		unresolved > 0 ? "Open threads" : list.length > 0 ? "${options.label}" : "None",
		unresolved > 0 ? "warning" : list.length > 0 ? "accent" : ""
	);
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var list = Array.isArray(payload[LIST_KEY]) ? payload[LIST_KEY] : [];
	var resolved = list.filter(function (entry) { return entry && entry.resolved === true; }).length;
	setFooter(
		"${options.footer}",
		list.length + (list.length === 1 ? " ${options.label.toLowerCase().replace(/s$/, "")}" : " ${options.label.toLowerCase()}") +
			(resolved > 0 ? " · " + resolved + " resolved" : "")
	);
};

view.render = function (payload, query) {
	var list = Array.isArray(payload[LIST_KEY])
		? payload[LIST_KEY].filter(function (entry) { return entry && typeof entry === "object"; })
		: [];
	if (!list.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var resolved = list.filter(function (entry) { return entry.resolved === true; }).length;
	var unresolved = list.filter(function (entry) { return entry.resolved === false; }).length;
	appendMetric(list.length, "${options.label}", "accent");
	if (unresolved > 0) appendMetric(unresolved, "Unresolved", "warning");
	if (resolved > 0) appendMetric(resolved, "Resolved", "success");
	var matched = list.filter(function (entry) {
		return matchesValues([
			text(entry.id), text(entry.threadId), text(entry.author), text(entry.body),
			text(entry.url), formatWhen(entry.createdAt),
			entry.resolved === true ? "resolved" : entry.resolved === false ? "unresolved" : ""
		], query);
	});
	if (!matched.length) {
		showEmpty("No matching ${options.label.toLowerCase()}", "No entry matches “" + text(query).trim() + "”. Try an author, body, ID or resolution state.");
		return;
	}
	var section = makeSection(
		"${options.label}",
		query.trim() ? matched.length + " of " + list.length : String(list.length)
	);
	matched.forEach(function (entry) {
		var card = makeCard(text(entry.author) || "Unknown author", []);
		var badges = card.item.querySelector(".item-title");
		if (entry.resolved === true) appendBadge(badges, "resolved", "success");
		else if (entry.resolved === false) appendBadge(badges, "unresolved", "warning");
		if (text(entry.threadId)) appendBadge(badges, "thread " + shortSha(entry.threadId), "", text(entry.threadId));
		if (text(entry.createdAt)) {
			var when = formatWhen(entry.createdAt);
			if (when) appendBadge(badges, when, "");
		}
		if (text(entry.id)) {
			appendMetaRow(card.main, "ID", [element("span", "mono", text(entry.id))]);
		}
		if (text(entry.threadId)) {
			appendMetaRow(card.main, "Thread", [element("span", "mono-wrap", text(entry.threadId))]);
		}
		appendUrlRow(card.main, "URL", entry.url);
		card.main.appendChild(element("pre", "body-text", text(entry.body) || "No comment body recorded."));
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
	});
}

export const providerDiscussionsViewHtml = discussionListView({
	title: "Change discussions",
	eyebrow: "Discussions",
	heading: "Change discussions",
	tool: "env_provider_discussions",
	filterPlaceholder: "Filter discussions",
	listKey: "discussions",
	label: "Discussions",
	emptyTitle: "No discussions",
	emptyDetail:
		"The provider returned no review comments or discussion notes for this change.",
	footer:
		"Read-only change discussions; replies and resolution use guarded provider write tools.",
});

export const providerIssueCommentsViewHtml = discussionListView({
	title: "Issue comments",
	eyebrow: "Issue comments",
	heading: "Issue comments",
	tool: "env_provider_issue_comments",
	filterPlaceholder: "Filter comments",
	listKey: "comments",
	label: "Comments",
	emptyTitle: "No issue comments",
	emptyDetail: "The provider returned no comments or notes for this issue.",
	footer: "Read-only issue comments; replies use guarded provider write tools.",
});

export const providerPipelinesViewHtml = createAppView({
	title: "Provider pipelines",
	eyebrow: "Pipelines",
	heading: "Provider pipelines",
	tool: "env_provider_pipelines",
	filterPlaceholder: "Filter pipelines",
	script: `${providerCommon}
view.emptyTitle = "No pipelines";
view.emptyDetail = "No CI pipelines or workflow runs were returned for this repository.";

view.header = function (payload) {
	providerContext(payload, true);
	if (text(payload.ref)) appendContext("Ref", text(payload.ref), "Branch or ref filter", false);
	var pipelines = Array.isArray(payload.pipelines) ? payload.pipelines : [];
	appendContext("Pipelines", String(pipelines.length), "Recent pipelines", false);
	var failed = pipelines.some(function (pipeline) {
		return pipelineTone(pipeline.status) === "error" || pipelineTone(pipeline.conclusion) === "error";
	});
	var active = pipelines.some(function (pipeline) { return pipelineTone(pipeline.status) === "warning"; });
	setHeaderChip(
		failed ? "Failed" : active ? "Running" : pipelines.length > 0 ? "Pipelines" : "None",
		failed ? "error" : active ? "warning" : pipelines.length > 0 ? "accent" : ""
	);
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var pipelines = Array.isArray(payload.pipelines) ? payload.pipelines : [];
	setFooter(
		"Read-only pipeline list; retry and cancel use guarded provider write tools.",
		pipelines.length + (pipelines.length === 1 ? " pipeline" : " pipelines")
	);
};

view.render = function (payload, query) {
	var pipelines = Array.isArray(payload.pipelines)
		? payload.pipelines.filter(function (pipeline) { return pipeline && typeof pipeline === "object"; })
		: [];
	if (!pipelines.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var failed = pipelines.filter(function (pipeline) {
		return pipelineTone(pipeline.status) === "error" || pipelineTone(pipeline.conclusion) === "error";
	}).length;
	var active = pipelines.filter(function (pipeline) { return pipelineTone(pipeline.status) === "warning"; }).length;
	appendMetric(pipelines.length, "Pipelines", "accent");
	if (active > 0) appendMetric(active, "Active", "warning");
	if (failed > 0) appendMetric(failed, "Failed", "error");
	var matched = pipelines.filter(function (pipeline) {
		return matchesValues([text(pipeline.id), text(pipeline.name), text(pipeline.status), text(pipeline.conclusion), text(pipeline.ref), formatWhen(pipeline.updatedAt)], query);
	});
	if (!matched.length) {
		showEmpty("No matching pipelines", "No pipeline matches “" + text(query).trim() + "”. Try an ID, name, status or ref.");
		return;
	}
	var section = makeSection(
		"CI pipelines and workflow runs",
		query.trim() ? matched.length + " of " + pipelines.length : String(pipelines.length)
	);
	matched.forEach(function (pipeline) {
		var number = finite(pipeline.id) ? "#" + pipeline.id : "";
		var title = element("span", "app-name", ((number ? number + " " : "") + (text(pipeline.name) || "Pipeline")).trim());
		var card = makeCard(title, []);
		var badges = card.item.querySelector(".item-title");
		if (text(pipeline.status)) appendBadge(badges, text(pipeline.status), pipelineTone(pipeline.status));
		if (text(pipeline.conclusion) && text(pipeline.conclusion) !== text(pipeline.status)) {
			appendBadge(badges, text(pipeline.conclusion), pipelineTone(pipeline.conclusion));
		}
		if (text(pipeline.ref)) appendBadge(badges, text(pipeline.ref), "");
		if (hasTimestamp(pipeline.updatedAt)) {
			var when = formatWhen(pipeline.updatedAt);
			if (when) appendMetaRow(card.main, "Updated", [when]);
		}
		appendUrlRow(card.main, "URL", pipeline.url);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const providerJobsViewHtml = createAppView({
	title: "Provider pipeline jobs",
	eyebrow: "Jobs",
	heading: "Provider pipeline jobs",
	tool: "env_provider_jobs",
	filterPlaceholder: "Filter jobs",
	script: `${providerCommon}
view.emptyTitle = "No pipeline jobs";
view.emptyDetail = "The provider returned no jobs for this pipeline.";

view.header = function (payload) {
	providerContext(payload, true);
	if (finite(payload.pipeline)) appendContext("Pipeline", "#" + payload.pipeline, "Pipeline ID", false);
	var jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
	appendContext("Jobs", String(jobs.length), "Returned jobs", false);
	var failed = jobs.some(function (job) {
		return pipelineTone(job.status) === "error" || pipelineTone(job.conclusion) === "error";
	});
	var active = jobs.some(function (job) { return pipelineTone(job.status) === "warning"; });
	setHeaderChip(
		failed ? "Failed" : active ? "Running" : jobs.length > 0 ? "Jobs" : "None",
		failed ? "error" : active ? "warning" : jobs.length > 0 ? "accent" : ""
	);
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
	setFooter(
		"Read-only pipeline jobs; retrying a job uses the guarded provider write tool.",
		jobs.length + (jobs.length === 1 ? " job" : " jobs")
	);
};

view.render = function (payload, query) {
	var jobs = Array.isArray(payload.jobs)
		? payload.jobs.filter(function (job) { return job && typeof job === "object"; })
		: [];
	if (!jobs.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var failed = jobs.filter(function (job) {
		return pipelineTone(job.status) === "error" || pipelineTone(job.conclusion) === "error";
	}).length;
	var active = jobs.filter(function (job) { return pipelineTone(job.status) === "warning"; }).length;
	appendMetric(jobs.length, "Jobs", "accent");
	if (active > 0) appendMetric(active, "Active", "warning");
	if (failed > 0) appendMetric(failed, "Failed", "error");
	var matched = jobs.filter(function (job) {
		return matchesValues([text(job.id), text(job.name), text(job.status), text(job.conclusion), text(job.stage)], query);
	});
	if (!matched.length) {
		showEmpty("No matching jobs", "No job matches “" + text(query).trim() + "”. Try an ID, name, stage or status.");
		return;
	}
	var section = makeSection(
		"Pipeline jobs",
		query.trim() ? matched.length + " of " + jobs.length : String(jobs.length)
	);
	matched.forEach(function (job) {
		var number = finite(job.id) ? "#" + job.id : "";
		var title = element("span", "app-name", ((number ? number + " " : "") + (text(job.name) || "Job")).trim());
		var card = makeCard(title, []);
		var badges = card.item.querySelector(".item-title");
		if (text(job.status)) appendBadge(badges, text(job.status), pipelineTone(job.status));
		if (text(job.conclusion) && text(job.conclusion) !== text(job.status)) {
			appendBadge(badges, text(job.conclusion), pipelineTone(job.conclusion));
		}
		if (text(job.stage)) appendBadge(badges, text(job.stage), "");
		if (finite(job.id)) appendMetaRow(card.main, "Job ID", [element("span", "mono", String(job.id))]);
		appendUrlRow(card.main, "URL", job.url);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const providerJobLogsViewHtml = createAppView({
	title: "Provider job logs",
	eyebrow: "Job logs",
	heading: "Provider job logs",
	tool: "env_provider_job_logs",
	filterPlaceholder: "Filter log lines",
	script: `${providerCommon}
view.emptyTitle = "No job logs";
view.emptyDetail = "The provider returned no log output for this job.";

view.header = function (payload) {
	providerContext(payload, true);
	if (finite(payload.job)) appendContext("Job", "#" + payload.job, "Job ID", false);
	setHeaderChip(payload.truncated ? "Truncated" : "Logs", payload.truncated ? "warning" : "accent");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var lines = text(payload.output) ? text(payload.output).split("\\n").length : 0;
	setFooter(
		"Read-only job logs; at most 64 KiB of redacted output is shown.",
		lines + (lines === 1 ? " line" : " lines") + (payload.truncated ? " · truncated" : "")
	);
};

view.render = function (payload, query) {
	if (!text(payload.output).trim()) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	if (payload.truncated) setNotice("Job log output is bounded and may be truncated; only the requested tail is shown.");
	var section = makeSection("Job logs", "");
	section.items.appendChild(codeElement(payload.output, query));
	els.content.appendChild(section.root);
};
`,
});

export const providerWritesViewHtml = createAppView({
	title: "Provider write receipts",
	eyebrow: "Write receipts",
	heading: "Provider write receipts",
	tool: "env_provider_writes",
	filterPlaceholder: "Filter receipts",
	script: `${providerCommon}
view.emptyTitle = "No provider write receipts";
view.emptyDetail = "No guarded provider write action has been attempted in this server session.";

function receiptTone(state) {
	var value = text(state).toLowerCase();
	if (value === "completed") return "success";
	if (value === "failed") return "error";
	if (value === "attempting") return "warning";
	return "";
}

view.header = function (payload) {
	var writes = Array.isArray(payload.writes) ? payload.writes : [];
	var failed = writes.filter(function (write) { return text(write.state) === "failed"; }).length;
	appendContext("Receipts", String(writes.length), "Retained write receipts", true);
	if (failed > 0) appendContext("Failed", String(failed), "Failed write attempts", false);
	setHeaderChip(failed > 0 ? "Failed" : writes.length > 0 ? "Receipts" : "None", failed > 0 ? "error" : writes.length > 0 ? "accent" : "");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var writes = Array.isArray(payload.writes) ? payload.writes : [];
	setFooter(
		"Read-only write receipt history; this view never retries or repeats a provider write.",
		writes.length + (writes.length === 1 ? " receipt" : " receipts")
	);
};

view.render = function (payload, query) {
	var writes = Array.isArray(payload.writes)
		? payload.writes.filter(function (write) { return write && typeof write === "object"; })
		: [];
	if (!writes.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var completed = writes.filter(function (write) { return text(write.state) === "completed"; }).length;
	var failed = writes.filter(function (write) { return text(write.state) === "failed"; }).length;
	appendMetric(writes.length, "Receipts", "accent");
	appendMetric(completed, "Completed", completed > 0 ? "success" : "neutral");
	appendMetric(failed, "Failed", failed > 0 ? "error" : "neutral");
	var matched = writes.filter(function (write) {
		return matchesValues([
			text(write.requestId), text(write.provider), text(write.action), text(write.target),
			text(write.digest), text(write.state), text(write.error)
		], query);
	});
	if (!matched.length) {
		showEmpty("No matching receipts", "No receipt matches “" + text(query).trim() + "”. Try an action, provider, target, state or request ID.");
		return;
	}
	var section = makeSection(
		"Recent write receipts",
		query.trim() ? matched.length + " of " + writes.length : String(writes.length)
	);
	matched.forEach(function (write) {
		var card = makeCard(text(write.action) || "write", []);
		var badges = card.item.querySelector(".item-title");
		if (text(write.state)) appendBadge(badges, text(write.state), receiptTone(write.state));
		if (text(write.provider)) appendBadge(badges, text(write.provider), "");
		if (text(write.target)) appendBadge(badges, text(write.target), "");
		appendMetaRow(card.main, "Request", [element("span", "mono-wrap", text(write.requestId) || "Not recorded")]);
		if (text(write.digest)) {
			var digest = idSpan(write.digest, "", "mono");
			if (digest) appendMetaRow(card.main, "Digest", [digest]);
		}
		if (finite(write.createdAt)) appendMetaRow(card.main, "Created", [formatWhen(write.createdAt)]);
		if (finite(write.updatedAt)) appendMetaRow(card.main, "Updated", [formatWhen(write.updatedAt)]);
		if (text(write.error)) appendMetaRow(card.main, "Error", [element("span", "mono", text(write.error))]);
		if (write.result && typeof write.result === "object") {
			var serialized = "";
			try { serialized = JSON.stringify(write.result); } catch (error) { serialized = ""; }
			if (serialized) {
				if (serialized.length > 1600) serialized = serialized.slice(0, 1600) + "…";
				appendMetaRow(card.main, "Result", [element("span", "mono-wrap", serialized)]);
			}
		}
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});
