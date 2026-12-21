import { createHash } from "node:crypto";
import path from "node:path";
import { OperationRefusal } from "../domain/operation.ts";
import type {
	ProviderCheckoutSource,
	ProviderPort,
} from "../domain/provider.ts";
import type { ConfigurationWriteService } from "./configuration-write-service.ts";

export type ProvisioningInput = {
	id: string;
	kind: "app" | "library";
	provider: string;
	repository: string;
	branch?: string;
	expectedDigest?: string;
	confirm?: string;
};

export function createProviderProvisioning(options: {
	client: string;
	root: string;
	verifyRoot(repository: string): void;
	discover: ProviderPort["checkoutSource"];
	config: ConfigurationWriteService;
	pending: Set<string>;
	checkout: (
		input: {
			provider: string;
			source: ProviderCheckoutSource;
			branch: string;
			repository: string;
			verifyRoot(repository: string): void;
		},
		signal: AbortSignal,
	) => Promise<{ verify(): void; discard(): void }>;
	preparePublication: Parameters<ConfigurationWriteService["provision"]>[2];
}) {
	const { pending, verifyRoot } = options;
	return async (input: ProvisioningInput, signal: AbortSignal) => {
		signal.throwIfAborted();
		const source = await options.discover(
			input.provider,
			input.repository,
			signal,
		);
		const branch = input.branch ?? source.defaultBranch;
		if (!source.branches.includes(branch))
			throw new OperationRefusal("provider-invalid");
		const key = createHash("sha256")
			.update(JSON.stringify([input.provider, source.reference]))
			.digest("hex");
		const repository = path.join(options.root, key);
		verifyRoot(repository);
		const expectedDigest = options.config.provisioningRevision(
			options.client,
			input.id,
			repository,
		);
		const confirm = createHash("sha256")
			.update(
				JSON.stringify([
					options.client,
					input.id,
					input.kind,
					input.provider,
					source.remote,
					branch,
					repository,
					expectedDigest,
				]),
			)
			.digest("hex");
		if (input.expectedDigest && input.expectedDigest !== expectedDigest)
			throw new OperationRefusal("config-stale");
		if (!input.expectedDigest || input.confirm !== confirm)
			return {
				status: "confirmation-required" as const,
				expectedDigest,
				confirm,
				repository,
				branch,
				remote: source.remote,
				summary: `Create ${input.kind} ${input.id} from ${input.provider}:${source.reference} (${branch}) at ${repository}`,
			};
		if (pending.has(repository))
			throw new OperationRefusal("configuration-busy");
		pending.add(repository);
		try {
			signal.throwIfAborted();
			const checkout = await options.checkout(
				{ provider: input.provider, source, branch, repository, verifyRoot },
				signal,
			);
			try {
				const result = await options.config.provision(
					{
						client: options.client,
						id: input.id,
						kind: input.kind,
						repository,
					},
					expectedDigest,
					(next) => {
						signal.throwIfAborted();
						verifyRoot(repository);
						checkout.verify();
						return options.preparePublication(next);
					},
				);
				return { ...result, repository, branch, remote: source.remote };
			} catch (error) {
				checkout.discard();
				throw error;
			}
		} finally {
			pending.delete(repository);
		}
	};
}
