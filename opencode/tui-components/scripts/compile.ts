import { createSolidTransformPlugin } from "@opentui/solid/bun-plugin";

const result = await Bun.build({
	entrypoints: ["./src/index.ts"],
	target: "bun",
	packages: "external",
	plugins: [createSolidTransformPlugin()],
});

if (!result.success || result.outputs.length === 0) {
	throw new Error(`Source compilation failed: ${result.logs.join("\n")}`);
}
console.log("Compiled source entry in memory; no bundle written.");
