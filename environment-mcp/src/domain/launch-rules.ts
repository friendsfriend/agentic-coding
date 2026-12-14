import type { ExecutionReceipt, LaunchReceipt } from "./execution.ts";
import { OperationRefusal } from "./operation.ts";

export const receiptOutputLimit = 24 * 1024;
export const isLaunchDigest = (value: string) =>
	value.length === 71 && /^sha256:[a-f0-9]{64}$/.test(value);

export function parseLaunchDigest(stdout: string) {
	const value = stdout.endsWith("\n") ? stdout.slice(0, -1) : stdout;
	return isLaunchDigest(value) ? value : null;
}
export const truncateReceiptOutput = (value: string) =>
	value.length > receiptOutputLimit
		? `[truncated]\n${value.slice(value.length - receiptOutputLimit)}`
		: value;

export function launchArtifact(receipt: ExecutionReceipt) {
	if (receipt.kind !== "docker-build" || !receipt.imageId)
		throw new OperationRefusal("artifact-unavailable");
	return { image: receipt.image, imageId: receipt.imageId };
}

/** Every selected container, including every replica, must match its artifact. */
export function verifyComposeArtifacts(
	containers: readonly string[],
	services: readonly string[],
	identities: readonly {
		container: string;
		imageId: string;
		service?: string;
	}[],
	serviceImages: Readonly<Record<string, string>>,
) {
	const observedIds = new Set(identities.map((identity) => identity.container));
	if (
		identities.length !== containers.length ||
		containers.some((id) => !observedIds.has(id)) ||
		identities.some(
			(identity) => !identity.service || !services.includes(identity.service),
		)
	)
		throw new OperationRefusal("artifact-verification-unavailable");
	for (const [service, imageId] of Object.entries(serviceImages)) {
		const observed = identities.filter(
			(identity) => identity.service === service,
		);
		if (
			!observed.length ||
			observed.some((identity) => identity.imageId !== imageId)
		)
			throw new OperationRefusal("artifact-unavailable");
	}
}

export function launchReceiptText(receipt: LaunchReceipt) {
	const compact: LaunchReceipt = {
		...receipt,
		steps: receipt.steps.map((step) => ({
			...step,
			output: truncateReceiptOutput(step.output),
		})),
		...(receipt.run
			? {
					run: {
						...receipt.run,
						output: truncateReceiptOutput(receipt.run.output),
					},
				}
			: {}),
	};
	const limit = (value: string, bytes: number) =>
		Buffer.byteLength(value) <= bytes
			? value
			: `[truncated]\n${value.slice(-bytes)}`;
	compact.steps = compact.steps.map((step) => ({
		...step,
		output: limit(step.output, 2048),
	}));
	if (compact.run)
		compact.run = { ...compact.run, output: limit(compact.run.output, 4096) };
	let text = JSON.stringify(compact);
	if (Buffer.byteLength(text) > 30_000) {
		compact.steps = compact.steps.map((step) => ({
			...step,
			output: "",
			truncated: true,
		}));
		if (compact.run)
			compact.run = { ...compact.run, output: "", truncated: true };
		text = JSON.stringify(compact);
	}
	if (Buffer.byteLength(text) > 30_000) {
		compact.steps = [];
		delete compact.run;
		text = JSON.stringify(compact);
	}
	return text;
}
