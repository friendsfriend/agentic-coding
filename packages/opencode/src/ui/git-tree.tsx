import type { BoxRenderable, ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/solid";
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	onCleanup,
	Show,
} from "solid-js";
import { primaryClick } from "./primary-click";
import type { TuiColors } from "./theme";

export interface GitTreeFile {
	path: string;
	additions: number;
	deletions: number;
	marker?: string;
	indicator?: string;
}

export interface GitTreeProps {
	files: readonly GitTreeFile[];
	onFileSelect: (file: GitTreeFile) => void;
	colors: Pick<TuiColors, "text" | "added" | "removed">;
	keyboard?: { focused: boolean; height: number };
	onVisibleCountChange?: (count: number) => void;
	presentation?: {
		fileDecoration?: (path: string) => string | undefined;
		preferFileDecoration?: boolean;
		adaptiveReviewRows?: boolean;
		markerColor: TuiColors["text"];
		markerBackground: TuiColors["text"];
		selectionBackground: TuiColors["text"];
		labelColor?: TuiColors["text"];
		hoverColor?: TuiColors["text"];
	};
}

interface Directory {
	name: string;
	path: string;
	additions: number;
	deletions: number;
	directories: Map<string, Directory>;
	files: { name: string; file: GitTreeFile }[];
}

function directory(name: string, path: string): Directory {
	return {
		name,
		path,
		additions: 0,
		deletions: 0,
		directories: new Map(),
		files: [],
	};
}

function buildTree(files: readonly GitTreeFile[]): Directory {
	const root = directory("", "");
	for (const file of files) {
		const parts = file.path.split("/");
		if (parts.some((part) => !part || part === "." || part === "..")) continue;
		const name = parts.pop() ?? "";
		let node = root;
		for (const part of parts) {
			let child = node.directories.get(part);
			if (!child) {
				child = directory(part, `${node.path}/${part}`);
				node.directories.set(part, child);
			}
			child.additions += file.additions;
			child.deletions += file.deletions;
			node = child;
		}
		node.files.push({ name, file });
	}
	return root;
}

