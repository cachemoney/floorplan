// Asking questions on the map: serve.mjs runs the Claude Code CLI or Codex on the person's own sign-in,
// read-only, and turns their event stream into progress lines and an answer board. Stand-in CLIs
// (fixtures/fake-cli) record what they were given, so these run without either one installed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { REPO, shopApp, run, cleanup, noClis } from './helpers.mjs';

const FAKE = path.join(REPO, 'tests', 'fixtures', 'fake-cli');
let root;
const servers = [];

/** Starts the map's server with these environment overrides; returns { base, token, page, log }. */
async function serve(env) {
  const log = path.join(root, `fake-${servers.length}.log`);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const server = spawn(process.execPath, [path.join(root, 'floorplan', 'serve.mjs'), '--port', String(port), '--no-open'], {
    cwd: root, env: { ...process.env, FLOORPLAN_NO_PROMPTS: '1', FAKE_LOG: log, ...noClis(root, env) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  servers.push(server);
  const base = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`server didn't start: ${out}`)), 20000);
    server.stdout.on('data', (d) => { out += d; const m = /Floorplan: (http:\/\/\S+)/.exec(out); if (m) { clearTimeout(timer); resolve(m[1]); } });
    server.on('exit', (code) => reject(new Error(`server exited (${code}): ${out}`)));
  });
  const html = await (await fetch(base + '/')).text();
  const page = JSON.parse(/window\.FLOORPLAN_SERVER=(\{.*?\});/.exec(html)[1]);
  return { base, token: page.token, page, calls: () => fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) };
}

/** Asks one question and returns its server-sent events as [{ event, data }]. */
async function ask(s, question, session) {
  const r = await fetch(s.base + '/api/ask', { method: 'POST', headers: { 'content-type': 'application/json', 'x-floorplan-token': s.token }, body: JSON.stringify({ question, session }) });
  return (await r.text()).split('\n\n').filter(Boolean).map((b) => ({ event: /^event: (\w+)/.exec(b)[1], data: JSON.parse(/^data: (.*)$/m.exec(b)[1]) }));
}
const pick = (events, name) => events.filter((e) => e.event === name).map((e) => e.data);

// built "by Claude Code" whichever agent runs the tests, so the engine order below is predictable
before(() => { root = shopApp(); run('scan.mjs', root); run('build.mjs', root, '--no-claude-md', '--agent', 'claude'); });
after(async () => {
  // wait for the servers to exit first: on Windows their working folder can't be removed while they run
  await Promise.all(servers.filter((s) => s.exitCode === null).map((s) => new Promise((resolve) => { s.once('exit', resolve); s.kill(); })));
  cleanup(root);
});

test('with only Codex installed, questions run through Codex, read-only and out of its history', async () => {
  const s = await serve({ FLOORPLAN_CLAUDE: path.join(root, 'no-such-cli'), FLOORPLAN_CODEX: path.join(FAKE, 'fake-codex.mjs') });
  assert.equal(s.page.engine, 'codex');
  assert.equal(s.page.cli, true);

  const events = await ask(s, 'How do refunds work?');
  assert.deepEqual(pick(events, 'progress').map((p) => p.text), ['Searching the map for "refund"', 'Reading shop-api/routes/orders.js']);
  const [answer] = pick(events, 'answer');
  assert.equal(answer.title, 'Refunds');
  assert.deepEqual(answer.items.map((i) => i.id), ['f:shop-api/routes/orders.js']);
  assert.match(answer.session, /^[0-9a-f]{16}$/);

  const [call] = s.calls();
  const flag = (name) => call.args[call.args.indexOf(name) + 1];
  assert.equal(call.args[0], 'exec');
  assert.equal(flag('--sandbox'), 'read-only');
  assert.ok(call.args.includes('--ephemeral'), 'nothing is saved to the Codex history');
  // Node runs serve.mjs from its real path, and on macOS the temp folder /var/… is really /private/var/…
  assert.equal(fs.realpathSync(flag('-C')), fs.realpathSync(root));
  assert.match(call.input, /How do refunds work\?/);
  assert.match(call.input, /node floorplan\/query\.mjs/);
});

