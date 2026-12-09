import fs from "node:fs";
import path from "node:path";
import { readConfigurationVariable } from "./secrets.ts";

const baseName = "ENVIRONMENT_MCP_BASE_DIR";
export const repositoryBaseToken = `\${${baseName}}`;
const repositoryPathLimit = 4096;

export class RepositoryReferenceError extends Error {}

/** Resolve only stored native repository references; leave literal handling
 * to the caller. A single lazy source serves the entire validation pass. */
export function repositoryReferences(configDir: string) {
	let base: string | undefined;
	return (value: string, field: string, allowed?: readonly string[]) => {
		if (!value.includes(repositoryBaseToken)) return undefined;
		if (base === undefined) {
			try {
				const candidate = readConfigurationVariable(configDir, baseName);
				if (
					!candidate ||
					candidate.length > repositoryPathLimit ||
					candidate.includes("\0") ||
					!path.isAbsolute(candidate) ||
					!fs.statSync(candidate).isDirectory()
				)
					throw new Error();
				base = candidate;
			} catch {
				throw new RepositoryReferenceError(
					`${field}: ${baseName} must name an accessible absolute directory`,
				);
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
		let canonical: string;
		try {
			const expanded = value.replaceAll(repositoryBaseToken, () => replacement);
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
}