export function GitTree(props: GitTreeProps) {
	const root = createMemo(() => buildTree(props.files));
	const [collapsed, setCollapsed] = createSignal(new Set<string>());
	const [cursor, setCursor] = createSignal<string>();
	type Entry = {
		id: string;
		depth: number;
		label: string;
		parent: string;
		file?: GitTreeFile;
		counts: GitTreeFile;
	};
	const entries = createMemo(() => {
		const result: Entry[] = [];
		const visit = (node: Directory, depth: number) => {
			for (const child of node.directories.values()) {
				const closed = collapsed().has(child.path);
				result.push({
					id: child.path,
					parent: node.path,
					depth,
					label: `${closed ? "▸" : "▾"} ${child.name}`,
					counts: child,
				});
				if (!closed) visit(child, depth + 1);
			}
			for (const { name, file } of node.files)
				result.push({
					id: file.path,
					parent: node.path,
					depth,
					label: name,
					counts: file,
					file,
				});
		};
		visit(root(), 0);
		return result;
	});
	createEffect(() => props.onVisibleCountChange?.(entries().length));
	const selected = createMemo(
		() => entries().find((row) => row.id === cursor()) ?? entries()[0],
	);
	const statWidths = createMemo(() => {
		let added = 2;
		let removed = 2;
		let indicator = 0;
		let marker = 0;
		for (const { counts } of entries()) {
			added = Math.max(added, `+${counts.additions}`.length);
			removed = Math.max(removed, `−${counts.deletions}`.length);
		}
		for (const file of props.files) {
			indicator = Math.max(indicator, Bun.stringWidth(file.indicator ?? ""));
			if (file.marker)
				marker = Math.max(marker, 1 + Bun.stringWidth(file.marker));
		}
		return { added, removed, indicator, marker };
	});
	const toggle = (id: string) =>
		setCollapsed((previous) => {
			const next = new Set(previous);
			if (!next.delete(id)) next.add(id);
			return next;
		});
	const activate = (row: Entry) => {
		setCursor(row.id);
		if (row.file) props.onFileSelect(row.file);
		else toggle(row.id);
	};
	useKeyboard((key) => {
		const row = selected();
		if (!props.keyboard?.focused || key.defaultPrevented || !row) return;
		const rows = entries();
		const index = rows.indexOf(row);
		switch (key.name) {
			case "up":
			case "down":
				setCursor(rows[index + (key.name === "up" ? -1 : 1)]?.id ?? row.id);
				break;
			case "left":
				if (!row.file && !collapsed().has(row.id)) {
					setCursor(row.id);
					toggle(row.id);
				} else if (row.parent) setCursor(row.parent);
				break;
			case "right":
				if (!row.file && collapsed().has(row.id)) {
					setCursor(row.id);
					toggle(row.id);
				} else if (!row.file && rows[index + 1]?.parent === row.id)
					setCursor(rows[index + 1].id);
				break;
			case "return":
				activate(row);
				break;
			default:
				return;
		}
		key.preventDefault();
	});
	let viewport: ScrollBoxRenderable | undefined;
	const nodes = new Map<string, BoxRenderable>();
	createEffect(() => {
		const row = selected();
		const node = row && nodes.get(row.id);
		if (node)
			viewport?.afterLayout(() => {
				if (!node.isDestroyed) viewport?.scrollChildIntoView(node);
			});
	});

	function Row(row: {
		depth: number;
		label: string;
		counts: Pick<
			GitTreeFile,
			"additions" | "deletions" | "marker" | "indicator"
		>;
		activate: () => void;
		id: string;
		file?: GitTreeFile;
	}) {
		const active = () => props.keyboard?.focused && selected()?.id === row.id;
		const prefix = () =>
			props.keyboard ? (selected()?.id === row.id ? "> " : "  ") : "";
		const [width, setWidth] = createSignal(0);
		const [hovered, setHovered] = createSignal(false);
		const click = primaryClick(row.activate);
		createEffect(() => {
			if (props.presentation?.hoverColor === undefined) setHovered(false);
		});
		const cursorWidth = () => (props.keyboard ? Math.min(width(), 2) : 0);
		const markerWidth = () =>
			row.counts.marker ? 1 + Bun.stringWidth(row.counts.marker) : 0;
		// Reserve room for a readable label before spending cells on metadata.
		const labelReserve = 8;
		const statsWidth = () => {
			const { added, removed, indicator } = statWidths();
			return added + removed + indicator + (indicator ? 3 : 2);
		};
		const decoration = () =>
			row.file ? props.presentation?.fileDecoration?.(row.id) : undefined;
		const decorationWidth = () => {
			const label = decoration();
			return label ? 1 + Bun.stringWidth(label) : 0;
		};
		const standaloneIndicatorWidth = () =>
			props.presentation?.fileDecoration && row.counts.indicator
				? 1 + Bun.stringWidth(row.counts.indicator)
				: 0;
		const adaptive = createMemo(() => {
			if (!props.presentation?.adaptiveReviewRows) return;
			const room = width() - cursorWidth();
			const labelWidth = Bun.stringWidth(row.label);
			const reserve = Math.min(labelReserve, labelWidth);
			let remaining = room - reserve;
			const statusWidth = row.counts.indicator
				? 1 + Bun.stringWidth(row.counts.indicator)
				: 0;
			const status = statusWidth > 0 && remaining >= statusWidth;
			if (status) remaining -= statusWidth;
			const counts = decorationWidth() > 0 && remaining >= decorationWidth();
			if (counts) remaining -= decorationWidth();
			const marker = remaining >= markerWidth();
			if (marker) remaining -= markerWidth();
			// Totals must not force truncation or displace higher-priority metadata.
			const stats =
				(!statusWidth || status) &&
				(!decorationWidth() || counts) &&
				remaining >=
					Math.max(labelReserve, labelWidth) -
						reserve +
						statsWidth() -
						statusWidth;
			const labelRoom =
				reserve + remaining - (stats ? statsWidth() - statusWidth : 0);
			const indent = Math.min(
				row.depth * 2,
				4,
				Math.max(
					0,
					labelRoom -
						(stats ? Math.max(labelReserve, labelWidth) : labelReserve),
				),
			);
			return { status, counts, marker, stats, labelRoom, indent };
		});
		const decorationMinimum = () =>
			cursorWidth() +
			row.depth * 2 +
			Math.max(labelReserve, Bun.stringWidth(row.label)) +
			markerWidth() +
			decorationWidth();
		const showStats = () => {
			const layout = adaptive();
			if (layout) return layout.stats;
			const minimum =
				cursorWidth() + labelReserve + statWidths().marker + statsWidth();
			if (
				props.presentation?.preferFileDecoration &&
				decorationWidth() > 0 &&
				width() >= decorationMinimum() + standaloneIndicatorWidth()
			) {
				return width() >= Math.max(minimum, decorationMinimum() + statsWidth());
			}
			return width() >= minimum;
		};
		const trailingWidth = () => (showStats() ? 0 : standaloneIndicatorWidth());
		const showTrailing = () => {
			const layout = adaptive();
			return layout
				? layout.status && !layout.stats
				: trailingWidth() > 0 &&
						width() >= cursorWidth() + labelReserve + trailingWidth();
		};
		const showMarker = () =>
			adaptive()?.marker ??
			width() >=
				cursorWidth() +
					labelReserve +
					markerWidth() +
					(showTrailing() ? trailingWidth() : 0);
		const showDecoration = () =>
			adaptive()?.counts ??
			(decorationWidth() > 0 &&
				width() >=
					decorationMinimum() + (showStats() ? statsWidth() : trailingWidth()));
		const labelRoom = () =>
			adaptive()?.labelRoom ??
			width() -
				cursorWidth() -
				(showMarker() ? markerWidth() : 0) -
				(showStats() ? statsWidth() : 0) -
				(showTrailing() ? trailingWidth() : 0) -
				(showDecoration() ? decorationWidth() : 0);
		return (
			// biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI tree row uses terminal pointer and keyboard navigation.
			// biome-ignore lint/a11y/useKeyWithMouseEvents: The tree's keyboard cursor has a separate selection cue.
			<box
				paddingLeft={props.presentation ? 0 : row.depth * 2}
				flexDirection="row"
				gap={1}
				backgroundColor={
					active()
						? props.presentation?.selectionBackground
						: row.counts.marker
							? props.presentation?.markerBackground
							: undefined
				}
				ref={(node) => {
					nodes.set(row.id, node);
					onCleanup(() => nodes.delete(row.id));
				}}
				onSizeChange={function (this: BoxRenderable) {
					if (props.presentation) setWidth(this.width);
				}}
				{...click}
				onMouseOver={
					props.presentation?.hoverColor === undefined
						? undefined
						: () => setHovered(true)
				}
				onMouseOut={() => {
					click.onMouseOut();
					setHovered(false);
				}}
			>
				<Show
					when={props.presentation}
					fallback={
						<>
							<text selectable={false} fg={props.colors.text}>
								{prefix()}
								{row.label}
							</text>
							<text selectable={false} fg={props.colors.added}>
								+{row.counts.additions}
							</text>
							<text selectable={false} fg={props.colors.removed}>
								−{row.counts.deletions}
							</text>
							<Show when={row.counts.marker}>
								<text selectable={false} fg={props.colors.text}>
									{row.counts.marker}
								</text>
							</Show>
						</>
					}
				>
					{(style) => (
						<>
							<box
								flexDirection="row"
								flexGrow={1}
								flexBasis={0}
								minWidth={0}
								overflow="hidden"
							>
								<box
									width={
										adaptive()?.indent ??
										Math.min(
											row.depth * 2,
											Math.max(0, labelRoom() - labelReserve),
										)
									}
									flexShrink={0}
								/>
								<Show when={cursorWidth()}>
									<text
										selectable={false}
										fg={props.colors.text}
										width={cursorWidth()}
										flexShrink={0}
										wrapMode="none"
									>
										{active() ? ">" : " "}
									</text>
								</Show>
								<text
									selectable={false}
									fg={
										(hovered() ? style().hoverColor : undefined) ??
										style().labelColor ??
										props.colors.text
									}
									wrapMode="none"
									truncate={labelRoom() >= labelReserve}
									minWidth={0}
								>
									{row.label}
								</text>
								<Show when={row.counts.marker && showMarker()}>
									<text
										selectable={false}
										fg={style().markerColor}
										flexShrink={0}
										wrapMode="none"
									>
										{" "}
										{row.counts.marker}
									</text>
								</Show>
							</box>
							<Show when={showDecoration()}>
								<text
									selectable={false}
									fg={style().labelColor ?? props.colors.text}
									flexShrink={0}
									wrapMode="none"
								>
									{decoration()}
								</text>
							</Show>
							<Show when={showTrailing()}>
								<text
									selectable={false}
									fg={props.colors.text}
									flexShrink={0}
									wrapMode="none"
								>
									{row.counts.indicator}
								</text>
							</Show>
							<Show when={showStats()}>
								<text
									selectable={false}
									fg={props.colors.added}
									flexShrink={0}
									wrapMode="none"
								>
									{`+${row.counts.additions}`.padStart(statWidths().added)}
								</text>
								<text
									selectable={false}
									fg={props.colors.removed}
									flexShrink={0}
									wrapMode="none"
								>
									{`−${row.counts.deletions}`.padStart(statWidths().removed)}
								</text>
								<Show when={statWidths().indicator}>
									<text
										selectable={false}
										fg={props.colors.text}
										width={statWidths().indicator}
										flexShrink={0}
										wrapMode="none"
										truncate
									>
										{row.counts.indicator ?? ""}
									</text>
								</Show>
							</Show>
						</>
					)}
				</Show>
			</box>
		);
	}

	const rows = () => (
		<For each={entries()}>
			{(row) => <Row {...row} activate={() => activate(row)} />}
		</For>
	);

	return (
		<Show
			when={props.keyboard}
			fallback={<box flexDirection="column">{rows()}</box>}
		>
			{(keyboard) => (
				<scrollbox
					ref={(value) => {
						viewport = value;
					}}
					focusable={false}
					height={keyboard().height}
					flexShrink={0}
				>
					{rows()}
				</scrollbox>
			)}
		</Show>
	);
}
