// open.mjs: starts the map's server in the background with the engine flags it was given, keeps it while
// nothing it depends on has changed, and restarts it when any of the files the build places next to the map
// has changed. The stand-in CLIs (fixtures/fake-cli) stand in for the real ones, so nothing installed here runs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { AGENTS, ENGINE_ORDER, engineFlagNames } from '../skills/floorplan/assets/agents.mjs';
import { REPO, SKILL, shopApp, run, cleanup, noClis } from './helpers.mjs';

const FAKE = path.join(REPO, 'tests', 'fixtures', 'fake-cli');
let root, dir;
// a port of this test's own, so a map server already running on the usual one is never stopped or reused
let port;
const stateFile = () => path.join(dir, '.cache', 'server.json');
const state = () => JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Runs open.mjs on the map without opening a browser. Every CLI installed on this machine is hidden (noClis). */
function open(...flags) {
  return execFileSync(process.execPath, [path.join(SKILL, 'scripts', 'open.mjs'), root, '--no-open', '--port', String(port), ...flags], {
    encoding: 'utf8', stdio: 'pipe', env: { ...process.env, FLOORPLAN_NO_PROMPTS: '1', FLOORPLAN_MODEL: '', FLOORPLAN_EDITOR: '', ...noClis(root) },
  });
}
/** Asks the running server for a path. A connection of its own each time: a kept-alive one may still point at a server that has since been replaced. */
const get = (p) => new Promise((resolve, reject) => {
  const s = state();
  const r = http.request({ host: '127.0.0.1', port: s.port, path: p, headers: { 'x-floorplan-token': s.token }, agent: false }, (res) => {
    let b = '';
    res.on('data', (d) => { b += d; });
    res.on('end', () => resolve(b));
  });
  r.on('error', reject);
  r.end();
});
const status = async () => JSON.parse(await get('/api/status'));
const health = async () => JSON.parse(await get('/api/health'));
/** What the server tells the page about itself (the settings serve.mjs puts into the page it serves). */
const settings = async () => JSON.parse(/window\.FLOORPLAN_SERVER=(\{.*?\});/.exec(await get('/'))[1]);
/** Stops the server open.mjs started, and waits for it to be gone (its folder can't be removed while it runs). */
function stop() {
  if (!fs.existsSync(stateFile())) return;
  const { pid } = state();
  execFileSync(process.execPath, [path.join(dir, 'serve.mjs'), '--stop'], { encoding: 'utf8', stdio: 'pipe' });
  for (let i = 0; i < 40 && alive(pid); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  assert.ok(!alive(pid), `the server (${pid}) stopped`);
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

before(() => {
  root = shopApp();
  dir = path.join(root, 'floorplan');
  port = 20000 + Math.floor(Math.random() * 20000);
  run('scan.mjs', root);
  run('build.mjs', root, '--no-claude-md', '--agent', 'claude');
});
after(() => { try { stop(); } finally { cleanup(root); } });

test('every engine flag reaches the server it starts: --engine, each engine\'s binary, --agy for --antigravity, and --model', async () => {
  assert.deepEqual(engineFlagNames(), ['engine', 'model', ...ENGINE_ORDER, 'agy']);
  for (const id of ENGINE_ORDER) {
    stop();
    const bin = path.join(FAKE, `fake-${id}.mjs`);
    const out = open('--engine', id, `--${id}`, bin);
    // only the flag can have found it: every FLOORPLAN_<NAME> variable points at a file that isn't there
    assert.equal((await health()).path, bin, `--${id} is forwarded`);
    assert.equal((await settings()).engine, id, `--engine ${id} is forwarded`);
    assert.match(out, new RegExp(`^ASK {2}works: questions run through ${escapeRe(AGENTS[id].cli)} \\([^\\n]*\\)$`, 'm'), 'the label comes from the Agent Registry');
  }
  // the short alias for --antigravity, and a model
  stop();
  open('--engine', 'antigravity', '--agy', path.join(FAKE, 'fake-antigravity.mjs'), '--model', 'test-model');
  assert.equal((await settings()).engine, 'antigravity', '--agy is forwarded');
  assert.equal((await settings()).model, 'test-model', '--model is forwarded');
});

test('when the CLI is missing, the CLI it names and where to read about it come from the Agent Registry', async () => {
  stop();
  const out = open('--engine', 'pi');
  assert.match(out, new RegExp(`^ASK {2}needs ${escapeRe(AGENTS.pi.cli)}, which was not found; the map itself works \\(${escapeRe(AGENTS.pi.docs)}\\)$`, 'm'));
  const h = await health();
  assert.equal(h.cli, false);
  assert.equal(h.want, 'pi');
  // an engine the registry doesn't know falls back to the agent that built the map
  stop();
  const fallback = open('--engine', 'no-such-engine');
  assert.match(fallback, new RegExp(`^ASK {2}needs ${escapeRe(AGENTS.claude.cli)}, which was not found; the map itself works \\(${escapeRe(AGENTS.claude.docs)}\\)$`, 'm'));
  assert.equal((await health()).want, 'claude');
});

test('a running server is kept while nothing it depends on changed, and restarted when a file the build placed next to the map changed', async () => {
  stop();
  const flags = ['--engine', 'codex', '--codex', path.join(FAKE, 'fake-codex.mjs')];
  const out = open(...flags);
  const first = await status();
  // the address open.mjs printed is the server's, and it is kept across restarts below
  assert.match(out, new RegExp(`^FLOORPLAN {2}${escapeRe(`http://127.0.0.1:${port}`)} `, 'm'));
  assert.equal(state().port, port);
  // the same again: the running server is reused
  open(...flags);
  assert.equal((await status()).pid, first.pid, 'nothing changed: the server is kept');
  // a newer map (its page and its lookups) reloads open tabs; it doesn't replace the server
  for (const name of ['index.html', 'query.mjs']) {
    fs.appendFileSync(path.join(dir, name), name.endsWith('.html') ? '\n<!-- touched -->\n' : '\n// touched\n');
    open(...flags);
    const s = await status();
    assert.equal(s.pid, first.pid, `${name} changed: the server is kept`);
    assert.equal(s.hash, first.hash, `${name} is not part of the hash`);
  }
  // any of the three files the server runs alongside is replaced: a stale server is restarted
  for (const name of ['serve.mjs', 'page-safety.mjs', 'agents.mjs']) {
    const before = await status();
    fs.appendFileSync(path.join(dir, name), '\n// touched\n');
    open(...flags);
    const after = await status();
    assert.ok(!alive(before.pid), `${name} changed: the old server was stopped`);
    assert.notEqual(after.pid, before.pid, `${name} changed: the server was restarted`);
    assert.notEqual(after.hash, before.hash, `${name} is part of the hash`);
    assert.equal(state().port, port, 'the address people have open is kept');
    assert.equal((await settings()).engine, 'codex', 'with the flags it was started with');
  }
});
