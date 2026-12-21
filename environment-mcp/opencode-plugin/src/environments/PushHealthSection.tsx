/** @jsxImportSource @opentui/solid */
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import type { Context } from "../opencode-types.ts";
import type { PushHealth, StreamHealth } from "../push-health.ts";
import { watchPushHealth } from "./push-health-client.ts";
import { workloadPushIndicator } from "./workload-sidebar.ts";

function label(stream: StreamHealth) {
	const replay =
		stream.replay === "gap"
			? " · replay gap"
			: stream.replay === "reconciled"
				? " · gap reconciled"
				: "";
	return stream.lifecycle + replay;
}

export function PushHealthSection(props: { context: Context }) {
	const [state, setState] = createSignal<PushHealth>();
	createEffect(() =>
		onCleanup(
			watchPushHealth(props.context.client, props.context.location, setState),
		),
	);
	const indicator = () => workloadPushIndicator(state());
	const color = () => {
		const tone = indicator().tone;
		const { muted, feedback } = props.context.theme.text;
		return tone === "muted" ? muted : feedback[tone].base;
	};
	return (
		<Show when={indicator().detail}>
			<box flexDirection="column" flexShrink={0} paddingLeft={1}>
				<box flexDirection="row" gap={1}>
					<text fg={color()}>{indicator().glyph}</text>
					<text fg={props.context.theme.text.base}>
						Environment push · {indicator().detail}
					</text>
				</box>
				<Show when={state()}>
					{(current) => (
						<>
							<text fg={props.context.theme.text.muted}>
								Completions: {label(current().completion)}
							</text>
							<text fg={props.context.theme.text.muted}>
								Runtime exits: {label(current().runtimeExit)}
							</text>
						</>
					)}
				</Show>
			</box>
		</Show>
	);
}
