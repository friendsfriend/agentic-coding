import { type AppViewOptions, createAppView } from "./view-kit.ts";

const gitCss = `
.git-list,
.git-tree {
	display: flex;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
}
.git-row,
.git-entry,
.git-folder > summary {
	min-width: 0;
	padding: 4px 6px;
	border-radius: 4px;
	font-size: 12px;
	line-height: 17px;
}
.git-row {
	display: flex;
	align-items: center;
	gap: 6px;
}
.git-entry {
	display: flex;
	flex-direction: column;
	gap: 1px;
}
.git-entry-line {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	min-width: 0;
}
.git-entry-sub {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 2px 8px;
	min-width: 0;
	padding-left: 18px;
	color: var(--text-weak);
	font-size: 11px;
	line-height: 15px;
}
.git-row:hover,
.git-entry:hover,
.git-folder > summary:hover {
	background: var(--surface-hover);
}
.git-folder {
	display: block;
}
.git-folder > summary {
	display: flex;
	align-items: center;
	gap: 6px;
	list-style: none;
	cursor: pointer;
}
.git-folder > summary::-webkit-details-marker {
	display: none;
}
.git-folder-glyph {
	flex-shrink: 0;
	width: 12px;
	text-align: center;
	color: var(--text-weaker);
	font-size: 10px;
	transition: transform 120ms ease;
}
.git-folder:not([open]) > summary .git-folder-glyph {
	transform: rotate(-90deg);
}
.git-folder-children {
	display: flex;
	flex-direction: column;
	gap: 1px;
	margin-left: 12px;
	padding-left: 2px;
	border-left: 1px solid var(--border-weak);
}
.git-folder-count {
	flex-shrink: 0;
	color: var(--text-weaker);
	font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
	font-size: 10px;
	line-height: 15px;
}
.git-primary {
	min-width: 0;
	flex: 1 1 auto;
	color: var(--text-base);
	overflow-wrap: anywhere;
}
.git-fixed {
	min-width: 0;
	max-width: 100%;
	flex: 0 0 auto;
	color: var(--text-base);
	overflow-wrap: anywhere;
}
.git-secondary {
	min-width: 0;
	flex: 1 1 auto;
	color: var(--text-weak);
	font-size: 11px;
	line-height: 15px;
	overflow-wrap: anywhere;
}
.git-dim {
	min-width: 0;
	max-width: 100%;
	flex: 0 1 auto;
	color: var(--text-weaker);
	font-size: 11px;
	line-height: 15px;
	overflow-wrap: anywhere;
}
.git-glyph {
	flex-shrink: 0;
	width: 12px;
	text-align: center;
	font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
	font-size: 11px;
	font-weight: 600;
}
.git-stat {
	flex-shrink: 0;
	font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
	font-size: 11px;
	font-weight: 500;
	font-variant-numeric: tabular-nums;
}
.git-label {
	display: inline-flex;
	align-items: center;
	flex-shrink: 0;
	padding: 0 5px;
	border: 0;
	border-radius: 4px;
	background: var(--surface-2);
	color: var(--text-weak);
	font-size: 10px;
	font-weight: 500;
	line-height: 16px;
	white-space: nowrap;
}
.git-label.git-tone-success {
	color: var(--status-success);
	background: var(--status-success-bg);
}
.git-label.git-tone-error {
	color: var(--status-danger);
	background: var(--status-danger-bg);
}
.git-label.git-tone-warning {
	color: var(--status-warning);
	background: var(--status-warning-bg);
}
.git-label.git-tone-info {
	color: var(--accent);
	background: var(--accent-subtle);
}
.git-label.git-tone-muted {
	color: var(--text-weak);
	background: var(--surface-2);
}
.git-tone-success {
	color: var(--status-success);
}
.git-tone-error {
	color: var(--status-danger);
}
.git-tone-warning {
	color: var(--status-warning);
}
.git-tone-info {
	color: var(--accent);
}
.git-tone-muted {
	color: var(--text-weaker);
}
.git-diff-head {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	min-width: 0;
	padding: 4px 6px;
	border-radius: 4px;
	font-size: 12px;
	line-height: 17px;
}
.git-meta-row {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 2px 8px;
	min-width: 0;
	padding: 3px 6px;
	border-radius: 4px;
	color: var(--text-weak);
	font-size: 11px;
	line-height: 15px;
}
.git-status-text {
	margin: 0;
	padding: 3px 6px;
	color: var(--text-weak);
	font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
	font-size: 11px;
	line-height: 16px;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}

.git-row-action {
	width: 100%;
	height: auto;
	padding: 4px 6px;
	border: 0;
	border-radius: 4px;
	background: transparent;
	color: inherit;
	font: inherit;
	text-align: left;
	cursor: pointer;
}
.git-row-action:hover:not(:disabled) {
	background: var(--surface-hover);
	color: inherit;
}
.git-row-action:focus-visible {
	outline: 2px solid var(--accent);
	outline-offset: -2px;
}
.git-child {
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
}
.git-child-head {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	min-width: 0;
}
.git-child-back {
	flex-shrink: 0;
	height: 22px;
	padding: 0 6px;
}
.git-child .code-block.diff {
	max-height: 240px;
	overflow: auto;
}
.git-child-status {
	padding: 4px 6px;
	color: var(--text-weak);
	font-size: 11px;
	line-height: 15px;
	overflow-wrap: anywhere;
}
.git-child-error {
	padding: 5px 8px;
	border: 1px solid var(--status-danger);
	border-radius: 4px;
	background: var(--status-danger-bg);
	color: var(--status-danger);
	font-size: 11px;
	line-height: 16px;
	overflow-wrap: anywhere;
}

`;

function createGitAppView(options: Omit<AppViewOptions, "extraCss">): string {
	return createAppView({ ...options, extraCss: gitCss });
}

