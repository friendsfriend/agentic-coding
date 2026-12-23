import { describe, expect, test } from "bun:test";
import {
	buildWorktreeSelectorOptions,
	filterWorktreeSelectorOptions,
	initialWorktreeSelectorValue,
	SESSION_WORKTREE_VALUE,
	sameWorktreePath,
} from "../../../gui/worktree-selector";

describe("worktree selector options", () => {
	test("orders recent worktrees first, sorts by commit time, and explains why", () => {
		const now = Date.parse("2026-12-23T12:00:00.000Z");
		const options = buildWorktreeSelectorOptions({
			sessionDirectory: "/repo/main",
			recent: ["/repo/b", "/repo/missing", "/repo/a"],
			now,
			worktrees: [
				{
					path: "/repo/main",
					branch: "main",
					detached: false,
					bare: false,
					main: true,
					current: true,
				},
				{
					path: "/repo/a",
					branch: "feature/a",
					detached: false,
					bare: false,
					main: false,
					current: false,
				},
				{
					path: "/repo/b",
					detached: true,
					bare: false,
					main: false,
					current: false,
				},
				{
					path: "/repo/c",
					branch: "bugfix",
					detached: false,
					bare: false,
					main: false,
					current: false,
					merged: true,
					updatedAt: "2026-12-23T10:00:00.000Z",
				},
				{
					path: "/repo/d",
					branch: "chore/d",
					detached: false,
					bare: false,
					main: false,
					current: false,
					updatedAt: "2026-12-23T11:00:00.000Z",
				},
			],
		});
		expect(options.map((option) => [option.value, option.group])).toEqual([
			[SESSION_WORKTREE_VALUE, "session"],
			["/repo/b", "recent"],
			["/repo/a", "recent"],
			["/repo/d", "worktrees"],
			["/repo/c", "worktrees"],
		]);
		expect(options.find((option) => option.value === "/repo/d")?.reason).toBe(
			"Updated 1h ago",
		);
		expect(options.find((option) => option.value === "/repo/c")?.reason).toBe(
			"Merged · updated 2h ago",
		);
		expect(
			filterWorktreeSelectorOptions(options, "feature").map(
				(option) => option.value,
			),
		).toEqual(["/repo/a"]);
		expect(
			filterWorktreeSelectorOptions(options, "/repo/c").map(
				(option) => option.value,
			),
		).toEqual(["/repo/c"]);
		expect(
			filterWorktreeSelectorOptions(options, "detached").map(
				(option) => option.value,
			),
		).toEqual(["/repo/b"]);
		expect(
			filterWorktreeSelectorOptions(options, "merged").map(
				(option) => option.value,
			),
		).toEqual(["/repo/c"]);
		expect(
			filterWorktreeSelectorOptions(options, "1h").map(
				(option) => option.value,
			),
		).toEqual(["/repo/d"]);
		expect(initialWorktreeSelectorValue(options, "/repo/a", "/repo/main")).toBe(
			"/repo/a",
		);
		expect(initialWorktreeSelectorValue(options, null, "/repo/main")).toBe(
			SESSION_WORKTREE_VALUE,
		);
		expect(
			initialWorktreeSelectorValue(options, "/repo/main/", "/repo/main"),
		).toBe(SESSION_WORKTREE_VALUE);
		expect(sameWorktreePath("/repo/a/", "/repo/a")).toBe(true);
	});
});
