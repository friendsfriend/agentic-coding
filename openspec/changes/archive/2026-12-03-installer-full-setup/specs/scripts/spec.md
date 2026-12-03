# Spec Delta: Scripts

## ADDED Requirements

### Requirement: Complete local installation
The installation script SHALL prepare a checkout for local Environment MCP and OpenCode use by installing frozen package dependencies from the public npm registry, building Environment MCP, exposing its CLI on the user PATH, and linking the repository's OpenCode assets.

#### Scenario: Fresh checkout installation
- **WHEN** `scripts/install.sh` runs on a fresh checkout with Bun available
- **THEN** it SHALL install frozen dependencies for Environment MCP, the Environment MCP TUI plugin, agent-tree, and vim from the public npm registry
- **AND** it SHALL build Environment MCP, link its CLI into `~/.local/bin`, and link the repository OpenCode assets into `~/.config/opencode`

#### Scenario: Repeated installation
- **WHEN** the installation script runs against an already installed checkout
- **THEN** it SHALL complete without duplicating links, tokens, plugin entries, or server definitions
- **AND** it SHALL NOT replace user-owned files or settings

### Requirement: Fresh repository configuration
When no Environment MCP configuration exists, the installer SHALL create `config.json` authorizing the canonical checkout path and every distinct canonical directory supplied with repeatable `--repository` options, preserving argument order after the checkout and refusing more than the server's 64-repository limit.

#### Scenario: Default checkout authorization
- **WHEN** no Environment MCP configuration exists and no repository option is supplied
- **THEN** the created `config.json` SHALL authorize the canonical checkout path

#### Scenario: Additional repositories
- **WHEN** one or more `--repository` options are supplied and no Environment MCP configuration exists
- **THEN** the created `config.json` SHALL authorize the checkout first followed by each distinct canonical directory

#### Scenario: Repository limit exceeded
- **WHEN** the checkout plus the supplied distinct repositories exceed 64 entries
- **THEN** the installer SHALL fail before writing configuration files and report the limit

#### Scenario: Existing repository configuration
- **WHEN** an Environment MCP `config.json` already exists
- **THEN** the installer SHALL leave its contents unchanged, including when `--repository` options are supplied

### Requirement: Generated application targets
When no Environment MCP environments file exists, the installer SHALL create `environments.json` with one application for the checkout repository and a shell target for each of `build`, `test`, `lint`, and `type-check` that exists as a package script, with `build` and `test` selected as defaults.

#### Scenario: Package scripts become targets
- **WHEN** no `environments.json` exists and the Environment MCP package defines build, test, lint, and type-check scripts
- **THEN** the created application SHALL expose those four targets
- **AND** each target command SHALL run the corresponding package script from the checkout root

#### Scenario: Missing package script
- **WHEN** the package does not define one of the candidate scripts
- **THEN** the installer SHALL omit that target and still create a valid environments file

#### Scenario: Existing environments file
- **WHEN** an Environment MCP `environments.json` already exists
- **THEN** the installer SHALL leave its contents unchanged

### Requirement: Private client credentials
When creating fresh Environment MCP client configuration, the installer SHALL create the configuration directory with owner-only access, generate distinct cryptographically random credentials for the OpenCode agent bridge and the human UI, store each in an owner-only token file, and register both clients for every authorized repository.

#### Scenario: Fresh client bindings
- **WHEN** no Environment MCP client configuration exists
- **THEN** the installer SHALL create an owner-only configuration directory and owner-only token files containing distinct values accepted by the shared server
- **AND** it SHALL create `clients.json` binding the agent and UI client identities to every authorized repository through their token files

#### Scenario: Existing token files
- **WHEN** token files already exist
- **THEN** the installer SHALL preserve their contents and SHALL NOT mint replacement credentials

### Requirement: OpenCode bridge merge
The installer SHALL merge a local `environment-mcp` server definition into the OpenCode configuration file that already declares that server, or into `opencode.jsonc` when no file declares it, using the installed Bun runtime, the checkout bridge, the loopback URL, and the agent token file configured for the agent client.

