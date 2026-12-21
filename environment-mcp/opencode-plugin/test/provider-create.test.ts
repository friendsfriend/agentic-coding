import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("the provider create form searches, selects a branch, and previews in the renderer", async () => {
	const child = Bun.spawn(
		[
			process.execPath,
			"--conditions=browser",
			"run",
			fileURLToPath(new URL("./provider-create.fixture.ts", import.meta.url)),
		],
		{ stdout: "ignore", stderr: "pipe" },
	);
	const [status, stderr] = await Promise.all([
		child.exited,
		new Response(child.stderr).text(),
	]);
	expect(status, stderr).toBe(0);
});
