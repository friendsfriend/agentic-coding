// Shared design-review model: a TypeScript port of the rune-parts outline parser,
// checker, and serializer, plus element identity, filtering, and comment mentions.
// This file is imported by both the server plugin and the GUI plugin.

export interface Part {
	readonly name: string;
	readonly tone?: string;
	readonly key: string;
	readonly text: string;
	readonly detail: string;
}

export interface OutlineNode {
	readonly part: Part;
	/** 1-based line in the original outline source. */
	readonly line: number;
	/** Leading space count; a tab counts as two spaces. */
	readonly indent: number;
	readonly kids: readonly OutlineNode[];
}

export type KidsSpec = "any" | "none" | readonly string[];

export interface PartSpec {
	readonly name: string;
	readonly syntax: string;
	readonly about: string;
	readonly kids: KidsSpec;
}

export const CATALOG: readonly PartSpec[] = [
	{
		name: "row",
		syntax: "row",
		about: "kids side by side; stacks on a narrow screen",
		kids: "any",
	},
	{
		name: "col",
		syntax: "col",
		about: "kids stacked, as one column of a row",
		kids: "any",
	},
	{
		name: "box",
		syntax: "box [Title]",
		about: "a quiet filled frame, its title a faint label",
		kids: "any",
	},
	{
		name: "screen",
		syntax: "screen [Title]",
		about: "a desktop window around its kids",
		kids: "any",
	},
	{
		name: "phone",
		syntax: "phone [Title]",
		about: "an iPhone-shaped frame around its kids",
		kids: "any",
	},
	{
		name: "arrow",
		syntax: "arrow",
		about: "points from the kid before to the next",
		kids: "none",
	},
	{
		name: "title",
		syntax: "title Words",
		about: "a short heading inside a frame",
		kids: "none",
	},
	{
		name: "text",
		syntax: "text Words",
		about: "a sentence; Markdown, PRs and cards draw as chips",
		kids: "none",
	},
	{
		name: "item",
		syntax: "item [{tone}] Label [· detail]",
		about: "a row with a status mark and a quiet detail",
		kids: "none",
	},
	{
		name: "kv",
		syntax: "kv Label: [{tone}] value [· detail]",
		about: "a label and its value, ruled like facts",
		kids: "none",
	},
	{
		name: "say",
		syntax: "say Who [{how}]: words",
		about: "a chat line: you on the right, others left",
		kids: ["tools"],
	},
	{
		name: "tools",
		syntax: "tools a, b",
		about: "the tools the chat line above used",
		kids: "none",
	},
	{
		name: "from",
		syntax: "from Name",
		about: "who a phone thread is from, as its header",
		kids: "none",
	},
	{
		name: "toggle",
		syntax: "toggle {on|off} Label",
		about: "a switch, right-aligned beside its label",
		kids: "none",
	},
	{
		name: "button",
		syntax: "button [{primary}] Label",
		about: "a pill button",
		kids: "none",
	},
	{
		name: "field",
		syntax: "field [Placeholder]",
		about: "a text field with its placeholder",
		kids: "none",
	},
	{
		name: "chips",
		syntax: "chips a, b, c",
		about: "small labels in a row",
		kids: "none",
	},
	{
		name: "rule",
		syntax: "rule",
		about: "a hairline between kids",
		kids: "none",
	},
];

export function spec(name: string): PartSpec | undefined {
	return CATALOG.find((item) => item.name === name);
}

export function catalogNames(): string {
	return CATALOG.map((item) => item.name).join(", ");
}

function tonePrefix(value: string): [string | undefined, string] {
	if (!value.startsWith("{")) return [undefined, value];
	const rest = value.slice(1);
	const close = rest.indexOf("}");
	if (close < 0) return [undefined, value];
	const word = rest.slice(0, close);
	if (!word.trim() || word.length > 32 || word.includes("{")) {
		return [undefined, value];
	}
	return [word.trim(), rest.slice(close + 1).trimStart()];
}

