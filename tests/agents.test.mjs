// Which coding agent is running the skill (the Builder Agent), for every harness in the Agent Registry: the map
// remembers it in meta.agent, so its Ask bar and "Fix with …" prompts name the right one. Only Claude Code gets
// the CLAUDE.local.md note.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { lib, shopApp, run, readGraph, readJson, cleanup } from './helpers.mjs';

const { detectAgent, cliLabel } = await lib('agent.mjs');
const { ENGINE_ORDER, AGENTS: AGENT_REGISTRY, VIEWER_AGENTS, scrubAgentEnv, engineFlagNames } = await import(
  new URL('../skills/floorplan/assets/agents.mjs', import.meta.url)
);

test('Codex is recognised by the variables it sets for every command', () => {
  assert.equal(detectAgent({}, { CODEX_THREAD_ID: 'abc' }), 'codex');
  assert.equal(detectAgent({}, { CODEX_SESSION_ID: 'abc' }), 'codex');
  assert.equal(detectAgent({}, { CLAUDECODE: '1', CODEX_THREAD_ID: 'abc' }), 'codex');
  assert.equal(detectAgent({}, {}), 'claude');
  assert.equal(detectAgent({}, { CLAUDECODE: '1' }), 'claude');
});

test('--agent and FLOORPLAN_AGENT override the guess, and nonsense is ignored', () => {
  assert.equal(detectAgent({ agent: 'codex' }, {}), 'codex');
  assert.equal(detectAgent({ agent: 'Claude' }, { CODEX_THREAD_ID: 'abc' }), 'claude');
  assert.equal(detectAgent({}, { FLOORPLAN_AGENT: 'codex' }), 'codex');
  assert.equal(detectAgent({ agent: 'gpt' }, { CODEX_THREAD_ID: 'abc' }), 'codex');
});

test('a map built under Codex records it, and leaves the project notes alone', () => {
  const root = shopApp();
  try {
    run('scan.mjs', root);
    const out = run('build.mjs', root, '--agent', 'codex');
    assert.equal(readGraph(root).meta.agent, 'codex');
    assert.match(out, /AGENT {2}Codex/);
    assert.ok(!fs.existsSync(path.join(root, 'CLAUDE.local.md')), 'no CLAUDE.local.md');
    assert.ok(!fs.existsSync(path.join(root, 'AGENTS.md')), 'no AGENTS.md');
  } finally { cleanup(root); }
});

test('a map built under Claude Code records it, and adds the CLAUDE.local.md note only when asked', () => {
  const root = shopApp();
  const notes = path.join(root, 'CLAUDE.local.md');
  try {
    run('scan.mjs', root);
    assert.match(run('build.mjs', root, '--agent', 'claude'), /CLAUDE\.LOCAL\.MD {2}not added/);
    assert.equal(readGraph(root).meta.agent, 'claude');
    assert.ok(!fs.existsSync(notes), 'no CLAUDE.local.md until the user says yes');
    run('build.mjs', root, '--agent', 'claude', '--claude-md');
    assert.match(fs.readFileSync(notes, 'utf8'), /floorplan\/query\.mjs/);
  } finally { cleanup(root); }
});

test('a CLAUDE.local.md note that already exists is kept current, and the opt-out marker still wins', () => {
  const root = shopApp();
  const notes = path.join(root, 'CLAUDE.local.md');
  try {
    run('scan.mjs', root);
    fs.writeFileSync(notes, 'my notes\n\n<!-- floorplan:start -->\nold\n<!-- floorplan:end -->\n');
    run('build.mjs', root, '--agent', 'claude');
    const text = fs.readFileSync(notes, 'utf8');
    assert.match(text, /^my notes/);
    assert.match(text, /floorplan\/query\.mjs/);
    assert.doesNotMatch(text, /\nold\n/);
    fs.writeFileSync(notes, 'my notes\n<!-- floorplan:off -->\n');
    assert.match(run('build.mjs', root, '--agent', 'claude', '--claude-md'), /CLAUDE\.LOCAL\.MD {2}skipped \(opted out\)/);
    assert.equal(fs.readFileSync(notes, 'utf8'), 'my notes\n<!-- floorplan:off -->\n');
  } finally { cleanup(root); }
});

test('the copy for the Claude app always says Claude, whoever built the map', () => {
  const root = shopApp();
  try {
    run('scan.mjs', root);
    run('build.mjs', root, '--agent', 'codex', '--artifact', '--no-claude-md');
    const html = fs.readFileSync(path.join(root, 'floorplan', 'artifact.html'), 'utf8');
    assert.match(html, /"agent":"claude"/);
    assert.equal(readJson(path.join(root, 'floorplan', 'graph.json')).meta.agent, 'codex');
  } finally { cleanup(root); }
});

