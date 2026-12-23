import type { ScrollBoxRenderable } from "@opentui/core";
import { createEffect, on } from "solid-js";
import type { TuiColors } from "./theme";

export interface OutputViewerProps {
	content: string;
	follow: boolean;
	height: number;
	colors: Pick<TuiColors, "text">;
}

export function OutputViewer(props: OutputViewerProps) {
	let viewport: ScrollBoxRenderable;
	createEffect(
		on([() => props.follow, () => props.content], ([follow]) => {
			if (follow) {
				// Reapply after native layout, when the updated text has been measured.
				viewport.scrollTo(Infinity);
			}
		}),
	);
	return (
		<scrollbox
			ref={(node) => {
				viewport = node;
			}}
			height={props.height}
			flexShrink={0}
			focusable={false}
			stickyScroll={props.follow}
			stickyStart="bottom"
		>
			<text fg={props.colors.text} flexShrink={0} wrapMode="char">
				{props.content}
			</text>
		</scrollbox>
	);
}