function splitDetail(value: string): [string, string] {
	const sep = value.indexOf(" · ");
	if (sep < 0) return [value.trim(), ""];
	return [value.slice(0, sep).trim(), value.slice(sep + 3).trim()];
}

export function parsePart(line: string): Part {
	const trimmed = line.trim();
	const space = trimmed.indexOf(" ");
	const name = space < 0 ? trimmed : trimmed.slice(0, space);
	const rest = space < 0 ? "" : trimmed.slice(space + 1).trim();

	if (name === "say") {
		let head = "";
		let words = "";
		const colon = rest.indexOf(": ");
		if (colon >= 0) {
			head = rest.slice(0, colon);
			words = rest.slice(colon + 2);
		} else if (rest.endsWith(":")) {
			head = rest.slice(0, -1);
		} else {
			words = rest;
		}
		let key = head.trim();
		let tone: string | undefined;
		const brace = head.indexOf("{");
		if (brace >= 0) {
			key = head.slice(0, brace).trim();
			const how = head
				.slice(brace + 1)
				.replace(/\}+$/, "")
				.trim();
			if (how) tone = how;
		}
		return { name, tone, key, text: words.trim(), detail: "" };
	}

	if (name === "kv") {
		const colon = rest.indexOf(":");
		const label = colon < 0 ? rest : rest.slice(0, colon);
		const value = colon < 0 ? "" : rest.slice(colon + 1);
		const [tone, untone] = tonePrefix(value.trim());
		const [text, detail] = splitDetail(untone);
		return { name, tone, key: label.trim(), text, detail };
	}

	if (name === "chips" || name === "tools") {
		return { name, key: "", text: rest, detail: "" };
	}

	const [tone, untone] = tonePrefix(rest);
	const [text, detail] = splitDetail(untone);
	return { name, tone, key: "", text, detail };
}

export function nodeWords(node: OutlineNode): string {
	const p = node.part;
	let head = "";
	let sep = "";
	let text = "";
	if (p.key && p.text) {
		head = p.key;
		sep = ": ";
		text = p.text;
	} else if (p.key) {
		head = p.key;
	} else {
		head = p.text;
	}
	const dot = p.detail ? " · " : "";
	return `${head}${sep}${text}${dot}${p.detail}`;
}

export function indentOf(line: string): number {
	let total = 0;
	for (const ch of line) {
		if (!/\s/.test(ch)) break;
		total += ch === "\t" ? 2 : 1;
	}
	return total;
}

export function parseOutline(src: string): OutlineNode[] {
	const entries: { line: number; indent: number; raw: string }[] = [];
	const rawLines = src.split("\n");
	for (let i = 0; i < rawLines.length; i++) {
		const raw = (rawLines[i] ?? "").replace(/\r$/, "");
		if (!raw.trim()) continue;
		entries.push({ line: i + 1, indent: indentOf(raw), raw });
	}
	let at = 0;
	function take(depth: number): OutlineNode[] {
		const out: OutlineNode[] = [];
		while (at < entries.length) {
			const entry = entries[at];
			if (!entry || entry.indent < depth) break;
			at += 1;
			let kids: OutlineNode[] = [];
			const next = entries[at];
			if (next && next.indent > entry.indent) {
				kids = take(next.indent);
			}
			out.push({
				part: parsePart(entry.raw),
				line: entry.line,
				indent: entry.indent,
				kids,
			});
		}
		return out;
	}
	return take(0);
}

export function toPlain(nodes: readonly OutlineNode[]): string {
	const out: string[] = [];
	function walk(nodes: readonly OutlineNode[], depth: number) {
		for (const n of nodes) {
			const words = nodeWords(n);
			if (words) {
				out.push(`${"  ".repeat(depth)}${words}`);
			}
			walk(n.kids, depth + (words ? 1 : 0));
		}
	}
	walk(nodes, 0);
	return out.length ? `${out.join("\n")}\n` : "";
}

export interface BudgetProfile {
	readonly words?: number;
	readonly leafWords: number;
	readonly depth: number;
	readonly nodes: number;
}