const gitCommon = `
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

function renderRepoContext(repository, primary) {
	var repo = text(repository);
	if (!repo) return;
	appendContext("Repository", shortId(repo.replace(/^[/]+/, "")) || repo, repo, primary !== false);
}

function gitKindGlyph(kind) {
	if (kind === "added" || kind === "untracked") return "A";
	if (kind === "deleted") return "D";
	if (kind === "renamed") return "R";
	if (kind === "copied") return "C";
	if (kind === "conflicted") return "U";
	return "M";
}

function gitKindTone(kind) {
	if (kind === "added" || kind === "untracked") return "success";
	if (kind === "deleted" || kind === "conflicted") return "error";
	if (kind === "renamed" || kind === "copied") return "info";
	return "warning";
}

function changeDiffSide(change) {
	if (!change) return "all";
	if (change.staged && !change.worktree) return "staged";
	if (!change.staged && change.worktree) return "worktree";
	return "all";
}

function extractFileDiff(diff, path) {
	var raw = text(diff);
	var requested = text(path);
	if (!raw || !requested) return "";

	function unquote(value) {
		var token = text(value);
		if (
			token.length < 2 ||
			token.charAt(0) !== '"' ||
			token.charAt(token.length - 1) !== '"'
		) {
			return token;
		}
		var body = token.slice(1, -1);
		var decoded = "";
		var encoded = "";
		function flush() {
			if (!encoded) return;
			try {
				decoded += decodeURIComponent(encoded);
			} catch (_) {
				decoded += encoded;
			}
			encoded = "";
		}
		for (var index = 0; index < body.length; index += 1) {
			var char = body.charAt(index);
			if (char.charCodeAt(0) === 92) {
				var next = body.charAt(index + 1);
				if (next >= "0" && next <= "7") {
					var octal = next;
					while (
						octal.length < 3 &&
						index + 1 + octal.length < body.length &&
						body.charAt(index + 1 + octal.length) >= "0" &&
						body.charAt(index + 1 + octal.length) <= "7"
					) {
						octal += body.charAt(index + 1 + octal.length);
					}
					var byteValue = parseInt(octal, 8);
					encoded += "%" + (byteValue < 16 ? "0" : "") + byteValue.toString(16);
					index += octal.length;
				} else {
					flush();
					index += 1;
					if (next === "n") decoded += String.fromCharCode(10);
					else if (next === "t") decoded += String.fromCharCode(9);
					else if (next === "r") decoded += String.fromCharCode(13);
					else if (next === "b") decoded += String.fromCharCode(8);
					else if (next === "f") decoded += String.fromCharCode(12);
					else if (next === "v") decoded += String.fromCharCode(11);
					else decoded += next;
				}
			} else {
				flush();
				decoded += char;
			}
		}
		flush();
		return decoded;
	}

	function readQuotedToken(value, start) {
		var index = start + 1;
		while (index < value.length) {
			if (value.charCodeAt(index) === 92) {
				index += 2;
				continue;
			}
			if (value.charAt(index) === '"') {
				index += 1;
				return { token: value.slice(start, index), end: index };
			}
			index += 1;
		}
		return { token: value.slice(start), end: value.length };
	}

	function parseHeader(header) {
		var combinedPrefixes = ["diff --cc ", "diff --combined "];
		for (var prefixIndex = 0; prefixIndex < combinedPrefixes.length; prefixIndex += 1) {
			if (header.indexOf(combinedPrefixes[prefixIndex]) === 0) {
				var combined = unquote(
					header.slice(combinedPrefixes[prefixIndex].length)
				);
				return { oldPath: combined, newPath: combined };
			}
		}
		if (header.indexOf("diff --git ") !== 0) return null;
		var rest = header.slice("diff --git ".length);
		var oldRaw = "";
		var newRaw = "";
		if (rest.charAt(0) === '"') {
			var first = readQuotedToken(rest, 0);
			oldRaw = first.token;
			var remainder = rest.slice(first.end);
			var offset = 0;
			while (offset < remainder.length && remainder.charAt(offset) === " ") {
				offset += 1;
			}
			remainder = remainder.slice(offset);
			newRaw =
				remainder.charAt(0) === '"'
					? readQuotedToken(remainder, 0).token
					: remainder;
		} else {
			var quotedIndex = rest.lastIndexOf(' "b/');
			if (quotedIndex !== -1) {
				oldRaw = rest.slice(0, quotedIndex);
				newRaw = readQuotedToken(rest, quotedIndex + 1).token;
			} else {
				var plainIndex = rest.lastIndexOf(" b/");
				if (plainIndex === -1) return null;
				oldRaw = rest.slice(0, plainIndex);
				newRaw = rest.slice(plainIndex + 1);
			}
		}
		var oldDecoded = unquote(oldRaw);
		var newDecoded = unquote(newRaw);
		return {
			oldPath: oldDecoded.indexOf("a/") === 0 ? oldDecoded.slice(2) : oldDecoded,
			newPath: newDecoded.indexOf("b/") === 0 ? newDecoded.slice(2) : newDecoded
		};
	}

	function commitTarget(value) {
		var candidate = text(value);
		var arrowIndex = candidate.indexOf(" => ");
		if (arrowIndex !== -1) {
			var openBrace = candidate.lastIndexOf("{", arrowIndex);
			var closeBrace = candidate.indexOf("}", arrowIndex);
			if (openBrace !== -1 && closeBrace !== -1) {
				return (
					unquote(candidate.slice(0, openBrace)) +
					unquote(candidate.slice(arrowIndex + 4, closeBrace)) +
					unquote(candidate.slice(closeBrace + 1))
				);
			}
			return unquote(candidate.slice(arrowIndex + 4));
		}
		return unquote(candidate);
	}

	var candidates = [requested];
	var unquoted = unquote(requested);
	if (candidates.indexOf(unquoted) === -1) candidates.push(unquoted);
	var target = commitTarget(requested);
	if (target && candidates.indexOf(target) === -1) candidates.push(target);

	var lines = raw.split("\\n");
	var sections = [];
	var current = null;
	lines.forEach(function (line) {
		if (
			line.indexOf("diff --git ") === 0 ||
			line.indexOf("diff --cc ") === 0 ||
			line.indexOf("diff --combined ") === 0
		) {
			if (current) sections.push(current);
			current = [line];
		} else if (current) {
			current.push(line);
		}
	});
	if (current) sections.push(current);

	for (var index = 0; index < sections.length; index += 1) {
		var section = sections[index];
		var parsed = parseHeader(section[0] || "");
		if (!parsed) continue;
		for (
			var candidateIndex = 0;
			candidateIndex < candidates.length;
			candidateIndex += 1
		) {
			var candidate = candidates[candidateIndex];
			if (parsed.newPath === candidate || parsed.oldPath === candidate) {
				return section.join("\\n");
			}
		}
	}
	return "";
}
function gitDiffChild(options) {
	var child = element("div", "git-child");
	var head = element("div", "git-child-head");
	var back = element("button", "git-child-back", "\u2190 Back");
	back.type = "button";
	back.setAttribute("aria-label", options.backLabel);
	back.title = options.backLabel;
	back.addEventListener("click", options.onBack);
	head.appendChild(back);
	head.appendChild(element("span", "git-primary mono", options.path));
	(options.labels || []).forEach(function (label) {
		if (!label || !text(label[0])) return;
		gitLabel(head, label[0], label[1], label[2]);
	});
	appendLineStats(head, options.additions, options.deletions);
	child.appendChild(head);
	if (options.status === "loading") {
		var loading = element("div", "git-child-status", "Loading diff\u2026");
		loading.setAttribute("role", "status");
		child.appendChild(loading);
	} else if (options.status === "error") {
		child.appendChild(
			element("div", "git-child-error", options.error || "Could not load diff.")
		);
	} else if (text(options.diff)) {
		child.appendChild(diffElement(options.diff, options.query));
	} else {
		child.appendChild(
			element(
				"div",
				"git-child-status",
				options.emptyText || "No diff recorded for this file."
			)
		);
	}
	return child;
}

function gitLabel(parent, label, tone, title) {
	var value = text(label);
	if (!value) return null;
	var node = element(
		"span",
		"git-label" + (tone ? " git-tone-" + tone : ""),
		value
	);
	if (title) node.title = text(title);
	parent.appendChild(node);
	return node;
}

function appendCountToken(parent, value, tone, visible) {
	if (!visible) return null;
	var node = element(
		"span",
		"git-stat" + (tone ? " git-tone-" + tone : ""),
		value
	);
	parent.appendChild(node);
	return node;
}

function appendLineStats(parent, additions, deletions) {
	if (finite(additions)) {
		parent.appendChild(
			element("span", "git-stat git-tone-success", "+" + additions)
		);
	}
	if (finite(deletions)) {
		parent.appendChild(
			element("span", "git-stat git-tone-error", "-" + deletions)
		);
	}
}

function appendRefLabels(parent, refs) {
	if (!Array.isArray(refs)) return;
	refs.forEach(function (ref) {
		var value = text(ref);
		if (!value) return;
		var tone =
			value.indexOf("HEAD") === 0
				? "success"
				: value.indexOf("tag:") === 0
					? "warning"
					: "info";
		gitLabel(parent, value, tone, "Ref pointing at this commit");
	});
}

function buildGitTree(items, pathOf) {
	var root = { name: "", path: "", folders: [], files: [] };
	(items || []).forEach(function (item) {
		var raw = text(pathOf(item));
		var parts = raw.split("/").filter(function (part) {
			return part.length > 0;
		});
		if (!parts.length) return;
		var node = root;
		var prefix = "";
		for (var index = 0; index < parts.length - 1; index += 1) {
			prefix = prefix ? prefix + "/" + parts[index] : parts[index];
			var folder = null;
			for (var i = 0; i < node.folders.length; i += 1) {
				if (node.folders[i].path === prefix) {
					folder = node.folders[i];
					break;
				}
			}
			if (!folder) {
				folder = {
					name: parts[index],
					path: prefix,
					folders: [],
					files: []
				};
				node.folders.push(folder);
			}
			node = folder;
		}
		node.files.push({
			name: parts[parts.length - 1],
			path: raw,
			item: item
		});
	});
	return root;
}

function gitTreeCount(node) {
	var count = node.files.length;
	node.folders.forEach(function (folder) {
		count += gitTreeCount(folder);
	});
	return count;
}

function gitTreeItems(node) {
	var result = [];
	node.files.forEach(function (file) {
		result.push(file.item);
	});
	node.folders.forEach(function (folder) {
		result = result.concat(gitTreeItems(folder));
	});
	return result;
}

function appendGitTree(parent, node, renderFile, renderFolderMeta) {
	node.folders
		.slice()
		.sort(function (a, b) {
			return a.name.localeCompare(b.name);
		})
		.forEach(function (folder) {
			var details = element("details", "git-folder");
			details.open = true;
			var summary = element("summary", "");
			summary.appendChild(element("span", "git-folder-glyph", "\u25be"));
			summary.appendChild(element("span", "git-primary", folder.name + "/"));
			summary.appendChild(
				element("span", "git-folder-count", String(gitTreeCount(folder)))
			);
			if (typeof renderFolderMeta === "function") {
				renderFolderMeta(summary, folder);
			}
			details.appendChild(summary);
			var children = element("div", "git-folder-children");
			appendGitTree(children, folder, renderFile, renderFolderMeta);
			details.appendChild(children);
			parent.appendChild(details);
		});
	node.files
		.slice()
		.sort(function (a, b) {
			return a.name.localeCompare(b.name);
		})
		.forEach(function (file) {
			parent.appendChild(renderFile(file.item, file.name, file.path));
		});
}

function appendCommitEntry(parent, commit, badges) {
	var entry = element("article", "git-entry");
	var line = element("div", "git-entry-line");
	var sha = element(
		"span",
		"git-fixed mono git-tone-info",
		text(commit.shortSha) || shortSha(commit.sha) || "commit"
	);
	if (text(commit.sha)) sha.title = text(commit.sha);
	line.appendChild(sha);
	line.appendChild(
		element(
			"span",
			"git-primary",
			text(commit.subject) || "(no subject)"
		)
	);
	appendRefLabels(line, commit.refs);
	(badges || []).forEach(function (badge) {
		if (Array.isArray(badge)) gitLabel(line, badge[0], badge[1], badge[2]);
		else if (badge) gitLabel(line, badge, "");
	});
	entry.appendChild(line);
	var sub = element("div", "git-entry-sub");
	if (text(commit.author)) sub.appendChild(element("span", "", text(commit.author)));
	var when = formatWhen(commit.date);
	if (when) sub.appendChild(element("span", "", when));
	if (Array.isArray(commit.parents) && commit.parents.length) {
		sub.appendChild(
			element(
				"span",
				"mono",
				"parents " + commit.parents.map(shortSha).join(" ")
			)
		);
	}
	if (sub.childNodes.length) entry.appendChild(sub);
	parent.appendChild(entry);
	return entry;
}

function appendCherryEntry(parent, commit, glyph, glyphTone, subjectTone, badges) {
	var entry = element("article", "git-entry");
	var line = element("div", "git-entry-line");
	line.appendChild(
		element("span", "git-glyph git-tone-" + glyphTone, glyph)
	);
	var sha = element(
		"span",
		"git-fixed mono git-tone-info",
		text(commit.shortSha) || shortSha(commit.sha) || "commit"
	);
	if (text(commit.sha)) sha.title = text(commit.sha);
	line.appendChild(sha);
	line.appendChild(
		element(
			"span",
			"git-primary" + (subjectTone ? " git-tone-" + subjectTone : ""),
			text(commit.subject) || "(no subject)"
		)
	);
	(badges || []).forEach(function (badge) {
		if (Array.isArray(badge)) gitLabel(line, badge[0], badge[1], badge[2]);
		else if (badge) gitLabel(line, badge, "");
	});
	entry.appendChild(line);
	var sub = element("div", "git-entry-sub");
	if (text(commit.author)) sub.appendChild(element("span", "", text(commit.author)));
	var when = formatWhen(commit.date);
	if (when) sub.appendChild(element("span", "", when));
	if (sub.childNodes.length) entry.appendChild(sub);
	parent.appendChild(entry);
	return entry;
}
`;

