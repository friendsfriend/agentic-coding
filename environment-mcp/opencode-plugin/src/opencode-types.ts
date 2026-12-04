import type { LocationRef, OpenCodeClient } from "@opencode/client";
import type { Plugin as HostTuiPlugin } from "@opencode/plugin/tui";
import type { ColorInput } from "@opentui/core";
import type { JSX } from "solid-js";

/**
 * Structural view of the existing TUI adapter. New client and session
 * observation fields are checked against the public OpenCode 2.4.3 packages.
 */

export type Theme = {
	readonly text: {
		readonly base: ColorInput;
		readonly muted: ColorInput;
		readonly action: {
			readonly primary: {
				readonly base: ColorInput;
				readonly focused: ColorInput;
			};
		};
		readonly feedback: {
			readonly success: {
				readonly base: ColorInput;
				readonly muted: ColorInput;
			};
			readonly error: { readonly base: ColorInput; readonly muted: ColorInput };
			readonly warning: {
				readonly base: ColorInput;
				readonly muted: ColorInput;
			};
			readonly info: { readonly base: ColorInput; readonly muted: ColorInput };
		};
	};
	readonly background: {
		readonly base: ColorInput;
		readonly raised: {
			readonly base: ColorInput;
			readonly high: ColorInput;
			readonly max: ColorInput;
		};
		readonly action: {
			readonly primary: { readonly focused: ColorInput };
		};
	};
	readonly border: { readonly base: ColorInput };
};

export type Route =
	| { readonly type: "home" }
	| { readonly type: "session"; readonly sessionID: string }
	| {
			readonly type: "plugin";
			readonly id: string;
			readonly name: string;
			readonly data?: Record<string, unknown>;
	  };

export type Destination =
	| Route
	| {
			readonly type: "plugin";
			readonly name: string;
			readonly data?: Record<string, unknown>;
	  };

export type Page = {
	readonly name: string;
	readonly render: (input: {
		readonly data?: Record<string, unknown>;
	}) => JSX.Element;
};

export type KeymapCommand = {
	readonly id?: string;
	readonly title?: string;
	readonly description?: string;
	readonly group?: string;
	readonly enabled?: boolean | (() => boolean);
	readonly bind?: false | string;
	readonly palette?: true;
	readonly slash?: {
		readonly name: string;
		readonly aliases?: string[];
		readonly arguments?: true;
	};
	readonly suggested?: boolean | (() => boolean);
	readonly run: (
		input?: string,
		event?: unknown,
	) => void | false | Promise<void>;
};

export type KeymapLayer = {
	readonly mode?: string;
	readonly enabled?: boolean | (() => boolean);
	readonly priority?: number;
	readonly commands?: readonly KeymapCommand[];
};

export type ToastOptions = {
	readonly title?: string;
	readonly message: string;
	readonly variant?: "info" | "success" | "warning" | "error";
	readonly duration?: number;
};

export type Dialog = {
	show(render: () => JSX.Element, onClose?: () => void): void;
	confirm(options: {
		readonly title: string;
		readonly message: string;
		readonly label?: {
			readonly confirm?: string;
			readonly cancel?: string;
		};
	}): Promise<boolean | undefined>;
	prompt(options: {
		readonly title: string;
		readonly description?: string;
		readonly placeholder?: string;
		readonly value?: string;
	}): Promise<string | undefined>;
	set(options: {
		readonly size?: "medium" | "large" | "xlarge";
		readonly centered?: boolean;
	}): void;
	clear(): void;
};

export type PanelPresentation = "panel" | "fullscreen";

/** The host-owned session panel input. A plugin panel renders inside
 * `session.panel` and uses these controls for focus and fullscreen. */
export type PanelInput = {
	readonly name: string;
	readonly sessionID: string;
	readonly width: number;
	readonly presentation: PanelPresentation;
	readonly focused: boolean;
	readonly focus: () => void;
	readonly close: () => void;
	readonly toggleFullscreen: () => void;
};

export type SlotClaim = {
	readonly append: string;
	readonly render: (input: PanelInput) => JSX.Element;
};

export type Context = {
	readonly options: Readonly<Record<string, unknown>>;
	readonly app: { readonly version: string; readonly channel: string };
	readonly theme: Theme;
	readonly location?: LocationRef;
	readonly data?: {
		readonly session: Pick<HostTuiPlugin.Context["data"]["session"], "get">;
		readonly on?: HostTuiPlugin.Context["data"]["on"];
	};
	readonly client?: Partial<
		Pick<OpenCodeClient, "rpc" | "event" | "location">
	> & {
		readonly session: {
			readonly get?: OpenCodeClient["session"]["get"];
			create(input: {
				readonly location: { readonly directory: string };
				readonly title?: string;
			}): Promise<{ readonly id: string }>;
			prompt(input: {
				readonly sessionID: string;
				readonly text: string;
			}): Promise<unknown>;
		};
	};
	readonly keymap: {
		layer(input: () => KeymapLayer): void;
		dispatch(id: string, input?: string): void;
	};
	readonly ui: {
		readonly dialog: Dialog;
		readonly toast: { show(options: ToastOptions): void };
		readonly router: {
			register(page: Page): () => void;
			navigate(destination: Destination): void;
			current(): Route;
		};
		readonly tabs?: {
			open(sessionID: string): boolean;
			focus(sessionID: string): boolean;
		};
		readonly panel: {
			open(
				name: string,
				options?: { readonly presentation?: PanelPresentation },
			): boolean;
			close(): void;
			current():
				| { readonly name: string; readonly sessionID: string }
				| undefined;
		};
		slot(claim: {
			readonly append: "sidebar.content";
			readonly render: (input: { readonly sessionID: string }) => JSX.Element;
		}): () => void;
		slot(claim: SlotClaim): () => void;
	};
};

export type PluginDefinition = {
	readonly id: string;
	readonly setup: (context: Context) => void | Promise<void>;
};