export const CARD_PROFILE: BudgetProfile = {
	words: 150,
	leafWords: 22,
	depth: 3,
	nodes: 60,
};

export const CHAT_PROFILE: BudgetProfile = {
	leafWords: 32,
	depth: 4,
	nodes: 120,
};

export interface Issue {
	readonly line: number;
	readonly msg: string;
}

function formatIssue(issue: Issue): string {
	return `line ${issue.line}: ${issue.msg}`;
}

export function formatIssues(issues: readonly Issue[]): string {
	return issues.map(formatIssue).join("\n");
}

export function checkOutline(
	src: string,
	profile: BudgetProfile = CHAT_PROFILE,
): Issue[] {
	const out: Issue[] = [];
	const lines = src.split("\n");
	for (let i = 0; i < lines.length; i++) {
		const line = (lines[i] ?? "").replace(/\r$/, "");
		if (!line.trim()) continue;
		if (line.startsWith("\t")) {
			out.push({ line: i + 1, msg: "indent with spaces, not tabs" });
		} else if (indentOf(line) % 2 === 1) {
			out.push({ line: i + 1, msg: "indent by two spaces a level" });
		}
	}
	const nodes = parseOutline(src);
	if (nodes.length === 0) {
		out.push({ line: 1, msg: "the ui fence is empty" });
	}
	let count = 0;
	walkCheck(nodes, null, 0, profile, out, () => {
		count += 1;
	});
	if (count > profile.nodes) {
		out.push({
			line: 1,
			msg: `${count} lines; the most is ${profile.nodes}. Split it or show less`,
		});
	}
	out.sort((a, b) => a.line - b.line);
	return out;
}

function walkCheck(
	nodes: readonly OutlineNode[],
	parent: OutlineNode | null,
	depth: number,
	profile: BudgetProfile,
	out: Issue[],
	tick: () => void,
) {
	for (const n of nodes) {
		tick();
		const issue = (msg: string) => out.push({ line: n.line, msg });
		const want = parent ? parent.indent + 2 : 0;
		if (n.indent !== want && n.indent % 2 === 0) {
			out.push({
				line: n.line,
				msg: parent
					? `indent two spaces under \`${parent.part.name}\` (line ${parent.line})`
					: "the first line of an outline isn't indented",
			});
		}
		const currentSpec = spec(n.part.name);
		if (!currentSpec) {
			issue(unknownPart(n.part.name));
			walkCheck(n.kids, n, depth, profile, out, tick);
			continue;
		}
		const parentSpec = parent ? spec(parent.part.name) : undefined;
		if (parent && parentSpec && Array.isArray(parentSpec.kids)) {
			if (!parentSpec.kids.includes(currentSpec.name)) {
				issue(
					`\`${parent.part.name}\` takes only ${parentSpec.kids
						.map((name) => `\`${name}\``)
						.join(", ")} under it`,
				);
			}
		}
		if (currentSpec.kids === "none" && n.kids.length > 0) {
			issue(
				`\`${currentSpec.name}\` takes nothing under it; put the indented lines in a \`box\``,
			);
		}
		const nextDepth = depth + (currentSpec.kids === "any" ? 1 : 0);
		if (currentSpec.kids === "any" && nextDepth === profile.depth + 1) {
			issue(`frames nested ${nextDepth} deep; the most is ${profile.depth}`);
		}
		const words = nodeWords(n).split(/\s+/).filter(Boolean).length;
		if (words > profile.leafWords) {
			issue(`${words} words on one line; the most is ${profile.leafWords}`);
		}
		const p = n.part;
		switch (currentSpec.name) {
			case "toggle":
				if (p.tone !== "on" && p.tone !== "off") {
					issue("`toggle` needs {on} or {off} before its label");
				}
				break;
			case "say":
				if (!p.key) issue("`say` needs a speaker: `say Kit: words`");
				break;
			case "kv":
				if (!p.key || !p.text) {
					issue("`kv` is written `kv Label: value`");
				}
				break;
			case "item":
			case "title":
			case "text":
			case "from":
			case "tools":
			case "chips":
				if (!p.text) issue(`\`${currentSpec.name}\` needs words after it`);
				break;
			default:
				break;
		}
		walkCheck(n.kids, n, nextDepth, profile, out, tick);
	}
}

