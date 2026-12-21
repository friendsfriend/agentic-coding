import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { validateAppRepositoryFamilies } from "../configuration/app-repository-family.ts";
import {
	quarantinedRepositoryPath,
	RepositoryReferenceError,
	repositoryBaseToken,
	repositoryReferences,
} from "../configuration/repository-reference.ts";
import type { ServerManifest } from "../configuration/server-manifest.ts";
import {
	readV2Configuration,
	readV2ConfigurationSnapshot,
} from "../configuration/v2-configuration.ts";
import { ConfigurationBusyRefusal } from "../domain/configuration-busy.ts";
import {
	type ConfigurationMutation,
	type ConfigurationMutationResult,
	type ConfigurationPreview,
	ConfigurationRepositoryRefusal,
	type ConfigurationRevision,
} from "../domain/configuration-write.ts";
import { OperationRefusal } from "../domain/operation.ts";

const fileByteLimit = 4 * 1024 * 1024;
const backupLimit = 10;
const idPattern = /^[a-z][a-z0-9-]{0,63}$/;
const actionValues = ["build", "test", "run"] as const;
const kindValues = ["app", "library", "infrastructure"] as const;

type RawObject = Record<string, unknown>;
type RawProject = RawObject & {
	id: string;
	repository: string;
	kind?: string;
	defaults?: Record<string, string>;
	targets: RawObject[];
};
type RawTarget = RawObject & {
	id: string;
	action: string;
	runtime: string;
	profile?: string;
	prerequisites?: { app: string; target: string }[];
};

const object = (value: unknown): RawObject =>
	value && typeof value === "object" && !Array.isArray(value)
		? (value as RawObject)
		: {};
const array = (value: unknown): unknown[] =>
	Array.isArray(value) ? value : [];
const text = (value: unknown) =>
	typeof value === "string" ? value : undefined;
const digest = (value: string | Buffer) =>
	createHash("sha256").update(value).digest("hex");
const invalid = () => new OperationRefusal("config-invalid");
function authorizedRepository(
	repository: string,
	repositories: readonly string[],
) {
	let canonical: string;
	try {
		canonical = fs.realpathSync(repository);
	} catch {
		throw invalid();
	}
	if (!repositories.includes(canonical)) throw invalid();
	return canonical;
}
function configuredRepository(
	repository: string,
	index: number,
	repositories: readonly string[],
	resolveReference: ReturnType<typeof repositoryReferences>,
) {
	try {
		return (
			resolveReference(
				repository,
				`environments.json projects[${index}].repository`,
				repositories,
			) ?? authorizedRepository(repository, repositories)
		);
	} catch (error) {
		if (error instanceof RepositoryReferenceError)
			throw new ConfigurationRepositoryRefusal(error.message);
		throw error;
	}
}
const digestOfMutation = (
	expectedDigest: string,
	mutation: ConfigurationMutation,
	nextDigest: string,
	canonicalProjects: readonly { id: string; repository: string }[],
	previousRepository: string | undefined,
) =>
	digest(
		JSON.stringify({
			expectedDigest,
			mutation,
			nextDigest,
			canonicalProjects,
			previousRepository,
		}),
	);

function projects(document: RawObject): RawProject[] {
	if (document.version !== 1) throw invalid();
	return array(document.projects).map((entry) => {
		const project = object(entry);
		if (
			typeof project.id !== "string" ||
			typeof project.repository !== "string"
		)
			throw invalid();
		const targets = array(project.targets).map((target) => object(target));
		return {
			...project,
			id: project.id,
			repository: project.repository,
			targets,
		} as RawProject;
	});
}

function targetOf(project: RawProject, id: string) {
	const target = project.targets.find((entry) => entry.id === id);
	if (!target) throw new OperationRefusal("target-not-found");
	return target as RawTarget;
}

function validateProfile(profile: string | undefined) {
	if (
		profile !== undefined &&
		(!profile.trim() || profile.length > 64 || /[\0\r\n]/.test(profile))
	)
		throw invalid();
}

function validateStringRecord(
	value: Record<string, string> | undefined,
	limit = 16000,
) {
	if (!value) return;
	if (Object.keys(value).length > 64) throw invalid();
	for (const [key, entry] of Object.entries(value))
		if (
			!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ||
			typeof entry !== "string" ||
			entry.length > limit ||
			entry.includes("\0")
		)
			throw invalid();
}