#### Scenario: Existing server definition
- **WHEN** the effective OpenCode configuration already declares an `environment-mcp` MCP server and the agent client has a token file
- **THEN** the installer SHALL update that server's command, URL, and token file in the declaring file
- **AND** it SHALL preserve unrelated servers, including `browse`, and unrelated settings

#### Scenario: Missing server definition
- **WHEN** no OpenCode configuration file declares an `environment-mcp` MCP server and the agent client has a token file
- **THEN** the installer SHALL add the server definition to `opencode.jsonc`

#### Scenario: Existing client bindings use another credential source
- **WHEN** an existing `clients.json` binds the OpenCode agent client through an environment reference rather than a token file
- **THEN** the installer SHALL preserve the existing bridge entry instead of pointing it at an unregistered generated credential
- **AND** it SHALL report that the OpenCode credential binding needs manual attention

#### Scenario: Repeated bridge merge
- **WHEN** the installer runs again with the same paths
- **THEN** the OpenCode configuration SHALL retain equivalent server and unrelated settings

### Requirement: OpenCode TUI plugin merge
The installer SHALL merge the absolute agent-tree and vim package paths and the Environment MCP TUI plugin entry into the `plugins` array of the OpenCode `cli.json` configuration, using the UI client's configured token file, preserving existing entries and options, and adding each local plugin only once.

#### Scenario: Missing cli configuration
- **WHEN** the OpenCode `cli.json` file does not exist and the UI client has a token file
- **THEN** the installer SHALL create it with the three local TUI plugin entries

#### Scenario: Existing plugin entries
- **WHEN** `cli.json` already contains unrelated plugins or an existing Environment MCP TUI entry
- **THEN** the installer SHALL preserve the unrelated entries and existing plugin options
- **AND** it SHALL avoid duplicate local plugin entries

#### Scenario: Existing UI client uses another credential source
- **WHEN** an existing `clients.json` binds the UI client through an environment reference rather than a token file
- **THEN** the installer SHALL preserve the existing TUI plugin entry instead of pointing it at an unregistered generated credential
- **AND** it SHALL report that the UI credential binding needs manual attention

#### Scenario: Repeated plugin merge
- **WHEN** the installer runs again with the same paths
- **THEN** the `plugins` array SHALL contain one entry per local plugin

### Requirement: Shared service installation
On Linux with a systemd user manager, the installer SHALL install and start a user unit for the shared Environment MCP server on loopback port 38471 from the generated configuration, state directory, and clients file. It SHALL restart an active service when the installed unit changes or has not been recorded as activated.

#### Scenario: Fresh service installation
- **WHEN** no Environment MCP service unit exists on Linux
- **THEN** the installer SHALL create the unit, reload the user manager, and enable and start the service
- **AND** the unit SHALL run the checkout's built server with the generated configuration, state directory, clients file, and port 38471

#### Scenario: Compatible existing service unit
- **WHEN** an existing unit launches the Environment MCP bridge with Bun and `--serve` and its content changes
- **THEN** the installer SHALL update it for the current checkout after backing it up
- **AND** it SHALL reload and enable the unit and restart the service when it was active

#### Scenario: Unchanged service unit
- **WHEN** the existing unit content already matches the desired content, it has been recorded as activated, and the service is active
- **THEN** the installer SHALL NOT restart the service
- **AND** it SHALL leave the running service in place

#### Scenario: Written but not activated unit
- **WHEN** the existing unit content matches the desired content but the installed unit has not been recorded as activated and the service is active
- **THEN** the installer SHALL restart the service
- **AND** it SHALL record the activated unit after success

#### Scenario: Inactive unchanged service unit
- **WHEN** the existing unit content already matches the desired content and the service is inactive
- **THEN** the installer SHALL enable and start the service

#### Scenario: Unsupported service platform
- **WHEN** the platform is not Linux or no systemd user manager is available
- **THEN** the installer SHALL skip service management with an explicit message and still complete the remaining configuration

