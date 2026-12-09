export const transportCodes = [
	"ECONNREFUSED",
	"ECONNRESET",
	"ETIMEDOUT",
	"ENOTFOUND",
	"EAI_AGAIN",
	"unknown",
] as const;

export function transportCode(error: unknown) {
	const cause = ownValue(error, "cause");
	for (const candidate of [error, cause]) {
		const value = ownValue(candidate, "code");
		const code = transportCodes.find((code) => code === value);
		if (code) return code;
	}
	return "unknown";
}

function ownValue(value: unknown, key: string): unknown {
	if (!value || typeof value !== "object") return undefined;
	try {
		return Object.getOwnPropertyDescriptor(value, key)?.value;
	} catch {
		return undefined;
	}
}
