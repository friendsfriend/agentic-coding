// A plugin-rendered preview of a GenUI outline. The host's native `ui.genUi`
// cannot highlight one part within the whole render or report its bounds, so
// the design-review preview draws the same outline grammar with Rune UI nodes
// and outlines the element under the pointer or selected in the Elements list.

import ui from "@opencode/ui";
import {
	nodeWords,
	type OutlineModel,
	type OutlineNode,
} from "./design-review-model";

type PreviewTone =
	"done" | "risk" | "proposal" | "working" | "accent" | "quiet";

const TONE_COLORS: Record<PreviewTone, Color> = {
	done: "status-success",
	risk: "status-danger",
	proposal: "status-warning",
	working: "status-info",
	accent: "accent",
	quiet: "text-weak",
};

const BODY_FONT = {
	size: 14,
	weight: "regular",
	lineHeight: 21,
} as const;

const TITLE_FONT = {
	size: 14,
	weight: "semibold",
	lineHeight: 21,
} as const;

const WHO_FONT = {
	size: 12.5,
	weight: "medium",
	lineHeight: 18,
} as const;

const QUIET_FONT = {
	size: 12,
	weight: "regular",
	lineHeight: 18,
} as const;

const LABEL_FONT = {
	size: 12.5,
	weight: "medium",
	lineHeight: 18,
} as const;

const CHIP_FONT = {
	size: 11.5,
	weight: "regular",
	lineHeight: 16,
	mono: true,
} as const;

const FRAME_PAD = 10;
const FRAME_RADIUS = 10;
const PHONE_WIDTH = 250;
const ROW_GAP = 6;
const NARROW = 480;

type Weight = "regular" | "medium" | "semibold";

interface NodeExtra {
	mt?: number;
}

interface HighlightProps {
	outline?: Color;
	outlineWidth?: number;
	raise?: boolean;
}

interface RenderContext {
	model: OutlineModel;
	lineIds: ReadonlyMap<number, string>;
	keyPrefix: string;
	hoveredId: string | null;
	selectedId: string | null;
	onHover?: (id: string, entered: boolean) => void;
}

export interface OutlinePreviewOptions {
	model: OutlineModel;
	roots: readonly OutlineNode[];
	width: number;
	hoveredId?: string | null;
	selectedId?: string | null;
	keyPrefix?: string;
	onHover?: (id: string, entered: boolean) => void;
}

export function countPreviewNodes(nodes: readonly OutlineNode[]): number {
	let total = 0;
	for (const node of nodes) {
		total += 1 + countPreviewNodes(node.kids);
	}
	return total;
}

export function renderOutlinePreview(opts: OutlinePreviewOptions): UiNode {
	const lineIds = new Map<number, string>();
	for (const element of opts.model.elements) {
		lineIds.set(element.line, element.id);
	}
	const ctx: RenderContext = {
		model: opts.model,
		lineIds,
		keyPrefix: opts.keyPrefix ?? "design-preview",
		hoveredId: opts.hoveredId ?? null,
		selectedId: opts.selectedId ?? null,
		onHover: opts.onHover,
	};
	return renderOutline(opts.roots, opts.width, ctx);
}

// ---------------------------------------------------------------------------
// Outline rendering

function renderOutline(
	nodes: readonly OutlineNode[],
	width: number,
	ctx: RenderContext,
): UiNode {
	const out: UiNode[] = [];
	let looseStart = -1;
	for (let index = 0; index < nodes.length; index++) {
		const node = nodes[index];
		if (!node) continue;
		if (framed(node)) {
			if (looseStart >= 0) {
				out.push(renderLoosePanel(nodes.slice(looseStart, index), width, ctx));
				looseStart = -1;
			}
			out.push(renderNode(node, width, ctx, 0));
		} else if (looseStart < 0) {
			looseStart = index;
		}
	}
	if (looseStart >= 0) {
		out.push(renderLoosePanel(nodes.slice(looseStart), width, ctx));
	}
	return ui.col(
		{
			key: `${ctx.keyPrefix}:outline`,
			w: "full",
			gap: 12,
		},
		out,
	);
}