test('Codex gets an answer schema it accepts: every property required, nothing extra', async () => {
  const s = await serve({ FLOORPLAN_CLAUDE: path.join(root, 'no-such-cli'), FLOORPLAN_CODEX: path.join(FAKE, 'fake-codex.mjs') });
  await ask(s, 'What is this?');
  const { schema } = s.calls()[0];
  const check = (node, where) => {
    if (node.type === 'object') {
      assert.equal(node.additionalProperties, false, where);
      assert.deepEqual([...node.required].sort(), Object.keys(node.properties).sort(), where);
      for (const [k, v] of Object.entries(node.properties)) check(v, `${where}.${k}`);
    }
    if (node.type === 'array') check(node.items, `${where}[]`);
  };
  check(schema, 'answer');
  assert.ok(schema.required.includes('steps') && schema.required.includes('followups'));
});

test('a Codex follow-up carries the conversation so far', async () => {
  const s = await serve({ FLOORPLAN_CLAUDE: path.join(root, 'no-such-cli'), FLOORPLAN_CODEX: path.join(FAKE, 'fake-codex.mjs') });
  const [first] = pick(await ask(s, 'How do refunds work?'), 'answer');
  const [second] = pick(await ask(s, 'Who can ask for one?', first.session), 'answer');
  assert.equal(second.session, first.session);
  const calls = s.calls();
  assert.doesNotMatch(calls[0].input, /Earlier in this conversation/);
  assert.match(calls[1].input, /Earlier in this conversation:\nQ: How do refunds work\?\nA: Refunds go through/);
  // an unknown session starts a fresh conversation
  const [other] = pick(await ask(s, 'Start over', 'not-a-session'), 'answer');
  assert.notEqual(other.session, first.session);
  assert.doesNotMatch(s.calls()[2].input, /Earlier in this conversation/);
});

test('a signed-out Codex says so, so the map can tell the person to sign in', async () => {
  const s = await serve({ FLOORPLAN_CLAUDE: path.join(root, 'no-such-cli'), FLOORPLAN_CODEX: path.join(FAKE, 'fake-codex.mjs') });
  const [failure] = pick(await ask(s, 'SIGNED-OUT question'), 'failure');
  assert.equal(failure.code, 'not_logged_in');
  assert.equal(pick(await ask(s, 'SIGNED-OUT again'), 'answer').length, 0);
});

test('the Claude Code CLI comes first for a map Claude built, with read-only tools, and follow-ups resume', async () => {
  const s = await serve({ FLOORPLAN_CLAUDE: path.join(FAKE, 'fake-claude.mjs'), FLOORPLAN_CODEX: path.join(FAKE, 'fake-codex.mjs') });
  assert.equal(s.page.engine, 'claude');
  const events = await ask(s, 'How do refunds work?');
  assert.deepEqual(pick(events, 'progress').map((p) => p.text), ['Reading the map overview', 'Reading shop-api/routes/orders.js']);
  const [answer] = pick(events, 'answer');
  assert.equal(answer.session, 'test-session');
  await ask(s, 'And then?', answer.session);
  const [first, second] = s.calls();
  assert.ok(first.args.includes('-p'));
  assert.deepEqual(first.args.slice(first.args.indexOf('--allowedTools') + 1), ['Bash(node floorplan/query.mjs:*)', 'Read', 'Grep', 'Glob']);
  assert.ok(first.args.slice(first.args.indexOf('--disallowedTools') + 1).includes('Read(floorplan/index.html)'), 'the generated map page is off limits');
  // none of the person's MCP servers: the empty config arrives as one argument, exactly, on every platform
  assert.ok(first.args.includes('--strict-mcp-config'), 'only the MCP servers given here');
  assert.equal(first.args[first.args.indexOf('--mcp-config') + 1], '{"mcpServers":{}}');
  assert.deepEqual(JSON.parse(first.args[first.args.indexOf('--mcp-config') + 1]), { mcpServers: {} });
  assert.ok(second.args.includes('--strict-mcp-config') && second.args.includes('--mcp-config'), 'follow-ups too');
  assert.equal(first.input, 'How do refunds work?');
  assert.equal(second.args[second.args.indexOf('--resume') + 1], 'test-session');
});

