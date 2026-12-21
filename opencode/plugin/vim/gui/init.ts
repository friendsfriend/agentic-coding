import plugin from "@opencode/plugin";
import ui from "@opencode/ui";

const HEADER_HEIGHT = 36;

export default plugin.defineWindow((ctx) => {
	const Layout = ctx.GetService("Layout");
	const Sessions = ctx.GetService("Sessions");
	const Terminal = ctx.GetService("Terminal");
	const Toast = ctx.GetService("Toast");
	const changed = ctx.CreateSignal();

	const sessions = new Map<string, { pty: PtySession; directory: string }>();
	const errors = new Map<string, string>();

	function closeSession(sessionId: string) {
		const entry = sessions.get(sessionId);
		if (!entry) return;
		sessions.delete(sessionId);
		try {
			entry.pty.Close();
		} catch {
			/* Process may already have exited. */
		}
	}

	function startVim(sessionId: string, directory: string): PtySession | null {
		if (!Terminal.Available()) {
			const message = "Terminal sessions are unavailable on this server.";
			errors.set(sessionId, message);
			Toast.Error("Vim", message);
			return null;
		}
		closeSession(sessionId);
		errors.delete(sessionId);
		try {
			const pty = Terminal.Create({
				directory,
				cwd: directory,
				title: "Vim",
				command: "nvim",
				args: ["."],
			});
			sessions.set(sessionId, { pty, directory });
			pty.Exited.Connect((code) => {
				const current = sessions.get(sessionId);
				if (current?.pty !== pty) return;
				sessions.delete(sessionId);
				if (typeof code === "number" && code !== 0) {
					Toast.Error("Vim", `Vim exited with code ${code}.`);
				}
				Layout.ClosePanel("main", { sessionId });
				changed.Fire();
			});
			return pty;
		} catch (error) {
			const message =
				error instanceof Error ? error.message : "Unable to start Vim.";
			errors.set(sessionId, message);
			Toast.Error("Vim", message);
			return null;
		}
	}

	function ensureVim(sessionId: string, directory: string): PtySession | null {
		const existing = sessions.get(sessionId);
		if (existing?.pty.Running()) return existing.pty;
		if (existing) sessions.delete(sessionId);
		if (errors.has(sessionId)) return null;
		return startVim(sessionId, directory);
	}

	ctx.AddCommand({
		id: "open",
		title: "Open Vim",
		description: "Open Neovim in a session side panel",
		group: "Editor",
		slash: { name: "vim" },
		requiresSession: true,
		run: () => {
			const routed = Sessions.Routed();
			if (!routed) {
				Toast.Error("Vim", "Open a session before running /vim.");
				return;
			}
			errors.delete(routed.id);
			Layout.OpenPanel("main", { sessionId: routed.id });
			changed.Fire();
		},
	});

	ctx.AddPanel({
		id: "main",
		title: "Vim",
		description: "Neovim in the current workspace",
		icon: "terminal",
		transient: true,
		launcher: true,
		onClose: (props) => {
			closeSession(props.sessionId);
			errors.delete(props.sessionId);
		},
		render: (view, props) => {
			const pty = ensureVim(props.sessionId, props.directory);
			const failure = errors.get(props.sessionId) ?? "";
			const available = Terminal.Available();
			const terminalHeight = Math.max(
				120,
				Math.floor(props.height - HEADER_HEIGHT),
			);
			return view.Memo(
				"vim-panel",
				`${props.sessionId}:${props.directory}:${props.active}:${props.width}:${props.height}:${pty?.Id ?? ""}:${failure}:${available}:${changed.Version()}`,
				() =>
					ui.col({ w: "full", h: "full", fill: "bg-base" }, [
						ui.frame(
							{
								direction: "row",
								w: "full",
								h: HEADER_HEIGHT,
								px: 12,
								gap: 8,
								align: "center",
								fill: "surface-1",
								border: "border-weak",
								borderSides: [0, 0, 1, 0],
							},
							[
								ui.icon("terminal", { size: 14, color: "icon-base" }),
								ui.text("Vim", {
									size: 12,
									weight: "semibold",
									color: "text-strong",
								}),
								ui.text("·", { size: 12, color: "text-weaker" }),
								ui.text(props.directory, {
									size: 12,
									color: "text-weak",
									truncate: true,
									grow: 1,
									minW: 0,
								}),
								ui.text(":q to exit", { size: 11, color: "text-weaker" }),
								ui.button({
									text: "Restart",
									size: "small",
									variant: "ghost",
									onPress: view.Handler(() => {
										startVim(props.sessionId, props.directory);
										changed.Fire();
									}),
								}),
							],
						),
						pty
							? ui.terminalSurface({
									session: pty,
									focused: props.active,
									width: props.width,
									height: terminalHeight,
									w: "full",
									grow: 1,
								})
							: ui.col(
									{
										w: "full",
										grow: 1,
										pad: 16,
										gap: 10,
										align: "center",
										justify: "center",
									},
									[
										ui.text(failure || "Vim is not running.", {
											size: 13,
											color: failure ? "status-danger" : "text-weak",
										}),
										ui.button({
											text: "Start Vim",
											size: "small",
											variant: "primary",
											disabled: !available,
											onPress: view.Handler(() => {
												startVim(props.sessionId, props.directory);
												changed.Fire();
											}),
										}),
									],
								),
					]),
			);
		},
	});

	ctx.Disposing.Connect(() => {
		for (const sessionId of [...sessions.keys()]) {
			closeSession(sessionId);
		}
	});
});