function references(
	document: RawObject,
	app: string,
	target: string,
	skip?: RawTarget,
) {
	for (const project of projects(document))
		for (const entry of project.targets)
			if (entry !== skip && Array.isArray(entry.prerequisites))
				for (const prerequisite of entry.prerequisites) {
					const value = object(prerequisite);
					if (value.app === app && value.target === target) return true;
				}
	return false;
}

function validateDocument(
	document: RawObject,
	repositories: readonly string[],
	resolveReference: ReturnType<typeof repositoryReferences>,
	quarantined?: ReadonlySet<string>,
) {
	const appIds = new Set<string>();
	const allTargets: { app: string; target: RawTarget }[] = [];
	const list = projects(document);
	if (list.length > 64) throw invalid();
	const canonicalProjects = list.flatMap((project, index) => {
		if (!idPattern.test(project.id)) throw invalid();
		if (isQuarantined(project.repository, resolveReference, quarantined))
			return [];
		return {
			id: project.id,
			repository: configuredRepository(
				project.repository,
				index,
				repositories,
				resolveReference,
			),
		};
	});
	validateAppRepositoryFamilies(canonicalProjects, repositories);
	for (const project of list) {
		if (appIds.has(project.id)) throw invalid();
		appIds.add(project.id);
		if (
			project.kind !== undefined &&
			!kindValues.includes(project.kind as (typeof kindValues)[number])
		)
			throw invalid();
		const targets = project.targets as RawTarget[];
		const targetIds = new Set<string>();
		for (const target of targets) {
			if (
				typeof target.id !== "string" ||
				!idPattern.test(target.id) ||
				targetIds.has(target.id) ||
				!actionValues.includes(
					target.action as (typeof actionValues)[number],
				) ||
				typeof target.runtime !== "string" ||
				!target.runtime
			)
				throw invalid();
			targetIds.add(target.id);
			validateProfile(text(target.profile));
			if (Array.isArray(target.prerequisites)) {
				if (target.prerequisites.length > 16 || target.action !== "run")
					throw invalid();
				for (const prerequisite of target.prerequisites) {
					const value = object(prerequisite);
					if (typeof value.app !== "string" || typeof value.target !== "string")
						throw invalid();
				}
			}
			allTargets.push({ app: project.id, target });
		}
		for (const [action, targetId] of Object.entries(project.defaults ?? {})) {
			if (!actionValues.includes(action as (typeof actionValues)[number]))
				throw invalid();
			const target = targets.find((entry) => entry.id === targetId);
			if (!target || target.action !== action) throw invalid();
		}
	}
	for (const { app, target } of allTargets)
		for (const prerequisite of target.prerequisites ?? []) {
			const source = projects(document).find(
				(entry) => entry.id === prerequisite.app,
			);
			if (!source?.targets.some((entry) => entry.id === prerequisite.target))
				throw invalid();
			if (prerequisite.app === app && prerequisite.target === target.id)
				throw invalid();
		}
	return canonicalProjects;
}

function summaryFor(mutation: ConfigurationMutation) {
	if (mutation.operation === "app-create")
		return `create ${mutation.app.kind ?? "app"} ${mutation.app.id}`;
	if (mutation.operation === "app-update")
		return `update application ${mutation.id}`;
	if (mutation.operation === "app-delete")
		return `delete application ${mutation.id}${mutation.deleteTargets ? " and targets" : ""}`;
	if (mutation.operation === "target-create")
		return mutation.mode === "duplicate"
			? `duplicate target ${mutation.sourceTarget} as ${mutation.id}`
			: `create shell target ${mutation.id}`;
	if (mutation.operation === "target-update")
		return `update target ${mutation.app}/${mutation.id}`;
	return `delete target ${mutation.app}/${mutation.id}`;
}

function isQuarantined(
	repository: string,
	resolveReference: ReturnType<typeof repositoryReferences>,
	quarantined?: ReadonlySet<string>,
) {
	if (!quarantined?.size) return false;
	const effective =
		resolveReference.expand(repository, "project repository") ?? repository;
	return quarantinedRepositoryPath(effective, quarantined) !== undefined;
}

