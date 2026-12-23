import { expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { ensureSolidTransformPlugin } = await import(
	"@opentui/solid/bun-plugin"
);
ensureSolidTransformPlugin();
await import("@opentui/solid/runtime-plugin-support");

const tuiPlugin = (await import("../src/tui.tsx")).default;

function createTuiContext(options: Record<string, unknown>) {
	const slots: Array<{
		placement: string;
		target: string;
		render: (input?: unknown) => unknown;
	}> = [];
	const routes: string[] = [];
	const commandIDs: string[] = [];
	const disposed: string[] = [];

	const context = {
		options,
		app: { version: "2.6.6", channel: "stable" },
		theme: {
			text: {
				base: "white",
				muted: "gray",
				action: { primary: { base: "cyan", focused: "white" } },
				feedback: {
					success: { base: "green", muted: "green" },
					error: { base: "red", muted: "red" },
					warning: { base: "yellow", muted: "yellow" },
					info: { base: "blue", muted: "blue" },
				},
			},
			background: {
				base: "black",
				raised: { base: "black", high: "black", max: "black" },
				action: { primary: { focused: "blue" } },
			},
			border: { base: "gray" },
		},
		keymap: {
			layer(factory: () => { commands?: readonly { id?: string }[] }) {
				const layer = factory();
				for (const command of layer.commands ?? []) {
					if (command.id) commandIDs.push(command.id);
				}
			},
			dispatch() {},
			shortcuts: () => [],
			commands: () => [],
			pending: () => [],
			active: () => [],
			mode: {
				current: () => "base",
				push: () => () => {},
			},
		},
		ui: {
			dialog: {
				show() {},
				set() {},
				clear() {},
				alert: async () => {},
				confirm: async () => false,
				prompt: async () => undefined,
				select: async () => undefined,
			},
			toast: { show() {} },
			router: {
				register(page: { name: string }) {
					routes.push(page.name);
					return () => {
						disposed.push(`route:${page.name}`);
					};
				},
				navigate() {},
				current: () => ({ type: "home" as const }),
			},
			panel: {
				open: () => true,
				close() {},
				current: () => undefined,
			},
			slot(claim: Record<string, unknown>) {
				const placement =
					"prepend" in claim
						? "prepend"
						: "append" in claim
							? "append"
							: "other";
				const target = String(claim[placement] ?? "");
				slots.push({
					placement,
					target,
					render: claim.render as (input?: unknown) => unknown,
				});
				const id = `${placement}:${target}:${slots.length}`;
				return () => {
					disposed.push(id);
				};
			},
		},
	};

	return { context, slots, routes, commandIDs, disposed };
}

test("composes all TUI surfaces, falls back when env runtime is unavailable, and chains cleanups in reverse", async () => {
	const dir = mkdtempSync(join(tmpdir(), "opencode-tui-test-"));
	const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
	try {
		const harness = createTuiContext({
			configDir: join(dir, "missing-config"),
			stateDir: join(dir, "state"),
		});
		const dispose = await tuiPlugin.setup(harness.context as never);

		expect(harness.routes).toContain("environment");
		expect(
			harness.slots.map((slot) => `${slot.placement}:${slot.target}`),
		).toEqual([
			"prepend:sidebar.content",
			"prepend:sidebar.content",
			"append:app",
			"append:session.panel",
			"append:app",
			"append:session.panel",
			"append:sidebar.content",
			"append:home.footer.status",
			"append:session.composer.top",
		]);

		// Invoke the app slots to verify plugin-owned command IDs are registered
		for (const slot of harness.slots.filter((item) => item.target === "app")) {
			slot.render();
		}
		expect(harness.commandIDs).toContain("vim.open");
		expect(harness.commandIDs).toContain("environment.open");
		expect(harness.commandIDs).toContain("environment.gitSession");
		expect(harness.commandIDs).toContain("environment.issuesSession");
		expect(harness.commandIDs).toContain("environment.changesSession");
		expect(harness.commandIDs).not.toContain("session.terminal");
		expect(warnSpy).toHaveBeenCalled();

		await dispose?.();
		expect(harness.disposed[0]).toStartWith("append:session.composer.top");
		expect(harness.disposed.at(-1)).toBe("prepend:sidebar.content:1");
	} finally {
		warnSpy.mockRestore();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("honors developerReview:false and environmentMcp:false gates in TUI", async () => {
	const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
	try {
		const harness = createTuiContext({
			developerReview: false,
			environmentMcp: false,
		});
		const dispose = await tuiPlugin.setup(harness.context as never);
		expect(harness.routes).toEqual([]);
		expect(harness.slots.map((slot) => slot.target)).not.toContain(
			"session.composer.top",
		);
		expect(harness.slots.map((slot) => slot.target)).not.toContain(
			"home.footer.status",
		);
		expect(warnSpy).not.toHaveBeenCalled();
		await dispose?.();
	} finally {
		warnSpy.mockRestore();
	}
});
