/** @jsxImportSource @opentui/solid */
import { MouseButton, type MouseEvent, TextAttributes } from "@opentui/core";
import { createSignal, type JSX, Show } from "solid-js";
import type { SemanticTextTheme } from "./theme";

export interface SidebarActionProps {
	theme: () => SemanticTextTheme;
	primary?: boolean;
	active?: boolean;
	disabled?: boolean;
	bold?: boolean;
	selectable?: boolean;
	wrapMode?: "none" | "char" | "word";
	onActivate?: (event: MouseEvent) => void;
	onMouseDown?: (event: MouseEvent) => void;
	onMouseOut?: () => void;
	onMouseDrop?: () => void;
	onMouseDragEnd?: (event: MouseEvent) => void;
	onMouseUp?: (event: MouseEvent) => void;
	children: JSX.Element;
}

export function SidebarAction(props: SidebarActionProps) {
	const [hovered, setHovered] = createSignal(false);
	const text = () => props.theme().text;
	const isBold = () => Boolean(props.bold || props.active);
	const fg = () => {
		if (props.bold) return text().base;
		if (props.active) return text().action.primary.base;
		if (props.disabled) return text().muted;
		if (hovered()) return text().base;
		return props.primary ? text().action.primary.base : text().muted;
	};
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI sidebar text control, not HTML.
		// biome-ignore lint/a11y/useKeyWithMouseEvents: Pointer hover only changes foreground; keyboard commands are bound separately.
		<text
			fg={fg()}
			attributes={isBold() ? TextAttributes.BOLD : TextAttributes.NONE}
			selectable={props.selectable ?? !props.bold}
			alignSelf={props.bold ? "flex-start" : undefined}
			flexShrink={0}
			wrapMode={props.wrapMode ?? "none"}
			onMouseOver={props.bold ? undefined : () => setHovered(true)}
			onMouseOut={() => {
				setHovered(false);
				props.onMouseOut?.();
			}}
			onMouseDrop={props.onMouseDrop}
			onMouseDown={props.onMouseDown}
			onMouseDragEnd={props.onMouseDragEnd}
			onMouseUp={(event) => {
				if (props.onMouseUp) {
					props.onMouseUp(event);
					return;
				}
				if (
					!props.onActivate ||
					props.disabled ||
					event.button !== MouseButton.LEFT ||
					event.isDragging
				)
					return;
				event.preventDefault();
				event.stopPropagation();
				props.onActivate(event);
			}}
		>
			{props.children}
		</text>
	);
}

export interface SidebarDisclosureProps {
	theme: () => SemanticTextTheme;
	label: string;
	expanded: boolean;
	onToggle: () => void;
}

export function SidebarDisclosure(props: SidebarDisclosureProps) {
	let pressed = false;
	const cancelPress = () => {
		pressed = false;
	};
	return (
		<SidebarAction
			theme={props.theme}
			bold
			selectable={false}
			onMouseDown={(event) => {
				if (event.button !== MouseButton.LEFT) return;
				pressed = !event.defaultPrevented;
				event.preventDefault();
			}}
			// OpenTUI sends both captured and hit-tested ups after a drag.
			onMouseDragEnd={cancelPress}
			onMouseDrop={cancelPress}
			onMouseOut={cancelPress}
			onMouseUp={(event) => {
				if (event.button !== MouseButton.LEFT) return;
				const wasPressed = pressed;
				pressed = false;
				if (!wasPressed || event.isDragging) return;
				event.preventDefault();
				event.stopPropagation();
				props.onToggle();
			}}
		>
			{props.expanded ? "▼" : "▶"} {props.label}
		</SidebarAction>
	);
}

export interface SidebarSectionProps {
	theme: () => SemanticTextTheme;
	label: string;
	expanded: boolean;
	onToggle: () => void;
	headerLeft?: JSX.Element;
	headerRight?: JSX.Element;
	marginBottom?: number;
	children?: JSX.Element;
}

export function SidebarSection(props: SidebarSectionProps) {
	return (
		<box
			flexDirection="column"
			flexShrink={0}
			marginBottom={props.marginBottom ?? (props.expanded ? 1 : 0)}
		>
			<box
				flexDirection="row"
				justifyContent="space-between"
				height={1}
				flexShrink={0}
				overflow="hidden"
			>
				<box flexDirection="row" gap={1} flexShrink={0}>
					<SidebarDisclosure
						theme={props.theme}
						label={props.label}
						expanded={props.expanded}
						onToggle={props.onToggle}
					/>
					<Show when={props.expanded && props.headerLeft}>
						{props.headerLeft}
					</Show>
				</box>
				<Show when={props.expanded && props.headerRight}>
					<box flexDirection="row" gap={1} flexShrink={0}>
						{props.headerRight}
					</box>
				</Show>
			</box>
			<Show when={props.expanded}>{props.children}</Show>
		</box>
	);
}
