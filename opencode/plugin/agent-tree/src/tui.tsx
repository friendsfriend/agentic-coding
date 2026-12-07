import { Plugin, usePlugin } from "@opencode/plugin/tui";
import type { ResolvedTheme } from "@opencode/theme/tui";
import {
	type BoxRenderable,
	MouseButton,
	type MouseEvent,
	type Renderable,
	type ScrollBoxRenderable,
	TextAttributes,
} from "@opentui/core";
import { useTerminalDimensions } from "@opentui/solid";
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	on,
	onCleanup,
	Show,
} from "solid-js";
import { createStore } from "solid-js/store";
import {
	type Activity,
	type ActivityChange,
	activityLabel,
	cachedActivity,
	changeActivity,
	statusLabel,
} from "./agent-activity";
import {
	describeModel,
	durationLabel,
	type MetricIdentity,
	type Metrics,
	observeRunning,
	observeStep,
	reconnectScope,
} from "./agent-metrics";
import {
	AGENT_ROW_HEIGHT,
	agentTree,
	type FilterMode,
	filterAgents,
	metricScrollListener,
	moveSelection,
	type Status,
	scrollOffset,
	stateGlyph,
	visibleMetricIDs,
} from "./agent-tree-model";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function AgentTree(props: {
	sessionID: string;
	filter: FilterMode;
	setFilter: (mode: FilterMode) => void;
}) {
	const context = usePlugin();
	const theme = (): ResolvedTheme => context.theme;
	const dimensions = useTerminalDimensions();
	const [panelWidth, setPanelWidth] = createSignal(32);
	let panel: BoxRenderable | undefined;
	let list: ScrollBoxRenderable | undefined;
	let previousFocus: Renderable | null = null;
	let releaseMode: (() => void) | undefined;
	const [focused, setFocused] = createSignal(false);
	const [selectedID, setSelectedID] = createSignal(props.sessionID);
	const [attentionUnavailable, setAttentionUnavailable] = createSignal(false);
	const sessions = createMemo(() => {
		const rootID = context.data.session.root(props.sessionID);
		const ids = new Set([
			rootID,
			props.sessionID,
			...context.data.session.family(rootID),
		]);
		return [...ids].flatMap((id) => {
			const session = context.data.session.get(id);
			return session ? [session] : [];
		});
	});
	const [activities, setActivities] = createSignal<Record<string, Activity>>(
		{},
	);
	const familyIDs = createMemo(() => new Set(sessions().map(({ id }) => id)));
	const observations = new Map<string, Metrics>();
	const [lifetimes, setLifetime] = createStore<
		Record<string, Pick<Metrics, "active" | "since"> | undefined>
	>({});
	const [identities, setIdentity] = createStore<
		Record<string, MetricIdentity | undefined>
	>({});
	const empty: Metrics = {};
	const updateMetrics = (id: string, update: (state: Metrics) => Metrics) => {
		const old = observations.get(id) ?? empty;
		const next = update(old);
		if (next === old) return;
		observations.set(id, next);
		if (next.active !== old.active || next.since !== old.since) {
			setLifetime(id, { active: next.active, since: next.since });
		}
		if (
			next.selected !== old.selected ||
			next.activeStep?.model !== old.activeStep?.model ||
			next.effective !== old.effective ||
			next.sample !== old.sample
		) {
			setIdentity(id, {
				selected: next.selected,
				activeStep: next.activeStep,
				effective: next.effective,
				sample: next.sample,
			});
		}
	};
	let knownStatus = new Map<string, boolean>();
	let hydration:
		| { controller: AbortController; scope: ReturnType<typeof reconnectScope> }
		| undefined;
	onCleanup(() => hydration?.controller.abort());
	createEffect(
		on(
			() =>
				sessions().map(
					({ id }) =>
						[id, context.data.session.status(id) === "running"] as const,
				),
			(family) => {
				const now = performance.now();
				const statuses = new Map(family);
				// A member that leaves loses its place in this request, even if it rejoins.
				hydration?.scope.retain(familyIDs());
				for (const id of knownStatus.keys()) {
					if (statuses.has(id)) continue;
					observations.delete(id);
					setLifetime(id, undefined);
					setIdentity(id, undefined);
				}
				for (const [id, running] of statuses) {
					if (knownStatus.get(id) !== running) {
						updateMetrics(id, (state) => observeRunning(state, running, now));
					}
				}
				knownStatus = statuses;
			},
		),
	);
	createEffect(
		on(sessions, (family) => {
			const ids = new Set(family.map((session) => session.id));
			setActivities((current) =>
				Object.fromEntries(
					Object.entries(current).filter(([id]) => ids.has(id)),
				),
			);
		}),
	);
	const updateActivity = (id: string, change: ActivityChange) => {
		if (!familyIDs().has(id)) return;
		setActivities((current) => ({
			...current,
			[id]: changeActivity(
				current[id] ?? cachedActivity(context.data.session.message.list(id)),
				change,
			),
		}));
	};
	onCleanup(
		context.data.listen(({ details: event }) => {
			if (event.type === "server.connected") {
				for (const id of observations.keys())
					updateMetrics(id, (state) => observeStep(state, event));
				hydration?.controller.abort();
				const request = {
					controller: new AbortController(),
					scope: reconnectScope(familyIDs()),
				};
				hydration = request;
				// The public cache has no refresh notification for running → running.
				// Use one aggregate snapshot per reconnect, not one request per member.
				void context.client.session
					.active({ signal: request.controller.signal })
					.then((active) => {
						if (request.controller.signal.aborted) return;
						const now = performance.now();
						for (const [id, running] of request.scope.statuses(
							familyIDs(),
							active,
						)) {
							updateMetrics(id, (state) => observeRunning(state, running, now));
						}
					})
					.catch(() => {
						/* Wait for fresh lifecycle evidence if hydration fails. */
					})
					.finally(() => {
						if (hydration === request) hydration = undefined;
					});
			} else if (
				"durable" in event &&
				event.durable &&
				"data" in event &&
				"sessionID" in event.data &&
				typeof event.data.sessionID === "string"
			) {
				const id = event.data.sessionID;
				if (event.type.startsWith("session.execution."))
					hydration?.scope.observeLifecycle(id);
				if (familyIDs().has(id)) {
					updateMetrics(id, (state) => {
						const lifetime =
							event.type === "session.execution.started"
								? observeRunning(state, true, performance.now())
								: event.type === "session.execution.succeeded" ||
										event.type === "session.execution.failed" ||
										event.type === "session.execution.interrupted"
									? observeRunning(state, false, performance.now())
									: state;
						return observeStep(lifetime, event);
					});
				}
			}
			switch (event.type) {
				case "session.execution.started":
				case "session.execution.succeeded":
				case "session.execution.failed":
				case "session.execution.interrupted":
					updateActivity(event.data.sessionID, { type: "reset" });
					break;
				case "session.text.started":
				case "session.reasoning.started":
					updateActivity(event.data.sessionID, {
						type: "phase",
						key: `${event.data.assistantMessageID}:${event.type === "session.text.started" ? "answering" : "thinking"}`,
						label:
							event.type === "session.text.started" ? "answering" : "thinking",
					});
					break;
				case "session.text.ended":
				case "session.reasoning.ended":
					updateActivity(event.data.sessionID, {
						type: "phase-ended",
						key: `${event.data.assistantMessageID}:${event.type === "session.text.ended" ? "answering" : "thinking"}`,
					});
					break;
				case "session.tool.input.started":
					updateActivity(event.data.sessionID, {
						type: "tool",
						key: `${event.data.assistantMessageID}:${event.data.id}`,
						name: event.data.name,
					});
					break;
				case "session.tool.called": {
					const key = `${event.data.assistantMessageID}:${event.data.id}`;
					const name =
						activities()[event.data.sessionID]?.tools[key] ??
						cachedActivity(
							context.data.session.message.list(event.data.sessionID),
						).tools[key] ??
						"tool";
					updateActivity(event.data.sessionID, { type: "tool", key, name });
					break;
				}
				case "session.tool.success":
				case "session.tool.failed":
					updateActivity(event.data.sessionID, {
						type: "tool-ended",
						key: `${event.data.assistantMessageID}:${event.data.id}`,
					});
					break;
				case "session.step.ended":
				case "session.step.failed":
					updateActivity(event.data.sessionID, { type: "step-ended" });
					break;
			}
		}),
	);
	createEffect(
		on(sessions, (family) => {
			let cancelled = false;
			onCleanup(() => {
				cancelled = true;
			});
			void (async () => {
				for (const session of family) {
					if (cancelled) return;
					await context.data.session.permission.sync(session.id);
					await context.data.session.form.sync(session.id, session.location);
				}
				if (!cancelled) setAttentionUnavailable(false);
			})().catch(() => {
				if (!cancelled) setAttentionUnavailable(true);
			});
		}),
	);
	const allRows = createMemo(() =>
		agentTree(
			sessions(),
			context.data.session.root(props.sessionID),
			(id) => context.data.session.status(id) === "running",
			(id) =>
				(context.data.session.permission.list(id)?.length ?? 0) > 0 ||
				(context.data.session.form.list(id)?.length ?? 0) > 0,
		),
	);
	const rows = createMemo(() => filterAgents(allRows(), props.filter));
	const byID = createMemo(() => new Map(rows().map((row) => [row.id, row])));
	const rowIDs = createMemo(() => rows().map(({ id }) => id));
	const selected = createMemo(
		() =>
			rows().find((row) => row.id === selectedID()) ??
			rows().find((row) => row.id === props.sessionID) ??
			rows()[0],
	);
	const viewportHeight = createMemo(() =>
		Math.max(
			AGENT_ROW_HEIGHT,
			Math.min(
				rows().length * AGENT_ROW_HEIGHT,
				12,
				2 * (Math.floor(dimensions().height / 4) - 1),
			),
		),
	);
	createEffect(() => {
		const count = rows().length;
		const height = viewportHeight();
		const index = focused()
			? rows().findIndex((row) => row.id === selected()?.id)
			: undefined;
		let cancelled = false;
		onCleanup(() => {
			cancelled = true;
		});
		list?.afterLayout(() => {
			if (cancelled || !list || list.isDestroyed) return;
			list.scrollTo(scrollOffset(count, height, list.scrollTop, index));
		});
	});
	const [spinnerFrame, setSpinnerFrame] = createSignal(0);
	const [clock, setClock] = createSignal(performance.now());
	const [scrollTop, setScrollTop] = createSignal(0);
	const [laidOutHeight, setLaidOutHeight] = createSignal(0);
	const shownMetrics = createMemo(
		() => new Set(visibleMetricIDs(rowIDs(), scrollTop(), laidOutHeight())),
	);
	const timing = createMemo(() =>
		Array.from(shownMetrics()).some((id) => lifetimes[id]?.since !== undefined),
	);
	createEffect(() => {
		if (!timing()) return;
		setClock(performance.now());
		const timer = setInterval(() => setClock(performance.now()), 1000);
		onCleanup(() => clearInterval(timer));
	});
	const modelDetails = (id: string) => {
		const session = context.data.session.get(id);
		return describeModel(
			identities[id] ?? empty,
			session?.model,
			context.data.location.model.list(session?.location),
		);
	};
	const animating = createMemo(() =>
		rows().some((row) => row.status === "working"),
	);
	createEffect(() => {
		if (!animating()) return;
		setSpinnerFrame(0);
		const timer = setInterval(() => {
			setSpinnerFrame((frame) => (frame + 1) % SPINNER_FRAMES.length);
		}, 100);
		onCleanup(() => clearInterval(timer));
	});
	const blur = () => {
		setFocused(false);
		releaseMode?.();
		releaseMode = undefined;
	};
	const leave = () => {
		panel?.blur();
		blur();
		if (previousFocus && !previousFocus.isDestroyed) previousFocus.focus();
		previousFocus = null;
	};
	const openAgent = (id: string) => {
		if (panel?.focused) leave();
		context.ui.router.navigate({ type: "session", sessionID: id });
	};
	const clickAgent = (id: string, event: MouseEvent) => {
		if (event.button !== MouseButton.LEFT || event.isDragging) return;
		event.preventDefault();
		event.stopPropagation();
		openAgent(id);
	};
	context.keymap.layer(() => ({
		priority: 100,
		commands: [
			{
				id: "agent-tree.focus",
				title: "Focus agent tree",
				bind: "ctrl+a",
				enabled: () => allRows().length > 0,
				run: () => {
					previousFocus = context.renderer.currentFocusedRenderable;
					setSelectedID(props.sessionID);
					panel?.focus();
				},
			},
		],
	}));
	context.keymap.layer(() => ({
		mode: "agent-tree",
		target: () => panel,
		commands: [
			{
				bind: "f",
				run: () =>
					props.setFilter(props.filter === "active" ? "all" : "active"),
			},
			{
				bind: "up,k",
				run: () => {
					setSelectedID(moveSelection(rows(), selected()?.id ?? "", -1) ?? "");
				},
			},
			{
				bind: "down,j",
				run: () => {
					setSelectedID(moveSelection(rows(), selected()?.id ?? "", 1) ?? "");
				},
			},
			{ bind: "escape,ctrl+a", run: leave },
			{
				bind: "m",
				run: () => {
					const id = selected()?.id;
					if (!id) return;
					const model = modelDetails(id);
					void context.ui.dialog.alert({
						title: "Agent model",
						message: model.name,
					});
				},
			},
			{
				bind: "enter",
				run: () => {
					const id = selected()?.id;
					if (id) openAgent(id);
					else leave();
				},
			},
		],
	}));
	onCleanup(() => {
		if (panel?.focused) leave();
		else blur();
	});
	const color = (status: Status) => {
		if (status === "failed") return theme().text.feedback.error.base;
		if (status === "working" || status === "attention")
			return theme().text.feedback.warning.base;
		if (status === "completed") return theme().text.feedback.success.base;
		return theme().text.muted;
	};
	const isSelected = (id: string) => focused() && id === selected()?.id;
	const activity = (id: string, status: Status) =>
		status === "working"
			? activityLabel(
					activities()[id] ??
						cachedActivity(context.data.session.message.list(id)),
				).replace(/\s+/g, " ")
			: "";
	const statusWidth = (depth: number, label: string) =>
		Math.max(
			0,
			Math.min(
				16,
				Math.floor(panelWidth() / 3),
				panelWidth() - Math.min(depth, 4) * 2 - Array.from(label).length - 3,
			),
		);
	const rowBackground = (id: string) => {
		if (isSelected(id)) return theme().background.selection;
		return theme().background.raised.base;
	};
	const rowForeground = (id: string) => {
		if (isSelected(id)) return theme().text.selection;
		// Theme steps 100–300 are foreground colors; higher steps are surfaces.
		if (id === props.sessionID) return theme().hue.accent[200];
		return theme().text.base;
	};
	return (
		<Show when={allRows().length > 0}>
			<box
				ref={(node) => {
					panel = node;
					const onFocus = () => {
						setFocused(true);
						releaseMode?.();
						releaseMode = context.keymap.mode.push("agent-tree");
					};
					node.on("focused", onFocus);
					node.on("blurred", blur);
					onCleanup(() => {
						if (node.focused) leave();
						node.off("focused", onFocus);
						node.off("blurred", blur);
					});
				}}
				focusable
				onSizeChange={() => {
					if (panel) setPanelWidth(Math.max(1, panel.width));
				}}
				flexDirection="column"
				flexShrink={0}
				marginBottom={1}
				backgroundColor={theme().background.raised.base}
			>
				<box flexDirection="row" gap={1}>
					<text
						fg={theme().text.base}
						attributes={TextAttributes.BOLD}
						selectable={false}
					>
						Agents
					</text>
					<For each={["active", "all"] as const}>
						{(mode) => (
							// biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI text, not HTML; focused tree also switches filters with f.
							<text
								selectable={false}
								fg={
									props.filter === mode
										? theme().hue.accent[200]
										: theme().text.muted
								}
								attributes={
									props.filter === mode
										? TextAttributes.BOLD
										: TextAttributes.NONE
								}
								onMouseUp={(event) => {
									if (event.button !== MouseButton.LEFT || event.isDragging)
										return;
									event.preventDefault();
									event.stopPropagation();
									props.setFilter(mode);
								}}
							>
								{props.filter === mode
									? `[${mode === "active" ? "Active" : "All"}]`
									: mode === "active"
										? "Active"
										: "All"}
							</text>
						)}
					</For>
				</box>
				<Show when={focused()}>
					<text fg={theme().text.muted} wrapMode="none">
						↑↓ j/k · m model · Enter · f · Esc
					</text>
				</Show>
				<Show when={rows().length === 0}>
					<text fg={theme().text.muted}>
						No active agents · press f while focused to show All
					</text>
				</Show>
				<Show when={attentionUnavailable()}>
					<text fg={theme().text.feedback.warning.base}>
						Attention status unavailable
					</text>
				</Show>
				<scrollbox
					ref={(node) => {
						list = node;
						const resize = () => {
							setLaidOutHeight(node.viewport.height);
							setScrollTop(node.scrollTop);
						};
						node.viewport.on("resize", resize);
						const onScroll = metricScrollListener(setScrollTop);
						node.verticalScrollBar.on("change", onScroll);
						node.afterLayout(resize);
						onCleanup(() => {
							node.viewport.off("resize", resize);
							node.verticalScrollBar.off("change", onScroll);
						});
					}}
					height={rows().length ? viewportHeight() : 0}
					flexShrink={0}
					focusable={false}
					scrollX={false}
					scrollY
					horizontalScrollbarOptions={{ visible: false }}
					verticalScrollbarOptions={{
						visible: rows().length * AGENT_ROW_HEIGHT > viewportHeight(),
					}}
				>
					<For each={rowIDs()}>
						{(id) => {
							const row = () =>
								byID().get(id) ?? {
									depth: 0,
									status: "idle" as const,
									label: "",
								};
							const model = createMemo(() => modelDetails(id));
							const visible = createMemo(() => shownMetrics().has(id));
							const elapsed = () => {
								const lifetime = lifetimes[id] ?? empty;
								return durationLabel(
									lifetime,
									lifetime.since !== undefined && visible() ? clock() : 0,
								);
							};
							return (
								// biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI box, not HTML; Enter opens the selected row through the tree keymap.
								<box
									height={AGENT_ROW_HEIGHT}
									flexShrink={0}
									flexDirection="column"
									backgroundColor={rowBackground(id)}
									onMouseDown={(event) => {
										if (event.button !== MouseButton.LEFT) return;
										event.preventDefault();
										event.stopPropagation();
									}}
									onMouseUp={(event) => clickAgent(id, event)}
								>
									<box height={1} flexShrink={0} flexDirection="row" gap={1}>
										<text
											selectable={false}
											width={Math.min(row().depth, 4) * 2 + 1}
											flexShrink={0}
											fg={
												isSelected(id)
													? theme().text.selection
													: color(row().status)
											}
											bg={rowBackground(id)}
										>
											{`${"  ".repeat(Math.min(row().depth, 4))}${stateGlyph(row().status, row().status === "working" ? SPINNER_FRAMES[spinnerFrame()] : "")}`}
										</text>
										{/* biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI row label; the tree provides keyboard navigation. */}
										<text
											selectable={false}
											minWidth={0}
											onMouseUp={(event) => clickAgent(id, event)}
											flexGrow={1}
											flexShrink={1}
											wrapMode="none"
											fg={rowForeground(id)}
											attributes={
												id === props.sessionID ? TextAttributes.BOLD : undefined
											}
											bg={rowBackground(id)}
										>
											{row().label}
										</text>
										<Show
											when={
												row().status === "working" &&
												activity(id, row().status) &&
												statusWidth(row().depth, row().label) >= 4
											}
										>
											<text
												selectable={false}
												width={statusWidth(row().depth, row().label)}
												flexShrink={0}
												wrapMode="none"
												fg={
													isSelected(id)
														? theme().text.selection
														: color(row().status)
												}
												bg={rowBackground(id)}
											>
												{statusLabel(
													row().status,
													activity(id, row().status),
													"",
													statusWidth(row().depth, row().label),
												)}
											</text>
										</Show>
									</box>
									<box
										height={1}
										flexDirection="row"
										gap={1}
										paddingLeft={Math.min(row().depth, 4) * 2 + 2}
									>
										<For each={[false, true]}>
											{(isModel) => (
												// biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI metrics text shares the keyboard-accessible row target.
												<text
													selectable={false}
													wrapMode="none"
													minWidth={0}
													flexGrow={isModel ? 0 : 1}
													flexShrink={isModel ? 1 : 0}
													bg={rowBackground(id)}
													fg={
														isSelected(id)
															? theme().text.selection
															: theme().text.muted
													}
													onMouseUp={(event) => clickAgent(id, event)}
												>
													{isModel
														? model().name === "—"
															? ""
															: model().name
														: [
																elapsed(),
																model().rate === "—"
																	? ""
																	: `${model().rate}t/s`,
															]
																.filter((value) => value && value !== "—")
																.join(" ")}
												</text>
											)}
										</For>
									</box>
								</box>
							);
						}}
					</For>
				</scrollbox>
			</box>
		</Show>
	);
}

export default Plugin.define({
	id: "agent-tree",
	setup(context) {
		const [filter, setFilter] = createSignal<FilterMode>("active");
		return context.ui.slot({
			prepend: "sidebar.content",
			render: (props) => (
				<AgentTree
					sessionID={props.sessionID}
					filter={filter()}
					setFilter={setFilter}
				/>
			),
		});
	},
});
