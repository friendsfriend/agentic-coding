export type AgentPermission = {
	readonly action: string;
	readonly resource: string;
	readonly effect: "allow" | "ask" | "deny";
};

export type ParsedAgent = {
	readonly id: string;
	readonly description?: string;
	readonly mode?: "primary" | "subagent" | "all";
	readonly permissions?: readonly AgentPermission[];
	readonly body: string;
};

export type ParsedSkill = {
	readonly id: string;
	readonly name: string;
	readonly description?: string;
	readonly autoinvoke?: boolean;
	readonly body: string;
};

export function splitFrontmatter(source: string): {
	readonly frontmatter: string;
	readonly body: string;
} {
	const normalized = source.replaceAll("\r\n", "\n");
	if (!normalized.startsWith("---\n"))
		return { frontmatter: "", body: normalized };
	const end = normalized.indexOf("\n---\n", 4);
	if (end < 0) {
		const trailing = normalized.match(/^---\n([\s\S]*?)\n---\s*$/);
		if (trailing) return { frontmatter: trailing[1] ?? "", body: "" };
		throw new Error("Unterminated frontmatter");
	}
	return {
		frontmatter: normalized.slice(4, end),
		body: normalized.slice(end + 5).replace(/^\n/, ""),
	};
}

function unquote(value: string): string {
	const trimmed = value.trim();
	if (
		(trimmed.startsWith('"') && trimmed.endsWith('"')) ||
		(trimmed.startsWith("'") && trimmed.endsWith("'"))
	) {
		const inner = trimmed.slice(1, -1);
		return trimmed.startsWith('"')
			? inner.replace(/\\(["\\])/g, "$1")
			: inner.replaceAll("''", "'");
	}
	return trimmed;
}

function scalar(frontmatter: string, key: string): string | undefined {
	for (const line of frontmatter.split("\n")) {
		const match = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line);
		if (match?.[1] === key) return unquote(match[2] ?? "");
	}
	return undefined;
}

function parseInlinePermission(value: string): AgentPermission {
	const trimmed = value.trim().replace(/^\{/, "").replace(/\}$/, "");
	const fields = new Map<string, string>();
	for (const part of trimmed.split(",")) {
		const colon = part.indexOf(":");
		if (colon < 0) continue;
		fields.set(part.slice(0, colon).trim(), unquote(part.slice(colon + 1)));
	}
	const action = fields.get("action");
	const resource = fields.get("resource");
	const effect = fields.get("effect");
	if (!action || !resource || !effect)
		throw new Error(`Invalid inline permission: ${value}`);
	if (effect !== "allow" && effect !== "ask" && effect !== "deny")
		throw new Error(`Invalid permission effect: ${effect}`);
	return { action, resource, effect };
}

function permissions(frontmatter: string): AgentPermission[] | undefined {
	const lines = frontmatter.split("\n");
	let start = -1;
	for (let index = 0; index < lines.length; index++) {
		if (/^permissions:\s*$/.test(lines[index] ?? "")) {
			start = index + 1;
			break;
		}
	}
	if (start < 0) return undefined;
	const result: AgentPermission[] = [];
	for (let index = start; index < lines.length; index++) {
		const line = lines[index] ?? "";
		if (!line.trim()) continue;
		if (!/^\s+/.test(line)) break;
		const item = /^\s*-\s+(.*)$/.exec(line);
		if (!item) throw new Error(`Invalid permission entry: ${line}`);
		result.push(parseInlinePermission(item[1] ?? ""));
	}
	return result;
}

export function parseAgentMarkdown(id: string, source: string): ParsedAgent {
	const { frontmatter, body } = splitFrontmatter(source);
	const description = scalar(frontmatter, "description");
	const mode = scalar(frontmatter, "mode");
	if (
		mode !== undefined &&
		mode !== "primary" &&
		mode !== "subagent" &&
		mode !== "all"
	)
		throw new Error(`Invalid agent mode for ${id}: ${mode}`);
	const parsedPermissions = permissions(frontmatter);
	return {
		id,
		...(description ? { description } : {}),
		...(mode ? { mode } : {}),
		...(parsedPermissions ? { permissions: parsedPermissions } : {}),
		body,
	};
}

export function parseSkillMarkdown(id: string, source: string): ParsedSkill {
	const { frontmatter, body } = splitFrontmatter(source);
	const name = scalar(frontmatter, "name") || id;
	const description = scalar(frontmatter, "description");
	const autoinvokeText = scalar(frontmatter, "autoinvoke");
	return {
		id,
		name,
		...(description ? { description } : {}),
		...(autoinvokeText === undefined
			? {}
			: { autoinvoke: autoinvokeText === "true" }),
		body,
	};
}
