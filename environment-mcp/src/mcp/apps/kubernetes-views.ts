import { createAppView } from "./view-kit.ts";

function clusterCommon() {
	return `
function statusTone(status) {
	var value = text(status).toLowerCase();
	if (!value) return "";
	if (value.indexOf("fail") !== -1 || value.indexOf("error") !== -1 || value.indexOf("crash") !== -1 || value.indexOf("backoff") !== -1 || value.indexOf("evict") !== -1)
		return "error";
	if (value.indexOf("pending") !== -1 || value.indexOf("terminat") !== -1 || value.indexOf("unknown") !== -1 || value.indexOf("warn") !== -1)
		return "warning";
	if (value.indexOf("running") !== -1 || value.indexOf("active") !== -1 || value.indexOf("ready") !== -1 || value.indexOf("succeeded") !== -1 || value.indexOf("completed") !== -1 || value.indexOf("bound") !== -1)
		return "success";
	return "";
}

function namespaceContext(payload) {
	var cluster = text(payload.cluster);
	if (cluster) appendContext("Cluster", cluster, "Authorized Kubernetes cluster", true);
	var namespace = text(payload.namespace);
	if (namespace) appendContext("Namespace", namespace, "Explicit non-system namespace", false);
}

function outputSection(title, output, query) {
	var section = makeSection(title, "");
	section.items.appendChild(codeElement(output, query));
	return section.root;
}
`;
}

