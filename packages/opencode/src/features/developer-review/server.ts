import { isSessionNotFoundError } from "@opencode/client";
import { Plugin } from "@opencode/plugin";
import { pendingReviews } from "./pending";
import {
	formatReviewTitle,
	type ReviewSummary,
	request,
	rpc,
} from "./protocol";

export default Plugin.define({
	id: "developer-review",
	async setup(context) {
		const lifecycle = new AbortController();
		const state = pendingReviews((sessionID) => {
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
			error: "The session is not available in this review's worktree.",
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
			pendingMeta: async ({ sessionID }) => {
				try {
					return (await matchesLocation(sessionID))
						? state.getMeta(sessionID)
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
			getReviewMeta: async ({ sessionID, reviewID }) => {
				try {
					return (await matchesLocation(sessionID))
						? state.getReviewMeta(sessionID, reviewID)
						: null;
				} catch (error) {
					if (isSessionNotFoundError(error)) return null;
					throw error;
				}
			},
			getFilePatch: async ({ sessionID, reviewID, path }) => {
				try {
					return (await matchesLocation(sessionID))
						? state.getFilePatch(sessionID, reviewID, path)
						: null;
				} catch (error) {
					if (isSessionNotFoundError(error)) return null;
					throw error;
				}
			},
			comment: async ({ sessionID, reviewID, comment }, { signal }) =>
				(await local(sessionID)) && !signal.aborted
					? state.comment(sessionID, reviewID, comment)
					: moved,
			commentRange: async ({ sessionID, reviewID, comment }, { signal }) =>
				(await local(sessionID)) && !signal.aborted
					? state.comment(sessionID, reviewID, comment)
					: moved,
			finish: async ({ sessionID, reviewID }, { signal }) =>
				(await local(sessionID)) && !signal.aborted
					? state.finish(sessionID, reviewID)
					: moved,
			finishWithDraft: async ({ sessionID, reviewID, draft }, { signal }) =>
				(await local(sessionID)) && !signal.aborted
					? state.finish(sessionID, reviewID, draft)
					: moved,
			finishAndCreatePR: async ({ sessionID, reviewID }, { signal }) =>
				(await local(sessionID)) && !signal.aborted
					? state.finishAndCreatePR(sessionID, reviewID)
					: moved,
		});
		try {
			const tool = await context.tool.transform((editor) => {
				editor.add({
					name: "developer_review",
					description:
						"Wait for an explicit developer review of a frozen Git checkout. Use direct for uncommitted changes against HEAD; use feature with the full original branch-off commit SHA, not a moving ref. Write a clear Markdown summary covering what changed and why. When relevant local environments or apps are running for verification, include Markdown links (e.g. `[app](http://127.0.0.1:5173)`) with brief verification hints in the summary — clicking them opens directly in OpenCode's built-in browser. Actively use annotations to highlight key changes, non-obvious decisions, risky areas, or questions directly on specific diff lines (using exact captured oldLine/newLine coordinates) so the developer can jump straight to what matters most.",
					input: request,
					async execute(input, call) {
						const signal = call.signal;
						let latest: ReviewSummary | undefined;
						const verdict = await state.run(
							call.sessionID,
							context.location.directory,
							input,
							signal,
							() => local(call.sessionID),
							{
								messageID: call.messageID,
								onUpdate: (summary) => {
									latest = summary;
									void call
										.progress({
											title: formatReviewTitle(summary.status, summary.stats),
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
											title: formatReviewTitle(latest.status, latest.stats),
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