function gitScript(script: string) {
	return `${gitCommon}\n${script.trim()}`;
}

export const gitStatusViewHtml = createGitAppView({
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
		showEmpty("No matching repositories", "No repository matches \u201c" + text(query).trim() + "\u201d.");
		return;
	}
	var section = makeSection(
		"Authorized repositories",
		query.trim() ? matched.length + " of " + repos.length : repos.length + (repos.length === 1 ? " repository" : " repositories")
	);
	var list = element("div", "git-list");
	matched.forEach(function (repo) {
		var state = text(repo.state) || "unknown";
		var stateTone = state === "clean" ? "success" : state === "dirty" ? "warning" : "error";
		var entry = element("article", "git-entry");
		var line = element("div", "git-entry-line");
		var repoName = element("span", "git-primary mono", text(repo.repository) || "Unknown repository");
		line.appendChild(repoName);
		if (text(repo.branch)) line.appendChild(element("span", "git-dim mono", text(repo.branch)));
		if (repo.detached) gitLabel(line, "detached", "warning", "Detached HEAD");
		if (finite(repo.ahead) && repo.ahead > 0) appendCountToken(line, "\u2191" + repo.ahead, "success", true);
		if (finite(repo.behind) && repo.behind > 0) appendCountToken(line, "\u2193" + repo.behind, "warning", true);
		appendCountToken(line, "~" + (finite(repo.modified) ? repo.modified : 0), "warning", finite(repo.modified) && repo.modified > 0);
		appendCountToken(line, "+" + (finite(repo.added) ? repo.added : 0), "success", finite(repo.added) && repo.added > 0);
		appendCountToken(line, "-" + (finite(repo.deleted) ? repo.deleted : 0), "error", finite(repo.deleted) && repo.deleted > 0);
		gitLabel(line, state, stateTone, "Repository status");
		entry.appendChild(line);
		var sub = element("div", "git-entry-sub");
		var head = text(repo.head);
		if (head) {
			var headNode = element("span", "mono", "HEAD " + shortSha(head));
			headNode.title = head;
			sub.appendChild(headNode);
		}
		if (text(repo.upstream)) sub.appendChild(element("span", "mono", "upstream " + text(repo.upstream)));
		if (finite(repo.changed)) sub.appendChild(element("span", "", repo.changed + " changed"));
		if (text(repo.reason)) sub.appendChild(element("span", "git-tone-error", text(repo.reason)));
		if (sub.childNodes.length) entry.appendChild(sub);
		list.appendChild(entry);
	});
	section.items.appendChild(list);
	els.content.appendChild(section.root);
};
`),
});

export const gitChangesViewHtml = createGitAppView({
	title: "Repository changes",
	eyebrow: "Git changes",
	heading: "Repository changes",
	tool: "env_git_changes",
	filterPlaceholder: "Filter changed paths",
	script: gitScript(`