function applyMutation(
	document: RawObject,
	mutation: ConfigurationMutation,
	repositories: readonly string[],
	configDir: string,
	quarantined?: ReadonlySet<string>,
) {
	const list = projects(document);
	const resolveReference = repositoryReferences(configDir);
	const affected =
		mutation.operation === "app-create"
			? []
			: "app" in mutation
				? [
						mutation.app,
						...("sourceApp" in mutation ? [mutation.sourceApp] : []),
					]
				: [mutation.id];
	const requested =
		mutation.operation === "app-create"
			? mutation.app.repository
			: mutation.operation === "app-update"
				? mutation.repository
				: undefined;
	if (
		(requested !== undefined &&
			isQuarantined(requested, resolveReference, quarantined)) ||
		list.some(
			(project) =>
				affected.includes(project.id) &&
				isQuarantined(project.repository, resolveReference, quarantined),
		)
	)
		throw new OperationRefusal("repository-unauthorized");
	let movingAppWithTargets = false;
	let previousRepository: string | undefined;
	if (mutation.operation === "app-create") {
		if (!idPattern.test(mutation.app.id)) throw invalid();
		if (
			mutation.app.repository.includes(repositoryBaseToken) ||
			!path.isAbsolute(mutation.app.repository)
		)
			throw invalid();
		if (list.some((project) => project.id === mutation.app.id))
			throw new OperationRefusal("app-exists");
		const defaults = mutation.app.defaults ?? {};
		if (Object.keys(defaults).length) throw invalid();
		list.push({
			id: mutation.app.id,
			kind: mutation.app.kind ?? "app",
			repository: mutation.app.repository,
			defaults,
			targets: [],
		});
	} else if (mutation.operation === "app-update") {
		const index = list.findIndex((entry) => entry.id === mutation.id);
		const project = list[index];
		if (!project) throw new OperationRefusal("app-not-found");
		if (mutation.repository?.includes(repositoryBaseToken)) throw invalid();
		if (mutation.kind !== undefined) project.kind = mutation.kind;
		if (
			mutation.repository !== undefined &&
			mutation.repository !== project.repository
		) {
			if (!path.isAbsolute(mutation.repository)) throw invalid();
			const candidate = authorizedRepository(mutation.repository, repositories);
			previousRepository = configuredRepository(
				project.repository,
				index,
				repositories,
				resolveReference,
			);
			if (candidate !== previousRepository) {
				movingAppWithTargets = project.targets.length > 0;
				project.repository = mutation.repository;
			}
		}
		if (mutation.defaults !== undefined)
			project.defaults = { ...mutation.defaults };
	} else if (mutation.operation === "app-delete") {
		const index = list.findIndex((entry) => entry.id === mutation.id);
		if (index < 0) throw new OperationRefusal("app-not-found");
		const project = list[index];
		if (project.targets.length && !mutation.deleteTargets)
			throw new OperationRefusal("app-has-targets");
		for (const target of project.targets)
			if (references(document, project.id, String(target.id)))
				throw new OperationRefusal("target-referenced");
		try {
			previousRepository = configuredRepository(
				project.repository,
				index,
				repositories,
				resolveReference,
			);
		} catch (error) {
			// Removing an invalid record must remain possible. Its unresolved
			// state cannot confirm deletion of a subsequently authorized record.
			if (
				!(error instanceof OperationRefusal) ||
				error.code !== "config-invalid"
			)
				throw error;
		}
		list.splice(index, 1);
	} else if (mutation.operation === "target-create") {
		const project = list.find((entry) => entry.id === mutation.app);
		if (!project) throw new OperationRefusal("app-not-found");
		if (!idPattern.test(mutation.id)) throw invalid();
		if (project.targets.some((target) => target.id === mutation.id))
			throw new OperationRefusal("target-exists");
		if (mutation.mode === "duplicate") {
			const sourceProject = list.find(
				(entry) => entry.id === mutation.sourceApp,
			);
			if (!sourceProject) throw new OperationRefusal("app-not-found");
			const source = targetOf(sourceProject, mutation.sourceTarget);
			const duplicate = structuredClone(source) as RawTarget;
			// The operator's equivalence claim is specific to the original target.
			delete object(duplicate.launch).reuse;
			duplicate.id = mutation.id;
			if (mutation.profile !== undefined) {
				validateProfile(mutation.profile);
				duplicate.profile = mutation.profile;
			}
			project.targets.push(duplicate);
		} else {
			validateProfile(mutation.profile);
			validateStringRecord(mutation.environment);
			validateStringRecord(mutation.secretRefs);
			if (!mutation.command.trim() || mutation.command.length > 65536)
				throw invalid();
			if (mutation.readyText !== undefined && mutation.action !== "run")
				throw invalid();
			project.targets.push({
				id: mutation.id,
				action: mutation.action,
				runtime: "shell",
				command: mutation.command,
				...(mutation.profile !== undefined
					? { profile: mutation.profile }
					: {}),
				...(mutation.timeoutSec !== undefined
					? { timeoutMs: mutation.timeoutSec * 1000 }
					: {}),
				...(mutation.environment
					? { environment: { ...mutation.environment } }
					: {}),
				...(mutation.secretRefs
					? { secretRefs: { ...mutation.secretRefs } }
					: {}),
				...(mutation.readyText !== undefined
					? { readyText: mutation.readyText }
					: {}),
			});
		}
	} else if (mutation.operation === "target-update") {
		const project = list.find((entry) => entry.id === mutation.app);
		if (!project) throw new OperationRefusal("app-not-found");
		const target = targetOf(project, mutation.id);
		if (mutation.profile !== undefined) {
			if (mutation.profile === null) delete target.profile;
			else {
				validateProfile(mutation.profile);
				target.profile = mutation.profile;
			}
		}
		if (mutation.action !== undefined) target.action = mutation.action;
		if (mutation.command !== undefined) {
			if (target.runtime !== "shell" && target.runtime !== "systemshell")
				throw invalid();
			if (!mutation.command.trim() || mutation.command.length > 65536)
				throw invalid();
			target.command = mutation.command;
		}
		if (mutation.timeoutSec !== undefined)
			target.timeoutMs = mutation.timeoutSec * 1000;
		if (mutation.environment !== undefined) {
			if (target.runtime !== "shell" && target.runtime !== "systemshell")
				throw invalid();
			validateStringRecord(mutation.environment);
			if (Object.keys(mutation.environment).length)
				target.environment = { ...mutation.environment };
			else delete target.environment;
		}
		if (mutation.secretRefs !== undefined) {
			if (target.runtime !== "shell" && target.runtime !== "systemshell")
				throw invalid();
			validateStringRecord(mutation.secretRefs);
			if (Object.keys(mutation.secretRefs).length)
				target.secretRefs = { ...mutation.secretRefs };
			else delete target.secretRefs;
		}
		if (mutation.readyText !== undefined) {
			if (mutation.readyText === null) delete target.readyText;
			else {
				if (target.action !== "run") throw invalid();
				target.readyText = mutation.readyText;
			}
		}
		if (mutation.dependsOn !== undefined)
			target.dependsOn = mutation.dependsOn.map((entry) => ({ ...entry }));
		if (mutation.prerequisites !== undefined) {
			if (mutation.prerequisites.length > 16) throw invalid();
			target.prerequisites = mutation.prerequisites.map((entry) => ({
				app: entry.app,
				target: entry.target,
			}));
		}
		if (mutation.endpoints !== undefined)
			target.endpoints = { ...mutation.endpoints };
		if (mutation.endpointServices !== undefined)
			target.endpointServices = { ...mutation.endpointServices };
	} else {
		const project = list.find((entry) => entry.id === mutation.app);
		if (!project) throw new OperationRefusal("app-not-found");
		const index = project.targets.findIndex(
			(target) => target.id === mutation.id,
		);
		if (index < 0) throw new OperationRefusal("target-not-found");
		if (Object.values(project.defaults ?? {}).includes(mutation.id))
			throw new OperationRefusal("target-is-default");
		if (
			references(
				document,
				mutation.app,
				mutation.id,
				project.targets[index] as RawTarget,
			)
		)
			throw new OperationRefusal("target-referenced");
		project.targets.splice(index, 1);
	}
	document.projects = list;
	const canonicalProjects = validateDocument(
		document,
		repositories,
		resolveReference,
		quarantined,
	);
	if (movingAppWithTargets) throw new OperationRefusal("app-has-targets");
	return {
		document,
		canonicalProjects,
		previousRepository,
		summary: summaryFor(mutation),
	};
}

