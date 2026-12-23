import assert from "node:assert/strict";
import type { Theme } from "../../../src/features/environment/opencode-types.ts";

const { ensureSolidTransformPlugin } = await import(
	"@opentui/solid/bun-plugin"
);
ensureSolidTransformPlugin();
await import("@opentui/solid/runtime-plugin-support");
const { testRender } = await import("@opentui/solid");
const { createComponent, createEffect, createRoot } = await import("solid-js");
const { ConfigWriteView } = await import(
	"../../../src/features/environment/views/views.tsx"
);
const { createEnvironmentStore } = await import(
	"../../../src/features/environment/views/store.ts"
);

const theme = {
	text: {
		base: "white",
		muted: "gray",
		feedback: { info: { base: "white" }, success: { base: "white" } },
	},
	background: { base: "black", raised: { base: "gray" } },
} as Theme;
const requested: unknown[] = [];
const client = {
	async configRevision() {
		return { provisioning: true };
	},
	async providers() {
		return [{ name: "lab" }];
	},
	async providerRepositories() {
		return [{ reference: "first/lib" }, { reference: "second/lib" }];
	},
	async providerCheckoutSource(_provider: string, repository: string) {
		assert.equal(repository, "second/lib");
		return {
			reference: repository,
			defaultBranch: "main",
			branches: ["main", "release"],
		};
	},
	async appProvision(input: unknown) {
		requested.push(input);
		return {
			status: "confirmation-required",
			expectedDigest: "a",
			confirm: "b",
			summary: "Create library from second/lib (release)",
		};
	},
} as unknown as Parameters<typeof createEnvironmentStore>[0];

const fixture = createRoot((dispose) => {
	const store = createEnvironmentStore(client);
	const policy = Promise.withResolvers<void>();
	createEffect(() => {
		if (store.configCanProvision()) policy.resolve();
	});
	store.beginAppCreate();
	return { store, policy: policy.promise, dispose };
});

const { store } = fixture;
let submitted: Promise<void> | undefined;
const noop = () => {};
let ui: Awaited<ReturnType<typeof testRender>> | undefined;
try {
	await fixture.policy;
	await store.toggleConfigProvider();
	store.setConfigId("library");
	store.setConfigKind("library");
	store.editConfigSource("repository", "lib");
	store.setConfigField(3);
	ui = await testRender(
		() =>
			createComponent(ConfigWriteView, {
				theme,
				action: "app-create",
				get stage() {
					return store.configStage();
				},
				get field() {
					return store.configField();
				},
				get id() {
					return store.configId();
				},
				get kind() {
					return store.configKind();
				},
				get preview() {
					return store.configPreview();
				},
				get provisioning() {
					return {
						active: true,
						provider: store.configProvider(),
						providers: ["lab"],
						remote: store.configRemote(),
						branch: store.configBranch(),
						matches: store.configMatches(),
						branches: store.configBranches(),
						selection: store.configSelection(),
						busy: store.busy(),
						onProvider: (value: string) =>
							store.editConfigSource("provider", value),
						onRemote: (value: string) =>
							store.editConfigSource("repository", value),
						onBranch: store.setConfigBranch,
					};
				},
				repository: "",
				profile: "",
				targetAction: "",
				command: "",
				timeout: "",
				defaultsBuild: "",
				defaultsTest: "",
				defaultsRun: "",
				environment: "",
				secretRefs: "",
				readyText: "",
				endpoints: "",
				endpointServices: "",
				prerequisites: "",
				deleteTargets: false,
				onId: noop,
				onKind: noop,
				onRepository: noop,
				onProfile: noop,
				onTargetAction: noop,
				onCommand: noop,
				onTimeout: noop,
				onDefaultsBuild: noop,
				onDefaultsTest: noop,
				onDefaultsRun: noop,
				onEnvironment: noop,
				onSecretRefs: noop,
				onReadyText: noop,
				onEndpoints: noop,
				onEndpointServices: noop,
				onPrerequisites: noop,
				onPreview: () => {
					submitted = store.previewConfigWrite();
				},
			}),
		{ width: 100, height: 22 },
	);
	const enter = async () => {
		submitted = undefined;
		await ui?.mockInput.pressEnter();
		assert.ok(submitted, "the focused production form input submitted");
		await submitted;
		await ui?.renderOnce();
	};
	await ui.renderOnce();
	await enter();
	assert.match(ui.captureCharFrame(), /1\/2 · first\/lib/);
	assert.equal(requested.length, 0);
	store.moveConfigChoice(1);
	ui.resize(48, 18);
	await ui.renderOnce();
	assert.match(ui.captureCharFrame(), /2\/2 · second\/lib/);
	await enter();
	assert.match(ui.captureCharFrame(), /Branch\s+main/);
	store.moveConfigChoice(1);
	await ui.renderOnce();
	assert.match(ui.captureCharFrame(), /Branch\s+release/);
	await enter();
	assert.match(
		ui.captureCharFrame(),
		/Create library from second\/lib \(release\)/,
	);
	assert.deepEqual(requested, [
		{
			id: "library",
			kind: "library",
			provider: "lab",
			repository: "second/lib",
			branch: "release",
			expectedDigest: undefined,
			confirm: undefined,
		},
	]);
} finally {
	ui?.renderer.destroy();
	fixture.dispose();
}
