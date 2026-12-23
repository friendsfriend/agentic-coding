import { describe, expect, test } from "bun:test";
import {
	footerKeybinds,
	gitPanelKeybinds,
	HELP_SECTIONS,
	viewKeybinds,
} from "../../../src/features/environment/views/keybinds.ts";

describe("environment keybind catalog", () => {
	test("table footer advertises special keys and hides navigation", () => {
		const keys = footerKeybinds("table").map((entry) => entry.key);
		expect(keys).toContain("Enter");
		expect(keys).toContain("/");
		expect(keys).toContain("Tab");
		expect(keys).toContain("n");
		expect(keys).toContain("p");
		expect(keys).toContain("c");
		expect(keys).toContain("i");
		expect(keys).toContain("K");
		expect(keys).toContain("r");
		expect(keys).toContain("Esc");
		expect(keys).toContain("?");
		expect(keys).not.toContain("↑/↓");
		expect(footerKeybinds("table", true).map((entry) => entry.key)).toEqual([
			"Enter",
			"Esc",
		]);
	});

	test("git panels expose different actions and footers", () => {
		const files = gitPanelKeybinds("files").map((entry) => entry.key);
		expect(files).toEqual(
			expect.arrayContaining(["Enter", "Space", "c", "a", "s", "S", "[", "]"]),
		);
		expect(files).not.toContain("P");
		expect(files).not.toContain("d");
		expect(files).not.toContain("L");
		expect(
			gitPanelKeybinds("files").find((entry) => entry.key === "c")?.action,
		).toContain("commit");

		const branches = gitPanelKeybinds("branches").map((entry) => entry.key);
		expect(branches).toEqual(
			expect.arrayContaining([
				"Enter",
				"f",
				"p",
				"P",
				"x",
				"t",
				"l",
				"n",
				"e",
				"m",
				"b",
				"o",
				"d",
				"c",
				"v",
				"[",
				"]",
			]),
		);
		expect(branches).not.toContain("C");
		expect(branches).not.toContain("A");
		expect(branches).not.toContain("Space");
		expect(
			gitPanelKeybinds("branches").find((entry) => entry.key === "c")?.action,
		).toContain("cherry-pick");

		const log = gitPanelKeybinds("log").map((entry) => entry.key);
		expect(log).toEqual(expect.arrayContaining(["Enter", "[", "]", "L"]));
		expect(log).not.toContain("P");
		expect(log).not.toContain("C");

		const filesFooter = footerKeybinds("git", false, "files").map(
			(entry) => entry.key,
		);
		expect(filesFooter).toContain("c");
		expect(filesFooter).toEqual(expect.arrayContaining(["[", "]"]));
		expect(filesFooter).not.toContain("P");
		expect(filesFooter).not.toContain("↑/↓");

		const branchesFooter = footerKeybinds("git", false, "branches").map(
			(entry) => entry.key,
		);
		expect(branchesFooter).toEqual(
			expect.arrayContaining(["P", "x", "l", "e", "m", "b", "o", "v"]),
		);
		expect(branchesFooter).not.toContain("C");

		const logFooter = footerKeybinds("git", false, "log").map(
			(entry) => entry.key,
		);
		expect(logFooter).toContain("L");
		expect(logFooter).not.toContain("P");
	});

	test("git advertises pane focus and a pane-level filter", () => {
		const keys = viewKeybinds("git").map((entry) => entry.key);
		expect(keys).toEqual(
			expect.arrayContaining(["Tab", "Shift+Tab", "/", "Enter"]),
		);
		expect(keys).toContain("c");
		expect(keys).toContain("Space");
		expect(keys).toContain("c");
		expect(keys).toContain("a");
		expect(keys).toContain("[");
		expect(keys).toContain("]");
		expect(keys).toContain("l");
		expect(keys).toContain("e");
		expect(keys).toContain("m");
		expect(keys).toContain("b");
		expect(keys).toContain("x");
		expect(keys).toContain("o");
		expect(keys).not.toContain("C");
		expect(keys).not.toContain("A");
		expect(keys).not.toContain("T");
		expect(
			viewKeybinds("git").some(
				(entry) => entry.key === "c" && entry.action.includes("cherry-pick"),
			),
		).toBe(true);
		expect(viewKeybinds("git-commit").map((entry) => entry.key)).toEqual(
			expect.arrayContaining(["Enter", "r", "Esc", "/"]),
		);
		expect(
			footerKeybinds("git-commit", true).map((entry) => entry.key),
		).toEqual(["Enter", "Esc"]);
		expect(viewKeybinds("git-commit-file").map((entry) => entry.key)).toContain(
			"Esc",
		);
		expect(viewKeybinds("git-cherry-pick").map((entry) => entry.key)).toEqual(
			expect.arrayContaining(["Tab", "Space", "Enter", "c", "Esc"]),
		);
		expect(viewKeybinds("git-compare").map((entry) => entry.key)).toEqual(
			expect.arrayContaining(["Tab", "Enter", "Esc"]),
		);
		expect(viewKeybinds("git-compare").map((entry) => entry.key)).not.toContain(
			"Space",
		);
		expect(viewKeybinds("git-conflict").map((entry) => entry.key)).toEqual(
			expect.arrayContaining(["Enter", "x", "Esc"]),
		);
		expect(footerKeybinds("git", true).map((entry) => entry.key)).toEqual([
			"Enter",
			"Esc",
		]);
	});

	test("detail exposes the environment actions", () => {
		const keys = viewKeybinds("detail").map((entry) => entry.key);
		expect(keys).toEqual(
			expect.arrayContaining([
				"b",
				"E",
				"X",
				"m",
				"s",
				"t",
				"S",
				"g",
				"c",
				"l",
				"L",
				"e",
				"Esc",
			]),
		);
	});

	test("configuration forms advertise field, confirmation and target actions", () => {
		expect(viewKeybinds("targets").map((entry) => entry.key)).toEqual(
			expect.arrayContaining(["n", "d", "e", "x"]),
		);
		expect(viewKeybinds("config-write").map((entry) => entry.key)).toEqual(
			expect.arrayContaining(["Tab", "y", "t", "Esc"]),
		);
	});

	test("provider views advertise read-only navigation and state", () => {
		expect(viewKeybinds("providers").map((entry) => entry.key)).toEqual(
			expect.arrayContaining(["Enter", "r", "Esc"]),
		);
		expect(viewKeybinds("provider-changes").map((entry) => entry.key)).toEqual(
			expect.arrayContaining(["c", "i", "l", "s", "/"]),
		);
		expect(
			viewKeybinds("provider-pipelines").map((entry) => entry.key),
		).toContain("Enter");
		expect(viewKeybinds("provider-change").map((entry) => entry.key)).toEqual(
			expect.arrayContaining(["d", "h", "c", "a", "Esc"]),
		);
		expect(
			viewKeybinds("provider-change").map((entry) => entry.key),
		).not.toContain("f");
		expect(viewKeybinds("provider-issue").map((entry) => entry.key)).toEqual(
			expect.arrayContaining(["c", "h"]),
		);
		expect(
			viewKeybinds("provider-pipelines").map((entry) => entry.key),
		).toEqual(expect.arrayContaining(["t", "x"]));
		expect(viewKeybinds("provider-write").map((entry) => entry.key)).toContain(
			"y",
		);
		expect(
			viewKeybinds("provider-change-files").map((entry) => entry.key),
		).toContain("Enter");
		expect(
			viewKeybinds("provider-job-logs").map((entry) => entry.key),
		).toContain("Esc");
		for (const view of [
			"providers",
			"provider-repos",
			"provider-changes",
			"provider-issues",
			"provider-pipelines",
			"provider-jobs",
		] as const) {
			expect(footerKeybinds(view, true).map((entry) => entry.key)).toEqual([
				"Enter",
				"Esc",
			]);
		}
	});

	test("cluster views advertise namespace entry and refresh", () => {
		expect(viewKeybinds("clusters").map((entry) => entry.key)).toEqual(
			expect.arrayContaining(["Enter", "r", "Esc"]),
		);
		expect(
			viewKeybinds("cluster-namespace").map((entry) => entry.key),
		).toContain("Enter");
		expect(
			viewKeybinds("cluster-resources").map((entry) => entry.key),
		).toContain("r");
		for (const view of [
			"cluster-namespace",
			"cluster-resources",
			"cluster-events",
		] as const) {
			expect(footerKeybinds(view, true).map((entry) => entry.key)).toEqual([
				"Enter",
				"Esc",
			]);
		}
	});

	test("container stats expose refresh and back only", () => {
		expect(viewKeybinds("container-stats").map((entry) => entry.key)).toEqual([
			"r",
			"Esc",
		]);
	});

	test("operation surface has no approval dispatch key", () => {
		expect(viewKeybinds("operation").map((entry) => entry.key)).not.toContain(
			"d",
		);
	});

	test("help lists every action and both open commands", () => {
		const keys = HELP_SECTIONS.flatMap((section) =>
			section.entries.map((entry) => entry.key),
		);
		expect(keys).toEqual(
			expect.arrayContaining([
				"b",
				"E",
				"X",
				"m",
				"s",
				"t",
				"S",
				"l",
				"L",
				"e",
				"Enter",
				"/environment",
				"<leader>v",
				"/git",
				"/issues",
				"/changes",
				"<leader>G",
				"/",
				"w",
				"a",
				"x",
			]),
		);
	});
});