test('a person with many MCP servers still gets answers: Claude Code is started with none of them', async () => {
  const s = await serve({ FAKE_MANY_MCP: '1', FLOORPLAN_CLAUDE: path.join(FAKE, 'fake-claude.mjs'), FLOORPLAN_CODEX: path.join(root, 'no-such-cli') });
  const events = await ask(s, 'How do refunds work?');
  assert.deepEqual(pick(events, 'failure'), []);
  assert.equal(pick(events, 'answer')[0]?.title, 'Refunds');
  // the same for the other kinds of request: a new guided flow
  const flow = await fetch(s.base + '/api/ask', { method: 'POST', headers: { 'content-type': 'application/json', 'x-floorplan-token': s.token }, body: JSON.stringify({ question: 'Show checkout', mode: 'flow' }) });
  assert.doesNotMatch(await flow.text(), /Prompt is too long/);
  for (const call of s.calls()) assert.equal(call.args[call.args.indexOf('--mcp-config') + 1], '{"mcpServers":{}}');
});

test('--engine picks one CLI and never falls back to the other', async () => {
  const s = await serve({ FLOORPLAN_ENGINE: 'codex', FLOORPLAN_CLAUDE: path.join(FAKE, 'fake-claude.mjs'), FLOORPLAN_CODEX: path.join(root, 'no-such-cli') });
  assert.equal(s.page.cli, false);
  assert.equal(s.page.want, 'codex');
  const [failure] = pick(await ask(s, 'Anything?'), 'failure');
  assert.equal(failure.code, 'cli_missing');
  assert.match(failure.message, /Codex not found/);
});

// Windows: a newer npm install of Claude Code has the real program at <npm>/node_modules/@anthropic-ai/claude-code/bin/claude.exe, no cli.js, and only
// shell shims beside it (the extensionless "claude" that `where claude` lists first, and claude.cmd), which can't be spawned. The server must use the real program.
test('on Windows, a Claude Code npm install with only bin/claude.exe is found and run (not the shell shim)', { skip: process.platform !== 'win32' }, async () => {
  const npm = path.join(root, 'fake-npm');
  const pkg = path.join(npm, 'node_modules', '@anthropic-ai', 'claude-code', 'bin');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(npm, 'claude'), '#!/bin/sh\n'); // the shim: a text file that can't be run
  const fakeExe = path.join(pkg, 'claude.exe');
  fs.copyFileSync(process.execPath, fakeExe); // a program that answers --version (a copy, not a link: a link can't be removed afterwards on some Windows runners)
  fs.chmodSync(fakeExe, 0o666); // the copy keeps Node's read-only flag, which stops the folder being cleaned up
  const s = await serve({ FLOORPLAN_CLAUDE: path.join(npm, 'claude'), FLOORPLAN_CODEX: path.join(root, 'no-such-cli') });
  assert.equal(s.page.engine, 'claude');
  assert.equal(s.page.version, process.version);
});

test('cross-platform .cmd shims resolve to npm JS entries and directories never match as executables', async () => {
  const dir = path.join(root, 'shim-test');
  const cliDir = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code');
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(path.join(dir, 'claude-dir'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'claude.cmd'), '@echo off\r\n');
  fs.writeFileSync(path.join(cliDir, 'cli.js'), fs.readFileSync(path.join(FAKE, 'fake-claude.mjs')));

  // Passing a directory as FLOORPLAN_CLAUDE must not match; the server sees cli: false
  const dirOnly = await serve({ FLOORPLAN_CLAUDE: path.join(dir, 'claude-dir'), FLOORPLAN_CODEX: path.join(root, 'no-such-cli') });
  assert.equal(dirOnly.page.cli, false);

  // Passing a .cmd shim on any OS resolves to node_modules/@anthropic-ai/claude-code/cli.js via node
  const shimmed = await serve({ FLOORPLAN_CLAUDE: path.join(dir, 'claude.cmd'), FLOORPLAN_CODEX: path.join(root, 'no-such-cli') });
  assert.equal(shimmed.page.engine, 'claude');
  assert.equal(shimmed.page.cli, true);
  assert.match(shimmed.page.version, /Claude Code/);
});