const ALIASES: Readonly<Record<string, string>> = {
	said: "say",
	chat: "say",
	msg: "say",
	chip: "chips",
	tag: "chips",
	tags: "chips",
	frame: "box",
	card: "box",
	panel: "box",
	group: "box",
	window: "screen",
	column: "col",
	stack: "col",
	heading: "title",
	h: "title",
	label: "title",
	input: "field",
	switch: "toggle",
	divider: "rule",
	hr: "rule",
	line: "rule",
	p: "text",
	para: "text",
};

function unknownPart(name: string): string {
	const alias = ALIASES[name];
	if (alias) return `unknown part \`${name}\`; did you mean \`${alias}\`?`;
	let near: string | undefined;
	let best = Number.POSITIVE_INFINITY;
	for (const item of CATALOG) {
		const d = levenshtein(name, item.name);
		const limit = Math.min(2, Math.floor(item.name.length / 2));
		if (d <= limit && d < best) {
			best = d;
			near = item.name;
		}
	}
	if (near) return `unknown part \`${name}\`; did you mean \`${near}\`?`;
	return `unknown part \`${name}\`; parts: ${catalogNames()}`;
}

function levenshtein(a: string, b: string): number {
	const left = Array.from(a);
	const right = Array.from(b);
	let prev = new Array<number>(right.length + 1);
	let cur = new Array<number>(right.length + 1);
	for (let j = 0; j <= right.length; j++) prev[j] = j;
	for (let i = 0; i < left.length; i++) {
		cur[0] = i + 1;
		for (let j = 0; j < right.length; j++) {
			cur[j + 1] = Math.min(
				(prev[j] ?? 0) + Number(left[i] !== right[j]),
				(prev[j + 1] ?? 0) + 1,
				(cur[j] ?? 0) + 1,
			);
		}
		[prev, cur] = [cur, prev];
	}
	return prev[right.length] ?? 0;
}

// ---------------------------------------------------------------------------
// Review documents, elements, and filtering.

export type DesignReviewStatus =
	| "pending"
	| "accepted"
	| "changes_requested"
	| "cancelled";

export interface DesignStats {
	readonly screens: number;
	readonly elements: number;
}

export interface DesignReview {
	readonly id: string;
	readonly messageID?: string;
	readonly status?: DesignReviewStatus;
	readonly summary: string;
	readonly source: string;
	readonly removed: readonly string[];
	readonly comment: string;
}

export interface DesignSummary {
	readonly id: string;
	readonly messageID?: string;
	readonly summary: string;
	readonly status: DesignReviewStatus;
	readonly stats: DesignStats;
}

export interface RemovedElementDetail {
	readonly id: string;
	readonly type: string;
	readonly context: string;
}

export interface DesignElement {
	readonly id: string;
	readonly screenId: string;
	readonly screenTitle: string;
	readonly screenNodeId: string;
	readonly line: number;
	readonly depth: number;
	readonly part: Part;
	readonly label: string;
	readonly context: string;
	readonly detail: string;
	readonly summary: string;
	readonly text: string;
	readonly sourceLine: string;
	readonly parentId?: string;
	readonly childIds: readonly string[];
}

export interface OutlineModel {
	readonly source: string;
	readonly lines: readonly string[];
	readonly roots: readonly OutlineNode[];
	readonly elements: readonly DesignElement[];
	readonly byId: ReadonlyMap<string, DesignElement>;
	readonly stats: DesignStats;
}

function slugifyScreen(text: string): string {
	const slug = text
		.trim()
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return slug || "screen";
}

function primaryLabel(part: Part): string {
	if (part.key && part.text) return `${part.key}: ${part.text}`;
	return part.key || part.text || "";
}