### Requirement: Service unit adoption safety
The installer SHALL adopt an existing service unit only when its command actually launches Bun with the checkout bridge and `--serve`, preserve the adopted unit's `Environment=` and `EnvironmentFile=` declarations, and refuse adoption when a drop-in assigns `ExecStart`, a unit alias refers to the Environment MCP unit name, or the command is unrelated.

#### Scenario: Adopted unit environment is preserved
- **WHEN** a compatible existing unit declares service environment variables or environment files
- **THEN** the rewritten unit SHALL retain those environment declarations
- **AND** it SHALL continue to supply the credentials required by preserved environment-based client bindings

#### Scenario: Drop-in overrides the service command
- **WHEN** a systemd drop-in for the Environment MCP unit assigns `ExecStart`
- **THEN** the installer SHALL refuse to create or replace the unit without writing configuration files
- **AND** it SHALL report that the drop-in must be reviewed manually

#### Scenario: Service unit alias exists
- **WHEN** a `.service` symlink in a standard systemd user unit directory has an immediate target inside the load roots whose unit name is the Environment MCP unit name, including a target fragment in another load root
- **THEN** the installer SHALL refuse to create or replace the unit without writing configuration files
- **AND** it SHALL report that the alias must be reviewed manually

#### Scenario: In-root alias points to an external fragment
- **WHEN** a `.service` symlink in a standard systemd user unit directory points at an in-root `environment-mcp.service` fragment that itself points outside the load roots
- **THEN** the installer SHALL treat the symlink as an alias and refuse to create or replace the unit without writing configuration files

#### Scenario: Linked unit outside the load path
- **WHEN** a `.service` symlink's immediate target lies outside the systemd user unit load roots
- **THEN** the installer SHALL treat it as an unrelated linked unit rather than an alias
- **AND** it SHALL proceed with the Environment MCP unit installation

#### Scenario: Unrelated service unit
- **WHEN** a service unit with the Environment MCP name exists but does not launch the Environment MCP bridge with Bun and `--serve`
- **THEN** the installer SHALL fail without overwriting the unit

### Requirement: Configuration preservation and backups
The installer SHALL NOT replace existing Environment MCP configuration, token contents, unrelated OpenCode settings, or unrelated user files. Before rewriting a managed OpenCode file or recognized service unit, it SHALL preserve the prior contents in a new sibling `.bak` or numbered `.bak.N` backup without overwriting an existing backup. An unchanged rerun SHALL make no write or backup.

#### Scenario: Rewrite creates a backup
- **WHEN** the installer must change an existing OpenCode configuration file or recognized service unit and no backup exists
- **THEN** it SHALL copy the previous contents to the sibling `.bak` path before writing the new contents

#### Scenario: Existing backup is preserved
- **WHEN** the installer must change a file and a `.bak` sibling already exists with different content
- **THEN** it SHALL leave that backup unchanged and write the previous contents to the lowest available numbered `.bak.N` sibling

#### Scenario: Identical existing backup is reused
- **WHEN** an existing `.bak` sibling already contains the prior contents
- **THEN** the installer SHALL reuse it without creating another backup

#### Scenario: Unchanged rerun
- **WHEN** the installer reruns and the desired configuration matches the existing content
- **THEN** it SHALL NOT rewrite the file or create a backup

#### Scenario: Existing configuration wins
- **WHEN** Environment MCP configuration, environments, clients, or token files already exist
- **THEN** the installer SHALL preserve them rather than replacing them with generated defaults

### Requirement: Browser setup stays external
The installer SHALL NOT install, configure, enable, disable, or modify the `browse` MCP server or its browser extension.

#### Scenario: Existing browse configuration is preserved
- **WHEN** the OpenCode configuration already declares a `browse` server
- **THEN** the installer SHALL leave that server definition unchanged

#### Scenario: No browse configuration is created
- **WHEN** the OpenCode configuration does not declare a `browse` server
- **THEN** the installer SHALL NOT add one
