# Floorplan in Antigravity

Floorplan works in [Google Antigravity](https://antigravity.google/docs) using the same canonical skill, scripts, and map as Claude Code and Codex, on your own Antigravity account. *(This multi-harness fork lives at [`cachemoney/floorplan`](https://github.com/cachemoney/floorplan), built on upstream [`haydenschmitty/floorplan`](https://github.com/haydenschmitty/floorplan).)*

## What you need

- Antigravity (`agy` CLI or the Antigravity app), signed in (`agy login` or via the app).
- [Node.js](https://nodejs.org) 18 or newer.

## Install

Install directly from this repository with `agy`:

```bash
agy plugin install https://github.com/cachemoney/floorplan
```

Start a new Antigravity session after installing so the skill and suggested prompts load.

## Make your first map

Open your project in Antigravity and ask in plain words:

> Draw a floorplan of this codebase

You can also pick one of the plugin's suggested prompts or run the skill directly. Antigravity scans the code, describes every part, file, and web request (splitting worksheets across parallel editable subagents on larger projects), builds the map, and opens it. Later, "update the floorplan" re-reads only what changed.

If your session runs in a restricted environment where the background server can't stay open after the command ends, run the server yourself from the project folder:

```bash
node floorplan/serve.mjs
```

## Asking questions on the map

The map's Ask bar runs your own Antigravity CLI (`agy`) headlessly in plan mode with a static read-only settings file (`floorplan/.cache/antigravity-settings.json`) that allows file reads (`read_file(*)`) while blocking file writes (`write_file(*)`), shell commands (`command(*)`), MCP tool calls (`mcp(*)`), URL access, and reads of the map's own generated HTML/server/cache files. Follow-up questions stay on the same conversation thread (`--conversation <id>`).

The server uses whichever coding agent built the map, and falls back in order (`claude`, `codex`, `antigravity`, `opencode`, `pi`, `copilot`) if that CLI isn't installed. To force Antigravity:

```bash
node floorplan/serve.mjs --engine antigravity
```

It finds `agy` on your PATH (or `~/.local/bin/agy` on Unix, `%LOCALAPPDATA%\agy\bin\agy.exe` on Windows). If yours is somewhere else, pass `--antigravity /path/to/agy` or `--agy /path/to/agy` (or set `FLOORPLAN_ANTIGRAVITY` / `FLOORPLAN_AGY`). `--model <name>` picks the model; otherwise your Antigravity defaults apply.

**Two caveats to know:**
- **Local conversation storage:** Antigravity has no `--ephemeral` mode for headless `-p` runs, so each question asked on the map is saved in Antigravity's local SQLite conversation store on your machine.
- **MCP tool descriptions in context:** Even though Floorplan's read-only settings block every `mcp(*)` call, any MCP servers configured in your Antigravity setup still load their tool descriptions into prompt context.

## What's different from Claude Code

- **No notes file.** In Claude Code, Floorplan can keep a short note in `CLAUDE.local.md` (personal and never committed, and only if you say yes). Antigravity has no personal, uncommitted notes file (`GEMINI.md` is shared with your team), so Floorplan leaves your project's notes alone.
- **No Claude app.** Publishing the map to the Claude app is a Claude feature. In Antigravity the map opens in your browser, served from your computer.
- **Blueprint Change is supported.** Just like Claude Code and Codex, Antigravity supports **"Fix with Antigravity"**, **"Build this with Antigravity"**, and the Ask bar's **Change** switch on a [blueprint](getting-started.md#plan-something-you-havent-built-yet) (with automatic single-retry validation and **Undo**).

## Update or remove it

Re-run the install command to update to the latest version, or uninstall with:

```bash
agy plugin uninstall floorplan
```

Your maps stay in each project's `floorplan/` folder until you delete them.

## Trying a working copy

Point Antigravity at your local clone instead of GitHub:

```bash
agy plugin install /path/to/floorplan
```

After editing the plugin, re-run `agy plugin install /path/to/floorplan` and start a new session.