export const clustersViewHtml = createAppView({
	title: "Kubernetes clusters",
	eyebrow: "Kubernetes",
	heading: "Kubernetes clusters",
	tool: "env_clusters",
	filterPlaceholder: "Filter clusters",
	script: `
view.emptyTitle = "No Kubernetes clusters";
view.emptyDetail = "No Kubernetes cluster is authorized for this client's visible repositories.";

view.header = function (payload) {
	var clusters = Array.isArray(payload.clusters) ? payload.clusters : [];
	appendContext("Clusters", String(clusters.length), "Authorized clusters", true);
	setHeaderChip(
		clusters.length > 0 ? "Authorized" : "None",
		clusters.length > 0 ? "accent" : ""
	);
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var clusters = Array.isArray(payload.clusters) ? payload.clusters : [];
	setFooter(
		"Read-only cluster authorization list; this view never executes kubectl or changes kubeconfig.",
		clusters.length + (clusters.length === 1 ? " cluster" : " clusters")
	);
};

view.render = function (payload, query) {
	var clusters = Array.isArray(payload.clusters)
		? payload.clusters.filter(function (cluster) { return cluster && typeof cluster === "object"; })
		: [];
	if (!clusters.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var repoTotal = clusters.reduce(function (total, cluster) {
		return total + (Array.isArray(cluster.repositories) ? cluster.repositories.length : 0);
	}, 0);
	appendMetric(clusters.length, "Clusters", "accent");
	appendMetric(repoTotal, "Repository links", "neutral");
	var matched = clusters.filter(function (cluster) {
		var repositories = Array.isArray(cluster.repositories) ? cluster.repositories : [];
		return matchesValues([text(cluster.id), text(cluster.context)].concat(repositories), query);
	});
	if (!matched.length) {
		showEmpty("No matching clusters", "No cluster matches “" + text(query).trim() + "”. Try an ID, context or repository path.");
		return;
	}
	var section = makeSection(
		"Authorized clusters",
		query.trim() ? matched.length + " of " + clusters.length : String(clusters.length)
	);
	matched.forEach(function (cluster) {
		var title = element("span", "app-name mono", text(cluster.id) || "Unknown cluster");
		var card = makeCard(title, []);
		var badges = card.item.querySelector(".item-title");
		if (text(cluster.context)) appendBadge(badges, text(cluster.context), "");
		var repositories = Array.isArray(cluster.repositories) ? cluster.repositories : [];
		appendMetaRow(card.main, "Context", [element("span", "mono-wrap", text(cluster.context) || "Not recorded")]);
		var repoParts = repositories.map(function (repository) {
			return element("span", "mono-wrap", text(repository));
		});
		appendMetaRow(card.main, "Repositories", repoParts);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const clusterResourcesViewHtml = createAppView({
	title: "Kubernetes resources",
	eyebrow: "Cluster resources",
	heading: "Kubernetes resources",
	tool: "env_cluster_resources",
	filterPlaceholder: "Filter resources",
	script: `${clusterCommon()}
view.emptyTitle = "No resources";
view.emptyDetail = "No deployments, statefulsets, pods or services were returned for this namespace.";

view.header = function (payload) {
	namespaceContext(payload);
	var items = Array.isArray(payload.items) ? payload.items : [];
	appendContext("Resources", String(items.length), "Observed resources", false);
	setHeaderChip(
		payload.truncated ? "Truncated" : items.length > 0 ? "Observed" : "Empty",
		payload.truncated ? "warning" : items.length > 0 ? "accent" : ""
	);
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var items = Array.isArray(payload.items) ? payload.items : [];
	setFooter(
		"Read-only namespace resources; this view never applies, deletes or scales workloads.",
		items.length + (items.length === 1 ? " resource" : " resources") +
			(payload.truncated ? " · truncated" : "")
	);
};

view.render = function (payload, query) {
	var items = Array.isArray(payload.items)
		? payload.items.filter(function (item) { return item && typeof item === "object"; })
		: [];
	if (!items.length) {
		if (text(payload.output)) {
			els.content.appendChild(outputSection("kubectl output", payload.output, query));
			return;
		}
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var restarts = items.reduce(function (total, item) {
		return total + (finite(item.restarts) ? item.restarts : 0);
	}, 0);
	var pods = items.filter(function (item) { return text(item.kind).toLowerCase() === "pod"; }).length;
	var services = items.filter(function (item) { return text(item.kind).toLowerCase() === "service"; }).length;
	var unhealthy = items.filter(function (item) {
		return statusTone(item.status) === "error" || statusTone(item.status) === "warning";
	}).length;
	appendMetric(items.length, "Resources", "accent");
	appendMetric(pods, "Pods", "neutral");
	appendMetric(services, "Services", "neutral");
	appendMetric(restarts, "Restarts", restarts > 0 ? "warning" : "neutral");
	if (unhealthy > 0) appendMetric(unhealthy, "Attention", "warning");
	if (payload.truncated) setNotice("The namespace listing was truncated; only bounded results are shown.");
	var matched = items.filter(function (item) {
		return matchesValues([
			text(item.kind), text(item.name), text(item.status), text(item.ready),
			text(item.age), Array.isArray(item.containers) ? item.containers.join(" ") : ""
		], query);
	});
	if (!matched.length) {
		showEmpty("No matching resources", "No resource matches “" + text(query).trim() + "”. Try a kind, name, status or container.");
		return;
	}
	var section = makeSection(
		"Namespace resources",
		query.trim() ? matched.length + " of " + items.length : String(items.length)
	);
	matched.forEach(function (item) {
		var kind = text(item.kind) || "resource";
		var status = text(item.status);
		var card = makeCard(element("span", "app-name mono-wrap", text(item.name) || "Unnamed resource"), []);
		var badges = card.item.querySelector(".item-title");
		appendBadge(badges, kind, "");
		if (status) appendBadge(badges, status, statusTone(status));
		if (text(item.ready)) appendBadge(badges, "ready " + text(item.ready), statusTone(item.ready));
		if (finite(item.restarts) && item.restarts > 0) appendBadge(badges, "restarts " + item.restarts, "warning");
		if (Array.isArray(item.containers) && item.containers.length) {
			appendMetaRow(card.main, "Containers", item.containers.map(function (container) {
				return element("span", "mono", text(container));
			}));
		}
		if (text(item.age)) appendMetaRow(card.main, "Age", [text(item.age)]);
		if (text(item.createdAt)) appendMetaRow(card.main, "Created", [formatWhen(item.createdAt)]);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const clusterNamespacesViewHtml = createAppView({
	title: "Kubernetes namespaces",
	eyebrow: "Namespaces",
	heading: "Kubernetes namespaces",
	tool: "env_cluster_namespaces",
	filterPlaceholder: "Filter namespaces",
	script: `
view.emptyTitle = "No namespaces";
view.emptyDetail = "No non-system namespace was returned for this cluster.";

view.header = function (payload) {
	var cluster = text(payload.cluster);
	if (cluster) appendContext("Cluster", cluster, "Authorized Kubernetes cluster", true);
	var namespaces = Array.isArray(payload.namespaces) ? payload.namespaces : [];
	appendContext("Namespaces", String(namespaces.length), "Non-system namespaces", false);
	setHeaderChip(namespaces.length > 0 ? "Namespaces" : "Empty", namespaces.length > 0 ? "accent" : "");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var namespaces = Array.isArray(payload.namespaces) ? payload.namespaces : [];
	setFooter(
		"Read-only namespace list; this view never creates or deletes namespaces.",
		namespaces.length + (namespaces.length === 1 ? " namespace" : " namespaces")
	);
};

view.render = function (payload, query) {
	var namespaces = Array.isArray(payload.namespaces)
		? payload.namespaces.map(text).filter(Boolean)
		: [];
	if (!namespaces.length) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var matched = namespaces.filter(function (name) {
		return matchesValues([name], query);
	});
	if (!matched.length) {
		showEmpty("No matching namespaces", "No namespace matches “" + text(query).trim() + "”.");
		return;
	}
	appendMetric(namespaces.length, "Namespaces", "accent");
	var section = makeSection(
		"Non-system namespaces",
		query.trim() ? matched.length + " of " + namespaces.length : String(namespaces.length)
	);
	matched.forEach(function (name) {
		var row = element("article", "item");
		var main = element("div", "item-main");
		var title = element("div", "item-title");
		title.appendChild(element("span", "app-name mono", name));
		main.appendChild(title);
		row.appendChild(main);
		section.items.appendChild(row);
	});
	els.content.appendChild(section.root);
};
`,
});

export const clusterEventsViewHtml = createAppView({
	title: "Kubernetes events",
	eyebrow: "Cluster events",
	heading: "Kubernetes events",
	tool: "env_cluster_events",
	filterPlaceholder: "Filter events",
	script: `${clusterCommon()}
view.emptyTitle = "No events";
view.emptyDetail = "No recent events were returned for this namespace.";

function eventTone(type) {
	var value = text(type).toLowerCase();
	if (value === "error") return "error";
	if (value === "warning") return "warning";
	if (value === "normal") return "success";
	return "";
}

view.header = function (payload) {
	namespaceContext(payload);
	var events = Array.isArray(payload.events) ? payload.events : [];
	var warnings = events.filter(function (event) {
		var type = text(event.type).toLowerCase();
		return type === "warning" || type === "error";
	}).length;
	appendContext("Events", String(events.length), "Recent namespace events", false);
	if (warnings > 0) appendContext("Attention", String(warnings), "Warning or error events", false);
	setHeaderChip(
		payload.truncated ? "Truncated" : warnings > 0 ? "Attention" : events.length > 0 ? "Normal" : "Empty",
		payload.truncated || warnings > 0 ? "warning" : events.length > 0 ? "success" : ""
	);
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var events = Array.isArray(payload.events) ? payload.events : [];
	setFooter(
		"Read-only namespace events; this view never deletes or drains resources.",
		events.length + (events.length === 1 ? " event" : " events") +
			(payload.truncated ? " · truncated" : "")
	);
};

view.render = function (payload, query) {
	var events = Array.isArray(payload.events)
		? payload.events.filter(function (event) { return event && typeof event === "object"; })
		: [];
	if (!events.length) {
		if (text(payload.output)) {
			els.content.appendChild(outputSection("kubectl get events", payload.output, query));
			return;
		}
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	var warnings = events.filter(function (event) {
		var type = text(event.type).toLowerCase();
		return type === "warning" || type === "error";
	}).length;
	appendMetric(events.length, "Events", "accent");
	if (warnings > 0) appendMetric(warnings, "Attention", "warning");
	if (payload.truncated) setNotice("The event listing was truncated; only the most recent bounded events are shown.");
	var matched = events.filter(function (event) {
		return matchesValues([
			text(event.type), text(event.reason), text(event.object), text(event.message),
			formatWhen(event.lastTimestamp)
		], query);
	});
	if (!matched.length) {
		showEmpty("No matching events", "No event matches “" + text(query).trim() + "”. Try a reason, object or message.");
		return;
	}
	var section = makeSection(
		"Recent events",
		query.trim() ? matched.length + " of " + events.length : String(events.length)
	);
	matched.forEach(function (event) {
		var type = text(event.type);
		var card = makeCard(text(event.reason) || "Event", []);
		var badges = card.item.querySelector(".item-title");
		if (type) appendBadge(badges, type, eventTone(type));
		if (finite(event.count) && event.count > 1) appendBadge(badges, "x" + event.count, "");
		var when = formatWhen(event.lastTimestamp);
		if (when) appendBadge(badges, when, "");
		if (text(event.object)) appendMetaRow(card.main, "Object", [element("span", "mono-wrap", text(event.object))]);
		if (text(event.message)) appendMetaRow(card.main, "Message", [element("span", "body-text", text(event.message))]);
		section.items.appendChild(card.item);
	});
	els.content.appendChild(section.root);
};
`,
});

export const clusterDescribeViewHtml = createAppView({
	title: "Kubernetes describe",
	eyebrow: "Describe",
	heading: "Kubernetes describe",
	tool: "env_cluster_describe",
	filterPlaceholder: "Filter describe output",
	script: `${clusterCommon()}
view.emptyTitle = "Describe output unavailable";
view.emptyDetail = "Open env_cluster_describe with a cluster, namespace, kind and resource name.";

view.header = function (payload) {
	namespaceContext(payload);
	var kind = text(payload.kind);
	var name = text(payload.name);
	if (kind) appendContext("Kind", kind, "Resource kind", false);
	if (name) appendContext("Name", name, "Resource name", false);
	setHeaderChip(payload.truncated ? "Truncated" : "Described", payload.truncated ? "warning" : "accent");
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var lines = text(payload.output) ? text(payload.output).split("\\n").length : 0;
	setFooter(
		"Read-only kubectl describe output; this view never edits or deletes the resource.",
		lines + (lines === 1 ? " line" : " lines") + (payload.truncated ? " · truncated" : "")
	);
};

view.render = function (payload, query) {
	if (!text(payload.output).trim()) {
		showEmpty(view.emptyTitle, "The server returned no describe output for this resource.");
		return;
	}
	var title = "Describe " + (text(payload.kind) || "resource") + (text(payload.name) ? " " + text(payload.name) : "");
	els.content.appendChild(outputSection(title, payload.output, query));
};
`,
});

export const podLogsViewHtml = createAppView({
	title: "Kubernetes pod logs",
	eyebrow: "Pod logs",
	heading: "Kubernetes pod logs",
	tool: "env_pod_logs",
	filterPlaceholder: "Filter log lines",
	script: `${clusterCommon()}
view.emptyTitle = "No pod logs";
view.emptyDetail = "No log output was returned for this pod.";

view.header = function (payload) {
	namespaceContext(payload);
	if (text(payload.pod)) appendContext("Pod", text(payload.pod), "Pod name", false);
	if (text(payload.container)) appendContext("Container", text(payload.container), "Container name", false);
	if (payload.previous) appendContext("Previous", "Yes", "Logs from the prior container instance", false);
	setHeaderChip(
		payload.previous ? "Previous" : payload.truncated ? "Truncated" : "Logs",
		payload.previous || payload.truncated ? "warning" : "accent"
	);
};

view.footer = function (payload) {
	if (!payload) { setFooter("", ""); return; }
	var lines = text(payload.output) ? text(payload.output).split("\\n").length : 0;
	setFooter(
		"Read-only bounded pod logs; this view never execs or restarts containers.",
		lines + (lines === 1 ? " line" : " lines") +
			(payload.previous ? " · previous container" : "") +
			(payload.truncated ? " · truncated" : "")
	);
};

view.render = function (payload, query) {
	if (!text(payload.output).trim()) {
		showEmpty(view.emptyTitle, view.emptyDetail);
		return;
	}
	if (payload.truncated) setNotice("Log output is bounded and may be truncated; only the requested tail is shown.");
	els.content.appendChild(outputSection("Pod logs", payload.output, query));
};
`,
});
