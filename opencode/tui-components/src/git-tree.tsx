import { createMemo, createSignal, For, Show } from "solid-js";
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

	function Row(row: {
		depth: number;
		label: string;
		counts: Pick<GitTreeFile, "additions" | "deletions" | "marker">;
		activate: () => void;
	}) {
		return (
			// biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI box has no DOM role property.
			<box
				paddingLeft={row.depth * 2}
				flexDirection="row"
				gap={1}
				onMouseUp={(event) => {
					if (event.button === 0 && !event.isDragging) row.activate();
				}}
			>
				<text selectable={false} fg={props.colors.text}>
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

	function Branch(branch: { node: Directory; depth: number }) {
		return (
			<>
				<For each={[...branch.node.directories.values()]}>
					{(child) => (
						<>
							<Row
								depth={branch.depth}
								counts={child}
								label={`${collapsed().has(child.path) ? "▸" : "▾"} ${child.name}`}
								activate={() =>
									setCollapsed((previous) => {
										const next = new Set(previous);
										if (!next.delete(child.path)) next.add(child.path);
										return next;
									})
								}
							/>
							<Show when={!collapsed().has(child.path)}>
								<Branch node={child} depth={branch.depth + 1} />
							</Show>
						</>
					)}
				</For>
				<For each={branch.node.files}>
					{({ name, file }) => (
						<Row
							depth={branch.depth}
							label={name}
							counts={file}
							activate={() => props.onFileSelect(file)}
						/>
					)}
				</For>
			</>
		);
	}

	return (
		<box flexDirection="column">
			<Branch node={root()} depth={0} />
		</box>
	);
}
