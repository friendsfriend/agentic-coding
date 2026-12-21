import { describe, expect, test } from "bun:test";
import { extractWatchRecords, ownedWatches, watchLabel } from "../gui/model";

describe("events gui model", () => {
	test("extracts records and filters owned active/paused event watches", () => {
		const payload = {
			data: [
				{
					sessionID: "ses_1",
					name: "Build\nsettled",
					status: "active",
					trigger: {
						type: "event",
						server: "environment-mcp",
						event: "environment.operation.settled",
					},
				},
				{
					sessionID: "ses_1",
					name: "Paused watch",
					status: "paused",
					trigger: {
						type: "event",
						server: "environment-mcp",
						event: "environment.runtime.exited",
					},
				},
				{
					sessionID: "ses_2",
					name: "Other session",
					status: "active",
					trigger: { type: "event", server: "s", event: "e" },
				},
				{
					sessionID: "ses_1",
					name: "Cron job",
					status: "active",
					trigger: { type: "cron" },
				},
			],
		};

		const rows = ownedWatches("ses_1", extractWatchRecords(payload));
		expect(rows).toEqual([
			{
				owner: "ses_1",
				name: "Build settled",
				status: "active",
				server: "environment-mcp",
				event: "environment.operation.settled",
			},
			{
				owner: "ses_1",
				name: "Paused watch",
				status: "paused",
				server: "environment-mcp",
				event: "environment.runtime.exited",
			},
		]);
		expect(watchLabel("   ")).toBe("—");
	});
});