export function buildOutlineModel(source: string): OutlineModel {
	const roots = parseOutline(source);
	const lines = source.split("\n");
	const elements: DesignElement[] = [];
	const scopeCounts = new Map<string, number>();
	const scopes: { id: string; title: string }[] = [];

	function allocateScope(title: string): { id: string; title: string } {
		const base = slugifyScreen(title);
		const count = (scopeCounts.get(base) ?? 0) + 1;
		scopeCounts.set(base, count);
		const id = count === 1 ? base : `${base}-${count}`;
		const scope = { id, title: title.trim() || id };
		scopes.push(scope);
		return scope;
	}

	function buildNode(
		node: OutlineNode,
		parentScope: { id: string; title: string } | undefined,
		parentId: string | undefined,
		parentScreenNodeId: string | undefined,
		depth: number,
		isRoot: boolean,
	): DesignElement[] {
		const startsScope =
			isRoot || node.part.name === "screen" || node.part.name === "phone";
		const scope =
			startsScope || !parentScope
				? allocateScope(primaryLabel(node.part))
				: parentScope;
		const id = `${scope.id}:L${node.line}`;
		const screenNodeId = startsScope ? id : (parentScreenNodeId ?? id);

		const kids: DesignElement[] = [];
		const directChildIds: string[] = [];
		for (const child of node.kids) {
			const built = buildNode(child, scope, id, screenNodeId, depth + 1, false);
			if (built[0]) directChildIds.push(built[0].id);
			kids.push(...built);
		}

		const label = primaryLabel(node.part);
		const context = label ? `"${label}"` : "";
		const detail = node.part.detail;
		const summary = [context, detail].filter(Boolean).join(" · ");
		const sourceLine = lines[node.line - 1] ?? "";
		const element: DesignElement = {
			id,
			screenId: scope.id,
			screenTitle: scope.title,
			screenNodeId,
			line: node.line,
			depth,
			part: node.part,
			label,
			context,
			detail,
			summary,
			text: nodeWords(node),
			sourceLine: sourceLine.replace(/\r$/, "").trim(),
			...(parentId ? { parentId } : {}),
			childIds: directChildIds,
		};
		return [element, ...kids];
	}

	for (const root of roots) {
		elements.push(...buildNode(root, undefined, undefined, undefined, 0, true));
	}
	const byId = new Map<string, DesignElement>();
	for (const element of elements) byId.set(element.id, element);
	const explicitScreens = elements.filter(
		(element) =>
			element.part.name === "screen" || element.part.name === "phone",
	).length;
	const screens =
		explicitScreens > 0 ? explicitScreens : Math.min(1, scopes.length);
	return {
		source,
		lines,
		roots,
		elements,
		byId,
		stats: { screens, elements: elements.length },
	};
}

export type RemovalStatus = "visible" | "removed" | "inherited";

export function removalStatus(
	model: OutlineModel,
	removed: Iterable<string>,
	id: string,
): RemovalStatus {
	const set = removed instanceof Set ? removed : new Set(removed);
	if (set.has(id)) return "removed";
	let parent = model.byId.get(id)?.parentId;
	while (parent) {
		if (set.has(parent)) return "inherited";
		parent = model.byId.get(parent)?.parentId;
	}
	return "visible";
}

export function removedByAncestor(
	model: OutlineModel,
	removed: Iterable<string>,
	id: string,
): string | undefined {
	const set = removed instanceof Set ? removed : new Set(removed);
	let parent = model.byId.get(id)?.parentId;
	while (parent) {
		if (set.has(parent)) return parent;
		parent = model.byId.get(parent)?.parentId;
	}
	return undefined;
}

export function effectiveRemovedIds(
	model: OutlineModel,
	removed: Iterable<string>,
): Set<string> {
	const direct = removed instanceof Set ? removed : new Set(removed);
	const out = new Set<string>();
	for (const element of model.elements) {
		if (direct.has(element.id)) {
			out.add(element.id);
		} else if (element.parentId && out.has(element.parentId)) {
			out.add(element.id);
		}
	}
	return out;
}

