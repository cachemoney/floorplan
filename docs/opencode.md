# Floorplan in OpenCode

Floorplan works in [OpenCode](https://opencode.ai/docs) using the same canonical skill, scripts, and map as Claude Code and Codex, on your own configured OpenCode provider and sign-in. *(This multi-harness fork lives at [`cachemoney/floorplan`](https://github.com/cachemoney/floorplan), built on upstream [`haydenschmitty/floorplan`](https://github.com/haydenschmitty/floorplan).)*

## What you need

- [OpenCode](https://opencode.ai/docs) (`opencode` CLI), signed in (`opencode auth login` or provider key).
- [Node.js](https://nodejs.org) 18 or newer.

## Install

Floorplan installs in OpenCode as a **Skill-Only Install** (no OpenCode JS/TS plugin or duplicate symlinks needed). Either install via `skills`:

```bash
npx skills add cachemoney/floorplan
```

or copy `skills/floorplan` from a clone into `~/.agents/skills/floorplan` (or `~/.config/opencode/skills/floorplan`):

```bash
git clone --depth 1 https://github.com/cachemoney/floorplan /tmp/floorplan-src
mkdir -p ~/.agents/skills && cp -R /tmp/floorplan-src/skills/floorplan ~/.agents/skills/floorplan
```

To verify your copied skill against the release fingerprints:

```bash
node /tmp/floorplan-src/tools/checksums.mjs --check ~/.agents/skills/floorplan --skill
```

Start a new OpenCode session afterwards.

## Make your first map

Open your project in OpenCode and ask in plain words:

> Draw a floorplan of this codebase

OpenCode scans the code, describes every part, file, and web request (splitting worksheets across parallel `general` subagents when available—never read-only `explore` subagents), builds the map, and opens it. Later, "update the floorplan" re-reads only what changed.

If your session runs where the background server can't stay open after the command ends, run the server yourself from the project folder:

```bash
node floorplan/serve.mjs
```

## Asking questions on the map

The map's Ask bar runs `opencode run --standalone --format json --archived --agent floorplan_ask` with an injected `OPENCODE_CONFIG_CONTENT` defining a locked-down `floorplan_ask` primary agent:

- Default permission is `deny`.
- File reads (`read`), `grep`, and `glob` are allowed on project files, while generated map artifacts (`floorplan/index.html`, `floorplan/serve.mjs`, `floorplan/page-safety.mjs`, `floorplan/.cache/**`) are denied.
- Shell access (`bash` / `shell`) is denied for everything except `node floorplan/query.mjs *`.
- `mcp.use`, `skill.use`, `plugin.use`, and `websearch.use` are denied.
- Follow-ups resume cleanly via `--archived --session <id>` without cluttering your active session list.

The server uses whichever coding agent built the map, and falls back in order (`claude`, `codex`, `antigravity`, `opencode`, `pi`, `copilot`) if that CLI isn't installed. To force OpenCode:

```bash
node floorplan/serve.mjs --engine opencode
```

If `opencode` is installed somewhere unusual, pass `--opencode /path/to/opencode` (or set `FLOORPLAN_OPENCODE`). `--model <provider/model>` picks the model.

## What's different from Claude Code

- **No notes file.** In Claude Code, Floorplan can keep a short note in `CLAUDE.local.md`. OpenCode shares `AGENTS.md` with your team, so Floorplan leaves your project's notes alone.
- **No Claude app.** Publishing to the Claude app is a Claude feature. In OpenCode the map opens in your browser, served from your computer.
- **Blueprint edits use copy-ready prompts.** Because OpenCode does not enforce a strict JSON Schema output mode for map edits, **Change** on the map is turned off for OpenCode. Instead, use **"Fix with OpenCode"**, **"Resolve with OpenCode"**, and **"Build this with OpenCode"** on a [blueprint](getting-started.md#plan-something-you-havent-built-yet) to copy ready-made requests straight into your OpenCode session.

## Update or remove it

Re-run `npx skills add cachemoney/floorplan` (or re-copy `skills/floorplan/`) to update, or delete `~/.agents/skills/floorplan` (or `~/.config/opencode/skills/floorplan`) to remove it. Your maps stay in each project's `floorplan/` folder until you delete them.

## Trying a working copy

Copy or symlink your local `skills/floorplan` folder into `~/.agents/skills/floorplan` (or `~/.config/opencode/skills/floorplan`) and start a new OpenCode session.
