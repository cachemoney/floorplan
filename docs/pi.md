# Floorplan in Pi

Floorplan works in [Pi](https://pi.dev) using the same canonical skill, scripts, and map as Claude Code and Codex, on your own configured Pi provider and sign-in. *(This multi-harness fork lives at [`cachemoney/floorplan`](https://github.com/cachemoney/floorplan), built on upstream [`haydenschmitty/floorplan`](https://github.com/haydenschmitty/floorplan).)*

## What you need

- [Pi](https://pi.dev) (`pi` CLI), signed in (`/login` or provider API key).
- [Node.js](https://nodejs.org) 18 or newer.

## Install

Install Floorplan as a Pi package from GitHub:

```bash
pi install git:github.com/cachemoney/floorplan
```

(Pass `-l` for a project-local install.) Start a new Pi session afterwards.

## Make your first map

Open your project in Pi and ask in plain words:

> Draw a floorplan of this codebase

Pi scans the code, describes every part, file, and web request sequentially (Pi has no subagents), builds the map, and opens it. Later, "update the floorplan" re-reads only what changed.

If your session runs where the background server can't stay open after the command ends, run the server yourself from the project folder:

```bash
node floorplan/serve.mjs
```

## Asking questions on the map

The map's Ask bar runs `pi -p --mode json --no-session` with:

- **Ephemeral runs:** `--no-session` writes zero session files to disk; follow-up questions carry the last four turns through the map server instead.
- **Read-only tools only:** `--tools read,grep,find,ls` (no `bash`), plus an inlined map overview snapshot and instructions forbidding reads of generated map HTML/server/cache files.
- **Isolated context:** `--no-extensions --no-mcp --no-skills --no-prompt-templates --no-themes --no-context-files --no-approve`.

The server uses whichever coding agent built the map, and falls back in order (`claude`, `codex`, `antigravity`, `opencode`, `pi`, `copilot`) if that CLI isn't installed. To force Pi:

```bash
node floorplan/serve.mjs --engine pi
```

It finds `pi` on PATH or under `$PI_CODING_AGENT_DIR/bin/pi` (defaulting to `~/.pi/agent`). If yours is somewhere else, pass `--pi /path/to/pi` (or set `FLOORPLAN_PI`). `--model <provider/id>` picks the model.

## What's different from Claude Code

- **No notes file.** In Claude Code, Floorplan can keep a short note in `CLAUDE.local.md`. Pi shares `AGENTS.md` with your team, so Floorplan leaves your project's notes alone.
- **No Claude app.** Publishing to the Claude app is a Claude feature. In Pi the map opens in your browser, served from your computer.
- **Blueprint edits use copy-ready prompts.** Because Pi does not enforce a strict JSON Schema output mode for map edits, **Change** on the map is turned off for Pi. Instead, use **"Fix with Pi"**, **"Resolve with Pi"**, and **"Build this with Pi"** on a [blueprint](getting-started.md#plan-something-you-havent-built-yet) to copy ready-made requests straight into your Pi session.

## Update or remove it

```bash
pi update git:github.com/cachemoney/floorplan
```

```bash
pi remove git:github.com/cachemoney/floorplan
```

Your maps stay in each project's `floorplan/` folder until you delete them.

## Trying a working copy

Install your local clone directly with Pi:

```bash
pi install /path/to/floorplan
```

Start a new Pi session after editing the skill.
