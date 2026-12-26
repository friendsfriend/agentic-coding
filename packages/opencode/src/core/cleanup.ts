export type Cleanup = () => void | Promise<void>;

export function createCleanupChain(cleanups: Cleanup[]): Cleanup {
	return async () => {
		let firstError: unknown;
		for (const cleanup of [...cleanups].reverse()) {
			try {
				await cleanup();
			} catch (error) {
				firstError ??= error;
			}
		}
		if (firstError !== undefined) throw firstError;
	};
}

export function withOptions<Context extends { readonly options: unknown }>(
	context: Context,
	options: Readonly<Record<string, unknown>>,
): Context {
	const derived = Object.create(context) as Context;
	Object.defineProperty(derived, "options", {
		value: options,
		enumerable: true,
		configurable: true,
	});
	return derived;
}

export function defaultDeveloperReview(
	options: Readonly<Record<string, unknown>>,
): boolean {
	return options.developerReview !== false;
}

export function defaultDesignReview(
	options: Readonly<Record<string, unknown>>,
): boolean {
	return options.designReview !== false;
}

export function defaultEnvironmentMcp(
	options: Readonly<Record<string, unknown>>,
): boolean {
	return options.environmentMcp !== false;
}

export function defaultMetrics(
	options: Readonly<Record<string, unknown>>,
): boolean {
	return options.metrics !== false;
}
