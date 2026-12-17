// Pure-data Agent Registry shared by Builder Agent detection, map builds, open.mjs,
// serve.mjs, and the interactive viewer. Zero Node imports: safe to copy alongside the map.

export const ENGINE_ORDER = ['claude', 'codex', 'antigravity', 'opencode', 'pi', 'copilot'];

export const AGENTS = {
  claude: {
    id: 'claude',
    name: 'Claude',
    app: 'Claude Code',
    cli: 'the Claude Code CLI',
    bin: 'claude',
    cliFlagAliases: [],
    versionPattern: /claude/i,
    docs: 'https://docs.claude.com/en/docs/claude-code/overview',
    signIn: 'Run <code>claude</code> in a terminal once to sign in, then ask again.',
    scrubEnv: [
      /^CLAUDE_?CODE_(SESSION|ENTRYPOINT|CHILD|MESSAGING|HOST|SDK)/,
      /^CLAUDECODE$/,
    ],
  },
  codex: {
    id: 'codex',
    name: 'Codex',
    app: 'Codex',
    cli: 'Codex',
    bin: 'codex',
    cliFlagAliases: [],
    versionPattern: /codex/i,
    docs: 'https://developers.openai.com/codex',
    signIn: 'Open the Codex app (or run <code>codex login</code> in a terminal) to sign in, then ask again.',
    scrubEnv: [
      /^CODEX_(THREAD_ID|SESSION_ID|TOOL_CALL_ID|CI$|SANDBOX)/,
    ],
  },
  antigravity: {
    id: 'antigravity',
    name: 'Antigravity',
    app: 'Antigravity',
    cli: 'the Antigravity CLI (agy)',
    bin: 'agy',
    cliFlagAliases: ['agy'],
    versionPattern: /antigravity|agy/i,
    docs: 'https://antigravity.google/docs',
    signIn: 'Run <code>agy login</code> in a terminal (or sign in via the Antigravity app), then ask again.',
    scrubEnv: [
      /^ANTIGRAVITY_(AGENT|CONVERSATION_ID|ROOT_CONVERSATION_ID|TRAJECTORY_ID|LS_ADDRESS|LS_VERSION|CSRF_TOKEN|PROJECT_ID|APP_DATA_DIR|AGENTAPI_EXE|SOURCE_METADATA)$/,
    ],
  },
  opencode: {
    id: 'opencode',
    name: 'OpenCode',
    app: 'OpenCode',
    cli: 'OpenCode',
    bin: 'opencode',
    cliFlagAliases: [],
    versionPattern: /opencode/i,
    docs: 'https://opencode.ai/docs',
    signIn: 'Run <code>opencode auth login</code> in a terminal to sign in, then ask again.',
    scrubEnv: [
      /^OPENCODE$/,
      /^OPENCODE_SESSION_ID$/,
      /^OPENCODE_PASSWORD$/,
      /^OPENCODE_SERVER_PASSWORD$/,
      /^OPENCODE_CONFIG/,
      /^OPENCODE_CLIENT$/,
      /^OPENCODE_PTY_/,
    ],
  },
  pi: {
    id: 'pi',
    name: 'Pi',
    app: 'Pi',
    cli: 'Pi',
    bin: 'pi',
    cliFlagAliases: [],
    versionPattern: /\bpi\b|^\d+\.\d+\.\d+/i,
    docs: 'https://pi.dev',
    signIn: 'Run <code>pi</code> in a terminal (or use <code>/login</code>) to sign in, then ask again.',
    scrubEnv: [
      /^PI_SESSION_ID$/,
      /^PI_SESSION_FILE$/,
      /^PI_PROVIDER$/,
      /^PI_MODEL$/,
      /^PI_REASONING_LEVEL$/,
      /^PI_CODING_AGENT$/,
    ],
  },
  copilot: {
    id: 'copilot',
    name: 'Copilot',
    app: 'GitHub Copilot',
    cli: 'GitHub Copilot CLI',
    bin: 'copilot',
    cliFlagAliases: [],
    versionPattern: /copilot/i,
    docs: 'https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli',
    signIn: 'Run <code>copilot</code> in a terminal (or set <code>COPILOT_GITHUB_TOKEN</code>) to sign in, then ask again.',
    scrubEnv: [
      /^COPILOT_(CLI|ALLOW_ALL|ASSISTED_APPROVAL|PLAN_THEN_AUTOPILOT)$/,
    ],
  },
  none: {
    id: 'none',
    name: 'AI',
    app: 'your AI coding agent',
    cli: 'a supported coding agent CLI',
    bin: null,
    cliFlagAliases: [],
    versionPattern: null,
    docs: 'https://github.com/cachemoney/floorplan#install',
    signIn: 'Sign in to it in a terminal, then ask again.',
    scrubEnv: [],
  },
};