view.emptyTitle = "No repository changes";
view.emptyDetail = "The worktree and index are clean for this repository.";

var changesChild = null;
var changesChildSeq = 0;

function closeChangesChild() {
	changesChild = null;
	changesChildSeq += 1;
	renderAll();
}

function openChangesChild(repository, change, source) {
	if (!change || !text(change.path)) return;
	var side = changeDiffSide(change);
	var seq = changesChildSeq + 1;
	changesChildSeq = seq;
	var input = inputObject(state.input) || {};
	var args = {
		repository: repository,
		path: text(change.path),
		side: side
	};
	if (input.session === true) args.session = true;
	changesChild = {
		path: text(change.path),
		side: side,
		source: source,
		status: "loading",
		diff: "",
		error: ""
	};
	renderAll();
	request("tools/call", { name: "env_git_diff", arguments: args })
		.then(function (result) {
			if (seq !== changesChildSeq || !changesChild) return;
			var payload = payloadFrom(result);
			if (!payload || typeof payload !== "object") {
				throw new Error(
					"The environment server returned unreadable diff data."
				);
			}
			changesChild.status = "ready";
			changesChild.payload = payload;
			renderAll();
		})
		.catch(function (error) {
			if (seq !== changesChildSeq || !changesChild) return;
			changesChild.status = "error";
			changesChild.error =
				error && error.message ? error.message : String(error);
			renderAll();
		});
}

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
			(payload.truncated ? " \u00b7 truncated" : "")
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
	var activeChange = null;
	if (changesChild) {
		for (var changeIndex = 0; changeIndex < changes.length; changeIndex += 1) {
			if (text(changes[changeIndex].path) === changesChild.path) {
				activeChange = changes[changeIndex];
				break;
			}
		}
		if (
			!activeChange ||
			(changesChild && changesChild.source !== payload)
		) {
			changesChild = null;
			changesChildSeq += 1;
			activeChange = null;
		}
	}
	if (!changesChild && !matched.length) {
		showEmpty("No matching changes", "No changed path matches \u201c" + text(query).trim() + "\u201d.");
		return;
	}
	var section = makeSection(
		"Changed paths",
		query.trim() ? matched.length + " of " + changes.length : changes.length + (changes.length === 1 ? " path" : " paths")
	);
	if (changesChild && activeChange) {
		var childChange = activeChange;
		var labels = [];
		if (childChange.staged) labels.push(["staged", "success", "Staged in the index"]);
		if (childChange.worktree) labels.push(["worktree", "warning", "Unstaged worktree changes"]);
		if (!childChange.staged && !childChange.worktree)
			labels.push([changeDiffSide(childChange), "info", "Diff scope"]);
		var diff = "";
		var emptyText = "No diff recorded for this file.";
		if (changesChild.status === "ready" && changesChild.payload) {
			var diffPayload = changesChild.payload;
			if (diffPayload.binary) labels.push(["binary", "warning", "Binary file"]);
			if (diffPayload.truncated) labels.push(["truncated", "warning", "Diff bounded by the server"]);
			diff = text(diffPayload.diff);
			if (!diff) {
				if (text(diffPayload.note)) emptyText = noteText(diffPayload.note);
				else if (diffPayload.binary) emptyText = "Binary file; no text diff recorded.";
			}
		}
		section.items.appendChild(
			gitDiffChild({
				backLabel: "Back to changed paths",
				onBack: closeChangesChild,
				path: text(childChange.path),
				labels: labels,
				additions: childChange.additions,
				deletions: childChange.deletions,
				status: changesChild.status,
				error: changesChild.error,
				diff: diff,
				query: query,
				emptyText: emptyText
			})
		);
	} else {
		var tree = element("div", "git-tree");
		var root = buildGitTree(matched, function (change) { return text(change.path); });
		appendGitTree(
			tree,
			root,
			function (change, name, path) {
				var kind = text(change.kind) || "changed";
				var row = element("button", "git-row git-row-action");
				row.type = "button";
				row.setAttribute("aria-label", "Show diff for " + path);
				row.addEventListener("click", function () {
					openChangesChild(text(payload.repository), change, payload);
				});
				var glyph = element(
					"span",
					"git-glyph git-tone-" + gitKindTone(kind),
					gitKindGlyph(kind)
				);
				glyph.title = kind;
				row.appendChild(glyph);
				row.appendChild(element("span", "git-primary", name || path));
				if (text(change.originalPath)) {
					row.appendChild(
						element("span", "git-dim mono", "\u2190 " + text(change.originalPath))
					);
				}
				appendLineStats(row, change.additions, change.deletions);
				if (change.staged) gitLabel(row, "staged", "success", "Staged in the index");
				row.title = "Show diff for " + path;
				return row;
			},
			function (summary, folder) {
				var counts = { modified: 0, added: 0, deleted: 0, conflicted: 0 };
				gitTreeItems(folder).forEach(function (change) {
					var kind = text(change.kind);
					if (kind === "added" || kind === "untracked") counts.added += 1;
					else if (kind === "deleted") counts.deleted += 1;
					else if (kind === "conflicted") counts.conflicted += 1;
					else counts.modified += 1;
				});
				appendCountToken(summary, "~" + counts.modified, "warning", counts.modified > 0);
				appendCountToken(summary, "+" + counts.added, "success", counts.added > 0);
				appendCountToken(summary, "-" + counts.deleted, "error", counts.deleted > 0);
				appendCountToken(summary, "!" + counts.conflicted, "error", counts.conflicted > 0);
			}
		);
		section.items.appendChild(tree);
	}
	els.content.appendChild(section.root);
};
`),
});

export const gitDiffViewHtml = createGitAppView({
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
			(payload.truncated ? " \u00b7 truncated" : "")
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
	var section = makeSection("Unified diff", "");
	var head = element("div", "git-diff-head");
	head.appendChild(element("span", "git-primary mono", text(payload.path) || "diff"));
	gitLabel(head, capitalize(text(payload.side) || "all"), "info", "Diff scope");
	if (payload.truncated) gitLabel(head, "truncated", "warning", "Diff bounded by the server");
	section.items.appendChild(head);
	section.items.appendChild(diffElement(payload.diff, query));
	els.content.appendChild(section.root);
};
`),
});

