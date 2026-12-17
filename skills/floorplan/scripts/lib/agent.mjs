// Which coding agent is running the skill (Builder Agent). The map records it in meta.agent, so its Ask bar
// and prompts name the right harness, and serve.mjs prefers the same Ask Engine.
// --agent <name> (or FLOORPLAN_AGENT) decides; otherwise each agent is recognised by specific environment
// variables, unattended mode implies "none", and anything else defaults to "claude".
import { isUnattended } from './common.mjs';
import { AGENTS as AGENT_REGISTRY, cliLabel } from '../../assets/agents.mjs';

export { cliLabel };
export const AGENTS = Object.keys(AGENT_REGISTRY);

const DETECT = {
  codex: (env) => !!(env.CODEX_THREAD_ID || env.CODEX_SESSION_ID),
  opencode: (env) => !!(env.OPENCODE || env.OPENCODE_SESSION_ID || env.AI_AGENT === 'opencode'),
  pi: (env) => !!(env.PI_CODING_AGENT || env.PI_SESSION_ID || env.AI_AGENT === 'pi'),
  copilot: (env) => !!env.COPILOT_CLI,
  antigravity: (env) => !!(env.ANTIGRAVITY_AGENT || env.ANTIGRAVITY_CONVERSATION_ID),
};
const DETECT_ORDER = ['codex', 'opencode', 'pi', 'copilot', 'antigravity'];

export function detectAgent(args = {}, env = process.env) {
  const v = String(args.agent || env.FLOORPLAN_AGENT || '').toLowerCase();
  if (AGENTS.includes(v)) return v;
  if (isUnattended(env)) return 'none';
  return DETECT_ORDER.find((a) => DETECT[a]?.(env)) || 'claude';
}
