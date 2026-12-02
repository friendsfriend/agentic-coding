import { createSignal } from "solid-js";

/** Use the supported host context options first, then process cwd. No session
 * location API is assumed or invented. */
export function resolveSessionDirectory(
	options: Readonly<Record<string, unknown>> | undefined,
): string {
	const configured = options?.directory ?? options?.cwd;
	if (typeof configured === "string" && configured.trim())
		return configured.trim();
	return process.cwd();
}

export type SessionGitRequest = {
	directory: string;
	nonce: number;
};

const [request, setRequest] = createSignal<SessionGitRequest>();
let nonce = 0;

export function requestSessionGit(directory: string) {
	nonce += 1;
	setRequest({ directory, nonce });
}

export function takeSessionGitRequest() {
	const current = request();
	if (current) setRequest(undefined);
	return current;
}

export type SessionProviderRequest = {
	directory: string;
	kind: "issues" | "changes";
	nonce: number;
};

const [providerRequest, setProviderRequest] =
	createSignal<SessionProviderRequest>();

export function requestSessionProvider(
	directory: string,
	kind: "issues" | "changes",
) {
	nonce += 1;
	setProviderRequest({ directory, kind, nonce });
}

export function takeSessionProviderRequest() {
	const current = providerRequest();
	if (current) setProviderRequest(undefined);
	return current;
}

const gitHandoffs = new Map<string, string>();

const handoffKey = (repository: string, operation: string) =>
	`${repository}\0${operation}`;

export function setGitHandoff(
	repository: string,
	operation: string,
	sessionID: string,
) {
	gitHandoffs.set(handoffKey(repository, operation), sessionID);
}

export function gitHandoff(
	repository: string,
	operation: string,
): string | undefined {
	return gitHandoffs.get(handoffKey(repository, operation));
}

export function clearGitHandoffs(repository: string) {
	for (const key of gitHandoffs.keys())
		if (key.startsWith(`${repository}\0`)) gitHandoffs.delete(key);
}