export const gitBranchesViewHtml = createGitAppView({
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
		branches.length + " local \u00b7 " + remoteBranches.length + " remote"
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
		showEmpty("No matching branches", "No branch matches \u201c" + text(query).trim() + "\u201d.");
		return;
	}
	if (matchedLocal.length) {
		var localSection = makeSection("Local branches", query.trim() ? matchedLocal.length + " of " + branches.length : String(branches.length));
		var localList = element("div", "git-list");
		matchedLocal.forEach(function (branch) {
			var row = element("div", "git-row");
			row.appendChild(
				element(
					"span",
					"git-glyph git-tone-" + (branch.current ? "info" : "muted"),
					branch.current ? "\u25cf" : "\u25e6"
				)
			);
			row.appendChild(element("span", "git-primary mono", text(branch.name) || "unnamed branch"));
			if (text(branch.upstream)) row.appendChild(element("span", "git-dim mono", text(branch.upstream)));
			if (finite(branch.ahead) && branch.ahead > 0) appendCountToken(row, "\u2191" + branch.ahead, "success", true);
			if (finite(branch.behind) && branch.behind > 0) appendCountToken(row, "\u2193" + branch.behind, "warning", true);
			if (branch.current) gitLabel(row, "current", "success", "Current local branch");
			if (branch.gone) gitLabel(row, "gone", "warning", "Upstream branch is gone");
			localList.appendChild(row);
		});
		localSection.items.appendChild(localList);
		els.content.appendChild(localSection.root);
	}
	if (matchedRemote.length) {
		var remoteSection = makeSection("Remote-tracking branches", query.trim() ? matchedRemote.length + " of " + remoteBranches.length : String(remoteBranches.length));
		var remoteList = element("div", "git-list");
		matchedRemote.forEach(function (branch) {
			var row = element("div", "git-row");
			row.appendChild(element("span", "git-glyph git-tone-muted", "\u25e6"));
			row.appendChild(element("span", "git-primary mono", text(branch.name) || "remote branch"));
			if (text(branch.remote)) row.appendChild(element("span", "git-dim", text(branch.remote)));
			if (text(branch.branch) && text(branch.branch) !== text(branch.name)) {
				row.appendChild(element("span", "git-dim mono", text(branch.branch)));
			}
			remoteList.appendChild(row);
		});
		remoteSection.items.appendChild(remoteList);
		els.content.appendChild(remoteSection.root);
	}
};
`),
});

export const gitWorktreesViewHtml = createGitAppView({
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
		showEmpty("No matching worktrees", "No worktree matches \u201c" + text(query).trim() + "\u201d.");
		return;
	}
	var section = makeSection("Worktrees", query.trim() ? matched.length + " of " + worktrees.length : String(worktrees.length));
	var list = element("div", "git-list");
	matched.forEach(function (item) {
		var row = element("div", "git-row");
		row.appendChild(
			element(
				"span",
				"git-glyph git-tone-" + (item.current ? "info" : "muted"),
				item.current ? "\u25cf" : "\u25e6"
			)
		);
		row.appendChild(element("span", "git-primary mono", text(item.path) || "Unknown path"));
		if (text(item.branch)) row.appendChild(element("span", "git-dim mono", text(item.branch)));
		if (text(item.head)) {
			var headNode = element("span", "git-dim mono", shortSha(item.head));
			headNode.title = text(item.head);
			row.appendChild(headNode);
		}
		if (item.current) gitLabel(row, "current", "success", "Current worktree");
		if (item.main) gitLabel(row, "main", "info", "Primary worktree");
		if (item.detached) gitLabel(row, "detached", "warning", "Detached HEAD");
		if (item.bare) gitLabel(row, "bare", "warning", "Bare repository");
		if (item.locked) gitLabel(row, "locked", "warning", text(item.locked) || "Locked worktree");
		if (item.prunable) gitLabel(row, "prunable", "warning", text(item.prunable) || "Prunable worktree");
		list.appendChild(row);
	});
	section.items.appendChild(list);
	els.content.appendChild(section.root);
};
`),
});

