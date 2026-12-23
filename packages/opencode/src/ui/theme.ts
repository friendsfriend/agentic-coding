import type { ColorInput, RGBA } from "@opentui/core";

export interface TuiColors {
	text: string | RGBA;
	accent: string | RGBA;
	added: string | RGBA;
	removed: string | RGBA;
}

export type SemanticTone =
	| "success"
	| "error"
	| "warning"
	| "info"
	| "muted"
	| "normal";

export interface SemanticTextTheme {
	readonly text: {
		readonly base: ColorInput;
		readonly muted: ColorInput;
		readonly action: {
			readonly primary: {
				readonly base: ColorInput;
				readonly hovered?: ColorInput;
				readonly focused?: ColorInput;
			};
		};
		readonly feedback: {
			readonly success: {
				readonly base: ColorInput;
				readonly muted?: ColorInput;
			};
			readonly error: {
				readonly base: ColorInput;
				readonly muted?: ColorInput;
			};
			readonly warning: {
				readonly base: ColorInput;
				readonly muted?: ColorInput;
			};
			readonly info: { readonly base: ColorInput; readonly muted?: ColorInput };
		};
	};
}

export function toneColor(
	theme: SemanticTextTheme,
	tone: SemanticTone,
): ColorInput {
	if (tone === "success") return theme.text.feedback.success.base;
	if (tone === "error") return theme.text.feedback.error.base;
	if (tone === "warning") return theme.text.feedback.warning.base;
	if (tone === "info") return theme.text.feedback.info.base;
	if (tone === "muted") return theme.text.muted;
	return theme.text.base;
}
