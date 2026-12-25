import { expect, test } from "bun:test";
import {
	applyReferenceInsertion,
	buildOutlineModel,
	CATALOG,
	CHAT_PROFILE,
	checkOutline,
	computeReferenceInsertion,
	effectiveRemovedIds,
	elementSubtreeSource,
	filteredOutlineSource,
	findMention,
	formatDesignTitle,
	formatIssues,
	nodeWords,
	normalizeRemovedIds,
	type OutlineNode,
	parseOutline,
	parsePart,
	previewRootsFor,
	previewRootsForElement,
	removalStatus,
	removedByAncestor,
	removedElementDetails,
	suggestElements,
} from "../../../gui/design-review-model";

const SOURCE = [
	"screen Home", // 1
	"  row", // 2
	"    box Greeting", // 3
	"      title Welcome back", // 4
	"      text Choose a workspace to continue", // 5
	"    box Actions", // 6
	"      item {success} Sync complete · just now", // 7
	"      button {primary} New project", // 8
	"      kv Status: {success} Ready · local workspace", // 9
	"  rule", // 10
	"  say Kit {quiet}: Ready when you are", // 11
	"    tools search, read", // 12
	"phone Phone", // 13
	"  from Alex", // 14
	"  say Alex: On my way", // 15
	"  field Message Alex", // 16
	"  toggle {on} Notifications", // 17
	"  chips One, Two, Three", // 18
].join("\n");

test("parsePart reads tones, keys, text and details", () => {
	expect(parsePart("item {success} Sync complete · just now")).toEqual({
		name: "item",
		tone: "success",
		key: "",
		text: "Sync complete",
		detail: "just now",
	});
	expect(parsePart("say Kit {quiet}: Ready when you are")).toEqual({
		name: "say",
		tone: "quiet",
		key: "Kit",
		text: "Ready when you are",
		detail: "",
	});
	expect(parsePart("kv Status: {success} Ready · local")).toEqual({
		name: "kv",
		tone: "success",
		key: "Status",
		text: "Ready",
		detail: "local",
	});
	expect(parsePart("button {primary} New project")).toEqual({
		name: "button",
		tone: "primary",
		key: "",
		text: "New project",
		detail: "",
	});
	expect(parsePart("chips One, Two, Three")).toEqual({
		name: "chips",
		key: "",
		text: "One, Two, Three",
		detail: "",
	});
});

test("parseOutline builds indentation trees with original line numbers", () => {
	const nodes = parseOutline(SOURCE);
	expect(nodes).toHaveLength(2);
	const home = nodes[0];
	const phone = nodes[1];
	expect(home?.part.name).toBe("screen");
	expect(home?.part.text).toBe("Home");
	expect(home?.line).toBe(1);
	expect(home?.kids.map((node) => node.part.name)).toEqual([
		"row",
		"rule",
		"say",
	]);
	expect(home?.kids[0]?.kids.map((node) => node.part.text)).toEqual([
		"Greeting",
		"Actions",
	]);
	expect(home?.kids[0]?.kids[0]?.kids[0]).toMatchObject({
		line: 4,
		part: { name: "title", text: "Welcome back" },
	});
	expect(home?.kids[2]?.kids[0]?.part.name).toBe("tools");
	expect(phone?.line).toBe(13);
	expect(phone?.kids.map((node) => node.part.name)).toEqual([
		"from",
		"say",
		"field",
		"toggle",
		"chips",
	]);
	expect(parseOutline("")).toEqual([]);
});

