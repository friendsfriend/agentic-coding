# Tasks

## 1. Installer Configuration Helper

- [x] 1.1 Add `environment-mcp/scripts/install-config.ts` with a CLI that resolves the checkout from its own location, accepts repeatable `--repository` paths and an absolute `--bun` path, and emits a concise summary; include `scripts/**/*.ts` in the Environment MCP TypeScript and Biome configuration, and verify with `bun run --cwd environment-mcp type-check` and `bun run --cwd environment-mcp lint`
- [x] 1.2 Implement fresh Environment MCP generation: `config.json` with the canonical checkout plus repeatable distinct repositories, `environments.json` with one checkout application whose targets come from existing `environment-mcp/package.json` build/test/lint/type-check scripts, owner-only config and state directories, random owner-only agent and UI tokens, and `clients.json` bindings; add tests to `environment-mcp/test/install-config.test.ts` and verify they pass with `bun test environment-mcp/test/install-config.test.ts`
- [x] 1.3 Implement service unit generation and adoption: write the loopback-38471 unit for Linux, recognize units containing the Environment MCP serve command, refuse unrelated units, back up before rewriting, report whether content changed, and skip service management on unsupported platforms; extend the helper test with fresh, compatible-existing, unrelated-refusal, backup, and unchanged-rerun cases and verify with `bun test environment-mcp/test/install-config.test.ts`
- [x] 1.4 Implement OpenCode configuration merging: select the file that already declares the `environment-mcp` MCP server or default to `opencode.jsonc`, preserve unrelated servers such as `browse`, update the bridge command, URL and agent token file, and merge agent-tree, vim, and Environment MCP TUI plugin entries into `cli.json` without duplicates; extend the helper test with missing-file, existing-entry, preservation, backup, and repeat-run cases and verify with `bun test environment-mcp/test/install-config.test.ts`
- [x] 1.5 Preserve existing Environment MCP config, environments, clients, and token contents on rerun, and warn when an existing `config.json` does not authorize the checkout; extend the helper test and verify with `bun test environment-mcp/test/install-config.test.ts`
- [x] 1.6 Wire the helper test into `scripts/test-workflow.sh` and verify `./scripts/test-workflow.sh` runs it alongside the existing checks

## 2. Installer Orchestration and Documentation

- [x] 2.1 Extend `scripts/install.sh` to resolve an absolute Bun 1.4+ runtime, install frozen dependencies for `environment-mcp`, `environment-mcp/opencode-plugin`, `opencode/plugin/agent-tree`, and `opencode/plugin/vim` from the public npm registry, build Environment MCP, link its CLI into `~/.local/bin`, link OpenCode assets, run the configuration helper, and manage the systemd user service when supported: reload and enable a changed unit, restart an active service only when the unit changed, and enable/start an unchanged unit only when inactive; verify with `bash -n scripts/install.sh` and a full run using a disposable `HOME` and a fake `systemctl` that asserts the generated files and service commands
- [x] 2.2 Update the root `README.md`, `environment-mcp/README.md`, `opencode/README.md`, and plugin READMEs to describe the complete installer, repeatable `--repository`, generated configuration/tokens, port 38471, service management, backups, and external `browse` setup; verify every documented command and flag matches the implemented scripts

## 3. Integration Verification

- [x] 3.1 Run the helper test, `bun run --cwd environment-mcp lint`, and `bun run --cwd environment-mcp type-check`; report results
- [x] 3.2 Run `./scripts/test-workflow.sh` and report the complete runtime and failures; note the known pre-existing `environment-mcp/test/telemetry.test.ts` TLS certificate failure separately if it still occurs
- [x] 3.3 Run `openspec validate installer-full-setup --strict` and confirm the change passes

## 4. Verification Repairs

- [x] 4.1 Reuse the `tokenFile` paths from an existing `clients.json` for the OpenCode bridge and TUI plugin, preserve existing entries and warn when a client uses `tokenEnv`, and extend `environment-mcp/test/install-config.test.ts`; verify with `bun test environment-mcp/test/install-config.test.ts`
- [x] 4.2 Recognize an adoptable service unit only when `ExecStart` actually launches Bun with the checkout bridge and `--serve`, add a refusal test for a command that merely mentions the path, and verify with `bun test environment-mcp/test/install-config.test.ts`
- [x] 4.3 Record a successfully activated unit hash in the state directory and restart an active service when the installed unit was changed or never recorded as activated, while leaving a recorded unchanged service running; verify with a disposable-`HOME` fake-`systemctl` run covering write-without-activation followed by recovery
- [x] 4.4 Make backups collision-safe by reusing an identical `.bak` and writing the lowest free numbered `.bak.N` instead of overwriting different existing content; extend `environment-mcp/test/install-config.test.ts` and verify with `bun test environment-mcp/test/install-config.test.ts`
- [x] 4.5 Reject a fresh configuration whose checkout plus additional repositories exceed the server's 64-repository limit before writing files, extend `environment-mcp/test/install-config.test.ts`, and verify with `bun test environment-mcp/test/install-config.test.ts`
- [x] 4.6 Re-run `bun run --cwd environment-mcp lint`, `bun run --cwd environment-mcp type-check`, `./scripts/test-workflow.sh`, and `openspec validate installer-full-setup --strict`; report the total runtime and the known pre-existing telemetry failure separately

## 5. Second Verification Repairs

- [x] 5.1 Preserve adopted `Environment=` and `EnvironmentFile=` declarations in the rewritten service unit so environment-based client credentials keep working, and extend `environment-mcp/test/install-config.test.ts` with a compatible unit that supplies credentials through an environment file; verify with `bun test environment-mcp/test/install-config.test.ts`
- [x] 5.2 Scan standard systemd user drop-in directories for an `ExecStart` assignment and refuse to create or replace the Environment MCP unit when one exists, adding helper tests for refused adoption and no writes; verify with `bun test environment-mcp/test/install-config.test.ts`
- [x] 5.3 Re-run `bun run --cwd environment-mcp lint`, `bun run --cwd environment-mcp type-check`, `./scripts/test-workflow.sh`, and `openspec validate installer-full-setup --strict`; report the total runtime and the known pre-existing telemetry failure separately

## 6. Bounded Third Verification Repair

- [x] 6.1 Refuse to create or replace the Environment MCP unit when a `.service` symlink's immediate target is inside a standard systemd user unit load root and names the Environment MCP unit, including when that in-root fragment is in another load root or itself points outside them, while ignoring linked units whose immediate targets are outside the load roots; add helper tests for refused in-root alias chains and allowed direct external linked units with no unintended writes, and verify with `bun test environment-mcp/test/install-config.test.ts`
- [x] 6.2 Re-run `bun run --cwd environment-mcp lint`, `bun run --cwd environment-mcp type-check`, `./scripts/test-workflow.sh`, and `openspec validate installer-full-setup --strict`; report the total runtime and the known pre-existing telemetry failure separately

## Workflow Follow-up

- Run independent verification through the repository's OpenSpec workflow.
- Repair accepted findings in the original apply session and re-run affected checks.
- Archive the change after verification is clean.
