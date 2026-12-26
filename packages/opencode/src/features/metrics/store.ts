import { appendFile, mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { MetricRecord } from "./model.ts";

export const USAGE_FILE = "usage.jsonl";

function optionText(
	options: Readonly<Record<string, unknown>> | undefined,
	key: string,
): string | undefined {
	const value = options?.[key];
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function metricsDirectory(
	options?: Readonly<Record<string, unknown>>,
	env: NodeJS.ProcessEnv = process.env,
	home: string = homedir(),
): string {
	const configured = optionText(options, "metricsDir");
	if (configured) return path.resolve(configured);
	const stateHome =
		typeof env.XDG_STATE_HOME === "string" && env.XDG_STATE_HOME.trim()
			? path.resolve(env.XDG_STATE_HOME.trim())
			: path.join(home, ".local", "state");
	return path.join(stateHome, "agentic-coding", "metrics");
}

export function metricsFile(directory: string): string {
	return path.join(directory, USAGE_FILE);
}

export async function appendMetricRecord(
	directory: string,
	record: MetricRecord,
): Promise<void> {
	await mkdir(directory, { recursive: true, mode: 0o700 });
	await appendFile(metricsFile(directory), `${JSON.stringify(record)}\n`, {
		encoding: "utf8",
		mode: 0o600,
	});
}

export async function readMetricLines(directory: string): Promise<string[]> {
	try {
		const text = await readFile(metricsFile(directory), "utf8");
		return text.split(/\r?\n/);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
}
