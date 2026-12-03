# Embedded Vim for OpenCode

`/vim` opens `nvim .` in an embedded terminal in the session's right-hand panel.
The initial directory is the TUI process's `process.cwd()`, not environment-mcp's
workspace selection or a moved session's directory. Neovim (`nvim`) must be on `PATH`.
Requires OpenCode 2.4.3 with OpenTUI's `EmbeddedTerminalRenderable` and a Bun
runtime supporting `Bun.spawn` terminals.

The repository-root [`./scripts/install.sh`](../../../README.md#install)
installs frozen dependencies and adds this local TUI plugin to `cli.json`.
For manual setup, use the following configuration instead.

Merge this entry into `plugins` in your global `~/.config/opencode/cli.json`:

```json
{
  "$schema": "https://opencode.ai/v2/cli.json",
  "plugins": ["/Users/fabiankellner/agentic-coding/opencode/plugin/vim"]
}
```

Run `/reload` if needed. Open a session, then run `/vim`. The host owns panel
focus/navigation; Vim receives keys while the panel is focused, including Escape.
Use `:q` to exit normally. Closing/replacing the panel or unloading the plugin
terminates its Vim process: save buffers first. Re-running `/vim` focuses the
existing panel rather than intentionally starting another editor.

**Width limitation:** the public OpenCode panel API controls layout and does not
expose a width option. This version uses the host panel width, **not a guaranteed
50% split**. Exact half-width layout requires a host API extension. No host files
or global configuration are modified by this package.

Checks: `bun install --frozen-lockfile`, `bun run lint`, `bun run type-check`,
`bun run test`. The functional test uses a disposable fake editor over a real
local PTY; it does not launch Vim or establish live OpenCode compatibility.
Manual validation is still needed for rendering, focus, resizing, panel closure,
and Vim's alternate-screen interaction. The public docs returned HTTP 403 during
development; the installed 2.4.3 type declarations were used instead.
