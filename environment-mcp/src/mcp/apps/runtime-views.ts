import { createAppView } from "./view-kit.ts";

export const containerStatsViewHtml = createAppView({
	title: "Container stats",
	eyebrow: "Stats",
	heading: "Container stats",
	tool: "env_container_stats",
	filterPlaceholder: "Filter containers",
	script: `
view.emptyTitle = "No container stats";
view.emptyDetail = "No owned containers or active shared-service containers are currently observed. Start an owned target or inspect shared services first.";

function statNumber(value, suffix) {
	return finite(value) ? formatNumber(value, 1) + (suffix || "") : "—";
}

view.header = function(payload) {
	var containers = Array.isArray(payload.containers) ? payload.containers : [];
	var unavailable = finite(payload.unavailable) ? payload.unavailable : 0;
	appendContext("App", "Scope", "Current client scope", true);
	appendContext("Containers", String(containers.length), "Observed containers");
	if (unavailable > 0) appendContext("Unavailable", String(unavailable), "Containers whose stats could not be read");
	setHeaderChip(
		unavailable > 0 ? "Unavailable" : containers.length > 0 ? "Observed" : "",
		unavailable > 0 ? "error" : "success"
	);
};

view.footer = function(payload) {
	if (!payload) {
		setFooter("", "");
		return;
	}
	var containers = Array.isArray(payload.containers) ? payload.containers : [];
	var unavailable = finite(payload.unavailable) ? payload.unavailable : 0;
	setFooter(
		"Read-only container stats; observation does not manage containers.",
		containers.length + (containers.length === 1 ? " container" : " containers") +
			(unavailable > 0 ? " · " + unavailable + " unavailable" : ""),
		text(payload.note) || undefined
	);
};

view.render = function(payload, query) {
	var containers = Array.isArray(payload.containers)
		? payload.containers.filter(function (entry) {
				return entry && typeof entry === "object";
			})
		: [];
	var unavailable = finite(payload.unavailable) ? payload.unavailable : 0;
	var totalCpu = 0;
	var totalMemory = 0;
	var totalPids = 0;
	var networkRx = 0;
	var networkTx = 0;
	var hasCpu = false;
	var hasMemory = false;
	var hasPids = false;
	var hasNetwork = false;
	containers.forEach(function (entry) {
		if (finite(entry.cpuPercent)) {
			totalCpu += entry.cpuPercent;
			hasCpu = true;
		}
		if (finite(entry.memoryUsageBytes)) {
			totalMemory += entry.memoryUsageBytes;
			hasMemory = true;
		}
		if (finite(entry.pids)) {
			totalPids += entry.pids;
			hasPids = true;
		}
		if (finite(entry.networkRxBytes)) {
			networkRx += entry.networkRxBytes;
			hasNetwork = true;
		}
		if (finite(entry.networkTxBytes)) {
			networkTx += entry.networkTxBytes;
			hasNetwork = true;
		}
	});
	if (containers.length > 0 || unavailable > 0) {
		appendMetric(containers.length, "Containers", "accent");
		if (unavailable > 0) appendMetric(unavailable, "Unavailable", "error");
		if (hasCpu) appendMetric(formatPercent(totalCpu), "CPU", "neutral");
		if (hasMemory) appendMetric(formatBytes(totalMemory), "Memory", "neutral");
		if (hasNetwork) {
			appendMetric(
				formatBytes(networkRx) + " / " + formatBytes(networkTx),
				"Network RX / TX",
				"neutral"
			);
		}
		if (hasPids) appendMetric(totalPids, "PIDs", "neutral");
	}
	if (unavailable > 0) {
		setNotice(
			unavailable +
				(unavailable === 1 ? " container stat target could" : " container stat targets could") +
				" not be read; other host containers remain unobserved. " +
				(text(payload.note) || "")
		);
	}
	if (containers.length === 0) {
		showEmpty(
			"No container stats",
			unavailable > 0
				? "Stats were requested but none of the scoped containers could be read."
				: view.emptyDetail
		);
		return;
	}
	var matched = containers.filter(function (entry) {
		return matchesValues(
			[
				text(entry.container),
				text(entry.provider),
				text(entry.app),
				text(entry.workspace),
				text(entry.instance),
				text(entry.service)
			],
			query
		);
	});
	if (!matched.length) {
		showEmpty(
			"No matching containers",
			"No container matches “" + text(query).trim() + "”. Try an ID, app, service, provider or workspace."
		);
		return;
	}
	var section = makeSection(
		"Observed containers",
		query.trim()
			? matched.length + " of " + containers.length + " containers"
			: containers.length + (containers.length === 1 ? " container" : " containers")
	);
	matched.forEach(function (entry) {
		var shared = text(entry.service);
		var app = text(entry.app);
		var title = shared
			? element("span", "app-name", shared)
			: element("span", "app-name mono", app || shortId(entry.container) || "Container");
		var card = makeCard(title, []);
		var badges = card.item.querySelector(".item-title");
		if (shared) appendBadge(badges, "shared service", "mauve", "Registered shared service container.");
		else if (app) appendBadge(badges, "owned", "accent", "Container owned by this client scope.");
		var provider = text(entry.provider);
		if (provider) appendBadge(badges, provider, "");
		if (app && shared) appendBadge(badges, "app " + app, "");
		var idNode = idSpan(entry.container, "id", "mono");
		appendMetaRow(card.main, "Runtime ID", idNode ? [idNode] : [
			element("span", "muted-text", "Not recorded")
		]);
		if (shared) {
			appendMetaRow(card.main, "Service", [
				element("span", "mono", shared)
			]);
		}
		if (app) {
			appendMetaRow(card.main, "App", [element("span", "mono", app)]);
		}
		var workspace = text(entry.workspace) || text(entry.instance);
		if (workspace) {
			appendMetaRow(card.main, "Workspace", [
				element("span", "mono-wrap", workspace)
			]);
		}
		var usage = [];
		if (finite(entry.cpuPercent)) usage.push("CPU " + formatPercent(entry.cpuPercent));
		if (finite(entry.memoryUsageBytes)) {
			var mem = "Memory " + formatBytes(entry.memoryUsageBytes);
			if (finite(entry.memoryLimitBytes))
				mem += " / " + formatBytes(entry.memoryLimitBytes);
			if (finite(entry.memoryPercent)) mem += " (" + formatPercent(entry.memoryPercent) + ")";
			usage.push(mem);
		}
		if (finite(entry.pids)) usage.push("PIDs " + entry.pids);
		if (usage.length) {
			appendMetaRow(card.main, "Usage", usage.map(function (value) {
				return element("span", "mono", value);
			}));
		}
		var network = [];
		if (finite(entry.networkRxBytes)) network.push("RX " + formatBytes(entry.networkRxBytes));
		if (finite(entry.networkTxBytes)) network.push("TX " + formatBytes(entry.networkTxBytes));
		if (network.length) {
			appendMetaRow(card.main, "Network", network.map(function (value) {
				return element("span", "mono", value);
			}));
		}
		var readAt = formatWhen(entry.readAt);
		if (readAt) appendMetaRow(card.main, "Read", [readAt]);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const telemetryViewHtml = createAppView({
	title: "Application telemetry",
	eyebrow: "Telemetry",
	heading: "Application telemetry",
	tool: "env_telemetry",
	filterPlaceholder: "Filter telemetry",
	script: `
view.emptyTitle = "Telemetry unavailable";
view.emptyDetail = "Open env_telemetry with an owned app to read captured OTLP logs and trace summaries.";

function severityTone(value) {
	var severity = text(value).toUpperCase();
	if (severity.indexOf("FATAL") !== -1 || severity.indexOf("ERROR") !== -1) return "error";
	if (severity.indexOf("WARN") !== -1) return "warning";
	if (severity.indexOf("DEBUG") !== -1 || severity.indexOf("TRACE") !== -1) return "";
	return "success";
}

function spanTone(status) {
	if (text(status) === "2") return "error";
	if (text(status) === "1") return "success";
	return "";
}

function appendAttributes(parent, attributes) {
	if (!attributes || typeof attributes !== "object") return;
	var keys = Object.keys(attributes);
	if (!keys.length) return;
	var row = element("div", "chip-row");
	keys.slice(0, 24).forEach(function (key) {
		var value = text(attributes[key]);
		var chip = element("span", "id-chip mono", key + "=" + value);
		if (value.length > 120) chip.title = key + "=" + value;
		row.appendChild(chip);
	});
	if (keys.length > 24) {
		row.appendChild(element("span", "muted-text", "+" + (keys.length - 24) + " more"));
	}
	parent.appendChild(row);
}

function renderSpanNode(parent, node, depth) {
	if (!node || typeof node !== "object") return;
	var box = element("div", "nested");
	if (depth > 0) box.style.marginLeft = Math.min(depth, 8) * 10 + "px";
	var row = element("div", "item-title");
	row.appendChild(element("span", "app-name mono", text(node.name) || "unnamed span"));
	appendBadge(row, spanTone(node.status) === "error" ? "error" : spanTone(node.status) === "success" ? "ok" : "unset", spanTone(node.status));
	if (finite(node.durationMs)) appendBadge(row, formatDuration(node.durationMs), "");
	var id = idSpan(node.spanId, "span");
	if (id) row.appendChild(id);
	box.appendChild(row);
	if (node.attributes && Object.keys(node.attributes).length) {
		var attrs = element("div", "stack");
		appendAttributes(attrs, node.attributes);
		box.appendChild(attrs);
	}
	parent.appendChild(box);
}

function isTraceMode(payload) {
	return Object.prototype.hasOwnProperty.call(payload, "trace");
}

view.header = function(payload) {
	var app = text(payload.app);
	if (app) appendContext("App", app, "Application identifier", true);
	var workspace = text(payload.workspace);
	if (workspace) appendContext("Workspace", workspace, "Observed workspace", false);
	if (isTraceMode(payload)) {
		var trace = payload.trace && typeof payload.trace === "object" ? payload.trace : null;
		appendContext("Trace", shortId(trace && trace.traceId), text(trace && trace.traceId), false);
		var spans = trace && Array.isArray(trace.spans) ? trace.spans : [];
		setHeaderChip(spans.some(function (span) { return text(span.status) === "2"; }) ? "Errors" : "Trace", spans.some(function (span) { return text(span.status) === "2"; }) ? "error" : "accent");
	} else {
		var transport = text(payload.transport);
		if (transport) appendContext("Transport", transport, "OTLP transport", false);
		var traces = Array.isArray(payload.traces) ? payload.traces : [];
		var logs = Array.isArray(payload.logs) ? payload.logs : [];
		var errors = traces.reduce(function (total, trace) {
			return total + (finite(trace.errors) ? trace.errors : 0);
		}, 0);
		setHeaderChip(errors > 0 ? "Errors" : (logs.length + traces.length) > 0 ? "Captured" : "", errors > 0 ? "error" : "success");
	}
};

view.footer = function(payload) {
	if (!payload) {
		setFooter("", "");
		return;
	}
	if (isTraceMode(payload)) {
		var trace = payload.trace && typeof payload.trace === "object" ? payload.trace : null;
		var spans = trace && Array.isArray(trace.spans) ? trace.spans : [];
		setFooter(
			"Read-only telemetry trace view captured in memory.",
			trace ? spans.length + (spans.length === 1 ? " span" : " spans") : "No trace found"
		);
		return;
	}
	var logs = Array.isArray(payload.logs) ? payload.logs : [];
	var traces = Array.isArray(payload.traces) ? payload.traces : [];
	setFooter(
		"Read-only telemetry captured in memory; observation does not export or clear it.",
		logs.length + (logs.length === 1 ? " log" : " logs") + " · " +
			traces.length + (traces.length === 1 ? " trace" : " traces") +
			(finite(payload.bytes) ? " · " + formatBytes(payload.bytes) : "")
	);
};

view.render = function(payload, query) {
	if (isTraceMode(payload)) {
		var trace = payload.trace && typeof payload.trace === "object" ? payload.trace : null;
		if (!trace) {
			showEmpty("Trace not found", "The requested trace ID is not present in this application instance's in-memory capture.");
			return;
		}
		var spans = Array.isArray(trace.spans) ? trace.spans : [];
		var tree = Array.isArray(trace.tree) ? trace.tree : [];
		var errors = spans.filter(function (span) { return text(span.status) === "2"; }).length;
		appendMetric(spans.length, "Spans", "accent");
		appendMetric(errors, "Errors", errors > 0 ? "error" : "neutral");
		var section = makeSection("Trace " + shortId(trace.traceId), spans.length + (spans.length === 1 ? " span" : " spans"));
		function nodeMatches(node) {
			var haystack = [node.name, node.status, node.spanId, node.parentSpanId];
			if (node.attributes && typeof node.attributes === "object") {
				Object.keys(node.attributes).forEach(function (key) {
					haystack.push(key, node.attributes[key]);
				});
			}
			return matchesValues(haystack, query);
		}
		function anyMatches(node) {
			if (nodeMatches(node)) return true;
			var children = Array.isArray(node.children) ? node.children : [];
			for (var index = 0; index < children.length; index += 1) {
				if (children[index] && anyMatches(children[index])) return true;
			}
			return false;
		}
		function renderFiltered(parent, node, depth) {
			if (!node || typeof node !== "object") return;
			if (!anyMatches(node)) return;
			renderSpanNode(parent, node, depth);
			var children = Array.isArray(node.children) ? node.children : [];
			children.forEach(function (child) {
				renderFiltered(parent, child, depth + 1);
			});
		}
		var roots = tree;
		if (!roots.length) {
			roots = spans.map(function (span) {
				return {
					spanId: span.spanId,
					name: span.name,
					status: span.status,
					durationMs: Math.max(0, (finite(span.endTime) ? span.endTime : 0) - (finite(span.startTime) ? span.startTime : 0)),
					attributes: span.attributes,
					children: []
				};
			});
		}
		var hasMatch = roots.some(function (node) { return node && anyMatches(node); });
		if (!hasMatch) {
			showEmpty("No matching spans", "No span in this trace matches “" + text(query).trim() + "”.");
			return;
		}
		var filtered = element("div", "stack");
		roots.forEach(function (node) { renderFiltered(filtered, node, 0); });
		section.items.appendChild(filtered);
		els.content.appendChild(section.root);
		return;
	}
	var logs = Array.isArray(payload.logs)
		? payload.logs.filter(function (entry) { return entry && typeof entry === "object"; })
		: [];
	var traces = Array.isArray(payload.traces)
		? payload.traces.filter(function (entry) { return entry && typeof entry === "object"; })
		: [];
	var errorCount = traces.reduce(function (total, trace) {
		return total + (finite(trace.errors) ? trace.errors : 0);
	}, 0) + logs.filter(function (log) { return severityTone(log.severity) === "error"; }).length;
	if (logs.length || traces.length) {
		appendMetric(logs.length, "Logs", "accent");
		appendMetric(traces.length, "Traces", "accent");
		appendMetric(errorCount, "Errors", errorCount > 0 ? "error" : "neutral");
		if (finite(payload.bytes)) appendMetric(formatBytes(payload.bytes), "Captured", "neutral");
	}
	if (!logs.length && !traces.length) {
		showEmpty(
			"No telemetry captured",
			"No OTLP logs or traces are currently recorded for this application instance. Emit telemetry from an owned process or container run."
		);
		return;
	}
	var matchedTraces = traces.filter(function (trace) {
		return matchesValues([trace.traceId, trace.root, trace.spanCount, trace.errors], query);
	});
	var matchedLogs = logs.filter(function (log) {
		var values = [log.body, log.severity, log.traceId, log.spanId, formatWhen(log.time)];
		if (log.attributes && typeof log.attributes === "object") {
			Object.keys(log.attributes).forEach(function (key) {
				values.push(key, log.attributes[key]);
			});
		}
		return matchesValues(values, query);
	});
	if (!matchedTraces.length && !matchedLogs.length) {
		showEmpty(
			"No matching telemetry",
			"No log or trace matches “" + text(query).trim() + "”."
		);
		return;
	}
	if (matchedTraces.length) {
		var traceSection = makeSection(
			"Traces",
			query.trim()
				? matchedTraces.length + " of " + traces.length + " traces"
				: traces.length + (traces.length === 1 ? " trace" : " traces")
		);
		matchedTraces.forEach(function (trace) {
			var title = element("span", "app-name", text(trace.root) || "unnamed trace");
			var card = makeCard(title, []);
			var badges = card.item.querySelector(".item-title");
			if (finite(trace.errors) && trace.errors > 0)
				appendBadge(badges, trace.errors + (trace.errors === 1 ? " error" : " errors"), "error");
			else appendBadge(badges, "no errors", "success");
			if (finite(trace.spanCount)) appendBadge(badges, trace.spanCount + (trace.spanCount === 1 ? " span" : " spans"), "");
			var started = formatWhen(trace.startTime);
			if (started) appendMetaRow(card.main, "Started", [started]);
			if (finite(trace.startTime) && finite(trace.endTime)) {
				appendMetaRow(card.main, "Duration", [formatDuration(Math.max(0, trace.endTime - trace.startTime))]);
			}
			var idNode = idSpan(trace.traceId, "trace");
			appendMetaRow(card.main, "Trace ID", idNode ? [idNode] : [element("span", "muted-text", "Not recorded")]);
			traceSection.items.appendChild(card.item);
		});
		els.content.appendChild(traceSection.root);
	}
	if (matchedLogs.length) {
		var logSection = makeSection(
			"Logs",
			query.trim()
				? matchedLogs.length + " of " + logs.length + " logs"
				: logs.length + (logs.length === 1 ? " log" : " logs")
		);
		matchedLogs.forEach(function (log) {
			var card = element("article", "item");
			var main = element("div", "item-main");
			var row = element("div", "item-title");
			appendBadge(row, text(log.severity) || "log", severityTone(log.severity));
			var when = formatWhen(log.time);
			if (when) row.appendChild(element("span", "item-sub", when));
			var traceId = idSpan(log.traceId, "trace");
			if (traceId) row.appendChild(traceId);
			var spanId = idSpan(log.spanId, "span");
			if (spanId) row.appendChild(spanId);
			main.appendChild(row);
			main.appendChild(element("pre", "body-text", text(log.body) || "No log body recorded."));
			if (log.attributes && Object.keys(log.attributes).length) {
				appendAttributes(main, log.attributes);
			}
			card.appendChild(main);
			logSection.items.appendChild(card);
		});
		els.content.appendChild(logSection.root);
	}
};
`,
});

export const notificationsViewHtml = createAppView({
	title: "Workspace notifications",
	eyebrow: "Notifications",
	heading: "Workspace notifications",
	tool: "env_notifications",
	filterPlaceholder: "Filter notifications",
	script: `
view.emptyTitle = "No workspace notifications";
view.emptyDetail = "Retained failure notices for this workspace appear here after owned operations complete.";

var diagnosisLabels = {
	connection: "Connection prerequisite unavailable",
	authorization: "Repository authorization refused",
	configuration: "Configuration reference unavailable",
	application: "Command exited nonzero",
	unknown: "Cause unknown"
};

view.header = function(payload) {
	var rows = Array.isArray(payload.rows) ? payload.rows : [];
	var apps = {};
	rows.forEach(function (row) { if (row && row.app) apps[row.app] = true; });
	appendContext("Workspace", "Current", "Authorized workspace context", true);
	appendContext("Notices", String(rows.length), "Retained workspace notifications");
	if (payload.overflow) appendContext("Overflow", "Yes", "Notification list saturated or unavailable", false);
	var failed = rows.some(function (row) { return text(row.outcome) === "failed"; });
	var actionable = rows.some(function (row) { return row && row.acknowledgeable; });
	setHeaderChip(
		failed ? "Failed" : actionable ? "Actionable" : rows.length ? "Notices" : "",
		failed ? "error" : actionable ? "warning" : "accent"
	);
};

view.footer = function(payload) {
	if (!payload) {
		setFooter("", "");
		return;
	}
	var rows = Array.isArray(payload.rows) ? payload.rows : [];
	setFooter(
		"Read-only notice list; acknowledge from the originating workspace session when permitted.",
		rows.length + (rows.length === 1 ? " notice" : " notices") +
			(payload.overflow ? " · overflow" : "")
	);
};

view.render = function(payload, query) {
	var rows = Array.isArray(payload.rows)
		? payload.rows.filter(function (row) { return row && typeof row === "object"; })
		: [];
	if (payload.overflow) {
		setNotice("The workspace notification list is saturated, unavailable or overflowing; older notices may not appear here.");
	}
	if (!rows.length) {
		showEmpty(
			"No workspace notifications",
			payload.overflow
				? "No retained notices can be shown for this workspace right now."
				: view.emptyDetail
		);
		return;
	}
	var failed = rows.filter(function (row) { return text(row.outcome) === "failed"; }).length;
	var acknowledgeable = rows.filter(function (row) { return row.acknowledgeable; }).length;
	appendMetric(rows.length, "Notices", "accent");
	appendMetric(failed, "Failed", failed > 0 ? "error" : "neutral");
	appendMetric(acknowledgeable, "Actionable", acknowledgeable > 0 ? "warning" : "neutral");
	var matched = rows.filter(function (row) {
		return matchesValues(
			[
				text(row.app), text(row.outcome), text(row.id),
				text(row.diagnosis), text(row.action), text(row.operationId),
				text(row.details), String(Boolean(row.acknowledgeable))
			],
			query
		);
	});
	if (!matched.length) {
		showEmpty(
			"No matching notifications",
			"No notification matches “" + text(query).trim() + "”. Try an app, outcome, diagnosis or action."
		);
		return;
	}
	var section = makeSection(
		"Retained notices",
		query.trim()
			? matched.length + " of " + rows.length + " notices"
			: rows.length + (rows.length === 1 ? " notice" : " notices")
	);
	matched.forEach(function (row) {
		var outcome = text(row.outcome);
		var tone = outcome === "failed" ? "error" : outcome === "cancelled" ? "warning" : outcome === "completed" ? "success" : "";
		var card = makeCard(text(row.app) || "Unknown app", []);
		var badges = card.item.querySelector(".item-title");
		if (outcome) appendBadge(badges, outcome, tone);
		if (row.diagnosis) appendBadge(badges, text(row.diagnosis), "warning", diagnosisLabels[text(row.diagnosis)]);
		if (row.action) appendBadge(badges, "action " + text(row.action), "accent");
		if (row.details === "private") appendBadge(badges, "private details", "");
		else if (row.details === "expired") appendBadge(badges, "details expired", "warning");
		if (row.acknowledgeable) appendBadge(badges, "acknowledgeable", "accent");
		var idNode = idSpan(row.id, "id");
		appendMetaRow(card.main, "Notice", idNode ? [idNode] : [element("span", "muted-text", "Not recorded")]);
		if (row.operationId) {
			var op = idSpan(row.operationId, "op");
			if (op) appendMetaRow(card.main, "Operation", [op]);
		}
		if (finite(row.expiresAt)) {
			appendMetaRow(card.main, "Expires", [formatWhen(row.expiresAt)]);
		}
		if (row.diagnosis) {
			appendMetaRow(card.main, "Diagnosis", [
				element("span", "body-text", diagnosisLabels[text(row.diagnosis)] || text(row.diagnosis))
			]);
		}
		if (row.details === "private") {
			appendMetaRow(card.main, "Details", [
				element("span", "muted-text", "Details are private to another authenticated workspace scope.")
			]);
		} else if (row.details === "expired") {
			appendMetaRow(card.main, "Details", [
				element("span", "muted-text", "The associated operation details are no longer retained.")
			]);
		}
		if (row.acknowledgeable) {
			appendMetaRow(card.main, "Dismiss", [
				element("span", "muted-text", "Use env_acknowledge_notification from the original workspace session.")
			]);
		}
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const workspaceRetirementViewHtml = createAppView({
	title: "Workspace retirement preflight",
	eyebrow: "Retirement",
	heading: "Workspace retirement preflight",
	tool: "env_workspace_retirement",
	filterPlaceholder: "Filter preflight",
	script: `
view.emptyTitle = "Retirement preflight unavailable";
view.emptyDetail = "Open env_workspace_retirement for a workspace directory to inspect owned resources and blockers.";

var blockerLabels = {
	"workspace-family-unavailable": "Workspace family unavailable",
	"changes-unavailable": "Changed files could not be verified",
	"branches-unavailable": "Branch retention could not be verified",
	"workspace-app-unresolved": "An associated app workspace could not be resolved",
	"execution-status-unavailable": "Execution status could not be verified",
	"execution-leases-unavailable": "Shared-service leases could not be verified",
	"foreign-safety-unavailable": "Other-scope safety state could not be verified",
	"pending-instance-unidentified": "A pending admission has no workspace identity",
	"execution-history-truncated": "Operation history was truncated",
	"execution-history-unavailable": "Operation history could not be read",
	"dirty-or-untracked-files": "Dirty or untracked files remain",
	"owned-resources": "Owned resources remain",
	"foreign-owned-resources": "Other-scope resources remain in this workspace",
	"pending-admission": "Pending resource admissions remain",
	"shared-service-leases": "Shared-service leases remain",
	"foreign-shared-service-leases": "Other-scope shared-service leases remain",
	"active-execution": "Active operations remain",
	"unresolved-inspection": "Unresolved inspection holds remain",
	"commit-retention-uncertain": "Commit retention is not recorded upstream"
};

function blockerLabel(value) {
	return blockerLabels[text(value)] || text(value) || "Unknown blocker";
}

function retentionLabel(value) {
	var raw = text(value);
	if (raw === "upstream-recorded") return "Upstream recorded";
	if (raw === "unpushed") return "Ahead of upstream";
	if (raw === "no-upstream") return "No upstream branch";
	if (raw === "unknown") return "Unknown";
	return raw || "Unknown";
}

function blockCard(title, badges, rows) {
	var card = makeCard(title, []);
	var badgesNode = card.item.querySelector(".item-title");
	(badges || []).forEach(function (badge) {
		if (badge instanceof Node) badgesNode.appendChild(badge);
		else if (typeof badge === "string") appendBadge(badgesNode, badge, "");
		else if (Array.isArray(badge)) appendBadge(badgesNode, badge[0], badge[1], badge[2]);
	});
	(rows || []).forEach(function (row) {
		appendMetaRow(card.main, row[0], row[1]);
	});
	return card.item;
}

function pathNode(value) {
	return element("span", "mono-wrap", text(value) || "Not recorded");
}

view.header = function(payload) {
	var directory = text(payload.directory);
	appendContext("Directory", shortId(directory.replace(/^[/]+/, "")) || directory, directory, true);
	var branch = text(payload.branch);
	if (branch) appendContext("Branch", branch, "Current branch", false);
	var blockers = Array.isArray(payload.blockers) ? payload.blockers : [];
	appendContext("Blockers", String(blockers.length), "Retirement blockers", false);
	setHeaderChip(
		payload.removalAllowed ? "Can remove" : "Blocked",
		payload.removalAllowed ? "success" : "warning"
	);
};

view.footer = function(payload) {
	if (!payload) {
		setFooter("", "");
		return;
	}
	var blockers = Array.isArray(payload.blockers) ? payload.blockers : [];
	setFooter(
		"Read-only retirement preflight; never removes a worktree or stops resources.",
		payload.removalAllowed ? "Removal allowed by preflight" : blockers.length + (blockers.length === 1 ? " blocker" : " blockers")
	);
};

view.render = function(payload, query) {
	var blockers = Array.isArray(payload.blockers) ? payload.blockers : [];
	var unc = Array.isArray(payload.uncertainty) ? payload.uncertainty : [];
	var directories = Array.isArray(payload.instanceDirectories) ? payload.instanceDirectories : [];
	var owned = Array.isArray(payload.owned) ? payload.owned : [];
	var foreignOwned = Array.isArray(payload.foreignOwned) ? payload.foreignOwned : [];
	var leases = Array.isArray(payload.leases) ? payload.leases : [];
	var foreignLeases = Array.isArray(payload.foreignLeases) ? payload.foreignLeases : [];
	var pending = Array.isArray(payload.pending) ? payload.pending : [];
	var dirty = finite(payload.dirtyFiles) ? payload.dirtyFiles : 0;
	var active = finite(payload.activeOperations) ? payload.activeOperations : 0;
	var unresolved = finite(payload.unresolvedOperations) ? payload.unresolvedOperations : 0;
	appendMetric(dirty, "Dirty files", dirty > 0 ? "warning" : "neutral");
	appendMetric(owned.length + foreignOwned.length, "Owned", (owned.length + foreignOwned.length) > 0 ? "warning" : "neutral");
	appendMetric(leases.length + foreignLeases.length, "Leases", (leases.length + foreignLeases.length) > 0 ? "warning" : "neutral");
	appendMetric(blockers.length, "Blockers", blockers.length > 0 ? "warning" : "success");
	appendMetric(active + unresolved, "Operations", (active + unresolved) > 0 ? "warning" : "neutral");
	if (payload.removalAllowed) {
		setNotice("Preflight found no blockers at this moment. Host-native worktree removal, branch deletion and session departure remain separate explicit actions.");
	} else if (blockers.length) {
		setNotice("Retirement is blocked until the listed items are resolved. This view never stops, deletes, commits, pushes or leaves the workspace.");
	}
	var haystack = [
		text(payload.directory), text(payload.branch), text(payload.commitRetention),
		blockerLabelList(blockers), unc.join(" "), directories.join(" "),
		owned.map(function (r) { return [r.app, r.kind, r.runtimeId, r.workspace].join(" "); }).join(" "),
		foreignOwned.map(function (r) { return [r.scope, r.app, r.kind, r.runtimeId, r.workspace].join(" "); }).join(" "),
		leases.map(function (r) { return [r.app, r.target, r.workspace].join(" "); }).join(" "),
		foreignLeases.map(function (r) { return [r.app, r.target, r.workspace].join(" "); }).join(" "),
		pending.map(function (r) { return [r.workspace, r.scope].join(" "); }).join(" ")
	];
	if (!matchesValues([haystack], query)) {
		showEmpty("No matching preflight details", "No blocker, directory, resource or lease matches “" + text(query).trim() + "”.");
		return;
	}
	if (!blockers.length && !unc.length) {
		// Still show the summary cards below; the notice already explains readiness.
	}
	var section = makeSection("Blockers", blockers.length ? blockers.length + (blockers.length === 1 ? " blocker" : " blockers") : "None");
	if (blockers.length) {
		var row = element("div", "chip-row");
		blockers.forEach(function (code) {
			var badge = element("span", "kind-badge", blockerLabel(code));
			if (text(code) !== blockerLabel(code)) badge.title = text(code);
			badge.setAttribute("data-tone", "warning");
			row.appendChild(badge);
		});
		section.items.appendChild(row);
	} else {
		section.items.appendChild(element("div", "item", "No blockers were reported."));
	}
	if (unc.length) {
		section.items.appendChild(element("div", "item-sub", "Uncertainty: " + unc.map(blockerLabel).join(" · ")));
	}
	els.content.appendChild(section.root);

	var dirSection = makeSection("Instance directories", directories.length + (directories.length === 1 ? " path" : " paths"));
	directories.forEach(function (directory) {
		dirSection.items.appendChild(element("div", "item mono-wrap", text(directory)));
	});
	if (!directories.length) dirSection.items.appendChild(element("div", "item muted-text", "No instance directories recorded."));
	els.content.appendChild(dirSection.root);

	var resourceSection = makeSection("Owned and foreign resources", String(owned.length + foreignOwned.length));
	owned.forEach(function (item) {
		resourceSection.items.appendChild(blockCard(
			text(item.app) || "Unknown app",
			[["owned", "accent", "Owned by this client scope."], text(item.kind) || "resource"],
			[
				["Runtime ID", [element("span", "mono", text(item.runtimeId) || "Not recorded")]],
				["Workspace", [pathNode(item.workspace)]]
			]
		));
	});
	foreignOwned.forEach(function (item) {
		resourceSection.items.appendChild(blockCard(
			text(item.app) || "Unknown app",
			[["foreign scope", "warning", "Owned by another scope."], text(item.kind) || "resource"],
			[
				["Scope", [idSpan(item.scope, "scope") || element("span", "muted-text", "Not recorded")]],
				["Runtime ID", [element("span", "mono", text(item.runtimeId) || "Not recorded")]],
				["Workspace", [pathNode(item.workspace)]]
			]
		));
	});
	if (!owned.length && !foreignOwned.length)
		resourceSection.items.appendChild(element("div", "item muted-text", "No owned resources recorded in these directories."));
	els.content.appendChild(resourceSection.root);

	var leaseSection = makeSection("Shared-service leases", String(leases.length + foreignLeases.length));
	leases.forEach(function (lease) {
		leaseSection.items.appendChild(blockCard(
			(text(lease.app) || "Unknown app") + " / " + (text(lease.target) || "target"),
			[["owned lease", "accent"]],
			[["Workspace", [pathNode(lease.workspace)]]]
		));
	});
	foreignLeases.forEach(function (lease) {
		leaseSection.items.appendChild(blockCard(
			(text(lease.app) || "Unknown app") + " / " + (text(lease.target) || "target"),
			[["foreign lease", "warning", "Leased by another scope."]],
			[["Workspace", [pathNode(lease.workspace)]]]
		));
	});
	if (!leases.length && !foreignLeases.length)
		leaseSection.items.appendChild(element("div", "item muted-text", "No shared-service leases recorded in these directories."));
	els.content.appendChild(leaseSection.root);

	var pendingSection = makeSection("Pending admissions", pending.length + (pending.length === 1 ? " pending" : " pending"));
	pending.forEach(function (item) {
		pendingSection.items.appendChild(blockCard(
			text(item.workspace) || "Unidentified workspace",
			[["pending", "warning"]],
			[["Scope", [idSpan(item.scope, "scope") || element("span", "muted-text", "Not recorded")]]]
		));
	});
	if (!pending.length)
		pendingSection.items.appendChild(element("div", "item muted-text", "No pending admissions recorded."));
	els.content.appendChild(pendingSection.root);

	var summarySection = makeSection("Retention and authority", "");
	summarySection.items.appendChild(blockCard(
		"Workspace",
		[["commit retention: " + retentionLabel(payload.commitRetention), payload.commitRetention === "upstream-recorded" ? "success" : "warning"]],
		[
			["Directory", [pathNode(payload.directory)]],
			["Branch", [element("span", "mono", text(payload.branch) || "Not recorded")]],
			["Retention", [retentionLabel(payload.commitRetention)]],
			["Removal", [payload.removalAllowed ? "Allowed by preflight" : "Blocked"]],
			["Authority", [text(payload.removalAuthority) || "Not recorded"]],
			["Branch deletion", [text(payload.branchDeletion) || "Not recorded"]],
			["Session departure", [text(payload.sessionDeparture) || "Not recorded"]]
		]
	));
	summarySection.items.appendChild(element("div", "body-text", text(payload.guidance) || ""));
	els.content.appendChild(summarySection.root);
};

function blockerLabelList(blockers) {
	return blockers.map(blockerLabel).join(" ");
}
`,
});

export const configRevisionViewHtml = createAppView({
	title: "Configuration revision",
	eyebrow: "Configuration",
	heading: "Configuration revision",
	tool: "env_config_revision",
	filterPlaceholder: "Filter repositories",
	script: `
view.emptyTitle = "Configuration revision unavailable";
view.emptyDetail = "Open env_config_revision to read the current configuration digest and counts.";

view.header = function(payload) {
	var digest = text(payload.digest);
	appendContext("Digest", shortId(digest), digest, true);
	if (finite(payload.apps)) appendContext("Apps", String(payload.apps), "Configured applications", false);
	if (finite(payload.targets)) appendContext("Targets", String(payload.targets), "Configured targets", false);
	if (payload.provisioning) appendContext("Provisioning", "Enabled", "Provider-backed app provisioning is available", false);
	setHeaderChip("Read-only snapshot", "accent");
};

view.footer = function(payload) {
	if (!payload) {
		setFooter("", "");
		return;
	}
	setFooter(
		"Read-only configuration revision; modifications use guarded env_app_* and env_target_* tools.",
		shortId(payload.digest) || "digest unavailable"
	);
};

view.render = function(payload, query) {
	var digest = text(payload.digest);
	var apps = finite(payload.apps) ? payload.apps : 0;
	var targets = finite(payload.targets) ? payload.targets : 0;
	var repositories = Array.isArray(payload.repositories) ? payload.repositories.map(text).filter(Boolean) : [];
	appendMetric(apps, "Apps", "accent");
	appendMetric(targets, "Targets", "accent");
	appendMetric(repositories.length, "Repositories", "neutral");
	if (payload.provisioning) appendMetric("On", "Provisioning", "success");
	var matchedRepos = repositories.filter(function (repository) {
		return matchesValues([repository], query);
	});
	var section = makeSection("Current revision", "");
	var card = makeCard("environments.json", []);
	var badges = card.item.querySelector(".item-title");
	appendBadge(badges, "digest " + shortId(digest), "accent", digest);
	if (payload.provisioning) appendBadge(badges, "provisioning", "success");
	card.main.appendChild(makeKv([
		["Digest", element("span", "mono-wrap", digest || "Not recorded")],
		["Applications", String(apps)],
		["Targets", String(targets)],
		["Repositories", String(repositories.length)],
		["Provisioning", payload.provisioning ? "Available" : "Not configured"]
	]));
	section.items.appendChild(card.item);
	els.content.appendChild(section.root);

	var repoSection = makeSection(
		"Authorized repositories",
		query.trim() && repositories.length
			? matchedRepos.length + " of " + repositories.length
			: String(repositories.length)
	);
	if (matchedRepos.length) {
		matchedRepos.forEach(function (repository) {
			repoSection.items.appendChild(element("div", "item mono-wrap", repository));
		});
	} else if (!repositories.length) {
		repoSection.items.appendChild(element("div", "item muted-text", "No repositories are authorized for this client."));
	} else {
		repoSection.items.appendChild(element("div", "item muted-text", "No authorized repository path matches “" + text(query).trim() + "”."));
	}
	els.content.appendChild(repoSection.root);
};
`,
});
