import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { KeymapLayer } from "@opencode/plugin/tui/context";
import type { Context } from "../../../src/features/environment/opencode-types.ts";

// Install the Solid client transform before loading the renderer or contribution.
const { ensureSolidTransformPlugin } = await import(
	"@opentui/solid/bun-plugin"
);
ensureSolidTransformPlugin();
await import("@opentui/solid/runtime-plugin-support");
const { TextAttributes } = await import("@opentui/core");
const { testRender } = await import("@opentui/solid");
const { createComponent } = await import("solid-js");
const { WorkloadSidebar, WorktreeGroups } = await import(
	"../../../src/features/environment/views/WorkloadSidebar.tsx"
);

async function checkDisclosure() {
	const directory = await mkdtemp(join(tmpdir(), "sidebar-disclosure-"));
	try {
		let layer: (() => KeymapLayer) | undefined;
		const toasts: string[] = [];
		const context = {
			options: { tokenFile: join(directory, "missing-token") },
			data: { session: { get: () => ({ location: { directory } }) } },
			theme: { text: { base: "white", muted: "gray" } },
			keymap: {
				layer: (factory: () => KeymapLayer) => {
					layer = factory;
				},
			},
			ui: {
				toast: {
					show: (toast: { message: string }) => toasts.push(toast.message),
				},
			},
		} as unknown as Context;
		const ui = await testRender(
			() => createComponent(WorkloadSidebar, { context, sessionID: "fixture" }),
			{ width: 72, height: 14 },
		);
		try {
			await ui.flush();
			const locate = (label: string) => {
				const lines = ui.captureCharFrame().split("\n");
				const y = lines.findIndex((line) => line.includes(label));
				if (y < 0) throw new Error(`Missing ${label}: ${lines.join("\n")}`);
				return [lines[y].indexOf(label), y] as const;
			};
			const style = (y: number) => ui.captureSpans().lines[y].spans[0];
			const toggle = async (label: string) => {
				await ui.mockMouse.click(...locate(label));
				await ui.flush();
			};
			assert.equal(style(0)?.attributes, TextAttributes.BOLD);
			const normal = style(0)?.fg.toString();
			await ui.mockMouse.moveTo(...locate("▼ Environment"));
			await ui.flush();
			assert.equal(style(0)?.fg.toString(), normal);
			await ui.mockMouse.moveTo(0, 12);
			await ui.flush();
			assert.equal(style(0)?.fg.toString(), normal);
			const [environmentX, environmentY] = locate("▼ Environment");
			const [notificationsX, notificationsY] = locate("▼ Notifications");
			await ui.mockMouse.drag(
				environmentX,
				environmentY,
				environmentX + 3,
				environmentY,
			);
			await ui.flush();
			assert.match(ui.captureCharFrame(), /▼ Environment/);
			await ui.mockMouse.drag(
				environmentX,
				environmentY,
				notificationsX,
				notificationsY,
			);
			await ui.flush();
			assert.match(ui.captureCharFrame(), /▼ Environment/);
			assert.match(ui.captureCharFrame(), /▼ Notifications/);
			await toggle("▼ Environment");
			assert.equal(locate("▼ Notifications")[1], 1);
			assert.match(ui.captureCharFrame(), /Notifications unavailable/);
			assert.doesNotMatch(ui.captureCharFrame(), /Can’t check apps/);
			await toggle("▼ Notifications");
			assert.equal(locate("▶ Notifications")[1], 1);
			assert.equal(style(1)?.attributes, TextAttributes.BOLD);
			assert.doesNotMatch(ui.captureCharFrame(), /Notifications unavailable/);
			await layer?.()
				.commands?.find(
					(command) =>
						command.id === "environment.show-push-status" && command.palette,
				)
				?.run();
			assert.equal(toasts.length, 1);
			await toggle("▶ Environment");
			assert.match(ui.captureCharFrame(), /Can’t check apps/);
			assert.doesNotMatch(ui.captureCharFrame(), /Notifications unavailable/);
			await toggle("▶ Notifications");
			assert.match(ui.captureCharFrame(), /Notifications unavailable/);
		} finally {
			ui.renderer.destroy();
		}
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
}

await checkDisclosure();

for (const width of [24, 72]) {
	const ui = await testRender(
		() =>
			createComponent(WorktreeGroups, {
				context: {
					theme: {
						text: {
							base: "white",
							muted: "gray",
							feedback: {
								success: { base: "green" },
								warning: { base: "yellow" },
							},
						},
					},
				} as unknown as Context,
				groups: [
					{
						label: "Main checkout",
						rows: [
							{ name: "backend", status: "Engine healthy" },
							{ name: "worker", status: "Engine not ready" },
						],
					},
					{
						label: "zut-537-request-checks",
						rows: [{ name: "postgres", status: "Running" }],
					},
				],
			}),
		{ width, height: 14 },
	);
	try {
		await ui.flush();
		const frame = ui.captureCharFrame();
		assert.match(
			frame,
			/Main checkout.*backend.*Engine healthy.*worker.*Engine not ready.*zut-537-request-checks.*postgres.*Running/s,
		);
		const lineOf = (label: string) =>
			frame.split("\n").findIndex((line) => line.includes(label));
		const fgOf = (label: string) => {
			const row = lineOf(label);
			assert.ok(row >= 0, `Missing ${label}`);
			return ui
				.captureSpans()
				.lines[row]?.spans.find((span) => span.text.trim().length > 0)
				?.fg.toString();
		};
		assert.notEqual(fgOf("Engine healthy"), fgOf("Engine not ready"));
		assert.notEqual(fgOf("Engine healthy"), fgOf("Running"));
	} finally {
		ui.renderer.destroy();
	}
}