test('Antigravity Ask runs headless plan mode with NDJSON stdin, static settings, raw schema, and --conversation follow-ups', async () => {
  const s = await serve({ FLOORPLAN_ANTIGRAVITY: path.join(FAKE, 'fake-antigravity.mjs') });
  assert.equal(s.page.engine, 'antigravity');
  assert.equal(s.page.cli, true);
  assert.equal(s.page.change, true);

  const events = await ask(s, 'How do refunds work?');
  assert.deepEqual(pick(events, 'progress').map((p) => p.text), ['Searching code for "refund"', 'Reading shop-api/routes/orders.js']);
  const [answer] = pick(events, 'answer');
  assert.equal(answer.title, 'Refunds');
  assert.equal(answer.session, 'agy-conv-1');

  const follow = await ask(s, 'And then?', answer.session);
  assert.equal(pick(follow, 'answer')[0].session, 'agy-conv-1');

  // Flow mode also uses 'files' Tool Mode instructions
  const flowRes = await fetch(s.base + '/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-floorplan-token': s.token },
    body: JSON.stringify({ question: 'Trace refunds', mode: 'flow' }),
  });
  assert.match(await flowRes.text(), /event: answer/);

  const [first, second, third] = s.calls();
  assert.ok(first.args.includes('-p='));
  assert.equal(first.args[first.args.indexOf('--mode') + 1], 'plan');
  assert.ok(first.args.includes('--disable-slash-commands'));
  assert.equal(first.settings.toolPermission, 'request-review');
  assert.equal(first.settings.enableTerminalSandbox, false);
  assert.deepEqual(first.settings.permissions.allow, ['read_file(*)']);
  assert.ok(first.settings.permissions.deny.includes('command(*)'));
  assert.ok(first.settings.permissions.deny.includes('mcp(*)'));
  assert.ok(first.settings.permissions.deny.includes('read_file(floorplan/index.html)'));
  assert.ok(first.settings.permissions.deny.includes('read_file(floorplan/.cache/**)'));
  // Raw schema: optional fields like steps/followups remain optional (not forced into required)
  assert.ok(!first.schema.required.includes('steps'));
  assert.match(first.input, /Map overview snapshot:/);
  assert.match(first.input, /How do refunds work\?/);
  assert.equal(second.args[second.args.indexOf('--conversation') + 1], 'agy-conv-1');
  assert.match(third.input, /Map overview snapshot:/);
});

test('Antigravity surfaces denied_actions, auth/quota errors, and --agy/FLOORPLAN_AGY alias precedence', async () => {
  const s = await serve({ FLOORPLAN_ANTIGRAVITY: '', FLOORPLAN_AGY: path.join(FAKE, 'fake-antigravity.mjs') });
  assert.equal(s.page.engine, 'antigravity');

  const [denied] = pick(await ask(s, 'DENIED-ACTION'), 'failure');
  assert.match(denied.message, /Bash/);

  const [signedOut] = pick(await ask(s, 'SIGNED-OUT'), 'failure');
  assert.equal(signedOut.code, 'not_logged_in');

  const [rateLimited] = pick(await ask(s, 'RATE-LIMITED'), 'failure');
  assert.equal(rateLimited.code, 'rate_limited');

  // Canonical FLOORPLAN_ANTIGRAVITY overrides FLOORPLAN_AGY alias when both are set
  const canonicalWins = await serve({
    FLOORPLAN_AGY: path.join(root, 'no-such-cli'),
    FLOORPLAN_ANTIGRAVITY: path.join(FAKE, 'fake-antigravity.mjs'),
  });
  assert.equal(canonicalWins.page.engine, 'antigravity');
  assert.equal(canonicalWins.page.cli, true);
});