function renderLoosePanel(
	nodes: readonly OutlineNode[],
	width: number,
	ctx: RenderContext,
): UiNode {
	return ui.col(
		{
			key: `${ctx.keyPrefix}:panel-${nodes[0]?.line ?? 0}`,
			w: "full",
			px: FRAME_PAD,
			py: FRAME_PAD + 2,
			radius: FRAME_RADIUS,
			fill: "surface-1",
		},
		stackChildren(nodes, width - 2 * FRAME_PAD, ctx, 0),
	);
}

function framed(node: OutlineNode): boolean {
	switch (node.part.name) {
		case "row":
		case "col":
		case "box":
		case "screen":
		case "phone":
			return true;
		default:
			return node.kids.length > 0;
	}
}

function nodeKey(node: OutlineNode, ctx: RenderContext): string {
	return `${ctx.keyPrefix}:L${node.line}`;
}

function highlightProps(node: OutlineNode, ctx: RenderContext): HighlightProps {
	const id = ctx.lineIds.get(node.line);
	if (!id) return {};
	if (ctx.selectedId === id) {
		return { outline: "accent", outlineWidth: 1.5, raise: true };
	}
	if (ctx.hoveredId === id) {
		return { outline: "status-info", outlineWidth: 2, raise: true };
	}
	return {};
}

function hoverProps(
	node: OutlineNode,
	ctx: RenderContext,
): { onHover?: UiHandler } {
	const id = ctx.lineIds.get(node.line);
	const notify = ctx.onHover;
	if (!id || !notify) return {};
	return {
		onHover: (ev: UiEvent) => {
			notify(id, ev.entered === true);
		},
	};
}

function isHighlighted(hl: HighlightProps): boolean {
	return hl.outline !== undefined;
}

function stackChildren(
	kids: readonly OutlineNode[],
	width: number,
	ctx: RenderContext,
	depth: number,
): UiNode[] {
	const out: UiNode[] = [];
	let prev: string | undefined;
	for (const kid of kids) {
		const name = kid.part.name;
		const gap = gapBetween(prev, name);
		if (prev === "kv" && name === "kv") {
			out.push(
				ui.divider({
					key: `${ctx.keyPrefix}:rule-${kid.line}`,
					w: "full",
					mt: gap,
				}),
			);
		}
		out.push(
			renderNode(kid, width, ctx, depth, gap > 0 ? { mt: gap } : undefined),
		);
		prev = name;
	}
	return out;
}

function gapBetween(prev: string | undefined, name: string): number {
	if (prev === undefined) return 0;
	if (prev === "item" && name === "item") return 4;
	if (prev === "kv" && name === "kv") return 5;
	if (prev === "say" && name === "say") return 14;
	return 10;
}

