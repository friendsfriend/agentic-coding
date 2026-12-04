import type {
	BoxRenderable,
	ColorInput,
	TextareaRenderable,
} from "@opentui/core";
import { createSignal, type JSX } from "solid-js";

/** Use the native buffer's wrapped row count at its settled layout width. */
export function editorViewport(
	limit: () => number,
	afterLayout: (fn: () => void) => void,
) {
	const [lines, setLines] = createSignal(1);
	let pending: TextareaRenderable | undefined;
	return {
		rows: () => Math.min(limit(), lines()),
		measure(node: TextareaRenderable) {
			if (pending === node) return;
			pending = node;
			afterLayout(() => {
				if (pending !== node) return;
				pending = undefined;
				if (node.isDestroyed || node.width < 1) return;
				const measured = node.editorView.measureForDimensions(node.width, 3);
				setLines(Math.max(1, Math.min(3, measured?.lineCount ?? 1)));
			});
		},
	};
}

/** Presentation only: the child owns editing, focus, and its row budget. */
export function EditorChrome(props: {
	accent: ColorInput;
	surface: ColorInput;
	ref?: (node: BoxRenderable) => void;
	children: JSX.Element;
	padded?: boolean;
}) {
	return (
		<box
			ref={props.ref}
			border={["left"]}
			borderColor={props.accent}
			borderStyle="heavy"
			backgroundColor={props.surface}
			paddingX={1}
			paddingY={props.padded ? 1 : 0}
			flexShrink={0}
		>
			{props.children}
		</box>
	);
}
