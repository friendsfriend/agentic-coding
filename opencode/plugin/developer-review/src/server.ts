import { isSessionNotFoundError } from "@opencode/client";
import { Plugin } from "@opencode/plugin";
import { pendingReviews } from "./pending";
import { request, rpc } from "./protocol";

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
		});
		try {
			const tool = await context.tool.transform((editor) => {
				editor.add({
					name: "developer_review",
					description:
						"Wait for an explicit developer review of a frozen Git checkout. Use direct for uncommitted changes against HEAD; use feature with the full original branch-off commit SHA, not a moving ref. Write a clear Markdown summary covering what changed and why. Actively use annotations to highlight key changes, non-obvious decisions, risky areas, or questions directly on specific diff lines (using exact captured oldLine/newLine coordinates) so the developer can jump straight to what matters most.",
					input: request,
					async execute(input, call) {
						const signal = call.signal;
						const verdict = await state.run(
							call.sessionID,
							context.location.directory,
							input,
							signal,
							() => local(call.sessionID),
						);
						return { content: JSON.stringify(verdict) };
					},
				});
			});
			void (async () => {
				for await (const event of context.event.subscribe({
					types: ["session.moved", "session.deleted"],
					signal: lifecycle.signal,
				}))
					state.cancel(event.data.sessionID);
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