test('OpenCode Ask runs locked-down floorplan_ask agent, finalizes via onClose(0), resumes --session, and scrubs env', async () => {
  const s = await serve({
    FLOORPLAN_OPENCODE: path.join(FAKE, 'fake-opencode.mjs'),
    OPENCODE: '1',
    OPENCODE_SESSION_ID: 'parent-ses',
    OPENCODE_CLIENT: 'tui',
    AI_AGENT: 'opencode',
  });
  assert.equal(s.page.engine, 'opencode');
  assert.equal(s.page.cli, true);
  assert.equal(s.page.change, false);

  const events = await ask(s, 'How do refunds work?');
  assert.deepEqual(pick(events, 'progress').map((p) => p.text), ['Reading the map overview', 'Reading shop-api/routes/orders.js']);
  const [answer] = pick(events, 'answer');
  assert.equal(answer.title, 'Refunds');
  assert.equal(answer.session, 'ses_opencode_1');

  const follow = await ask(s, 'Who can ask for one?', answer.session);
  assert.equal(pick(follow, 'answer')[0].session, 'ses_opencode_1');

  const [first, second] = s.calls();
  assert.deepEqual(first.args.slice(0, 7), ['run', '--standalone', '--format', 'json', '--archived', '--agent', 'floorplan_ask']);
  assert.ok(!first.args.includes('--auto'), 'never pass --auto');
  assert.ok(!first.args.includes('plan'), 'never use built-in plan agent');
  const perm = first.config?.agent?.floorplan_ask?.permission;
  assert.equal(first.config?.agent?.floorplan_ask?.mode, 'primary');
  assert.equal(perm['*'], 'deny');
  assert.equal(perm.read['*'], 'allow');
  assert.equal(perm.read['floorplan/index.html'], 'deny');
  assert.equal(perm.read['floorplan/serve.mjs'], 'deny');
  assert.equal(perm.read['floorplan/page-safety.mjs'], 'deny');
  assert.equal(perm.read['floorplan/.cache/**'], 'deny');
  assert.equal(perm.grep, 'allow');
  assert.equal(perm.glob, 'allow');
  assert.equal(perm.bash['*'], 'deny');
  assert.equal(perm.bash['node floorplan/query.mjs *'], 'allow');
  assert.equal(perm['mcp.use'], 'deny');
  assert.equal(perm['skill.use'], 'deny');
  assert.equal(perm['plugin.use'], 'deny');
  assert.equal(perm['websearch.use'], 'deny');
  assert.deepEqual(first.scrubbedEnv, { OPENCODE: null, OPENCODE_SESSION_ID: null, OPENCODE_CLIENT: null, AI_AGENT: null });
  assert.match(first.input, /node floorplan\/query\.mjs/);
  assert.equal(second.args[second.args.indexOf('--session') + 1], 'ses_opencode_1');

  const [signedOut] = pick(await ask(s, 'SIGNED-OUT'), 'failure');
  assert.equal(signedOut.code, 'not_logged_in');
  const [rateLimited] = pick(await ask(s, 'RATE-LIMITED'), 'failure');
  assert.equal(rateLimited.code, 'rate_limited');
});