export const gitRemotesViewHtml = createGitAppView({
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
		showEmpty("No matching remotes", "No remote matches \u201c" + text(query).trim() + "\u201d.");
		return;
	}
	var section = makeSection("Configured remotes", query.trim() ? matched.length + " of " + remotes.length : String(remotes.length));
	var list = element("div", "git-list");
	matched.forEach(function (remote) {
		var entry = element("article", "git-entry");
		var line = element("div", "git-entry-line");
		line.appendChild(element("span", "git-fixed mono git-tone-info", text(remote.name) || "unnamed remote"));
		line.appendChild(element("span", "git-secondary mono", text(remote.fetchUrl) || "Not recorded"));
		var splitPush = Boolean(text(remote.pushUrl)) && text(remote.pushUrl) !== text(remote.fetchUrl);
		if (splitPush) gitLabel(line, "split push", "warning", "Push URL differs from fetch URL");
		entry.appendChild(line);
		if (splitPush) {
			var sub = element("div", "git-entry-sub");
			sub.appendChild(element("span", "mono", "push " + text(remote.pushUrl)));
			entry.appendChild(sub);
		}
		list.appendChild(entry);
	});
	section.items.appendChild(list);
	els.content.appendChild(section.root);
};
`),
});

export const gitLogViewHtml = createGitAppView({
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
			text(commit.sha), text(commit.shortSha), text(commit.subject), text(commit.author), text(commit.date),
			Array.isArray(commit.refs) ? commit.refs.join(" ") : ""
		], query);
	});
	if (!matched.length) {
		showEmpty("No matching commits", "No commit matches \u201c" + text(query).trim() + "\u201d.");
		return;
	}
	var section = makeSection("Commits", query.trim() ? matched.length + " of " + commits.length : commits.length + (commits.length === 1 ? " commit" : " commits"));
	var list = element("div", "git-list");
	matched.forEach(function (commit) { appendCommitEntry(list, commit, []); });
	section.items.appendChild(list);
	els.content.appendChild(section.root);
};
`),
});

export const gitReflogViewHtml = createGitAppView({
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
			text(entry.selector), text(entry.sha), text(entry.shortSha), text(entry.subject), text(entry.author), text(entry.date)
		], query);
	});
	if (!matched.length) {
		showEmpty("No matching reflog entries", "No reflog entry matches \u201c" + text(query).trim() + "\u201d.");
		return;
	}
	var section = makeSection("HEAD reflog", query.trim() ? matched.length + " of " + entries.length : String(entries.length));
	var list = element("div", "git-list");
	matched.forEach(function (entry) {
		var item = element("article", "git-entry");
		var line = element("div", "git-entry-line");
		if (text(entry.selector)) line.appendChild(element("span", "git-dim mono", text(entry.selector)));
		var sha = element(
			"span",
			"git-fixed mono git-tone-info",
			text(entry.shortSha) || shortSha(entry.sha) || "entry"
		);
		if (text(entry.sha)) sha.title = text(entry.sha);
		line.appendChild(sha);
		line.appendChild(
			element(
				"span",
				"git-primary",
				text(entry.subject) || "(no reflog subject)"
			)
		);
		item.appendChild(line);
		var sub = element("div", "git-entry-sub");
		if (text(entry.author)) sub.appendChild(element("span", "", text(entry.author)));
		var when = formatWhen(entry.date);
		if (when) sub.appendChild(element("span", "", when));
		if (sub.childNodes.length) item.appendChild(sub);
		list.appendChild(item);
	});
	section.items.appendChild(list);
	els.content.appendChild(section.root);
};
`),
});

export const gitCommitViewHtml = createGitAppView({
	title: "Repository commit",
	eyebrow: "Git commit",
	heading: "Repository commit",
	tool: "env_git_commit",
	filterPlaceholder: "Filter files and diff",
	script: gitScript(`
view.emptyTitle = "Commit unavailable";
view.emptyDetail = "Open env_git_commit with a full commit SHA or stash ref.";

var commitChild = null;
var commitChildSeq = 0;

function closeCommitChild() {
	commitChild = null;
	commitChildSeq += 1;
	renderAll();
}

function openCommitChild(file) {
	if (!file || !text(file.path)) return;
	commitChildSeq += 1;
	commitChild = { path: text(file.path) };
	renderAll();
}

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
		files.length + (files.length === 1 ? " file" : " files") + (payload.truncated ? " \u00b7 truncated" : "")
	);
};

