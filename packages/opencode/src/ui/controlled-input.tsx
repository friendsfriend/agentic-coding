import type { InputRenderable } from "@opentui/core";
import { createEffect } from "solid-js";
import type { TuiColors } from "./theme";

export interface ControlledInputProps {
	value: string;
	onEdit: (value: string) => void;
	onSubmit?: (value: string) => void;
	placeholder?: string;
	focused?: boolean;
	colors: Pick<TuiColors, "text">;
}

export function ControlledInput(props: ControlledInputProps) {
	let input: InputRenderable;
	const displayed = () => props.value.replace(/[\r\n]/g, "");
	return (
		<input
			ref={(node) => {
				input = node;
				createEffect(() => {
					const focused = props.focused;
					node.focusable = focused !== false;
					if (focused === true) node.focus();
					else if (focused === false && node.focused) node.blur();
				});
			}}
			maxLength={Number.MAX_SAFE_INTEGER}
			value={displayed()}
			placeholder={props.placeholder ?? ""}
			textColor={props.colors.text}
			focusedTextColor={props.colors.text}
			onInput={(value) => {
				// Native value writes emit input too. Only report an actual edit.
				if (value === displayed()) return;
				props.onEdit(value);
				if (input.value !== displayed()) input.value = displayed();
			}}
			onSubmit={() => props.onSubmit?.(displayed())}
		/>
	);
}
