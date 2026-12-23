import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("Environment and Notifications fold independently without hiding palette actions", async () => {
	// A wider test run can load Solid's server build before this file. Use a
	// fresh module cache with the browser condition for the native renderer.
	const child = Bun.spawn(
		[
			process.execPath,
			"--conditions=browser",
			"run",
			fileURLToPath(
				new URL("./sidebar-disclosure.fixture.ts", import.meta.url),
			),
		],
		{ stdout: "ignore", stderr: "pipe" },
	);
	const [status, stderr] = await Promise.all([
		child.exited,
		new Response(child.stderr).text(),
	]);
	expect(status, stderr).toBe(0);
});
