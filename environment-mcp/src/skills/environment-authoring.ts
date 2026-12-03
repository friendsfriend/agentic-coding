import {
	type Skill,
	type SkillReadResult,
	type SkillResourceEntry,
	type SkillSource,
	SkillsExtension,
	skillEntry,
} from "@modelcontextprotocol/server/ext/skills";
import configurationAndValidation from "./environment-authoring/references/configuration-and-validation.md" with {
	type: "text",
};
import inventoryAndReuse from "./environment-authoring/references/inventory-and-reuse.md" with {
	type: "text",
};
import ownershipAndReadiness from "./environment-authoring/references/ownership-and-readiness.md" with {
	type: "text",
};
import skill from "./environment-authoring/SKILL.md" with { type: "text" };

/** Static guidance bundled into the built server. Every manifest digest is
 * computed from these exact strings, never from the source tree at runtime. */
const files = {
	"SKILL.md": skill,
	"references/configuration-and-validation.md": configurationAndValidation,
	"references/inventory-and-reuse.md": inventoryAndReuse,
	"references/ownership-and-readiness.md": ownershipAndReadiness,
};
const skillPath = "environment-authoring";
const baseUri = `skill://${skillPath}/`;
const mimeType = (path: string) =>
	path.endsWith(".md") ? "text/markdown" : "text/plain";
const canonicalUri = (value: string) => {
	try {
		return new URL(value).href;
	} catch {
		return undefined;
	}
};

/** A static source that serves only the manifest URIs computed from the
 * embedded bytes. It deliberately does not implement `readDirectory`, so the
 * extension does not advertise directory reading that it does not support. */
function staticSource(entry: Skill): SkillSource {
	const contents = new Map<string, SkillReadResult>(
		Object.entries(files).map(([path, text]) => [
			`${baseUri}${path}`,
			{ text, mimeType: mimeType(path) },
		]),
	);
	const manifest = Array.isArray(entry.resources) ? entry.resources : [];
	return {
		async list() {
			return { skills: [entry] };
		},
		async get(uri) {
			return canonicalUri(uri) === entry.uri ? entry : undefined;
		},
		async read(uri) {
			const canonical = canonicalUri(uri);
			return canonical === undefined ? undefined : contents.get(canonical);
		},
		async listResources() {
			return manifest.map(({ uri, size }: SkillResourceEntry) => ({
				uri,
				name: uri.slice(uri.lastIndexOf("/") + 1),
				mimeType: mimeType(uri),
				size,
			}));
		},
	};
}

/** One shared static catalog for direct stdio and per-request HTTP servers.
 * Cache fields are explicit because the bytes are identical for every
 * authorized client and do not contain user or credential data. */
export async function createEnvironmentAuthoringSkills(): Promise<SkillsExtension> {
	const entry = await skillEntry(skillPath, files);
	return new SkillsExtension({
		source: staticSource(entry),
		cacheHint: { ttlMs: 300_000, cacheScope: "public" },
	});
}