export function filteredOutlineSource(
	model: OutlineModel,
	removed: Iterable<string>,
): string {
	const effective = effectiveRemovedIds(model, removed);
	const removedLines = new Set<number>();
	for (const element of model.elements) {
		if (effective.has(element.id)) removedLines.add(element.line);
	}
	return model.lines
		.filter((_, index) => !removedLines.has(index + 1))
		.join("\n");
}

function pruneOutlineNodes(
	nodes: readonly OutlineNode[],
	excluded: ReadonlySet<number>,
): OutlineNode[] {
	const out: OutlineNode[] = [];
	for (const node of nodes) {
		if (excluded.has(node.line)) continue;
		out.push({ ...node, kids: pruneOutlineNodes(node.kids, excluded) });
	}
	return out;
}

function findOutlineNode(
	nodes: readonly OutlineNode[],
	line: number,
): OutlineNode | undefined {
	for (const node of nodes) {
		if (node.line === line) return node;
		const found = findOutlineNode(node.kids, line);
		if (found) return found;
	}
	return undefined;
}

/** The preview roots with removed elements and their subtrees omitted. */
export function previewRootsFor(
	model: OutlineModel,
	removed: Iterable<string>,
): OutlineNode[] {
	const effective = effectiveRemovedIds(model, removed);
	const excluded = new Set<number>();
	for (const element of model.elements) {
		if (effective.has(element.id)) excluded.add(element.line);
	}
	return pruneOutlineNodes(model.roots, excluded);
}

/** One element's preview roots: its subtree dedented to the top level, filtered. */
export function previewRootsForElement(
	model: OutlineModel,
	id: string,
	removed: Iterable<string>,
): OutlineNode[] {
	const element = model.byId.get(id);
	if (!element) return [];
	const target = findOutlineNode(model.roots, element.line);
	if (!target) return [];
	const effective = effectiveRemovedIds(model, removed);
	const excluded = new Set<number>();
	for (const item of model.elements) {
		if (item.id !== id && effective.has(item.id)) excluded.add(item.line);
	}
	return [{ ...target, kids: pruneOutlineNodes(target.kids, excluded) }];
}

function dedentOutlineLine(line: string, columns: number): string {
	let removed = 0;
	let index = 0;
	while (index < line.length && removed < columns) {
		const ch = line[index];
		if (ch === " ") {
			removed += 1;
		} else if (ch === "\t") {
			removed += 2;
		} else {
			break;
		}
		index += 1;
	}
	return line.slice(index);
}

/**
 * The outline source for one element and its descendants, dedented to column
 * zero and filtered to what is still visible. A removed (or inherited-removed)
 * element has no visible subtree, so the result is empty.
 */
export function elementSubtreeSource(
	model: OutlineModel,
	id: string,
	removed: Iterable<string>,
): string {
	const element = model.byId.get(id);
	if (!element) return "";
	const effective = effectiveRemovedIds(model, removed);
	if (effective.has(id)) return "";
	const start = model.elements.indexOf(element);
	let endLine = element.line;
	for (let index = start + 1; index < model.elements.length; index++) {
		const next = model.elements[index];
		if (!next || next.depth <= element.depth) break;
		if (next.line > endLine) endLine = next.line;
	}
	const removedLines = new Set<number>();
	for (const item of model.elements) {
		if (effective.has(item.id)) removedLines.add(item.line);
	}
	const baseIndent = indentOf(model.lines[element.line - 1] ?? "");
	const lines: string[] = [];
	for (let lineNo = element.line; lineNo <= endLine; lineNo++) {
		if (removedLines.has(lineNo)) continue;
		const raw = (model.lines[lineNo - 1] ?? "").replace(/\r$/, "");
		if (!raw.trim()) continue;
		lines.push(dedentOutlineLine(raw, baseIndent));
	}
	return lines.join("\n");
}

export function normalizeRemovedIds(
	model: OutlineModel,
	ids: Iterable<string>,
): string[] {
	const out: string[] = [];
	const seen = new Set<string>();
	for (const id of ids) {
		if (typeof id !== "string" || seen.has(id)) continue;
		if (!model.byId.has(id)) continue;
		seen.add(id);
		out.push(id);
	}
	return out;
}