function renderNode(
	node: OutlineNode,
	width: number,
	ctx: RenderContext,
	depth: number,
	extra?: NodeExtra,
): UiNode {
	const p = node.part;
	const hl = highlightProps(node, ctx);
	const hover = hoverProps(node, ctx);
	const key = nodeKey(node, ctx);
	const margin = extra?.mt ? { mt: extra.mt } : {};

	switch (p.name) {
		case "row":
			return renderRow(node, width, ctx, depth, hl, margin);
		case "col":
			return ui.col(
				{
					key,
					w: "full",
					gap: 0,
					...hl,
					...hover,
					...margin,
				},
				stackChildren(node.kids, width, ctx, depth),
			);
		case "box":
		case "screen":
		case "phone":
			return renderFrame(node, width, ctx, depth, hl, margin, nodeWords(node));
		case "title":
			return renderTextLeaf(
				key,
				p.text,
				{ ...TITLE_FONT, color: "text-base", wrap: true, w: "full" },
				hl,
				hover,
				margin,
			);
		case "text":
			return renderTextLeaf(
				key,
				p.text,
				{ ...BODY_FONT, color: "text-base", wrap: true, w: "full" },
				hl,
				hover,
				margin,
			);
		case "item": {
			const tone = toneOf(p.tone);
			const mark = markAt(tone, true, p.tone !== undefined);
			const room = width - 7 - 8;
			const main = mainWithDetail(p.text, p.detail, room);
			return ui.row(
				{
					key,
					w: "full",
					gap: 8,
					align: "start",
					...hl,
					...hover,
					...margin,
				},
				[mark, main],
			);
		}
		case "kv":
			return renderKv(node, width, ctx, hl, margin);
		case "say":
			return renderSay(node, width, ctx, hl, margin, key);
		case "tools":
			return renderTextLeaf(
				key,
				`Used ${p.text}`,
				{ ...QUIET_FONT, color: "text-weaker", wrap: true, w: "full" },
				hl,
				hover,
				margin,
			);
		case "from":
			return ui.row(
				{
					key,
					w: "full",
					gap: 6,
					align: "center",
					...hl,
					...hover,
					...margin,
				},
				[
					ui.text("From", { ...QUIET_FONT, color: "text-weaker" }),
					ui.text(p.text, { ...WHO_FONT, color: "text-base" }),
					ui.text("›", { ...WHO_FONT, color: "text-weaker" }),
				],
			);
		case "toggle": {
			const on = p.tone === "on";
			const knob = ui.box({
				w: 14,
				h: 14,
				radius: 7,
				fill: on ? "bg-base" : "text-weak",
			});
			return ui.row(
				{
					key,
					w: "full",
					gap: 12,
					align: "center",
					...hl,
					...hover,
					...margin,
				},
				[
					ui.text(p.text, {
						...BODY_FONT,
						color: "text-base",
						wrap: true,
						grow: 1,
						minW: 0,
					}),
					ui.row(
						{
							w: 30,
							h: 18,
							radius: 9,
							px: 2,
							align: "center",
							justify: on ? "end" : "start",
							fill: on ? "status-success" : "surface-3",
						},
						[knob],
					),
				],
			);
		}
		case "button": {
			const primary = toneOf(p.tone) === "accent";
			const pillWidth = Math.min(
				width,
				Math.ceil(measureText(p.text, 12.5, "medium") + 24),
			);
			return ui.row(
				{
					key,
					w: pillWidth,
					h: 26,
					px: 12,
					radius: 13,
					align: "center",
					justify: "center",
					fill: primary ? "accent" : "surface-3",
					...hl,
					...hover,
					...margin,
				},
				[
					ui.text(p.text, {
						...WHO_FONT,
						color: primary ? "text-on-accent" : "text-base",
						truncate: true,
					}),
				],
			);
		}
		case "field":
			return ui.row(
				{
					key,
					w: "full",
					h: 30,
					px: 10,
					radius: 8,
					align: "center",
					border: "border-weak",
					borderWidth: 0.5,
					...hl,
					...hover,
					...margin,
				},
				[
					ui.text(p.text, {
						...BODY_FONT,
						color: "text-weaker",
						truncate: true,
					}),
				],
			);
		case "chips":
			return renderChips(node, width, ctx, hl, margin, key);
		case "rule":
			return ui.box({
				key,
				w: "full",
				h: 1,
				radius: 1,
				fill: "border-weak",
				...hl,
				...hover,
				...margin,
			});
		case "arrow":
			return ui.row(
				{
					key,
					w: 12,
					h: 14,
					align: "center",
					justify: "center",
					...hl,
					...hover,
					...margin,
				},
				[ui.icon("arrow-right", { size: 12, color: "text-weaker" })],
			);
		default:
			if (node.kids.length > 0) {
				return renderFrame(node, width, ctx, depth, hl, margin, p.name);
			}
			return renderTextLeaf(
				key,
				`${p.name} ${nodeWords(node)}`.trim(),
				{ ...QUIET_FONT, color: "text-weaker", wrap: true, w: "full" },
				hl,
				hover,
				margin,
			);
	}
}

function renderTextLeaf(
	key: string,
	content: string,
	props: UiTextProps,
	hl: HighlightProps,
	hover: { onHover?: UiHandler },
	margin: { mt?: number },
): UiNode {
	if (isHighlighted(hl) || hover.onHover) {
		return ui.frame(
			{
				key,
				direction: "col",
				w: "full",
				...hl,
				...hover,
				...margin,
			},
			[ui.text(content, props)],
		);
	}
	return ui.text(content, { key, ...props, ...margin });
}