export type ConfigurationWriteService = ReturnType<
	typeof createConfigurationWriteService
>;

export function createConfigurationWriteService(options: {
	configDir: string;
	repositories: readonly string[];
	quarantined?: ReadonlySet<string>;
	refresh: (validated?: ServerManifest) => Record<string, unknown>;
}) {
	const root = fs.realpathSync(options.configDir);
	const file = path.join(root, "environments.json");
	let queue: Promise<unknown> = Promise.resolve();
	const serialize = <T>(action: () => Promise<T> | T): Promise<T> => {
		const next = queue.then(action, action);
		queue = next.then(
			() => undefined,
			() => undefined,
		);
		return next;
	};
	const readRaw = () => {
		const stat = fs.lstatSync(file);
		if (
			!stat.isFile() ||
			stat.isSymbolicLink() ||
			stat.nlink !== 1 ||
			stat.size > fileByteLimit
		)
			throw new OperationRefusal("config-write-unavailable");
		const bytes = fs.readFileSync(file);
		if (bytes.length > fileByteLimit)
			throw new OperationRefusal("config-write-unavailable");
		let document: RawObject;
		try {
			document = object(JSON.parse(bytes.toString("utf8")));
		} catch {
			throw invalid();
		}
		return { bytes, digest: digest(bytes), document, mode: stat.mode & 0o777 };
	};
	const writeAtomic = (target: string, bytes: Buffer, mode: number) => {
		const temp = path.join(root, `.environments.json.mcp-tmp-${randomUUID()}`);
		const fd = fs.openSync(temp, "wx", 0o600);
		try {
			try {
				fs.writeFileSync(fd, bytes);
				fs.fsyncSync(fd);
			} finally {
				fs.closeSync(fd);
			}
			fs.chmodSync(temp, mode);
			fs.renameSync(temp, target);
		} catch (error) {
			try {
				fs.rmSync(temp, { force: true });
			} catch {
				/* Best effort. */
			}
			throw error;
		}
	};
	const backup = (bytes: Buffer, mode: number) => {
		const name = `environments.json.mcp-bak-${new Date()
			.toISOString()
			.replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
		const target = path.join(root, name);
		const fd = fs.openSync(target, "wx", 0o600);
		try {
			fs.writeFileSync(fd, bytes);
			fs.fsyncSync(fd);
		} finally {
			fs.closeSync(fd);
		}
		fs.chmodSync(target, mode);
		const backups = fs
			.readdirSync(root)
			.filter((entry) => entry.startsWith("environments.json.mcp-bak-"))
			.sort();
		for (const stale of backups.slice(
			0,
			Math.max(0, backups.length - backupLimit),
		))
			try {
				fs.rmSync(path.join(root, stale), { force: true });
			} catch {
				/* Best effort. */
			}
		return target;
	};
	const preview = (mutation: ConfigurationMutation): ConfigurationPreview => {
		const current = readRaw();
		const clone = structuredClone(current.document);
		const applied = applyMutation(
			clone,
			mutation,
			options.repositories,
			root,
			options.quarantined,
		);
		const next = `${JSON.stringify(applied.document, null, 2)}\n`;
		const expectedDigest = current.digest;
		const nextDigest = digest(next);
		return {
			status: "confirmation-required",
			expectedDigest,
			nextDigest,
			confirm: digestOfMutation(
				expectedDigest,
				mutation,
				nextDigest,
				applied.canonicalProjects,
				applied.previousRepository,
			),
			summary: applied.summary,
		};
	};
	const provisioningRevision = (
		client: string,
		id: string,
		repository: string,
	) => {
		const current = readRaw();
		const { grants } = readV2ConfigurationSnapshot(
			root,
			undefined,
			current.document,
			options.quarantined,
		);
		const grant = grants.find((entry) => entry.repository === repository);
		if (grant && grant.client !== client)
			throw new OperationRefusal("repository-unauthorized");
		const list = projects(current.document);
		if (list.some((project) => project.id === id))
			throw new OperationRefusal("app-exists");
		if (grant || list.length >= 64) throw invalid();
		return current.digest;
	};
	const provision = (
		input: {
			client: string;
			id: string;
			kind: "app" | "library";
			repository: string;
		},
		expectedDigest: string,
		preparePublication: (
			next: ReturnType<typeof readV2ConfigurationSnapshot>,
		) => () => void,
	) =>
		serialize(() => {
			const current = readRaw();
			if (current.digest !== expectedDigest)
				throw new OperationRefusal("config-stale");
			const { client, id, kind, repository } = input;
			const document = structuredClone(current.document);
			const existing = readV2ConfigurationSnapshot(
				root,
				undefined,
				document,
				options.quarantined,
			);
			if (
				existing.grants.some(
					(grant) => grant.repository === repository && grant.client !== client,
				)
			)
				throw new OperationRefusal("repository-unauthorized");
			const repositories = [...new Set([...options.repositories, repository])];
			if (!options.repositories.includes(repository)) {
				document.provisionedRepositories = [
					...(Array.isArray(document.provisionedRepositories)
						? document.provisionedRepositories
						: []),
					repository,
				];
			}
			const stat = fs.lstatSync(repository, { bigint: true });
			document.provisioningGrants = [
				...existing.grants,
				{
					client,
					repository,
					device: String(stat.dev),
					inode: String(stat.ino),
					birthtime: String(stat.birthtimeNs),
				},
			];
			const applied = applyMutation(
				document,
				{ operation: "app-create", app: { id, kind, repository } },
				repositories,
				root,
				options.quarantined,
			);
			const validated = readV2ConfigurationSnapshot(
				root,
				undefined,
				applied.document,
				options.quarantined,
			);
			const publish = preparePublication(validated);
			const next = Buffer.from(
				`${JSON.stringify(applied.document, null, 2)}\n`,
			);
			if (next.length > fileByteLimit) throw invalid();
			if (readRaw().digest !== expectedDigest)
				throw new OperationRefusal("config-stale");
			backup(current.bytes, current.mode);
			writeAtomic(file, next, current.mode);
			// Rename is the commit point. If a directory sync fails, keep the
			// visible file, checkout and in-memory authority consistent.
			publish();
			let summary = applied.summary;
			try {
				const directory = fs.openSync(root, "r");
				try {
					fs.fsyncSync(directory);
				} finally {
					fs.closeSync(directory);
				}
			} catch {
				summary += " (directory sync failed; crash durability uncertain)";
			}
			return {
				status: "completed" as const,
				digest: digest(next),
				summary,
			};
		});
	const apply = (
		mutation: ConfigurationMutation,
		expectedDigest: string,
		confirm: string,
	): Promise<ConfigurationMutationResult> =>
		serialize(() => {
			const current = readRaw();
			if (current.digest !== expectedDigest)
				throw new OperationRefusal("config-stale");
			const clone = structuredClone(current.document);
			const applied = applyMutation(
				clone,
				mutation,
				options.repositories,
				root,
				options.quarantined,
			);
			const next = Buffer.from(
				`${JSON.stringify(applied.document, null, 2)}\n`,
			);
			const nextDigest = digest(next);
			const expectedConfirm = digestOfMutation(
				expectedDigest,
				mutation,
				nextDigest,
				applied.canonicalProjects,
				applied.previousRepository,
			);
			if (confirm !== expectedConfirm)
				return {
					status: "confirmation-required" as const,
					expectedDigest,
					nextDigest,
					confirm: expectedConfirm,
					summary: applied.summary,
				};
			if (digest(fs.readFileSync(file)) !== expectedDigest)
				throw new OperationRefusal("config-stale");
			const backupFile = backup(current.bytes, current.mode);
			writeAtomic(file, next, current.mode);
			let validated: ServerManifest;
			try {
				validated = readV2Configuration(root, undefined, options.quarantined);
				const loadedProjects = validated.apps.map(({ id, repository }) => ({
					id,
					repository,
				}));
				if (
					JSON.stringify(loadedProjects) !==
					JSON.stringify(applied.canonicalProjects)
				)
					throw new OperationRefusal("config-stale");
			} catch (error) {
				writeAtomic(file, current.bytes, current.mode);
				if (error instanceof RepositoryReferenceError)
					throw new ConfigurationRepositoryRefusal(error.message);
				if (error instanceof OperationRefusal && error.code === "config-stale")
					throw error;
				throw new OperationRefusal("config-invalid");
			}
			try {
				options.refresh(validated);
			} catch (error) {
				writeAtomic(file, current.bytes, current.mode);
				try {
					options.refresh();
				} catch {
					/* The on-disk configuration is restored; report refresh refusal. */
				}
				if (
					error instanceof ConfigurationBusyRefusal &&
					error.code === "configuration-busy"
				)
					throw new ConfigurationBusyRefusal(
						error.blockers,
						"configuration-refresh-invalid",
					);
				throw new OperationRefusal("configuration-refresh-invalid");
			}
			return {
				status: "completed" as const,
				digest: nextDigest,
				summary: `${applied.summary} (backup ${path.basename(backupFile)})`,
			};
		});
	return {
		revision(): ConfigurationRevision {
			const current = readRaw();
			const list = projects(current.document);
			return {
				digest: current.digest,
				apps: list.length,
				targets: list.reduce(
					(total, project) => total + project.targets.length,
					0,
				),
				repositories: [...options.repositories],
			};
		},
		preview,
		apply,
		provisioningRevision,
		provision,
	};
}
