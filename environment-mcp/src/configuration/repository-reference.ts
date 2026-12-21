import fs from "node:fs";
import path from "node:path";
import { readConfigurationVariable } from "./secrets.ts";

const baseName = "ENVIRONMENT_MCP_BASE_DIR";
export const repositoryBaseToken = `\${${baseName}}`;
const repositoryPathLimit = 4096;

export class RepositoryReferenceError extends Error {}

/** Identify a persisted checkout for quarantine only. An absent suffix is
 * never accepted as an authorized checkout by the normal resolver. */
export function quarantinedRepositoryPath(
	value: string,
	quarantined: ReadonlySet<string>,
) {
	if (!quarantined.size || !path.isAbsolute(value)) return undefined;
	const lexical = path.normalize(value);
	if (quarantined.has(lexical)) return lexical;
	const suffix: string[] = [];
	for (let prefix = value; ; prefix = path.dirname(prefix)) {
		try {
			const candidate = path.join(fs.realpathSync(prefix), ...suffix);
			if (quarantined.has(candidate)) return candidate;
			// Also examine the parent of the leaf: a replacement symlink at the
			// checkout itself must not redirect the quarantine check elsewhere.
			if (suffix.length) return undefined;
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			if (code !== "ENOENT" && code !== "ENOTDIR") return undefined;
		}
		if (prefix === path.dirname(prefix)) return undefined;
		suffix.unshift(path.basename(prefix));
	}
}

/** Resolve only stored native repository references; leave literal handling
 * to the caller. A single lazy source serves the entire validation pass. */
export function repositoryReferences(configDir: string) {
	let base: string | undefined;
	let baseChecked = false;
	const invalidBase = (field: string) =>
		new RepositoryReferenceError(
			`${field}: ${baseName} must name an accessible absolute directory`,
		);
	const expand = (value: string, field: string) => {
		if (!value.includes(repositoryBaseToken)) return undefined;
		if (base === undefined) {
			try {
				const candidate = readConfigurationVariable(configDir, baseName);
				if (
					!candidate ||
					candidate.length > repositoryPathLimit ||
					candidate.includes("\0") ||
					!path.isAbsolute(candidate)
				)
					throw new Error();
				base = candidate;
			} catch {
				throw invalidBase(field);
			}
		}
		const replacement = base;
		let expandedLength = value.length;
		for (
			let index = value.indexOf(repositoryBaseToken);
			index !== -1;
			index = value.indexOf(
				repositoryBaseToken,
				index + repositoryBaseToken.length,
			)
		)
			expandedLength += replacement.length - repositoryBaseToken.length;
		if (expandedLength > repositoryPathLimit)
			throw new RepositoryReferenceError(
				`${field}: expanded repository reference exceeds the path length limit`,
			);
		return value.replaceAll(repositoryBaseToken, () => replacement);
	};
	const resolve = (
		value: string,
		field: string,
		allowed?: readonly string[],
	) => {
		const expanded = expand(value, field);
		if (expanded === undefined) return undefined;
		if (!baseChecked) {
			try {
				if (!base || !fs.statSync(base).isDirectory()) throw invalidBase(field);
				baseChecked = true;
			} catch {
				throw invalidBase(field);
			}
		}
		let canonical: string;
		try {
			if (!path.isAbsolute(expanded)) throw new Error();
			canonical = fs.realpathSync(expanded);
			if (
				canonical.length > repositoryPathLimit ||
				!fs.statSync(canonical).isDirectory()
			)
				throw new Error();
		} catch {
			throw new RepositoryReferenceError(
				`${field}: repository reference must resolve to an absolute repository directory`,
			);
		}
		if (allowed && !allowed.includes(canonical))
			throw new RepositoryReferenceError(
				`${field}: repository reference is not authorized`,
			);
		return canonical;
	};
	return Object.assign(resolve, { expand });
}