test('Pi Ask runs ephemeral read-only with cached instructions, 4-turn convos, and exit-0 error detection', async () => {
  const s = await serve({ FLOORPLAN_PI: path.join(FAKE, 'fake-pi.mjs') });
  assert.equal(s.page.engine, 'pi');
  assert.equal(s.page.cli, true);
  assert.equal(s.page.change, false);

  const events = await ask(s, 'Q1: How do refunds work?');
  assert.deepEqual(pick(events, 'progress').map((p) => p.text), ['Searching code for "refund"', 'Reading shop-api/routes/orders.js']);
  const [a1] = pick(events, 'answer');
  assert.equal(a1.title, 'Refunds');
  assert.match(a1.session, /^[0-9a-f]{16}$/);

  // 5 follow-ups on same session -> 6th turn only carries the last 4 turns
  let ses = a1.session;
  for (const q of ['Q2', 'Q3', 'Q4', 'Q5', 'Q6']) {
    const [ans] = pick(await ask(s, q, ses), 'answer');
    assert.equal(ans.session, ses);
  }

  const flowRes = await fetch(s.base + '/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-floorplan-token': s.token },
    body: JSON.stringify({ question: 'Trace refunds', mode: 'flow' }),
  });
  assert.match(await flowRes.text(), /event: answer/);

  const calls = s.calls();
  const first = calls[0];
  assert.ok(first.args.includes('--no-session'));
  assert.ok(first.args.includes('--no-extensions'));
  assert.ok(first.args.includes('--no-mcp'));
  assert.ok(first.args.includes('--no-skills'));
  assert.ok(first.args.includes('--no-prompt-templates'));
  assert.ok(first.args.includes('--no-themes'));
  assert.ok(first.args.includes('--no-context-files'));
  assert.ok(first.args.includes('--no-approve'));
  assert.equal(first.args[first.args.indexOf('--tools') + 1], 'read,grep,find,ls');
  assert.ok(!first.args.includes('-'), 'never pass bare - positional argument');
  assert.match(first.args[first.args.indexOf('--append-system-prompt') + 1], /\.cache[/\\]ask-instructions\.txt$/);
  assert.match(first.instructions, /Map overview snapshot:/);
  assert.doesNotMatch(first.instructions, /node floorplan\/query\.mjs/);
  assert.doesNotMatch(first.input, /Earlier in this conversation/);

  // 6th call carries Q2..Q5 (last 4 turns), dropping Q1
  assert.doesNotMatch(calls[5].input, /Q1: How do refunds work/);
  assert.match(calls[5].input, /Q: Q2/);
  assert.match(calls[5].input, /Q: Q5/);

  // Exit-0 error stopReason must still fail explicitly
  const [signedOut] = pick(await ask(s, 'SIGNED-OUT'), 'failure');
  assert.equal(signedOut.code, 'not_logged_in');
  const [rateLimited] = pick(await ask(s, 'RATE-LIMITED'), 'failure');
  assert.equal(rateLimited.code, 'rate_limited');
});

test('Pi .cmd shims resolve to pi-launcher.js and both @earendil-works and @mariozechner npm entries', async () => {
  const launcherDir = path.join(root, 'pi-launcher-shim');
  fs.mkdirSync(launcherDir, { recursive: true });
  fs.writeFileSync(path.join(launcherDir, 'pi.cmd'), '@echo off\r\n');
  fs.writeFileSync(path.join(launcherDir, 'pi-launcher.js'), fs.readFileSync(path.join(FAKE, 'fake-pi.mjs')));
  const s1 = await serve({ FLOORPLAN_PI: path.join(launcherDir, 'pi.cmd') });
  assert.equal(s1.page.engine, 'pi');
  assert.equal(s1.page.cli, true);

  for (const entry of [
    ['@earendil-works', 'pi-coding-agent', 'dist', 'bundle', 'cli.js'],
    ['@mariozechner', 'pi-coding-agent', 'dist', 'cli.js'],
  ]) {
    const npmDir = path.join(root, 'pi-npm-' + entry[0].replace('@', ''));
    const target = path.join(npmDir, 'node_modules', ...entry);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(path.join(npmDir, 'pi.cmd'), '@echo off\r\n');
    fs.writeFileSync(target, fs.readFileSync(path.join(FAKE, 'fake-pi.mjs')));
    const s2 = await serve({ FLOORPLAN_PI: path.join(npmDir, 'pi.cmd') });
    assert.equal(s2.page.engine, 'pi', entry[0]);
    assert.equal(s2.page.cli, true, entry[0]);
  }
});