/** Viewer-safe projection stripped of internal binary, alias, and env-scrubbing metadata. */
export const VIEWER_AGENTS = Object.fromEntries(
  Object.entries(AGENTS).map(([id, { name, app, cli, docs, signIn }]) => [
    id,
    { id, name, app, cli, docs, signIn },
  ])
);

const ALL_SCRUB_PATTERNS = [
  ...AGENTS.claude.scrubEnv,
  ...AGENTS.codex.scrubEnv,
  // Planned harness nested-session/override vars (user auth/config dirs preserved explicitly)
  /^OPENCODE$/,
  /^OPENCODE_SESSION_ID$/,
  /^OPENCODE_PASSWORD$/,
  /^OPENCODE_SERVER_PASSWORD$/,
  /^OPENCODE_CONFIG/,
  /^OPENCODE_CLIENT$/,
  /^OPENCODE_PTY_/,
  /^PI_SESSION_ID$/,
  /^PI_SESSION_FILE$/,
  /^PI_PROVIDER$/,
  /^PI_MODEL$/,
  /^PI_REASONING_LEVEL$/,
  /^PI_CODING_AGENT$/,
  /^ANTIGRAVITY_(AGENT|CONVERSATION_ID|ROOT_CONVERSATION_ID|TRAJECTORY_ID|LS_ADDRESS|LS_VERSION|CSRF_TOKEN|PROJECT_ID|APP_DATA_DIR|AGENTAPI_EXE|SOURCE_METADATA)$/,
  /^COPILOT_(CLI|ALLOW_ALL|ASSISTED_APPROVAL|PLAN_THEN_AUTOPILOT)$/,
  /^AGENT$/,
  /^AI_AGENT$/,
];

/**
 * Display name for the CLI answering questions on the map: its usual name, or, when --version
 * names another program (a wrapper under the same command name), that program.
 */
export function cliLabel(engine, version = '') {
  const meta = AGENTS[engine] || AGENTS.claude;
  const v = String(version || '').trim();
  const named = /^([A-Za-z][\w.-]{0,40})\s+v?\d/.exec(v)?.[1];
  if (!named || (meta.versionPattern && meta.versionPattern.test(v))) return meta.cli;
  return `${named}, found as the ${meta.bin} command`;
}

/**
 * Returns a copy of `env` with nested coding-agent session and override variables removed
 * while preserving user authentication tokens and config directory overrides.
 */
export function scrubAgentEnv(env = process.env) {
  const out = { ...env };
  const patterns = [
    ...Object.values(AGENTS).flatMap((a) => a.scrubEnv || []),
    ...ALL_SCRUB_PATTERNS,
  ];
  for (const key of Object.keys(out)) {
    if (patterns.some((re) => re.test(key))) delete out[key];
  }
  return out;
}

/** CLI flags forwarded by open.mjs to serve.mjs for engine selection and binary overrides. */
export function engineFlagNames() {
  const aliases = ENGINE_ORDER.flatMap((id) => AGENTS[id]?.cliFlagAliases || []);
  return [...new Set(['engine', 'model', ...ENGINE_ORDER, ...aliases])];
}