function renderFrame(
	node: OutlineNode,
	width: number,
	ctx: RenderContext,
	depth: number,
	hl: HighlightProps,
	margin: { mt?: number },
	title: string,
): UiNode {
	const phone = node.part.name === "phone";
	const hover = hoverProps(node, ctx);
	const key = nodeKey(node, ctx);
	const frameSize = phone ? Math.min(width, PHONE_WIDTH) : width;
	const frameWidth = phone ? frameSize : "full";
	const fill =
		depth <= 0 ? "surface-1" : depth === 1 ? "surface-2" : "surface-3";
	const children: UiNode[] = [];
	if (node.part.name === "screen") {
		const dot = () =>
			ui.box({
				w: 7,
				h: 7,
				radius: 3.5,
				fill: "surface-4",
			});
		children.push(
			ui.row({ w: "full", gap: 5, pb: 10, align: "center" }, [
				dot(),
				dot(),
				dot(),
				title
					? ui.text(title, {
							...QUIET_FONT,
							color: "text-weaker",
							pl: 6,
							truncate: true,
							shrink: true,
							minW: 0,
						})
					: null,
			]),
		);
	} else if (title) {
		children.push(
			ui.text(title, {
				...LABEL_FONT,
				color: "text-weaker",
				pb: 4,
				wrap: true,
			}),
		);
	}
	children.push(
		...stackChildren(
			node.kids,
			Math.max(0, frameSize - 2 * FRAME_PAD),
			ctx,
			depth + 1,
		),
	);
	return ui.col(
		{
			key,
			w: frameWidth,
			px: FRAME_PAD,
			py: FRAME_PAD,
			radius: phone ? 22 : FRAME_RADIUS,
			fill,
			...hl,
			...hover,
			...margin,
		},
		children,
	);
}

function renderRow(
	node: OutlineNode,
	width: number,
	ctx: RenderContext,
	depth: number,
	hl: HighlightProps,
	margin: { mt?: number },
): UiNode {
	const key = nodeKey(node, ctx);
	const hover = hoverProps(node, ctx);
	const plan = planRow(node, width);
	if (!plan.sideBySide) {
		const kids = node.kids.map((kid) => {
			if (kid.part.name === "arrow") {
				return renderDownArrow(kid, ctx);
			}
			if (kid.part.name === "phone") {
				return ui.row({ w: "full", justify: "center" }, [
					renderNode(kid, width, ctx, depth),
				]);
			}
			return renderNode(kid, width, ctx, depth);
		});
		return ui.col(
			{
				key,
				w: "full",
				gap: ROW_GAP,
				...hl,
				...hover,
				...margin,
			},
			kids,
		);
	}
	const kids = node.kids.map((kid) => {
		if (kid.part.name === "arrow") {
			const arrowHl = highlightProps(kid, ctx);
			const arrowHover = hoverProps(kid, ctx);
			return ui.row(
				{
					key: nodeKey(kid, ctx),
					w: 12,
					align: "center",
					justify: "center",
					...arrowHl,
					...arrowHover,
				},
				[ui.icon("arrow-right", { size: 12, color: "text-weaker" })],
			);
		}
		const paneWidth = plan.widths.get(kid.line) ?? 0;
		return ui.col(
			{
				key: `${nodeKey(node, ctx)}:pane-${kid.line}`,
				w: paneWidth,
				minW: 0,
				shrink: true,
			},
			[renderNode(kid, paneWidth, ctx, depth)],
		);
	});
	return ui.row(
		{
			key,
			w: "full",
			gap: ROW_GAP,
			align: "stretch",
			...hl,
			...hover,
			...margin,
		},
		kids,
	);
}

function renderDownArrow(node: OutlineNode, ctx: RenderContext): UiNode {
	const hl = highlightProps(node, ctx);
	return ui.row(
		{
			key: nodeKey(node, ctx),
			w: "full",
			justify: "center",
			...hl,
			...hoverProps(node, ctx),
		},
		[ui.icon("chevron-down", { size: 12, color: "text-weaker" })],
	);
}