test("checkOutline accepts the chat outline and reports actionable issues", () => {
	expect(checkOutline(SOURCE, CHAT_PROFILE)).toEqual([]);

	const invalid = [
		"\tbox Tabs",
		" box Odd",
		"bogus part",
		"window Home",
		"toggle Label",
		"say : hello",
		"kv Label",
		"text",
		"title Heading",
		"  text child of title",
		"say Kit: hello",
		"  text not allowed",
	].join("\n");
	const issues = checkOutline(invalid, CHAT_PROFILE);
	const messages = issues.map((issue) => `${issue.line}:${issue.msg}`);
	expect(messages).toContain("1:indent with spaces, not tabs");
	expect(messages).toContain("2:indent by two spaces a level");
	expect(messages).toContain(
		"3:unknown part `bogus`; parts: " +
			CATALOG.map((item) => item.name).join(", "),
	);
	expect(messages).toContain("4:unknown part `window`; did you mean `screen`?");
	expect(messages).toContain("5:`toggle` needs {on} or {off} before its label");
	expect(messages).toContain("6:`say` needs a speaker: `say Kit: words`");
	expect(messages).toContain("7:`kv` is written `kv Label: value`");
	expect(messages).toContain("8:`text` needs words after it");
	expect(messages).toContain(
		"9:`title` takes nothing under it; put the indented lines in a `box`",
	);
	expect(
		messages.some((message) =>
			message.includes("`say` takes only `tools` under it"),
		),
	).toBe(true);
	expect(
		checkOutline("  text Indented root", CHAT_PROFILE).map(
			(issue) => issue.msg,
		),
	).toContain("the first line of an outline isn't indented");
	expect(formatIssues(issues)).toContain(
		"line 1: indent with spaces, not tabs",
	);
});

test("checkOutline enforces budget limits with a custom profile", () => {
	const nested = ["screen Home", "  row", "    box Deep"].join("\n");
	const depthIssues = checkOutline(nested, {
		leafWords: 32,
		depth: 1,
		nodes: 120,
	});
	expect(
		depthIssues.some((issue) => issue.msg.includes("frames nested 2 deep")),
	).toBe(true);

	const longLeaf = "box Home\n  title One two three four";
	expect(
		checkOutline(longLeaf, { leafWords: 3, depth: 4, nodes: 120 }),
	).toContainEqual({ line: 2, msg: "4 words on one line; the most is 3" });

	const manyNodes = Array.from({ length: 4 }, (_, i) => `text Line ${i}`).join(
		"\n",
	);
	expect(
		checkOutline(manyNodes, { leafWords: 32, depth: 4, nodes: 2 }),
	).toContainEqual({
		line: 1,
		msg: "4 lines; the most is 2. Split it or show less",
	});
	expect(checkOutline(" \n\n", CHAT_PROFILE)).toContainEqual({
		line: 1,
		msg: "the ui fence is empty",
	});
});

test("buildOutlineModel assigns stable screen:Lline ids and element context", () => {
	const model = buildOutlineModel(SOURCE);
	expect(model.elements).toHaveLength(18);
	const ids = model.elements.map((element) => element.id);
	expect(new Set(ids).size).toBe(ids.length);
	expect(ids[0]).toBe("home:L1");
	expect(model.byId.get("home:L3")).toMatchObject({
		screenId: "home",
		screenTitle: "Home",
		screenNodeId: "home:L1",
		line: 3,
		depth: 2,
		parentId: "home:L2",
		context: '"Greeting"',
		label: "Greeting",
		childIds: ["home:L4", "home:L5"],
	});
	expect(model.byId.get("home:L7")).toMatchObject({
		part: { name: "item", tone: "success" },
		context: '"Sync complete"',
		detail: "just now",
	});
	const kvElement = model.byId.get("home:L9");
	expect(kvElement).toBeDefined();
	if (kvElement) {
		expect(
			nodeWords({
				part: kvElement.part,
				line: 9,
				indent: 6,
				kids: [],
			}),
		).toBe("Status: Ready · local workspace");
	}
	const phone = model.byId.get("phone:L13");
	expect(phone).toMatchObject({
		screenId: "phone",
		screenTitle: "Phone",
		screenNodeId: "phone:L13",
	});
	expect(model.byId.get("phone:L17")).toMatchObject({
		part: { name: "toggle", tone: "on" },
		context: '"Notifications"',
	});
	expect(model.stats).toEqual({ screens: 2, elements: 18 });

	const duplicate = buildOutlineModel(
		["box Panel", "  text One", "box Panel", "  text Two"].join("\n"),
	);
	expect(duplicate.elements.map((element) => element.id)).toEqual([
		"panel:L1",
		"panel:L2",
		"panel-2:L3",
		"panel-2:L4",
	]);
	expect(duplicate.byId.get("panel:L2")?.screenNodeId).toBe("panel:L1");
});

