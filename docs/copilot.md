# Floorplan in GitHub Copilot CLI

Floorplan works in standalone [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli) using the same canonical skill, scripts, and map as Claude Code and Codex, on your own GitHub Copilot sign-in. *(This multi-harness fork lives at [`cachemoney/floorplan`](https://github.com/cachemoney/floorplan), built on upstream [`haydenschmitty/floorplan`](https://github.com/haydenschmitty/floorplan).)*

## What you need

- Standalone **GitHub Copilot CLI** (`copilot`), signed in (`copilot` or `COPILOT_GITHUB_TOKEN` / `GH_TOKEN`). *(The legacy `gh copilot` extension is not supported.)*
- [Node.js](https://nodejs.org) 18 or newer.

## Install

Add the marketplace and install the plugin with `copilot`:

```bash
copilot plugin marketplace add cachemoney/floorplan
copilot plugin install floorplan@floorplan
```

You can also do a Skill-Only Install with `gh skill install cachemoney/floorplan floorplan` (or copy `skills/floorplan` into `.github/skills/floorplan`) and verify it with `node tools/checksums.mjs --check <dir> --skill`.

Start a new Copilot session afterwards.

## Make your first map

Open your project in GitHub Copilot CLI and ask in plain words:

> Draw a floorplan of this codebase

Copilot scans the code, describes every part, file, and web request, builds the map, and opens it. Later, "update the floorplan" re-reads only what changed.

If your session runs where the background server can't stay open after the command ends, run the server yourself from the project folder:

```bash
node floorplan/serve.mjs
```

## Asking questions on the map

The map's Ask bar pipes prompts over `stdin` to a single `copilot` subprocess with:

- **Read-only tool restrictions:** `--available-tools=view,grep,glob --deny-tool=write --deny-tool=url --allow-tool=read`.
- **Disabled extensions & instructions:** `--disable-builtin-mcps --disable-mcp-server=computer-use --no-custom-instructions --no-ask-user --sync-session=off`.
- **Follow-ups:** resumed via `--resume=<sessionId>` captured from `session.start`.

The server uses whichever coding agent built the map, and falls back in order (`claude`, `codex`, `antigravity`, `opencode`, `pi`, `copilot`) if that CLI isn't installed. To force Copilot:

```bash
node floorplan/serve.mjs --engine copilot
```

If `copilot` is installed somewhere unusual, pass `--copilot /path/to/copilot` (or set `FLOORPLAN_COPILOT`). `--model <name>` picks the model.

**Two caveats to know:**
- **Local session state:** Copilot CLI stores session state locally under `~/.copilot/session-state/` (used by `--resume`).
- **User MCP servers:** Even though Floorplan blocks built-in MCPs and restricts tool calls, user-configured MCP servers in `~/.copilot/mcp-config.json` may still start in the background when `copilot` launches.

## What's different from Claude Code

- **No notes file.** In Claude Code, Floorplan can keep a short note in `CLAUDE.local.md`. Copilot shares `.github/copilot-instructions.md` and `AGENTS.md` with your team, so Floorplan leaves your project's notes alone.
- **No Claude app.** Publishing to the Claude app is a Claude feature. In Copilot the map opens in your browser, served from your computer.
- **Blueprint edits use copy-ready prompts.** Because Copilot CLI does not enforce a strict JSON Schema output mode for map edits, **Change** on the map is turned off for Copilot. Instead, use **"Fix with Copilot"**, **"Resolve with Copilot"**, and **"Build this with Copilot"** on a [blueprint](getting-started.md#plan-something-you-havent-built-yet) to copy ready-made requests straight into your Copilot session.

## Update or remove it

```bash
copilot plugin update floorplan@floorplan
```

```bash
copilot plugin uninstall floorplan@floorplan
```

Your maps stay in each project's `floorplan/` folder until you delete them.

## Trying a working copy

Point Copilot at your local clone instead of GitHub:

```bash
copilot plugin marketplace add /path/to/floorplan
copilot plugin install floorplan@floorplan
```

Re-run `copilot plugin update floorplan@floorplan` after editing the skill and start a new session.