function renderKv(
	node: OutlineNode,
	width: number,
	ctx: RenderContext,
	hl: HighlightProps,
	margin: { mt?: number },
): UiNode {
	const p = node.part;
	const key = nodeKey(node, ctx);
	const hover = hoverProps(node, ctx);
	const mark = markAt(toneOf(p.tone), false, p.tone !== undefined);
	const labelWidth = clamp(width * 0.22, 64, 120);
	const markWidth = p.tone !== undefined ? 7 + 8 : 0;
	const valueWidth = Math.max(40, width - labelWidth - 12 - markWidth);
	if (width < NARROW) {
		return ui.col(
			{
				key,
				w: "full",
				gap: 2,
				...hl,
				...hover,
				...margin,
			},
			[
				ui.text(p.key, {
					...QUIET_FONT,
					color: "text-weak",
					wrap: true,
				}),
				ui.row({ w: "full", gap: 8, align: "start" }, [
					mark,
					mainWithDetail(p.text, p.detail, width - markWidth),
				]),
			],
		);
	}
	return ui.row(
		{
			key,
			w: "full",
			py: 2,
			gap: 12,
			align: "start",
			...hl,
			...hover,
			...margin,
		},
		[
			ui.text(p.key, {
				...BODY_FONT,
				color: "text-weak",
				w: labelWidth,
				shrink: true,
				truncate: true,
			}),
			ui.row({ grow: 1, minW: 0, gap: 8, align: "start" }, [
				mark,
				mainWithDetail(p.text, p.detail, valueWidth),
			]),
		],
	);
}

function renderSay(
	node: OutlineNode,
	width: number,
	ctx: RenderContext,
	hl: HighlightProps,
	margin: { mt?: number },
	key: string,
): UiNode {
	const p = node.part;
	const hover = hoverProps(node, ctx);
	const how = p.tone ?? "";
	const spoken = how.includes("voice") || how.includes("spoken");
	const you = ["kit", "you", "me"].includes(p.key.toLowerCase());
	if (you) {
		const tagChildren: UiNode[] = [];
		if (spoken) {
			tagChildren.push(
				ui.icon("outline-audio", { size: 11, color: "text-weaker" }),
			);
		}
		if (how) {
			tagChildren.push(ui.text(how, { ...QUIET_FONT, color: "text-weaker" }));
		}
		const bubble = ui.col(
			{
				maxW: Math.min(width * 0.78, 380),
				px: 13,
				py: 8,
				radius: 16,
				fill: "surface-2",
			},
			[ui.text(p.text, { ...BODY_FONT, color: "text-base", wrap: true })],
		);
		return ui.col(
			{
				key,
				w: "full",
				gap: 3,
				align: "end",
				...hl,
				...hover,
				...margin,
			},
			[
				tagChildren.length > 0
					? ui.row({ gap: 5, align: "center", pr: 4 }, tagChildren)
					: null,
				bubble,
			],
		);
	}
	const headChildren: UiNode[] = [];
	if (spoken) {
		headChildren.push(
			ui.icon("outline-audio", { size: 11, color: "text-weak" }),
		);
	} else {
		headChildren.push(
			ui.box({
				w: 7,
				h: 7,
				radius: 1.75,
				fill: "text-weak",
			}),
		);
	}
	headChildren.push(ui.text(p.key, { ...WHO_FONT, color: "text-base" }));
	if (how) {
		headChildren.push(
			ui.text(how, {
				...QUIET_FONT,
				color: "text-weaker",
				truncate: true,
				shrink: true,
				minW: 0,
			}),
		);
	}
	const children: UiNode[] = [
		ui.row({ gap: 6, align: "center" }, headChildren),
	];
	const toolKids = node.kids.filter((kid) => kid.part.name === "tools");
	if (toolKids.length > 0) {
		const toolChildren: UiNode[] = [
			ui.text("Used ", { ...QUIET_FONT, color: "text-weaker" }),
		];
		for (let index = 0; index < toolKids.length; index++) {
			const toolKid = toolKids[index];
			if (!toolKid) continue;
			if (index > 0) {
				toolChildren.push(
					ui.text(", ", { ...QUIET_FONT, color: "text-weaker" }),
				);
			}
			const toolHighlight = highlightProps(toolKid, ctx);
			const toolHover = hoverProps(toolKid, ctx);
			const toolLabel = ui.text(toolKid.part.text, {
				...QUIET_FONT,
				color: "text-weaker",
			});
			toolChildren.push(
				isHighlighted(toolHighlight) || toolHover.onHover
					? ui.frame(
							{
								key: nodeKey(toolKid, ctx),
								direction: "row",
								...toolHighlight,
								...toolHover,
							},
							[toolLabel],
						)
					: ui.text(toolKid.part.text, {
							key: nodeKey(toolKid, ctx),
							...QUIET_FONT,
							color: "text-weaker",
						}),
			);
		}
		children.push(
			ui.row(
				{
					key: `${key}:tools`,
					w: "full",
					gap: 0,
					wrap: true,
					align: "center",
				},
				toolChildren,
			),
		);
	}
	children.push(
		ui.text(p.text, {
			...BODY_FONT,
			color: spoken ? "text-weak" : "text-base",
			wrap: true,
		}),
	);
	return ui.col(
		{
			key,
			w: "full",
			gap: 3,
			...hl,
			...hover,
			...margin,
		},
		children,
	);
}