test("removals hide descendants, preserve original ids and regenerate filtered source", () => {
	const model = buildOutlineModel(SOURCE);
	const direct = new Set(["home:L3"]); // box Greeting
	expect(removalStatus(model, direct, "home:L3")).toBe("removed");
	expect(removalStatus(model, direct, "home:L4")).toBe("inherited");
	expect(removalStatus(model, direct, "home:L6")).toBe("visible");
	expect(removedByAncestor(model, direct, "home:L5")).toBe("home:L3");
	expect(effectiveRemovedIds(model, direct)).toEqual(
		new Set(["home:L3", "home:L4", "home:L5"]),
	);
	const filtered = filteredOutlineSource(model, direct);
	expect(filtered.split("\n")).toEqual([
		"screen Home",
		"  row",
		"    box Actions",
		"      item {success} Sync complete · just now",
		"      button {primary} New project",
		"      kv Status: {success} Ready · local workspace",
		"  rule",
		"  say Kit {quiet}: Ready when you are",
		"    tools search, read",
		"phone Phone",
		"  from Alex",
		"  say Alex: On my way",
		"  field Message Alex",
		"  toggle {on} Notifications",
		"  chips One, Two, Three",
	]);
	expect(model.elements.map((element) => element.id)).toEqual(
		buildOutlineModel(SOURCE).elements.map((element) => element.id),
	);
	// Unrelated removals keep surviving lines and their original ids.
	const leafRemoved = filteredOutlineSource(model, new Set(["home:L7"]));
	expect(leafRemoved).not.toContain("Sync complete");
	expect(leafRemoved).toContain("screen Home");
	const duplicate = normalizeRemovedIds(model, [
		"home:L7",
		"home:L7",
		"missing:L99",
		"home:L3",
	]);
	expect(duplicate).toEqual(["home:L7", "home:L3"]);
	expect(removedElementDetails(model, duplicate)).toEqual([
		{ id: "home:L7", type: "item", context: '"Sync complete"' },
		{ id: "home:L3", type: "box", context: '"Greeting"' },
	]);
});

test("elementSubtreeSource returns a filtered dedented subtree for one element", () => {
	const model = buildOutlineModel(SOURCE);
	expect(elementSubtreeSource(model, "home:L3", new Set())).toBe(
		[
			"box Greeting",
			"  title Welcome back",
			"  text Choose a workspace to continue",
		].join("\n"),
	);
	expect(elementSubtreeSource(model, "home:L3", new Set(["home:L5"]))).toBe(
		["box Greeting", "  title Welcome back"].join("\n"),
	);
	expect(elementSubtreeSource(model, "home:L3", new Set(["home:L3"]))).toBe("");
	expect(elementSubtreeSource(model, "home:L1", new Set())).toBe(
		SOURCE.split("\n").slice(0, 12).join("\n"),
	);
	expect(elementSubtreeSource(model, "phone:L13", new Set())).toBe(
		SOURCE.split("\n").slice(12).join("\n"),
	);
	expect(elementSubtreeSource(model, "missing:L1", new Set())).toBe("");
});

test("previewRootsFor prunes removed elements at any depth and keeps line ids", () => {
	const model = buildOutlineModel(SOURCE);
	const countNodes = (nodes: readonly OutlineNode[]): number =>
		nodes.reduce((sum, node) => sum + 1 + countNodes(node.kids), 0);

	const leafRemoved = previewRootsFor(model, new Set(["home:L7"]));
	expect(countNodes(leafRemoved)).toBe(17);
	const home = leafRemoved[0];
	const row = home?.kids[0];
	const actions = row?.kids[1];
	expect(row?.line).toBe(2);
	expect(row?.kids.map((node) => node.line)).toEqual([3, 6]);
	expect(actions?.part.name).toBe("box");
	expect(actions?.kids.map((node) => node.line)).toEqual([8, 9]);

	const actionsRemoved = previewRootsFor(model, new Set(["home:L6"]));
	expect(countNodes(actionsRemoved)).toBe(14);
	expect(actionsRemoved[0]?.kids[0]?.kids.map((node) => node.line)).toEqual([
		3,
	]);
	expect(
		actionsRemoved[0]?.kids[0]?.kids[0]?.kids.map((node) => node.line),
	).toEqual([4, 5]);

	const subtree = previewRootsForElement(
		model,
		"home:L3",
		new Set(["home:L5"]),
	);
	expect(subtree).toHaveLength(1);
	expect(subtree[0]?.line).toBe(3);
	expect(subtree[0]?.kids.map((node) => node.line)).toEqual([4]);
	expect(previewRootsForElement(model, "missing:L1", new Set())).toEqual([]);
});