test("open.mjs names the program that answers questions, even when another one answers to the claude command (#95)", () => {
  assert.equal(cliLabel('claude', '2.0.14 (Claude Code)'), 'the Claude Code CLI');
  assert.equal(cliLabel('claude', ''), 'the Claude Code CLI');
  assert.equal(cliLabel('codex', 'codex-cli 0.46.0'), 'Codex');
  // a wrapper installed as `claude` says what it is in its --version
  assert.equal(cliLabel('claude', 'devin 3000.11.238'), 'devin, found as the claude command');
  assert.equal(cliLabel('codex', 'othertool v1.2.0'), 'othertool, found as the codex command');
  // text that isn't a program and its version leaves the usual name
  assert.equal(cliLabel('claude', 'unknown'), 'the Claude Code CLI');
});

test('VIEWER_AGENTS exposes only viewer-safe display fields without binary or env metadata', () => {
  assert.deepEqual(Object.keys(VIEWER_AGENTS), Object.keys(AGENT_REGISTRY));
  for (const entry of Object.values(VIEWER_AGENTS)) {
    assert.deepEqual(Object.keys(entry).sort(), ['app', 'cli', 'docs', 'id', 'name', 'signIn']);
  }
});

test('engineFlagNames lists engine, model, and all registered engine flags', () => {
  assert.deepEqual(engineFlagNames(), ['engine', 'model', ...ENGINE_ORDER, 'agy']);
});

test('scrubAgentEnv strips nested session vars for all six harnesses while preserving auth and config dirs', () => {
  const dirty = {
    PATH: '/usr/bin',
    CLAUDECODE: '1',
    CLAUDE_CODE_SESSION_ID: 's1',
    CLAUDECODE_ENTRYPOINT: 'cli',
    CODEX_THREAD_ID: 't1',
    CODEX_SANDBOX: '1',
    OPENCODE: '1',
    OPENCODE_SESSION_ID: 'o1',
    OPENCODE_CONFIG: '/tmp/oc',
    OPENCODE_PTY_ID: 'p1',
    PI_SESSION_ID: 'pi1',
    PI_CODING_AGENT: '1',
    PI_CODING_AGENT_DIR: '/home/user/.pi/agent',
    PI_OFFLINE: '1',
    ANTIGRAVITY_AGENT: '1',
    ANTIGRAVITY_CONVERSATION_ID: 'c1',
    ANTIGRAVITY_ADC_AUTH: '/tmp/adc.json',
    ANTIGRAVITY_PYTHON: '/usr/bin/python3',
    COPILOT_CLI: '1',
    COPILOT_ALLOW_ALL: '1',
    COPILOT_GITHUB_TOKEN: 'gho_123',
    GH_TOKEN: 'ghp_123',
    GITHUB_TOKEN: 'ghs_123',
    COPILOT_HOME: '/home/user/.copilot',
    COPILOT_CACHE_HOME: '/home/user/.cache/copilot',
    AGENT: 'codex',
    AI_AGENT: 'pi',
  };
  const clean = scrubAgentEnv(dirty);
  assert.equal(clean.PATH, '/usr/bin');
  assert.equal(clean.PI_CODING_AGENT_DIR, '/home/user/.pi/agent');
  assert.equal(clean.PI_OFFLINE, '1');
  assert.equal(clean.ANTIGRAVITY_ADC_AUTH, '/tmp/adc.json');
  assert.equal(clean.ANTIGRAVITY_PYTHON, '/usr/bin/python3');
  assert.equal(clean.COPILOT_GITHUB_TOKEN, 'gho_123');
  assert.equal(clean.GH_TOKEN, 'ghp_123');
  assert.equal(clean.GITHUB_TOKEN, 'ghs_123');
  assert.equal(clean.COPILOT_HOME, '/home/user/.copilot');
  assert.equal(clean.COPILOT_CACHE_HOME, '/home/user/.cache/copilot');
  for (const removed of [
    'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDECODE_ENTRYPOINT',
    'CODEX_THREAD_ID', 'CODEX_SANDBOX',
    'OPENCODE', 'OPENCODE_SESSION_ID', 'OPENCODE_CONFIG', 'OPENCODE_PTY_ID',
    'PI_SESSION_ID', 'PI_CODING_AGENT',
    'ANTIGRAVITY_AGENT', 'ANTIGRAVITY_CONVERSATION_ID',
    'COPILOT_CLI', 'COPILOT_ALLOW_ALL',
    'AGENT', 'AI_AGENT',
  ]) {
    assert.equal(clean[removed], undefined, `${removed} should be scrubbed`);
  }
});