function renderChips(
	node: OutlineNode,
	width: number,
	ctx: RenderContext,
	hl: HighlightProps,
	margin: { mt?: number },
	key: string,
): UiNode {
	const hover = hoverProps(node, ctx);
	const words = node.part.text
		.split(",")
		.map((word) => word.trim())
		.filter(Boolean);
	const chips = words.map((word) =>
		ui.row(
			{
				h: 18,
				px: 5,
				radius: 4,
				align: "center",
				fill: "surface-3",
			},
			[ui.text(word, { ...CHIP_FONT, color: "text-weak" })],
		),
	);
	const total =
		words.reduce(
			(sum, word) => sum + measureText(word, 11.5, "regular", true) + 10,
			0,
		) +
		Math.max(0, words.length - 1) * 6;
	return ui.row(
		{
			key,
			w: total <= width ? Math.ceil(total) : "full",
			gap: 6,
			wrap: true,
			align: "center",
			...hl,
			...hover,
			...margin,
		},
		chips,
	);
}

function mainWithDetail(
	text: string,
	detail: string,
	available: number,
): UiNode {
	const main = ui.text(text, {
		...BODY_FONT,
		color: "text-base",
		wrap: true,
	});
	if (!detail) {
		return ui.col({ grow: 1, minW: 0 }, [main]);
	}
	const quiet = ui.text(detail, {
		...QUIET_FONT,
		color: "text-weaker",
		wrap: true,
	});
	if (measureText(text, 14) + 8 + measureText(detail, 12) <= available) {
		return ui.row({ grow: 1, minW: 0, gap: 8, wrap: true, align: "start" }, [
			main,
			quiet,
		]);
	}
	return ui.col({ grow: 1, minW: 0 }, [main, quiet]);
}

function markAt(
	tone: PreviewTone | undefined,
	bulletWhenQuiet: boolean,
	hasTone: boolean,
): UiNode | null {
	if (!hasTone) {
		if (!bulletWhenQuiet) return null;
		return ui.box({
			w: 4,
			h: 4,
			radius: 2,
			mt: 8,
			fill: "text-weak",
		});
	}
	const color = tone ? TONE_COLORS[tone] : "text-weak";
	return ui.box({
		w: 7,
		h: 7,
		radius: 1.75,
		mt: 6,
		fill: color,
	});
}

