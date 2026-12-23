import type { PushMonitorTarget } from "./pipeline-monitor.ts";

type PushListener = (target: PushMonitorTarget) => void;

const listeners = new Set<PushListener>();

export function onPushCompleted(listener: PushListener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function emitPushCompleted(target: PushMonitorTarget) {
	for (const listener of [...listeners]) {
		try {
			listener(target);
		} catch {
			// Monitoring must never affect the push result.
		}
	}
}
