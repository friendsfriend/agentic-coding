/** @jsxImportSource @opentui/solid */

import { createEnvironmentApi, errorMessage } from "./client.ts";
import { EnvironmentMcpClient } from "./environments/client.ts";
import { EnvironmentPage } from "./environments/EnvironmentPage.tsx";
import {
	createPipelineMonitor,
	pipelineFailurePrompt,
} from "./environments/pipeline-monitor.ts";
import { onPushCompleted } from "./environments/push-events.ts";
import {
	requestSessionGit,
	requestSessionProvider,
	resolveSessionDirectory,
} from "./environments/session.ts";
import { WorkloadSidebar } from "./environments/WorkloadSidebar.tsx";
import type { Context, PluginDefinition, Route } from "./opencode-types.ts";

const previous: { route: Route } = { route: { type: "home" } };

function open(context: Context) {
	const current = context.ui.router.current();
	if (current.type === "plugin" && current.name === "environment") return;
	previous.route = { ...current };
	context.ui.dialog.clear();
	context.ui.router.navigate({ type: "plugin", name: "environment" });
}

function close(context: Context) {
	const route = previous.route;
	if (route.type === "plugin" && route.name === "environment") {
		context.ui.router.navigate({ type: "home" });
		return;
	}
	context.ui.router.navigate(route);
}

/** In a session, open the environment in the host's right-hand panel. Outside
 * a session there is no panel host, so fall back to the full-screen route. */
function openEnvironment(context: Context) {
	const current = context.ui.router.current();
	if (
		current.type === "session" &&
		context.ui.panel.open("environment", { presentation: "panel" })
	)
		return;
	open(context);
}

function openSessionGit(context: Context) {
	requestSessionGit(resolveSessionDirectory(context.options));
	openEnvironment(context);
}

function openSessionProvider(context: Context, kind: "issues" | "changes") {
	requestSessionProvider(resolveSessionDirectory(context.options), kind);
	openEnvironment(context);
}

function setupPipelineMonitor(context: Context) {
	let client: EnvironmentMcpClient;
	try {
		client = new EnvironmentMcpClient(createEnvironmentApi(context.options));
	} catch {
		return;
	}
	const monitor = createPipelineMonitor({
		client,
		startAgent: async (failure) => {
			const host = context.client;
			if (!host) {
				context.ui.toast.show({
					title: "Agent handoff unavailable",
					message: "The OpenCode session client is not exposed to this plugin.",
					variant: "error",
				});
				return;
			}
			try {
				const session = await host.session.create({
					location: { directory: failure.target.repository },
					title: `Fix CI failure · ${failure.target.branch} · ${failure.target.appId}`,
				});
				await host.session.prompt({
					sessionID: session.id,
					text: pipelineFailurePrompt(failure),
				});
				context.ui.tabs?.open(session.id);
				context.ui.tabs?.focus(session.id);
				context.ui.toast.show({
					title: "CI failure",
					message: `${failure.pipeline.name} failed on ${failure.target.branch}; agent started.`,
					variant: "warning",
				});
			} catch (reason) {
				context.ui.toast.show({
					title: "CI failure handoff failed",
					message: errorMessage(reason),
					variant: "error",
				});
				throw reason;
			}
		},
	});
	onPushCompleted((target) => monitor.watch(target));
}

export const EnvironmentPlugin: PluginDefinition = {
	id: "environment-mcp",
	setup(context) {
		setupPipelineMonitor(context);
		context.ui.router.register({
			name: "environment",
			render: () => (
				<EnvironmentPage context={context} onClose={() => close(context)} />
			),
		});
		context.ui.slot({
			append: "app",
			render: () => {
				context.keymap.layer(() => ({
					mode: "global",
					commands: [
						{
							id: "environment.open",
							title: "Environment",
							description: "Browse and run environment-mcp capabilities",
							group: "Environment",
							bind: "<leader>v",
							slash: { name: "environment" },
							palette: true,
							run: () => openEnvironment(context),
						},
						{
							id: "environment.gitSession",
							title: "Git actions for current directory",
							description:
								"Open git branches and actions for the agent working directory",
							group: "Environment",
							bind: "<leader>shift+g",
							slash: { name: "git" },
							palette: true,
							run: () => openSessionGit(context),
						},
						{
							id: "environment.issuesSession",
							title: "Issues for current directory",
							description:
								"Open configured provider issues for the current repository",
							group: "Environment",
							slash: { name: "issues" },
							palette: true,
							run: () => openSessionProvider(context, "issues"),
						},
						{
							id: "environment.changesSession",
							title: "Changes for current directory",
							description:
								"Open configured provider change requests for the current repository",
							group: "Environment",
							slash: { name: "changes" },
							palette: true,
							run: () => openSessionProvider(context, "changes"),
						},
					],
				}));
				return null;
			},
		});
		context.ui.slot({
			append: "session.panel",
			render: (input) => {
				if (input.name !== "environment") return null;
				return (
					<EnvironmentPage
						context={context}
						panel={input}
						onClose={input.close}
					/>
				);
			},
		});
		context.ui.slot({
			append: "sidebar.content",
			render: (input) => (
				<WorkloadSidebar context={context} sessionID={input.sessionID} />
			),
		});
		context.ui.slot({
			append: "home.footer.status",
			render: () => (
				<text
					fg={context.theme.text.muted}
					onMouseUp={() => open(context)}
					wrapMode="none"
				>
					<span style={{ fg: context.theme.text.feedback.info.base }}>●</span>{" "}
					Environment
				</text>
			),
		});
	},
};