function toneOf(word: string | undefined): PreviewTone | undefined {
	if (word === undefined) return undefined;
	const w = word.trim().toLowerCase();
	const any = (words: readonly string[]) =>
		words.some((item) => (item.length < 4 ? w === item : w.startsWith(item)));
	if (
		any([
			"done",
			"ship",
			"merged",
			"after",
			"works",
			"pass",
			"fixed",
			"live",
			"landed",
			"built",
			"ok",
			"yes",
			"on",
		])
	) {
		return "done";
	}
	if (
		any([
			"risk",
			"blocked",
			"broken",
			"bug",
			"bugs",
			"fail",
			"error",
			"warning",
			"danger",
			"revert",
			"no",
		])
	) {
		return "risk";
	}
	if (
		any([
			"proposal",
			"proposed",
			"hold",
			"draft",
			"plan",
			"next",
			"pending",
			"waiting",
			"todo",
			"review",
			"decide",
		])
	) {
		return "proposal";
	}
	if (any(["working", "running", "in progress", "building"])) {
		return "working";
	}
	if (any(["accent", "primary", "pick", "recommended"])) {
		return "accent";
	}
	return "quiet";
}

// ---------------------------------------------------------------------------
// Approximate layout planning

function measureText(
	text: string,
	size: number,
	weight: Weight = "regular",
	mono = false,
): number {
	if (!text) return 0;
	const factor = mono
		? 0.61
		: weight === "semibold"
			? 0.58
			: weight === "medium"
				? 0.56
				: 0.53;
	return text.length * size * factor;
}

function widestWord(
	text: string,
	size: number,
	weight: Weight = "regular",
): number {
	let max = 0;
	for (const word of text.split(/\s+/)) {
		max = Math.max(max, measureText(word, size, weight));
	}
	return max;
}

function naturalWidth(node: OutlineNode): number {
	const p = node.part;
	switch (p.name) {
		case "row": {
			let sum = 0;
			for (const kid of node.kids) {
				sum += Math.min(
					naturalWidth(kid),
					kid.part.name === "phone" ? PHONE_WIDTH : 320,
				);
			}
			return sum + Math.max(0, node.kids.length - 1) * ROW_GAP;
		}
		case "col":
			return node.kids.reduce(
				(max, kid) => Math.max(max, naturalWidth(kid)),
				0,
			);
		case "box":
		case "screen":
		case "phone": {
			const title = nodeWords(node);
			const label =
				p.name === "screen"
					? measureText(title, 12) + 45
					: measureText(title, 12.5, "medium");
			const content = node.kids.reduce(
				(max, kid) => Math.max(max, naturalWidth(kid)),
				label,
			);
			return content + 2 * FRAME_PAD;
		}
		case "title":
			return measureText(p.text, 14, "semibold");
		case "text":
			return measureText(p.text, 14);
		case "item":
			return (
				measureText(p.text, 14) +
				15 +
				(p.detail ? 8 + measureText(p.detail, 12) : 0)
			);
		case "kv": {
			const label = Math.min(measureText(p.key, 14), 120) + 12;
			const mark = p.tone !== undefined ? 15 : 0;
			const value =
				measureText(p.text, 14) +
				(p.detail ? 8 + measureText(p.detail, 12) : 0);
			return label + mark + value;
		}
		case "say":
			return Math.min(measureText(p.text, 14), 380) + 26;
		case "tools":
			return measureText(`Used ${p.text}`, 12);
		case "from":
			return measureText(p.text, 12.5, "medium") + measureText("From", 12) + 24;
		case "toggle":
			return measureText(p.text, 14) + 42;
		case "button":
			return measureText(p.text, 12.5, "medium") + 24;
		case "field":
			return 160;
		case "chips": {
			const words = p.text
				.split(",")
				.map((word) => word.trim())
				.filter(Boolean);
			return (
				words.reduce(
					(sum, word) => sum + measureText(word, 11.5, "regular", true) + 10,
					0,
				) +
				Math.max(0, words.length - 1) * 6
			);
		}
		case "arrow":
			return 12;
		case "rule":
			return 0;
		default:
			if (node.kids.length > 0) {
				const content = node.kids.reduce(
					(max, kid) => Math.max(max, naturalWidth(kid)),
					measureText(p.name, 12.5, "medium"),
				);
				return content + 2 * FRAME_PAD;
			}
			return measureText(`${p.name} ${nodeWords(node)}`.trim(), 12);
	}
}