export function removedElementDetails(
	model: OutlineModel,
	ids: Iterable<string>,
): RemovedElementDetail[] {
	const out: RemovedElementDetail[] = [];
	for (const id of normalizeRemovedIds(model, ids)) {
		const element = model.byId.get(id);
		if (!element) continue;
		out.push({
			id: element.id,
			type: element.part.name,
			context: element.context || element.detail || "",
		});
	}
	return out;
}

export function formatDesignTitle(
	status: DesignReviewStatus,
	stats: DesignStats,
): string {
	const label =
		status === "pending"
			? "Pending design review"
			: status === "accepted"
				? "Design accepted"
				: status === "changes_requested"
					? "Design changes requested"
					: "Design review cancelled";
	const screens = `${stats.screens} screen${stats.screens === 1 ? "" : "s"}`;
	const elements = `${stats.elements} element${stats.elements === 1 ? "" : "s"}`;
	return `${label}: ${screens} · ${elements}`;
}

export function statusBadgeLabel(status: DesignReviewStatus): string {
	switch (status) {
		case "accepted":
			return "Accepted";
		case "changes_requested":
			return "Changes Requested";
		case "cancelled":
			return "Cancelled";
		default:
			return "Pending Review";
	}
}

// ---------------------------------------------------------------------------
// Comment mentions and references.

export interface MentionQuery {
	/** UTF-16 offset of the `@`. */
	readonly start: number;
	/** UTF-16 offset of the caret (exclusive end of the query). */
	readonly end: number;
	readonly query: string;
}

/**
 * Finds an active `@query` immediately before the caret. Selections are ignored,
 * and the `@` must start the text or follow whitespace so emails do not trigger.
 */
export function findMention(
	text: string,
	selectionStart: number,
	selectionEnd: number = selectionStart,
): MentionQuery | null {
	const start = clamp(selectionStart, 0, text.length);
	const end = clamp(selectionEnd, 0, text.length);
	if (start !== end) return null;
	let index = end;
	while (index > 0) {
		const ch = text[index - 1];
		if (ch === undefined || /\s/.test(ch)) return null;
		if (ch === "@") {
			const before = index >= 2 ? text[index - 2] : undefined;
			if (index - 1 === 0 || (before !== undefined && /\s/.test(before))) {
				return {
					start: index - 1,
					end,
					query: text.slice(index, end),
				};
			}
			return null;
		}
		index -= 1;
	}
	return null;
}

export const MAX_SUGGESTIONS = 30;

function scoreElement(element: DesignElement, query: string): number | null {
	const q = query.trim().toLowerCase();
	if (!q) return 0;
	const tokens = q.split(/\s+/).filter(Boolean);
	const fields = [
		element.id,
		element.part.name,
		element.context,
		element.detail,
		element.text,
		element.sourceLine,
	].map((field) => field.toLowerCase());
	for (const token of tokens) {
		if (!fields.some((field) => field.includes(token))) return null;
	}
	const id = element.id.toLowerCase();
	const type = element.part.name.toLowerCase();
	const label = `${element.context} ${element.detail}`.trim().toLowerCase();
	if (id === q || id.startsWith(q)) return 0;
	if (type.startsWith(q)) return 2;
	if (id.includes(q)) return 5;
	if (label.startsWith(q)) return 8;
	if (label.includes(q)) return 12;
	return 20;
}

export function suggestElements(
	model: OutlineModel,
	removed: Iterable<string>,
	query: string,
): DesignElement[] {
	const effective = effectiveRemovedIds(model, removed);
	const q = query.trim();
	const matches: { element: DesignElement; score: number; index: number }[] =
		[];
	for (let index = 0; index < model.elements.length; index++) {
		const element = model.elements[index];
		if (!element) continue;
		const base = scoreElement(element, q);
		if (base === null) continue;
		// Removed elements stay referenceable from the sidebar, but rank below visible ones.
		const score = base + (effective.has(element.id) ? 25 : 0);
		matches.push({ element, score, index });
	}
	matches.sort((a, b) => a.score - b.score || a.index - b.index);
	return matches.slice(0, MAX_SUGGESTIONS).map((match) => match.element);
}

