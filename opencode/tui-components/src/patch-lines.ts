import { parsePatch } from "diff";

export interface ChangedLineAnchor {
	side: "old" | "new";
	line: number;
}

export function changedLines(patch: string): ChangedLineAnchor[] {
	try {
		const [file] = parsePatch(patch);
		const anchors: ChangedLineAnchor[] = [];
		for (const hunk of file?.hunks ?? []) {
			let oldLine = hunk.oldStart;
			let newLine = hunk.newStart;
			for (const row of hunk.lines) {
				switch (row[0]) {
					case " ":
						oldLine++;
						newLine++;
						break;
					case "-":
						if (Number.isSafeInteger(oldLine) && oldLine > 0) {
							anchors.push({ side: "old", line: oldLine });
						}
						oldLine++;
						break;
					case "+":
						if (Number.isSafeInteger(newLine) && newLine > 0) {
							anchors.push({ side: "new", line: newLine });
						}
						newLine++;
				}
			}
		}
		return anchors;
	} catch {
		// Leave malformed patch reporting to the native diff.
		return [];
	}
}