view.render = function (payload, query) {
	renderNoteNotice(payload);
	if (payload.note === "unavailable") {
		showEmpty(view.emptyTitle, noteText(payload.note));
		return;
	}
	var files = Array.isArray(payload.files) ? payload.files : [];
	var parents = Array.isArray(payload.parents) ? payload.parents : [];
	var additions = files.reduce(function (total, file) { return total + (finite(file.additions) ? file.additions : 0); }, 0);
	var deletions = files.reduce(function (total, file) { return total + (finite(file.deletions) ? file.deletions : 0); }, 0);
	appendMetric(files.length, "Files", "accent");
	appendMetric("+" + additions, "Additions", "success");
	appendMetric("-" + deletions, "Deletions", "error");
	appendMetric(parents.length, "Parents", "neutral");

	var metaSection = makeSection("Commit metadata", "");
	var titleLine = element("div", "git-entry-line");
	var sha = element("span", "git-fixed mono git-tone-info", shortSha(payload.sha) || "commit");
	if (text(payload.sha)) sha.title = text(payload.sha);
	titleLine.appendChild(sha);
	titleLine.appendChild(element("span", "git-primary", text(payload.subject) || "(no subject)"));
	appendRefLabels(titleLine, payload.refs);
	metaSection.items.appendChild(titleLine);
	var metaLine = element("div", "git-meta-row");
	if (text(payload.author)) metaLine.appendChild(element("span", "", text(payload.author)));
	if (text(payload.email)) metaLine.appendChild(element("span", "mono", text(payload.email)));
	var when = formatWhen(payload.date);
	if (when) metaLine.appendChild(element("span", "", when));
	if (parents.length) {
		metaLine.appendChild(element("span", "mono", "parents " + parents.map(shortSha).join(" ")));
	}
	metaLine.appendChild(element("span", "", files.length + (files.length === 1 ? " file" : " files")));
	metaLine.appendChild(element("span", "git-stat git-tone-success", "+" + additions));
	metaLine.appendChild(element("span", "git-stat git-tone-error", "-" + deletions));
	if (payload.truncated) gitLabel(metaLine, "truncated", "warning", "Commit detail bounded by the server");
	metaSection.items.appendChild(metaLine);
	if (text(payload.body)) {
		metaSection.items.appendChild(element("pre", "body-text", text(payload.body)));
	}
	els.content.appendChild(metaSection.root);

	var activeFile = null;
	if (commitChild) {
		for (var fileIndex = 0; fileIndex < files.length; fileIndex += 1) {
			if (files[fileIndex] && text(files[fileIndex].path) === commitChild.path) {
				activeFile = files[fileIndex];
				break;
			}
		}
		if (!activeFile) {
			commitChild = null;
			commitChildSeq += 1;
		}
	}
	if (files.length) {
		var fileSection = makeSection("Changed files", String(files.length));
		if (commitChild && activeFile) {
			var labels = [];
			if (activeFile.binary) labels.push(["binary", "warning", "Binary file"]);
			if (payload.truncated) labels.push(["truncated", "warning", "Commit detail bounded by the server"]);
			var diffText = extractFileDiff(payload.diff, text(activeFile.path));
			var emptyText = activeFile.binary
				? "Binary file; no text diff recorded."
				: payload.truncated
					? "No diff recorded for this file in the truncated commit diff."
					: "No diff recorded for this file.";
			fileSection.items.appendChild(
				gitDiffChild({
					backLabel: "Back to changed files",
					onBack: closeCommitChild,
					path: text(activeFile.path),
					labels: labels,
					additions: activeFile.additions,
					deletions: activeFile.deletions,
					status: "ready",
					diff: diffText,
					query: query,
					emptyText: emptyText
				})
			);
		} else {
			var matchedFiles = files.filter(function (file) {
				return matchesValues([
					text(file.path), file.binary ? "binary" : "",
					"+" + (finite(file.additions) ? file.additions : 0),
					"-" + (finite(file.deletions) ? file.deletions : 0)
				], query);
			});
			if (matchedFiles.length) {
				var tree = element("div", "git-tree");
				var root = buildGitTree(matchedFiles, function (file) { return text(file.path); });
				appendGitTree(tree, root, function (file, name, path) {
					var row = element("button", "git-row git-row-action");
					row.type = "button";
					row.setAttribute("aria-label", "Show diff for " + path);
					row.addEventListener("click", function () {
						openCommitChild(file);
					});
					row.appendChild(element("span", "git-primary", name || path));
					if (file.binary) gitLabel(row, "binary", "warning", "Binary file");
					appendLineStats(row, file.additions, file.deletions);
					row.title = "Show diff for " + path;
					return row;
				});
				fileSection.items.appendChild(tree);
			} else {
				fileSection.items.appendChild(element("div", "item muted-text", "No changed file matches \u201c" + text(query).trim() + "\u201d."));
			}
		}
		els.content.appendChild(fileSection.root);
	}
};
`),
});

export const gitOperationViewHtml = createGitAppView({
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
		showEmpty(view.emptyTitle, query.trim() ? "No operation details match \u201c" + text(query).trim() + "\u201d." : view.emptyDetail);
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
		showEmpty("No matching operation details", "No operation detail or diff line matches \u201c" + text(query).trim() + "\u201d.");
		return;
	}
	var section = makeSection("Operation state", text(payload.operation));
	var head = element("div", "git-entry-line");
	head.appendChild(element("span", "git-fixed git-tone-warning", text(payload.operation) + " in progress"));
	if (text(payload.current)) head.appendChild(element("span", "git-dim mono", "on " + text(payload.current)));
	if (text(payload.source)) head.appendChild(element("span", "git-dim mono", "from " + text(payload.source)));
	if (text(payload.onto)) head.appendChild(element("span", "git-dim mono", "onto " + shortSha(payload.onto)));
	section.items.appendChild(head);
	if (text(payload.status)) {
		section.items.appendChild(element("pre", "git-status-text", text(payload.status)));
	}
	if (commits.length) {
		section.items.appendChild(element("div", "field-label", "Commits"));
		var commitRow = element("div", "chip-row");
		commits.forEach(function (sha) {
			var chip = element("span", "id-chip mono", shortSha(sha) || text(sha));
			chip.title = text(sha);
			commitRow.appendChild(chip);
		});
		section.items.appendChild(commitRow);
	}
	if (conflicts.length) {
		section.items.appendChild(element("div", "field-label", "Unmerged files"));
		var conflictList = element("div", "git-tree");
		conflicts.forEach(function (path) {
			var row = element("div", "git-row");
			row.appendChild(element("span", "git-glyph git-tone-warning", "!"));
			row.appendChild(element("span", "git-primary mono", text(path)));
			conflictList.appendChild(row);
		});
		section.items.appendChild(conflictList);
	}
	els.content.appendChild(section.root);

	var diffSection = makeSection("Conflict diff", payload.truncated ? "Truncated" : "");
	diffSection.items.appendChild(diffElement(payload.diff, query));
	els.content.appendChild(diffSection.root);
};
`),
});

