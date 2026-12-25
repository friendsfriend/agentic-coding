import { isSessionNotFoundError } from "@opencode/client";
import { Plugin } from "@opencode/plugin";
import { formatDesignTitle } from "../../../gui/design-review-model";
import { pendingDesignReviews } from "./pending";
import { request, rpc } from "./protocol";

export default Plugin.define({
	id: "design-review",
	async setup(context) {
		const lifecycle = new AbortController();
		const state = pendingDesignReviews((sessionID) => {
			void registration.events.emit("changed", { sessionID }).catch(() => {
				// Clients can refresh pending state even if the notification was lost.
			});
		});
		async function matchesLocation(sessionID: string) {
			const session = await context.session.get({ sessionID });
			return session?.location.directory === context.location.directory;
		}
		async function local(sessionID: string) {
			try {
				return await matchesLocation(sessionID);
			} catch {
				return false;
			}
		}
		const moved = {
			error: "The session is not available in this design review's workspace.",
		};
		const registration = await context.rpc.register(rpc, {
			pending: async ({ sessionID }) => {
				try {
					return (await matchesLocation(sessionID))
						? state.get(sessionID)
						: null;
				} catch (error) {
					if (isSessionNotFoundError(error)) return null;
					throw error;
				}
			},
			history: async ({ sessionID }) => {
				try {
					return (await matchesLocation(sessionID))
						? [...state.history(sessionID)]
						: [];
				} catch (error) {
					if (isSessionNotFoundError(error)) return [];
					throw error;
				}
			},
			getReview: async ({ sessionID, reviewID }) => {
				try {
					return (await matchesLocation(sessionID))
						? state.getReview(sessionID, reviewID)
						: null;
				} catch (error) {
					if (isSessionNotFoundError(error)) return null;
					throw error;
				}
			},
			finish: async (
				{ sessionID, reviewID, decision, comment, removed },
				{ signal },
			) =>
				(await local(sessionID)) && !signal.aborted
					? state.finish(sessionID, reviewID, decision, comment, removed)
					: moved,
		});
		try {
			const tool = await context.tool.transform((editor) => {
				editor.add({
					name: "design_review",
					description:
						"Present a GenUI design mockup (`ui` outline) for explicit developer review before implementing a larger UI change, then wait for the decision. Use this when a UI change benefits from visual iteration before code is written; skip it for small or clear-cut changes. `source` is the body of a `ui` fence without the fences: a two-space-indented outline using the rune-parts catalog (`screen`/`phone` frames, `row`, `col`, `box`, `title`, `text`, `item`, `kv`, `say`, `tools`, `from`, `toggle`, `button`, `field`, `chips`, `rule`, `arrow`) within the CHAT budget (120 nodes, depth 4, 32 words on a leaf). `summary` is Markdown explaining the intended screens, behavior, and key design decisions. The tool blocks until the developer accepts the design or requests changes. On `changes_requested`, use the comment, removed elements, and filtered outline to revise, then call `design_review` again with a fresh outline and summary. On acceptance, implement the accepted filtered outline (excluded elements stay removed). Do not implement the UI while the review is pending.",
					input: request,
					async execute(input, call) {
						const signal = call.signal;
						let latest:
							| {
									id: string;
									status:
										| "pending"
										| "accepted"
										| "changes_requested"
										| "cancelled";
									stats: { screens: number; elements: number };
							  }
							| undefined;
						const verdict = await state.run(
							call.sessionID,
							input,
							signal,
							() => local(call.sessionID),
							{
								messageID: call.messageID,
								onUpdate: (summary) => {
									latest = {
										id: summary.id,
										status: summary.status,
										stats: summary.stats,
									};
									void call
										.progress({
											title: formatDesignTitle(summary.status, summary.stats),
											reviewID: summary.id,
											status: summary.status,
											stats: summary.stats,
										})
										.catch(() => {});
								},
							},
						);
						return {
							content: JSON.stringify(verdict),
							...(latest
								? {
										metadata: {
											title: formatDesignTitle(latest.status, latest.stats),
											reviewID: latest.id,
											status: latest.status,
											stats: latest.stats,
										},
									}
								: {}),
						};
					},
				});
			});
			void (async () => {
				for await (const event of context.event.subscribe({
					types: ["session.moved", "session.deleted"],
					signal: lifecycle.signal,
				})) {
					if (event.type === "session.deleted") {
						state.forget(event.data.sessionID);
					} else {
						state.cancel(event.data.sessionID);
					}
				}
			})().catch(() => state.close());
			return async () => {
				lifecycle.abort();
				state.close();
				await Promise.all([tool.dispose(), registration.dispose()]);
			};
		} catch (error) {
			state.close();
			await registration.dispose();
			throw error;
		}
	},
});