function widestWordWidth(node: OutlineNode): number {
	const p = node.part;
	switch (p.name) {
		case "row":
		case "col":
			return node.kids.reduce(
				(max, kid) => Math.max(max, widestWordWidth(kid)),
				0,
			);
		case "box":
		case "screen":
		case "phone":
			return node.kids.reduce(
				(max, kid) => Math.max(max, widestWordWidth(kid)),
				widestWord(nodeWords(node), 12),
			);
		case "title":
			return widestWord(p.text, 14, "semibold");
		case "text":
			return widestWord(p.text, 14);
		case "item":
			return Math.max(widestWord(p.text, 14), widestWord(p.detail, 12));
		case "kv":
			return Math.max(
				widestWord(p.key, 14),
				widestWord(p.text, 14),
				widestWord(p.detail, 12),
			);
		case "say":
			return widestWord(p.text, 14);
		case "tools":
			return widestWord(`Used ${p.text}`, 12);
		case "from":
			return widestWord(p.text, 12.5, "medium");
		case "toggle":
			return Math.max(widestWord(p.text, 14), 42);
		case "button":
			return measureText(p.text, 12.5, "medium") + 24;
		case "field":
			return 100;
		case "chips":
			return p.text
				.split(",")
				.map((word) => word.trim())
				.filter(Boolean)
				.reduce(
					(max, word) =>
						Math.max(max, measureText(word, 11.5, "regular", true) + 10),
					0,
				);
		case "arrow":
			return 12;
		case "rule":
			return 0;
		default:
			if (node.kids.length > 0) {
				return node.kids.reduce(
					(max, kid) => Math.max(max, widestWordWidth(kid)),
					widestWord(p.name, 12.5),
				);
			}
			return widestWord(`${p.name} ${nodeWords(node)}`.trim(), 12);
	}
}

function planRow(
	node: OutlineNode,
	width: number,
): { sideBySide: boolean; widths: Map<number, number> } {
	const panes = node.kids.filter((kid) => kid.part.name !== "arrow");
	const arrows = node.kids.length - panes.length;
	if (panes.length === 0) {
		return { sideBySide: true, widths: new Map() };
	}
	const room =
		width - arrows * 12 - Math.max(0, node.kids.length - 1) * ROW_GAP;
	const wants = panes.map((kid) =>
		Math.min(naturalWidth(kid), kid.part.name === "phone" ? PHONE_WIDTH : 320),
	);
	const floors = panes.map((kid, index) => {
		const want = wants[index] ?? 0;
		return Math.min(want, Math.max(96, widestWordWidth(kid) + 8));
	});
	const floorSum = floors.reduce((sum, value) => sum + value, 0);
	if (room < floorSum - 0.5) {
		return { sideBySide: false, widths: new Map() };
	}
	let widths: number[];
	const wantSum = wants.reduce((sum, value) => sum + value, 0);
	if (wantSum <= room) {
		widths = wants.slice();
		let spare = room - wantSum;
		const caps = panes.map((kid) =>
			kid.part.name === "phone" ? PHONE_WIDTH : Number.POSITIVE_INFINITY,
		);
		for (let pass = 0; pass < widths.length && spare > 0.5; pass++) {
			const open = widths.map(
				(value, index) => value < (caps[index] ?? 0) - 0.01,
			);
			const openCount = open.filter(Boolean).length;
			if (openCount === 0) break;
			const each = spare / openCount;
			let used = 0;
			for (let index = 0; index < widths.length; index++) {
				if (!open[index]) continue;
				const cap = caps[index] ?? Number.POSITIVE_INFINITY;
				const add = Math.min(each, cap - (widths[index] ?? 0));
				widths[index] = (widths[index] ?? 0) + add;
				used += add;
			}
			spare -= used;
			if (used < 0.01) break;
		}
	} else {
		const extra = room - floorSum;
		const flexible = wants.reduce(
			(sum, want, index) => sum + Math.max(0, want - (floors[index] ?? 0)),
			0,
		);
		widths = wants.map((want, index) => {
			const floor = floors[index] ?? 0;
			const share = flexible > 0 ? Math.max(0, want - floor) / flexible : 0;
			return floor + extra * share;
		});
	}
	const map = new Map<number, number>();
	panes.forEach((kid, index) => {
		map.set(kid.line, widths[index] ?? 0);
	});
	return { sideBySide: true, widths: map };
}

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}