export const gitCherryPlanViewHtml = createGitAppView({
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
	appendMetric(merges.size, "Merges", merges.size > 0 ? "warning" : "neutral");
	appendMetric(targetOnly.size, "Target only", targetOnly.size > 0 ? "success" : "neutral");
	var matchedSource = sourceCommits.filter(function (commit) {
		return matchesValues([text(commit.sha), text(commit.shortSha), text(commit.subject), text(commit.author), text(commit.date)], query);
	});
	if (matchedSource.length) {
		var sourceSection = makeSection("Source commits", query.trim() ? matchedSource.length + " of " + sourceCommits.length : String(sourceCommits.length));
		var sourceList = element("div", "git-list");
		matchedSource.forEach(function (commit) {
			var sha = text(commit.sha);
			var badges = [];
			var glyph = "\u00b7";
			var glyphTone = "muted";
			var subjectTone = "";
			if (merges.has(sha)) {
				glyph = "!";
				glyphTone = "warning";
				subjectTone = "warning";
				badges.push(["merge", "warning", "Merge commit marker."]);
			}
			if (missing.has(sha)) {
				glyph = "+";
				glyphTone = "warning";
				subjectTone = "warning";
				badges.push(["missing", "warning", "Not present in target history or patch-equivalent candidates."]);
			}
			if (present.has(sha)) badges.push(["present", "info", "Patch-equivalent presence found in target."]);
			if (targetOnly.has(sha)) badges.push(["target only", "warning", "Commit belongs only to target history."]);
			appendCherryEntry(sourceList, commit, glyph, glyphTone, subjectTone, badges);
		});
		sourceSection.items.appendChild(sourceList);
		els.content.appendChild(sourceSection.root);
	}
	var matchedTarget = targetCommits.filter(function (commit) {
		return matchesValues([text(commit.sha), text(commit.shortSha), text(commit.subject), text(commit.author), text(commit.date)], query);
	});
	if (matchedTarget.length) {
		var targetSection = makeSection("Target commits", query.trim() ? matchedTarget.length + " of " + targetCommits.length : String(targetCommits.length));
		var targetList = element("div", "git-list");
		matchedTarget.forEach(function (commit) {
			var isTargetOnly = targetOnly.has(text(commit.sha));
			appendCherryEntry(
				targetList,
				commit,
				isTargetOnly ? "+" : "\u00b7",
				isTargetOnly ? "success" : "muted",
				isTargetOnly ? "success" : "",
				isTargetOnly ? [["target only", "success", "Commit belongs only to target history."]] : []
			);
		});
		targetSection.items.appendChild(targetList);
		els.content.appendChild(targetSection.root);
	}
	if (sourceCommits.length && !matchedSource.length && targetCommits.length && !matchedTarget.length) {
		showEmpty("No matching commits", "No commit matches \u201c" + text(query).trim() + "\u201d.");
	}
};
`),
});

export const gitTagsViewHtml = createGitAppView({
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
		showEmpty("No matching tags", "No tag matches \u201c" + text(query).trim() + "\u201d.");
		return;
	}
	var section = makeSection("Tags", query.trim() ? matched.length + " of " + tags.length : String(tags.length));
	var list = element("div", "git-list");
	matched.forEach(function (tag) {
		var entry = element("article", "git-entry");
		var line = element("div", "git-entry-line");
		line.appendChild(
			element(
				"span",
				"git-glyph git-tone-" + (tag.annotated ? "info" : "muted"),
				tag.annotated ? "\u25c6" : "\u25c7"
			)
		);
		line.appendChild(element("span", "git-fixed mono", text(tag.name) || "unnamed tag"));
		if (tag.annotated) gitLabel(line, "annotated", "info", "Annotated tag");
		line.appendChild(element("span", "git-secondary", text(tag.subject) || ""));
		var when = formatWhen(tag.date);
		if (when) line.appendChild(element("span", "git-dim", when));
		entry.appendChild(line);
		var sub = element("div", "git-entry-sub");
		var sha = text(tag.sha);
		if (sha) {
			var shaNode = element("span", "mono", shortSha(sha));
			shaNode.title = sha;
			sub.appendChild(shaNode);
		}
		if (sub.childNodes.length) entry.appendChild(sub);
		list.appendChild(entry);
	});
	section.items.appendChild(list);
	els.content.appendChild(section.root);
};
`),
});

export const gitStashesViewHtml = createGitAppView({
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
		showEmpty("No matching stashes", "No stash matches \u201c" + text(query).trim() + "\u201d.");
		return;
	}
	var section = makeSection("Stashes", query.trim() ? matched.length + " of " + stashes.length : String(stashes.length));
	var list = element("div", "git-list");
	matched.forEach(function (stash) {
		var entry = element("article", "git-entry");
		var line = element("div", "git-entry-line");
		line.appendChild(
			element(
				"span",
				"git-fixed mono git-tone-info",
				"#" + (finite(stash.index) ? stash.index : "?")
			)
		);
		if (text(stash.branch)) line.appendChild(element("span", "git-dim mono", text(stash.branch)));
		line.appendChild(element("span", "git-primary", text(stash.message) || "(no message)"));
		var when = formatWhen(stash.date);
		if (when) line.appendChild(element("span", "git-dim", when));
		entry.appendChild(line);
		if (text(stash.ref)) {
			var sub = element("div", "git-entry-sub");
			sub.appendChild(element("span", "mono", text(stash.ref)));
			entry.appendChild(sub);
		}
		list.appendChild(entry);
	});
	section.items.appendChild(list);
	els.content.appendChild(section.root);
};
`),
});