test("'files' Tool Mode instructions inline a capped overview, forbid generated map artifacts, and include blueprint hints", async () => {
  const vm = await import('node:vm');
  const src = fs.readFileSync(new URL('../skills/floorplan/assets/graph-query.js', import.meta.url), 'utf8');
  const gq = vm.runInNewContext(`${src}; ({ floorplanAskInstructions, floorplanFlowInstructions, floorplanChangeInstructions })`);
  const nodes = Array.from({ length: 120 }, (_, i) => ({
    id: `mod${i}`, label: `Module ${i} with a descriptive summary`, kind: 'service',
    parent: i < 10 ? null : `mod${i % 10}`, summary: 'Handles domain processing and validation steps.',
  }));
  const bigGraph = {
    project: { name: 'BigShop', summary: 'A large monorepo.' },
    nodes,
    files: [{ p: 'src/index.js', n: 'mod0', name: 'Entry', d: 'Starts the app.', loc: 20 }],
    routes: [{ m: 'GET', p: '/health', f: 'src/index.js', name: 'Health', d: 'Checks status.', h: 'health', l: 1 }],
    links: [],
    flows: Array.from({ length: 20 }, (_, i) => ({
      title: `Flow ${i}`, steps: Array.from({ length: 6 }, (_, j) => ({ ref: `n:mod${j}`, note: `Step ${j} performs work across the service.` })),
    })),
    recent: {
      tasks: Array.from({ length: 8 }, (_, i) => ({ title: `Task ${i}`, request: `Request ${i}`, summary: 'Long summary '.repeat(20) })),
      items: Array.from({ length: 40 }, (_, i) => ({ task: i % 8, id: `n:mod${i}`, note: 'Changed for feature.' })),
    },
    meta: { blueprint: { source: 'docs/prd.md' } },
  };
  const askText = gq.floorplanAskInstructions(bigGraph, 'files');
  const flowText = gq.floorplanFlowInstructions(bigGraph, 'files');
  const changeText = gq.floorplanChangeInstructions(bigGraph, 'files');
  for (const txt of [askText, flowText]) {
    assert.match(txt, /BigShop/);
    assert.match(txt, /floorplan\/index\.html/);
    assert.match(txt, /floorplan\/serve\.mjs/);
    assert.match(txt, /floorplan\/page-safety\.mjs/);
    assert.match(txt, /floorplan\/\.cache\//);
    assert.doesNotMatch(txt, /node floorplan\/query\.mjs/);
    const snapMatch = /Map overview snapshot[^\n]*:\n(\{[^\n]+\})/.exec(txt);
    assert.ok(snapMatch, 'includes serialized overview snapshot');
    assert.ok(Buffer.byteLength(snapMatch[1], 'utf8') <= 12288, `snapshot must be <= 12288 bytes, got ${Buffer.byteLength(snapMatch[1], 'utf8')}`);
    assert.match(snapMatch[1], /truncated/);
  }
  assert.match(askText, /floorplan\/plan\.json/);
  assert.match(askText, /docs\/prd\.md/);
  assert.match(changeText, /floorplan\/plan\.json/);
  assert.doesNotMatch(changeText, /node floorplan\/query\.mjs/);
});

test('Antigravity is detected with precedence over CLAUDECODE, labels wrappers, and builds without touching GEMINI.md', () => {
  assert.equal(detectAgent({}, { ANTIGRAVITY_AGENT: '1' }), 'antigravity');
  assert.equal(detectAgent({}, { CLAUDECODE: '1', ANTIGRAVITY_CONVERSATION_ID: 'conv-1' }), 'antigravity');
  assert.equal(cliLabel('antigravity', '1.5.31'), 'the Antigravity CLI (agy)');
  assert.equal(cliLabel('antigravity', 'agy 1.5.31'), 'the Antigravity CLI (agy)');
  assert.equal(cliLabel('antigravity', 'othertool 1.0.0'), 'othertool, found as the agy command');

  const root = shopApp();
  try {
    run('scan.mjs', root);
    const out = run('build.mjs', root, '--agent', 'antigravity');
    assert.equal(readGraph(root).meta.agent, 'antigravity');
    assert.match(out, /AGENT {2}Antigravity/);
    assert.ok(!fs.existsSync(path.join(root, 'CLAUDE.local.md')), 'no CLAUDE.local.md');
    assert.ok(!fs.existsSync(path.join(root, 'GEMINI.md')), 'no GEMINI.md');
  } finally { cleanup(root); }
});

test('OpenCode is detected with precedence over CLAUDECODE and Antigravity, labels wrappers, and builds cleanly', () => {
  assert.equal(detectAgent({}, { OPENCODE: '1' }), 'opencode');
  assert.equal(detectAgent({}, { OPENCODE_SESSION_ID: 'ses_1' }), 'opencode');
  assert.equal(detectAgent({}, { CLAUDECODE: '1', ANTIGRAVITY_AGENT: '1', AI_AGENT: 'opencode' }), 'opencode');
  assert.equal(cliLabel('opencode', 'opencode v2.5.1'), 'OpenCode');
  assert.equal(cliLabel('opencode', 'wrapper 1.0.0'), 'wrapper, found as the opencode command');

  const root = shopApp();
  try {
    run('scan.mjs', root);
    const out = run('build.mjs', root, '--agent', 'opencode');
    assert.equal(readGraph(root).meta.agent, 'opencode');
    assert.match(out, /AGENT {2}OpenCode/);
    assert.ok(!fs.existsSync(path.join(root, 'CLAUDE.local.md')), 'no CLAUDE.local.md');
    assert.ok(!fs.existsSync(path.join(root, 'AGENTS.md')), 'no AGENTS.md');
  } finally { cleanup(root); }
});

test('Pi is detected with precedence over CLAUDECODE and Antigravity, labels wrappers, and builds cleanly', () => {
  assert.equal(detectAgent({}, { PI_CODING_AGENT: '1' }), 'pi');
  assert.equal(detectAgent({}, { PI_SESSION_ID: 'pi_1' }), 'pi');
  assert.equal(detectAgent({}, { CLAUDECODE: '1', ANTIGRAVITY_AGENT: '1', AI_AGENT: 'pi' }), 'pi');
  assert.equal(cliLabel('pi', '1.10.0'), 'Pi');
  assert.equal(cliLabel('pi', 'pi 1.10.0'), 'Pi');
  assert.equal(cliLabel('pi', 'othertool 1.0.0'), 'othertool, found as the pi command');

  const root = shopApp();
  try {
    run('scan.mjs', root);
    const out = run('build.mjs', root, '--agent', 'pi');
    assert.equal(readGraph(root).meta.agent, 'pi');
    assert.match(out, /AGENT {2}Pi/);
    assert.ok(!fs.existsSync(path.join(root, 'CLAUDE.local.md')), 'no CLAUDE.local.md');
    assert.ok(!fs.existsSync(path.join(root, 'AGENTS.md')), 'no AGENTS.md');
  } finally { cleanup(root); }
});

test('Copilot is detected with full 6-harness precedence, labels wrappers, and leaves copilot-instructions.md untouched', () => {
  assert.equal(detectAgent({}, { COPILOT_CLI: '1' }), 'copilot');
  assert.equal(detectAgent({}, { CLAUDECODE: '1', ANTIGRAVITY_AGENT: '1', COPILOT_CLI: '1' }), 'copilot');
  // Full tie-break precedence: codex > opencode > pi > copilot > antigravity > claude
  assert.equal(detectAgent({}, { CODEX_THREAD_ID: '1', OPENCODE: '1', PI_CODING_AGENT: '1', COPILOT_CLI: '1', ANTIGRAVITY_AGENT: '1' }), 'codex');
  assert.equal(detectAgent({}, { OPENCODE: '1', PI_CODING_AGENT: '1', COPILOT_CLI: '1', ANTIGRAVITY_AGENT: '1' }), 'opencode');
  assert.equal(detectAgent({}, { PI_CODING_AGENT: '1', COPILOT_CLI: '1', ANTIGRAVITY_AGENT: '1' }), 'pi');
  assert.equal(cliLabel('copilot', 'GitHub Copilot CLI 1.0.121.'), 'GitHub Copilot CLI');
  assert.equal(cliLabel('copilot', 'othertool 1.0.0'), 'othertool, found as the copilot command');

  const root = shopApp();
  try {
    run('scan.mjs', root);
    const out = run('build.mjs', root, '--agent', 'copilot');
    assert.equal(readGraph(root).meta.agent, 'copilot');
    assert.match(out, /AGENT {2}GitHub Copilot/);
    assert.ok(!fs.existsSync(path.join(root, 'CLAUDE.local.md')), 'no CLAUDE.local.md');
    assert.ok(!fs.existsSync(path.join(root, '.github', 'copilot-instructions.md')), 'no copilot-instructions.md');
  } finally { cleanup(root); }
});
