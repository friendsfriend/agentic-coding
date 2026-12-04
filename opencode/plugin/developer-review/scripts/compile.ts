import { createSolidTransformPlugin } from "@opentui/solid/bun-plugin";

const result = await Bun.build({
	entrypoints: ["./src/server.ts", "./src/tui.tsx"],
	target: "bun",
	packages: "external",
	plugins: [createSolidTransformPlugin()],
});

if (!result.success || result.outputs.length !== 2) {
	throw new Error(`Source compilation failed: ${result.logs.join("\n")}`);
}
console.log("Compiled both source entries in memory; no bundle written.");
