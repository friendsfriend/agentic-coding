import { describe, expect, test } from "bun:test";
import {
	cycleValue,
	ENV_APP_DETAIL_SUBTABS,
	ENV_PROVIDER_SUBTABS,
	ENV_TABS,
	findTreeParentKey,
	firstSelectableMenuIndex,
	GIT_BRANCH_SUBTABS,
	GIT_TABS,
	normalizeGitKeyName,
	resolveActiveKey,
	stepListSelection,
	stepMenuIndex,
	TELEMETRY_TABS,
} from "../../../gui/git-keyboard";

describe("git-keyboard helpers", () => {
	test("cycles tabs and subtabs forward and backward with wrap", () => {
		expect(cycleValue(GIT_TABS, "changes", 1)).toBe("branches");
		expect(cycleValue(GIT_TABS, "worktrees", 1)).toBe("changes");
		expect(cycleValue(GIT_TABS, "changes", -1)).toBe("worktrees");
		expect(cycleValue(GIT_BRANCH_SUBTABS, "local", -1)).toBe("tags");
		expect(cycleValue(GIT_BRANCH_SUBTABS, "tags", 1)).toBe("local");
		expect(cycleValue(ENV_TABS, "apps", 1)).toBe("provider");
		expect(cycleValue(ENV_TABS, "history", 1)).toBe("apps");
		expect(cycleValue(ENV_PROVIDER_SUBTABS, "issues", -1)).toBe("pipelines");
		expect(cycleValue(ENV_APP_DETAIL_SUBTABS, "targets", 1)).toBe("endpoints");
		expect(cycleValue(ENV_APP_DETAIL_SUBTABS, "targets", -1)).toBe("stats");
		expect(cycleValue(TELEMETRY_TABS, "traces", 1)).toBe("metrics");
		expect(cycleValue(TELEMETRY_TABS, "metrics", 1)).toBe("traces");
	});

	test("resolves and steps list selection without going out of bounds", () => {
		const keys = ["a", "b", "c"];
		expect(resolveActiveKey(keys, "")).toBe("a");
		expect(resolveActiveKey(keys, "missing")).toBe("a");
		expect(resolveActiveKey(keys, "b")).toBe("b");
		expect(stepListSelection(keys, "a", 1)).toBe("b");
		expect(stepListSelection(keys, "c", 1)).toBe("c");
		expect(stepListSelection(keys, "a", -1)).toBe("a");
		expect(stepListSelection(keys, "b", -1)).toBe("a");
		expect(stepListSelection([], "a", 1)).toBe("");
	});

	test("finds parent folder key in a flattened tree", () => {
		const tree = [
			{ key: "folder:src", kind: "folder" as const, depth: 0 },
			{ key: "folder:src/gui", kind: "folder" as const, depth: 1 },
			{ key: "file:src/gui/git.ts", kind: "leaf" as const, depth: 2 },
			{ key: "file:README.md", kind: "leaf" as const, depth: 0 },
		];
		expect(findTreeParentKey(tree, "file:src/gui/git.ts")).toBe(
			"folder:src/gui",
		);
		expect(findTreeParentKey(tree, "folder:src/gui")).toBe("folder:src");
		expect(findTreeParentKey(tree, "folder:src")).toBeNull();
		expect(findTreeParentKey(tree, "file:README.md")).toBeNull();
	});

	test("steps menu index skipping separators and disabled items", () => {
		const items = [
			{ id: "view", title: "View" },
			{ kind: "separator" as const },
			{ id: "disabled", title: "Disabled", enabled: false },
			{ id: "drop", title: "Drop", danger: true },
		];
		expect(firstSelectableMenuIndex(items)).toBe(0);
		expect(stepMenuIndex(items, 0, 1)).toBe(3);
		expect(stepMenuIndex(items, 3, 1)).toBe(0);
		expect(stepMenuIndex(items, 0, -1)).toBe(3);
		expect(stepMenuIndex([{ kind: "separator" }], 0, 1)).toBe(-1);
	});

	test("normalizes space and shift-tab key names", () => {
		expect(normalizeGitKeyName(" ")).toBe("Space");
		expect(normalizeGitKeyName("Spacebar")).toBe("Space");
		expect(normalizeGitKeyName("Shift+Tab")).toBe("shift+Tab");
		expect(normalizeGitKeyName("j")).toBe("j");
	});
});