export interface ReferenceInsertion {
	readonly replacement: string;
	readonly replaceStart: number;
	readonly replaceEnd: number;
	/** Absolute caret offset in the resulting text. */
	readonly caret: number;
}

/**
 * Computes the edit that inserts `@id ` at a caret or over a selection. Existing
 * spaces after the insertion point are absorbed so a single trailing space stays
 * between the reference and following text.
 */
export function computeReferenceInsertion(
	text: string,
	start: number,
	end: number,
	id: string,
): ReferenceInsertion {
	const replaceStart = clamp(start, 0, text.length);
	const selectionEnd = clamp(end, replaceStart, text.length);
	let replaceEnd = selectionEnd;
	while (replaceEnd < text.length && text[replaceEnd] === " ") replaceEnd++;
	const before = text.slice(0, replaceStart);
	const prefix =
		before.length > 0 && !/\s/.test(before[before.length - 1] ?? "") ? " " : "";
	const replacement = `${prefix}@${id} `;
	return {
		replacement,
		replaceStart,
		replaceEnd,
		caret: replaceStart + replacement.length,
	};
}

export function applyReferenceInsertion(
	text: string,
	start: number,
	end: number,
	id: string,
): { text: string; caret: number } {
	const edit = computeReferenceInsertion(text, start, end, id);
	return {
		text:
			text.slice(0, edit.replaceStart) +
			edit.replacement +
			text.slice(edit.replaceEnd),
		caret: edit.caret,
	};
}

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

// ---------------------------------------------------------------------------
// Runtime RPC payload validation shared with the GUI.

const STATUSES: readonly DesignReviewStatus[] = [
	"pending",
	"accepted",
	"changes_requested",
	"cancelled",
];

function isStatus(value: unknown): value is DesignReviewStatus {
	return typeof value === "string" && STATUSES.includes(value as never);
}

export function parseDesignReview(raw: unknown): DesignReview | null {
	if (!raw || typeof raw !== "object") return null;
	const r = raw as Record<string, unknown>;
	if (
		typeof r.id !== "string" ||
		typeof r.summary !== "string" ||
		typeof r.source !== "string"
	) {
		return null;
	}
	const removed = Array.isArray(r.removed)
		? r.removed.filter((value): value is string => typeof value === "string")
		: [];
	return {
		id: r.id,
		...(typeof r.messageID === "string" ? { messageID: r.messageID } : {}),
		...(isStatus(r.status) ? { status: r.status } : {}),
		summary: r.summary,
		source: r.source,
		removed,
		comment: typeof r.comment === "string" ? r.comment : "",
	};
}

export function parseDesignSummaryList(raw: unknown): DesignSummary[] {
	if (!Array.isArray(raw)) return [];
	const out: DesignSummary[] = [];
	for (const item of raw) {
		if (!item || typeof item !== "object") continue;
		const r = item as Record<string, unknown>;
		const stats = r.stats;
		if (
			typeof r.id !== "string" ||
			typeof r.summary !== "string" ||
			!isStatus(r.status) ||
			!stats ||
			typeof stats !== "object"
		) {
			continue;
		}
		const s = stats as Record<string, unknown>;
		if (typeof s.screens !== "number" || typeof s.elements !== "number") {
			continue;
		}
		out.push({
			id: r.id,
			...(typeof r.messageID === "string" ? { messageID: r.messageID } : {}),
			summary: r.summary,
			status: r.status,
			stats: { screens: s.screens, elements: s.elements },
		});
	}
	return out;
}

export const PREVIEW_WIDTH_PRESETS = [390, 768, 1024, 1440] as const;
export const MIN_PREVIEW_WIDTH = 320;
export const MAX_PREVIEW_WIDTH = 1920;
export const DEFAULT_PREVIEW_WIDTH = 768;
