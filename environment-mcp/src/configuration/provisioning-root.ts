import fs from "node:fs";
import path from "node:path";
import { OperationRefusal } from "../domain/operation.ts";

export function pinProvisioningRoot(root: string) {
	const refused = () => new OperationRefusal("repository-unauthorized");
	const inspect = () => {
		try {
			if (!path.isAbsolute(root) || fs.realpathSync(root) !== root)
				throw refused();
			const uid = process.getuid?.();
			const chain: string[] = [];
			for (let directory = root; ; directory = path.dirname(directory)) {
				const stat = fs.lstatSync(directory, { bigint: true });
				const protectedStickyAncestor =
					directory !== root && stat.uid === 0n && (stat.mode & 0o1000n) !== 0n;
				if (
					!stat.isDirectory() ||
					((stat.mode & 0o022n) !== 0n && !protectedStickyAncestor) ||
					(stat.uid !== BigInt(uid ?? -1) &&
						(directory === root || stat.uid !== 0n))
				)
					throw refused();
				chain.push(`${stat.dev}:${stat.ino}`);
				if (directory === path.dirname(directory)) return chain.join("/");
			}
		} catch {
			throw refused();
		}
	};
	const identity = inspect();
	return (repository: string) => {
		if (path.dirname(repository) !== root || inspect() !== identity)
			throw refused();
	};
}
