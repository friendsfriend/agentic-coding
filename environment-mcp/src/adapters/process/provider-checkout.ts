import fs from "node:fs";
import path from "node:path";
import { OperationRefusal } from "../../domain/operation.ts";
import type {
	ProviderCheckoutSource,
	ProviderConfig,
} from "../../domain/provider.ts";

const git = "/usr/bin/git";
const env = {
	PATH: "/usr/bin:/bin",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_TERMINAL_PROMPT: "0",
	GIT_ALLOW_PROTOCOL: "https",
	GIT_OPTIONAL_LOCKS: "0",
};

export function createProviderCheckout(
	providers: readonly ProviderConfig[],
	tokens: { get(reference: string): string | undefined },
) {
	return async (
		input: {
			provider: string;
			source: ProviderCheckoutSource;
			branch: string;
			repository: string;
			verifyRoot(repository: string): void;
		},
		signal: AbortSignal,
	) => {
		const { repository, branch, source, verifyRoot } = input;
		const provider = providers.find((entry) => entry.name === input.provider);
		if (!provider || !source.remote.startsWith("https://"))
			throw new OperationRefusal("provider-invalid");
		const refusing = () => new OperationRefusal("repository-unauthorized");
		let owned: fs.Stats | undefined;
		let identity: fs.Stats | undefined;
		const same = (left: fs.Stats | undefined, right: fs.Stats | undefined) =>
			Boolean(
				left && right && left.dev === right.dev && left.ino === right.ino,
			);
		const discard = () => {
			try {
				verifyRoot(repository);
				if (
					same(owned, fs.lstatSync(repository, { throwIfNoEntry: false })) &&
					fs.realpathSync(repository) === repository
				)
					fs.rmSync(repository, { recursive: true });
			} catch {
				/* Unpublished checkout; never remove a replacement path. */
			}
		};
		const verify = () => {
			verifyRoot(repository);
			const stat = fs.lstatSync(repository, { throwIfNoEntry: false });
			const gitDir = path.join(repository, ".git");
			if (
				!stat?.isDirectory() ||
				!same(stat, identity) ||
				fs.realpathSync(repository) !== repository ||
				!fs.lstatSync(gitDir, { throwIfNoEntry: false })?.isDirectory()
			)
				throw refusing();
			const config = path.join(gitDir, "config");
			const head = path.join(gitDir, "HEAD");
			for (const file of [config, head]) {
				const metadata = fs.lstatSync(file);
				if (!metadata.isFile() || metadata.size > 65536) throw refusing();
			}
			const remotes = Bun.spawnSync(
				[
					git,
					"config",
					"--no-includes",
					"--file",
					config,
					"--get-all",
					"remote.origin.url",
				],
				{ env, stderr: "ignore", timeout: 5000 },
			);
			if (
				remotes.exitCode !== 0 ||
				remotes.stdout.toString() !== `${source.remote}\n` ||
				fs.readFileSync(head, "utf8") !== `ref: refs/heads/${branch}\n`
			)
				throw refusing();
			const commit = Bun.spawnSync(
				[git, `--git-dir=${gitDir}`, "rev-parse", "--verify", "HEAD^{commit}"],
				{ env, stdout: "ignore", stderr: "ignore", timeout: 5000 },
			);
			if (commit.exitCode !== 0) throw refusing();
		};
		try {
			verifyRoot(repository);
			identity = fs.lstatSync(repository, { throwIfNoEntry: false });
			if (!identity) {
				const token = tokens.get(provider.tokenRef);
				if (!token || token.length > 4096 || token.includes("\0"))
					throw new OperationRefusal("provider-token-unavailable");
				verifyRoot(repository);
				fs.mkdirSync(repository, { mode: 0o700 });
				identity = owned = fs.lstatSync(repository);
				const username =
					provider.type === "github" ? "x-access-token" : "oauth2";
				const authorization = Buffer.from(`${username}:${token}`).toString(
					"base64",
				);
				const cloneEnv = {
					...env,
					GIT_CONFIG_COUNT: "4",
					GIT_CONFIG_KEY_0: "core.hooksPath",
					GIT_CONFIG_VALUE_0: "/dev/null",
					GIT_CONFIG_KEY_1: "http.followRedirects",
					GIT_CONFIG_VALUE_1: "false",
					GIT_CONFIG_KEY_2: `http.${source.remote}.extraHeader`,
					GIT_CONFIG_VALUE_2: `Authorization: Basic ${authorization}`,
					GIT_CONFIG_KEY_3: "submodule.recurse",
					GIT_CONFIG_VALUE_3: "false",
				};
				verifyRoot(repository);
				if (!same(owned, fs.lstatSync(repository))) throw refusing();
				const clone = Bun.spawn(
					[
						git,
						"clone",
						"--template=",
						"--single-branch",
						"--no-recurse-submodules",
						`--branch=${branch}`,
						"--",
						source.remote,
						".",
					],
					{
						cwd: repository,
						env: cloneEnv,
						stdout: "ignore",
						stderr: "ignore",
						stdin: "ignore",
						signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
						killSignal: "SIGKILL",
					},
				);
				if ((await clone.exited) !== 0)
					throw new OperationRefusal("provider-unavailable");
			}
			verify();
			return { verify, discard };
		} catch (error) {
			discard();
			if (error instanceof OperationRefusal) throw error;
			throw refusing();
		}
	};
}
