import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as z from "zod/v4";
import type { Diagnosis, FailedAction } from "../domain/failure-guidance.ts";
import { OperationRefusal } from "../domain/operation.ts";
import type { OperationEventRecord } from "../domain/operation-event.ts";
import {
	type NotificationSignal,
	notificationDiagnosisFields,
	notificationLifetime,
	notificationLimit,
	notificationSchema,
} from "../domain/workspace-notification.ts";

const stored = notificationSchema.extend({
	...notificationDiagnosisFields,
	workspace: z.string(),
	owner: z.string(),
	repository: z.string(),
	repositoryIdentity: z.string().optional(),
	scope: z.uuid(),
	operation: z.uuid(),
});
const document = z.object({
	rows: z.array(stored).max(notificationLimit),
	overflow: z.array(z.string()).max(notificationLimit),
	saturated: z.boolean(),
});

function gitContext(directory: string) {
	if (!path.isAbsolute(directory))
		throw new OperationRefusal("repository-unauthorized");
	const result = Bun.spawnSync(
		[
			"git",
			"-C",
			fs.realpathSync(directory),
			"rev-parse",
			"--path-format=absolute",
			"--show-toplevel",
			"--git-common-dir",
		],
		{ stdout: "pipe", stderr: "ignore", stdin: "ignore" },
	);
	const [root, common] = result.stdout.toString().trimEnd().split("\n");
	if (result.exitCode !== 0 || !root || !common)
		throw new OperationRefusal("repository-unauthorized");
	return { root: fs.realpathSync(root), common: fs.realpathSync(common) };
}

function identity({ root, common }: ReturnType<typeof gitContext>) {
	return fingerprint([directoryIdentity(root), directoryIdentity(common)]);
}

const fingerprint = (value: unknown) =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex");

function directoryIdentity(directory: string) {
	const stat = fs.lstatSync(directory);
	if (!stat.isDirectory() || fs.realpathSync(directory) !== directory)
		throw new OperationRefusal("repository-unauthorized");
	return [directory, String(stat.dev), String(stat.ino), stat.birthtimeMs];
}

function repositoryBinding(repository: string) {
	const directory = directoryIdentity(repository);
	const context = gitContext(repository);
	return {
		id: fingerprint([directory, identity(context)]),
		common: context.common,
	};
}

export function captureNotificationCheckout(
	repository: string,
	directory: string,
) {
	try {
		const binding = repositoryBinding(repository);
		const context = gitContext(directory);
		if (context.common === binding.common)
			return {
				directory: context.root,
				workspace: identity(context),
				repositoryIdentity: binding.id,
			};
	} catch {
		/* Notification attribution cannot refuse execution. */
	}
	return null;
}

export type NotificationCheckout = NonNullable<
	ReturnType<typeof captureNotificationCheckout>
>;

export function currentNotificationCheckout(
	repository: string,
	selected: NotificationCheckout | null,
) {
	if (!selected) return null;
	const current = captureNotificationCheckout(repository, selected.directory);
	return current?.workspace === selected.workspace &&
		current.repositoryIdentity === selected.repositoryIdentity
		? selected
		: null;
}

export class NotificationWorkspaceMissing extends Error {}

