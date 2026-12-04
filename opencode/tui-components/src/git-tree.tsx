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
}

export interface GitTreeProps {
	files: readonly GitTreeFile[];
	onFileSelect: (file: GitTreeFile) => void;
	colors: Pick<TuiColors, "text" | "added" | "removed">;
	keyboard?: { focused: boolean; height: number };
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
	const selected = createMemo(
		() => entries().find((row) => row.id === cursor()) ?? entries()[0],
	);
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
		counts: Pick<GitTreeFile, "additions" | "deletions" | "marker">;
		activate: () => void;
		id: string;
	}) {
		return (
			<box
				paddingLeft={row.depth * 2}
				flexDirection="row"
				gap={1}
				ref={(node) => {
					nodes.set(row.id, node);
					onCleanup(() => nodes.delete(row.id));
				}}
				{...primaryClick(row.activate)}
			>
				<text selectable={false} fg={props.colors.text}>
					{props.keyboard ? (selected()?.id === row.id ? "> " : "  ") : ""}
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
