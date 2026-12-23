import { parsePatch } from "diff";

export interface ChangedLineAnchor {
	side: "old" | "new";
	line: number;
}

export function unifiedHunkStarts(patch: string): number[] {
	try {
		// In unified mode the native diff renders one logical line for each of
		// these rows (not headers or the no-newline marker). Wrapping is visual only.
		let index = 0;
		return (parsePatch(patch)[0]?.hunks ?? []).map((hunk) => {
			const start = index;
			for (const row of hunk.lines) if (/^[ +-]/.test(row)) index++;
			return start;
		});
	} catch {
		return [];
	}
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
