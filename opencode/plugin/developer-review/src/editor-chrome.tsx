import type { BoxRenderable, ColorInput } from "@opentui/core";
import type { JSX } from "solid-js";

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