test('Copilot Ask pipes stdin, enforces read-only flags, normalizes rg, handles #5692 session redaction, and resumes', async () => {
  const s = await serve({ FLOORPLAN_COPILOT: path.join(FAKE, 'fake-copilot.mjs') });
  assert.equal(s.page.engine, 'copilot');
  assert.equal(s.page.cli, true);
  assert.equal(s.page.change, false);

  const events = await ask(s, 'REDACT-RESULT-SESSION: How do refunds work?');
  assert.deepEqual(pick(events, 'progress').map((p) => p.text), ['Searching code for "refund"', 'Reading shop-api/routes/orders.js']);
  const [answer] = pick(events, 'answer');
  assert.equal(answer.title, 'Refunds');
  // #5692: must keep session.start's data.sessionId rather than redacted '******'
  assert.equal(answer.session, 'copilot-ses-1');

  const follow = await ask(s, 'And then?', answer.session);
  assert.equal(pick(follow, 'answer')[0].session, 'copilot-ses-1');

  const [first, second] = s.calls();
  assert.ok(!first.args.includes('-p') && !first.args.includes('--prompt'));
  assert.ok(first.args.includes('--output-format') && first.args.includes('json'));
  assert.ok(first.args.includes('--available-tools=view,grep,glob'));
  assert.ok(first.args.includes('--deny-tool=write'));
  assert.ok(first.args.includes('--deny-tool=url'));
  assert.ok(first.args.includes('--allow-tool=read'));
  assert.ok(first.args.includes('--disable-builtin-mcps'));
  assert.ok(first.args.includes('--disable-mcp-server=computer-use'));
  assert.ok(first.args.includes('--no-custom-instructions'));
  assert.ok(first.args.includes('--no-ask-user'));
  assert.ok(first.args.includes('--sync-session=off'));
  assert.match(first.input, /Map overview snapshot:/);
  assert.ok(second.args.includes('--resume=copilot-ses-1'));

  const [signedOut] = pick(await ask(s, 'SIGNED-OUT'), 'failure');
  assert.equal(signedOut.code, 'not_logged_in');
  const [rateLimited] = pick(await ask(s, 'RATE-LIMITED'), 'failure');
  assert.equal(rateLimited.code, 'rate_limited');
});

test('six-engine ENGINE_ORDER fallback and strict --engine non-fallback work deterministically', async () => {
  // With all 4 new engines installed (claude/codex absent), antigravity wins first
  const allNew = await serve({
    FLOORPLAN_ANTIGRAVITY: path.join(FAKE, 'fake-antigravity.mjs'),
    FLOORPLAN_OPENCODE: path.join(FAKE, 'fake-opencode.mjs'),
    FLOORPLAN_PI: path.join(FAKE, 'fake-pi.mjs'),
    FLOORPLAN_COPILOT: path.join(FAKE, 'fake-copilot.mjs'),
  });
  assert.equal(allNew.page.engine, 'antigravity');

  // Drop antigravity -> opencode wins
  const ocFirst = await serve({
    FLOORPLAN_OPENCODE: path.join(FAKE, 'fake-opencode.mjs'),
    FLOORPLAN_PI: path.join(FAKE, 'fake-pi.mjs'),
    FLOORPLAN_COPILOT: path.join(FAKE, 'fake-copilot.mjs'),
  });
  assert.equal(ocFirst.page.engine, 'opencode');

  // Drop opencode -> pi wins
  const piFirst = await serve({
    FLOORPLAN_PI: path.join(FAKE, 'fake-pi.mjs'),
    FLOORPLAN_COPILOT: path.join(FAKE, 'fake-copilot.mjs'),
  });
  assert.equal(piFirst.page.engine, 'pi');

  // Explicit FLOORPLAN_ENGINE=copilot never falls back to claude/codex/etc.
  const missingCopilot = await serve({
    FLOORPLAN_ENGINE: 'copilot',
    FLOORPLAN_CLAUDE: path.join(FAKE, 'fake-claude.mjs'),
    FLOORPLAN_PI: path.join(FAKE, 'fake-pi.mjs'),
  });
  assert.equal(missingCopilot.page.cli, false);
  assert.equal(missingCopilot.page.want, 'copilot');
  const [failure] = pick(await ask(missingCopilot, 'Anything?'), 'failure');
  assert.equal(failure.code, 'cli_missing');
  assert.match(failure.message, /GitHub Copilot/);
});
