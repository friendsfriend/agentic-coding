import type { MouseEvent } from "@opentui/core";

export function primaryClick(activate: () => void) {
	let armed = false;
	const cancel = () => {
		armed = false;
	};
	return {
		onMouseDown: (event: MouseEvent) => {
			armed = event.button === 0 && !event.isDragging;
		},
		onMouseOut: cancel,
		onMouseDrag: cancel,
		onMouseUp: (event: MouseEvent) => {
			const clicked = armed && event.button === 0 && !event.isDragging;
			cancel();
			if (clicked) activate();
		},
	};
}