test("findMention recognizes @ queries only at word boundaries", () => {
	expect(findMention("hello @home", 11)).toEqual({
		start: 6,
		end: 11,
		query: "home",
	});
	expect(findMention("@", 1)).toEqual({ start: 0, end: 1, query: "" });
	expect(findMention("hello @ho", 9)).toEqual({
		start: 6,
		end: 9,
		query: "ho",
	});
	expect(findMention("hello @home:L4", 14)).toEqual({
		start: 6,
		end: 14,
		query: "home:L4",
	});
	expect(findMention("email a@b", 10)).toBeNull();
	expect(findMention("hello @ ", 8)).toBeNull();
	expect(findMention("hello @home", 6, 10)).toBeNull();
	expect(findMention("hello @home", 8)).toEqual({
		start: 6,
		end: 8,
		query: "h",
	});
	expect(findMention("", 0)).toBeNull();
});

test("suggestElements ranks ids, types and labels while keeping removed rows referenceable", () => {
	const model = buildOutlineModel(SOURCE);
	const all = suggestElements(model, [], "");
	expect(all.length).toBe(model.elements.length);
	expect(all[0]?.id).toBe("home:L1");
	const typed = suggestElements(model, [], "button");
	expect(typed[0]?.id).toBe("home:L8");
	expect(suggestElements(model, [], "home:L4")[0]?.id).toBe("home:L4");
	expect(suggestElements(model, [], "Welcome")[0]?.id).toBe("home:L4");
	expect(suggestElements(model, [], "not-a-real-element")).toEqual([]);
	const withRemoved = suggestElements(model, new Set(["home:L8"]), "button");
	expect(withRemoved.map((element) => element.id)).toContain("home:L8");
	const ranked = suggestElements(model, new Set(["home:L8"]), "");
	expect(ranked).toHaveLength(model.elements.length);
	expect(ranked[0]?.id).toBe("home:L1");
	expect(ranked.at(-1)?.id).toBe("home:L8");
});

test("reference insertion replaces mentions or selections without doubling spaces", () => {
	expect(computeReferenceInsertion("", 0, 0, "home:L4")).toEqual({
		replacement: "@home:L4 ",
		replaceStart: 0,
		replaceEnd: 0,
		caret: 9,
	});
	expect(applyReferenceInsertion("Check", 5, 5, "home:L4")).toEqual({
		text: "Check @home:L4 ",
		caret: 15,
	});
	expect(applyReferenceInsertion("Check ", 6, 6, "home:L4")).toEqual({
		text: "Check @home:L4 ",
		caret: 15,
	});
	expect(applyReferenceInsertion("Check next", 5, 5, "home:L4")).toEqual({
		text: "Check @home:L4 next",
		caret: 15,
	});
	expect(applyReferenceInsertion("hello @ho world", 6, 9, "home:L4")).toEqual({
		text: "hello @home:L4 world",
		caret: 15,
	});
	expect(applyReferenceInsertion("replace this", 0, 12, "home:L4")).toEqual({
		text: "@home:L4 ",
		caret: 9,
	});
});

test("design titles and badges summarize status and stats", () => {
	expect(formatDesignTitle("pending", { screens: 1, elements: 3 })).toBe(
		"Pending design review: 1 screen · 3 elements",
	);
	expect(formatDesignTitle("accepted", { screens: 2, elements: 1 })).toBe(
		"Design accepted: 2 screens · 1 element",
	);
	expect(
		formatDesignTitle("changes_requested", { screens: 2, elements: 4 }),
	).toBe("Design changes requested: 2 screens · 4 elements");
	expect(formatDesignTitle("cancelled", { screens: 1, elements: 1 })).toBe(
		"Design review cancelled: 1 screen · 1 element",
	);
});