export function openWorkspaceNotifications(
	directory: string,
	receiptScopes: () => ReadonlyMap<string, string>,
	capacity = notificationLimit,
) {
	const file = path.join(directory, "workspace-notifications.json");
	const temporary = `${file}.tmp`;
	let state: z.output<typeof document> = {
		rows: [],
		overflow: [],
		saturated: false,
	};
	let unavailable = false;
	try {
		const stat = fs.lstatSync(file);
		if (
			!stat.isFile() ||
			stat.size > 2 * 1024 * 1024 ||
			(stat.mode & 0o077) !== 0 ||
			stat.nlink !== 1
		)
			throw new Error("Invalid notification ledger");
		state = document.parse(JSON.parse(fs.readFileSync(file, "utf8")));
	} catch (error) {
		unavailable = !(
			error &&
			typeof error === "object" &&
			"code" in error &&
			error.code === "ENOENT"
		);
	}
	const listeners = new Set<{
		workspace: string;
		revalidate(): boolean;
		send(signal: NotificationSignal): void;
	}>();
	const publish = (
		workspace: string | undefined,
		signal: NotificationSignal,
	) => {
		for (const listener of listeners) {
			if (workspace !== undefined && listener.workspace !== workspace) continue;
			try {
				if (!listener.revalidate()) continue;
				listener.send(signal);
			} catch {
				listeners.delete(listener);
			}
		}
	};
	const persist = (next: typeof state) => {
		try {
			fs.rmSync(temporary, { force: true });
			fs.writeFileSync(temporary, JSON.stringify(next), {
				mode: 0o600,
				flag: "wx",
				flush: true,
			});
			fs.renameSync(temporary, file);
			state = next;
		} catch {
			unavailable = true;
			publish(undefined, { type: "changed" });
			throw new OperationRefusal("notifications-unavailable");
		}
	};
	return {
		receiptsPruned(scope: string) {
			for (const workspace of new Set(
				state.rows
					.filter((row) => row.scope === scope)
					.map((row) => row.workspace),
			))
				publish(workspace, { type: "changed" });
		},
		record(
			event: OperationEventRecord,
			source: {
				owner: string;
				diagnosis?: Diagnosis;
				action?: FailedAction;
			} & NotificationCheckout,
		) {
			const exit = event.type === "environment.runtime.exited";
			if (exit && event.data.requested !== false) return;
			const outcome = exit ? "exited" : event.data.outcome;
			const error = outcome === "failed" || outcome === "exited";
			const id = createHash("sha256").update(event.eventId).digest("hex");
			const notice = notificationSchema.safeParse({
				id,
				app: event.data.app,
				outcome,
				...(!error ? { expiresAt: event.at + notificationLifetime } : {}),
			});
			if (!notice.success) return;
			const current = captureNotificationCheckout(
				event.repository,
				source.directory,
			);
			if (
				!current ||
				current.workspace !== source.workspace ||
				current.repositoryIdentity !== source.repositoryIdentity
			)
				return;
			const { workspace } = source;
			if (!error) {
				publish(workspace, { type: "live", notice: notice.data });
				return;
			}
			if (unavailable || state.rows.some((row) => row.id === id)) return;
			if (state.rows.length >= capacity) {
				if (state.saturated || state.overflow.includes(workspace)) return;
				if (state.overflow.length >= notificationLimit) {
					persist({ ...state, saturated: true });
					publish(undefined, { type: "changed" });
				} else {
					persist({ ...state, overflow: [...state.overflow, workspace] });
					publish(workspace, { type: "changed" });
				}
				return;
			}
			persist({
				...state,
				rows: [
					...state.rows,
					{
						...notice.data,
						...(source.diagnosis ? { diagnosis: source.diagnosis } : {}),
						...(source.action ? { action: source.action } : {}),
						workspace,
						owner: source.owner,
						repository: event.repository,
						repositoryIdentity: source.repositoryIdentity,
						scope: event.scope,
						operation: event.operationId,
					},
				],
			});
			publish(workspace, { type: "changed" });
		},
		bind(owner: string, repositories: readonly string[]) {
			// Ownership is the configured principal + repository used to resolve
			// historical operation scopes, not the current scope's rolling UUID.
			// Persist the original UUID separately to match exact receipt retention.
			const pinned = new Map<string, string>();
			for (const repository of repositories) {
				try {
					pinned.set(repository, repositoryBinding(repository).id);
				} catch {
					/* Not an authorized Git checkout. */
				}
			}
			const authorize = (directory: string) => {
				let context: ReturnType<typeof gitContext>;
				try {
					context = gitContext(directory);
				} catch {
					throw new OperationRefusal("repository-unauthorized");
				}
				const authorized = new Map<string, string>();
				for (const [repository, pinnedIdentity] of pinned) {
					try {
						const binding = repositoryBinding(repository);
						if (
							binding.common === context.common &&
							binding.id === pinnedIdentity
						)
							authorized.set(repository, binding.id);
					} catch {
						/* Try another authorized repository. */
					}
				}
				if (!authorized.size)
					throw new OperationRefusal("repository-unauthorized");
				return { workspace: identity(context), authorized };
			};
			const owns = (
				row: z.output<typeof stored>,
				authorized: ReadonlyMap<string, string>,
			) =>
				row.owner === owner &&
				row.repositoryIdentity !== undefined &&
				authorized.get(row.repository) === row.repositoryIdentity;
			return {
				prepareRepository(repository: string) {
					try {
						// Provisioning has already verified a standalone checkout.
						const checkout = {
							root: repository,
							common: path.join(repository, ".git"),
						};
						const binding = fingerprint([
							directoryIdentity(repository),
							identity(checkout),
						]);
						return () => {
							pinned.set(repository, binding);
						};
					} catch {
						return () => {};
					}
				},
				list(directory: string) {
					const { workspace, authorized } = authorize(directory);
					const rows = state.rows.filter((row) => row.workspace === workspace);
					const receipts = rows.some((row) => owns(row, authorized))
						? receiptScopes()
						: undefined;
					return {
						rows: rows.map((row) => {
							const {
								id,
								app,
								outcome,
								expiresAt,
								scope,
								operation,
								diagnosis,
								action,
							} = row;
							const actionable = owns(row, authorized);
							const retained = actionable && receipts?.get(operation) === scope;
							return {
								id,
								app,
								outcome,
								...(expiresAt !== undefined ? { expiresAt } : {}),
								...(actionable && diagnosis ? { diagnosis } : {}),
								...(actionable && action ? { action } : {}),
								...(retained ? { operationId: operation } : {}),
								acknowledgeable: actionable && !unavailable,
								details: !actionable
									? "private"
									: retained
										? "available"
										: "expired",
							};
						}),
						overflow:
							unavailable ||
							state.saturated ||
							state.overflow.includes(workspace),
					};
				},
				acknowledge(directory: string, id: string) {
					const { workspace, authorized } = authorize(directory);
					if (
						!state.rows.some(
							(row) =>
								row.workspace === workspace &&
								row.id === id &&
								owns(row, authorized),
						)
					)
						throw new OperationRefusal("operation-unavailable");
					if (unavailable)
						throw new OperationRefusal("notifications-unavailable");
					const rows = state.rows.filter((row) => row.id !== id);
					const reset = rows.length === 0;
					const affected = reset ? state.overflow : [];
					const saturated = reset && state.saturated;
					persist(
						reset
							? { rows, overflow: [], saturated: false }
							: { ...state, rows },
					);
					if (saturated) publish(undefined, { type: "changed" });
					else
						for (const key of new Set([workspace, ...affected]))
							publish(key, { type: "changed" });
					return { acknowledged: true };
				},
				subscribe(
					directory: string,
					send: (signal: NotificationSignal) => void,
					close: () => void = () => {},
				) {
					if (path.isAbsolute(directory) && pinned.size) {
						try {
							fs.realpathSync(directory);
						} catch (err) {
							if (
								err &&
								typeof err === "object" &&
								"code" in err &&
								err.code === "ENOENT" &&
								[...pinned].some(([repository, id]) => {
									try {
										return repositoryBinding(repository).id === id;
									} catch {
										return false;
									}
								})
							)
								throw new NotificationWorkspaceMissing();
							throw new OperationRefusal("repository-unauthorized");
						}
					}
					const { workspace } = authorize(directory);
					if (listeners.size >= 64) return undefined;
					const listener = {
						workspace,
						send,
						revalidate() {
							try {
								if (authorize(directory).workspace === workspace) return true;
							} catch {
								/* A vanished or replaced binding is unauthorized. */
							}
							listeners.delete(listener);
							close();
							return false;
						},
					};
					listeners.add(listener);
					return Object.assign(
						() => {
							listeners.delete(listener);
						},
						{ revalidate: listener.revalidate },
					);
				},
			};
		},
	};
}
export type WorkspaceNotificationAccess = Omit<
	ReturnType<ReturnType<typeof openWorkspaceNotifications>["bind"]>,
	"prepareRepository"
>;
