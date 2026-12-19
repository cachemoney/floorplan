// The Floorplan Cloud waitlist card: served by the map's server (serve.mjs, /api/cloud/*) and drawn by the page
// (ui/50-cloud.js). "Use my Claude email" reads the account the Claude Code CLI is signed in with, so it is
// offered, and the CLI is asked for it, only when the Claude Code CLI is the engine answering: never for another
// engine (it would be asked for a Claude account it doesn't have) and never with no CLI to ask.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { AGENTS, ENGINE_ORDER } from '../skills/floorplan/assets/agents.mjs';
import { shopApp, run, cleanup } from './helpers.mjs';

const EMAIL = 'dev@example.com';
// every engine but Claude Code: none of them has a Claude account to read
const OTHERS = ENGINE_ORDER.filter((id) => id !== 'claude');
let root, probe, html;
const servers = [];

before(() => {
  root = shopApp();
  // a stand-in for any engine's CLI: it writes down each time it is started, and answers the two calls the
  // server makes (--version at start, and `auth status --json` for the Claude account)
  probe = path.join(root, 'cli-probe.mjs');
  fs.writeFileSync(probe, [
    "import fs from 'node:fs';",
    "const args = process.argv.slice(2);",
    "fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args }) + '\\n');",
    "if (args[0] === '--version') console.log('probe 1.0');",
    "else if (args[0] === 'auth' && args[1] === 'status') console.log(JSON.stringify({ email: 'dev@example.com' }));",
    '',
  ].join('\n'));
  run('scan.mjs', root);
  run('build.mjs', root, '--no-claude-md', '--agent', 'claude');
  html = fs.readFileSync(path.join(root, 'floorplan', 'index.html'), 'utf8');
});
after(async () => {
  // wait for the servers to exit first: on Windows their working folder can't be removed while they run
  await Promise.all(servers.filter((s) => s.exitCode === null).map((s) => new Promise((resolve) => { s.once('exit', resolve); s.kill(); })));
  cleanup(root);
});

// ---------- the server ----------

/** Environment where every engine's command name (and alias) the server looks up is answered by the stand-in, and `engine` is the one asked for. */
const probeEnv = (engine) => Object.fromEntries([
  ...ENGINE_ORDER.flatMap((id) => [id, ...(AGENTS[id].cliFlagAliases || [])]).map((name) => [`FLOORPLAN_${name.toUpperCase()}`, probe]),
  ['FLOORPLAN_ENGINE', engine],
]);

/** Starts the map's server with every CLI answered by the stand-in; returns { base, token, page, starts }. */
async function serve(engine) {
  const log = path.join(root, `probe-${servers.length}.log`);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const server = spawn(process.execPath, [path.join(root, 'floorplan', 'serve.mjs'), '--port', String(port), '--no-open'], {
    cwd: root, env: { ...process.env, FAKE_LOG: log, ...probeEnv(engine) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  servers.push(server);
  const base = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`server didn't start: ${out}`)), 20000);
    server.stdout.on('data', (d) => { out += d; const m = /Floorplan: (http:\/\/\S+)/.exec(out); if (m) { clearTimeout(timer); resolve(m[1]); } });
    server.on('exit', (code) => reject(new Error(`server exited (${code}): ${out}`)));
  });
  const page = JSON.parse(/window\.FLOORPLAN_SERVER=(\{.*?\});/.exec(await (await fetch(base + '/')).text())[1]);
  // what the stand-in was started with, in order
  const starts = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l).args) : []);
  return { base, token: page.token, page, starts };
}
const askAccount = (s) => fetch(s.base + '/api/cloud/claude-email', { method: 'POST', headers: { 'content-type': 'application/json', 'x-floorplan-token': s.token }, body: '{}' }).then((r) => r.json());

test('with the Claude Code CLI answering, "Use my Claude email" reads the account from that CLI, when asked', async () => {
  const s = await serve('claude');
  assert.equal(s.page.engine, 'claude');
  assert.deepEqual(s.starts(), [['--version']], 'until someone asks, only the version was wanted');
  assert.deepEqual(await askAccount(s), { email: EMAIL });
  assert.deepEqual(s.starts(), [['--version'], ['auth', 'status', '--json']], 'then the CLI is asked for its account');
});

test('with another engine answering, the Claude account is never read, even if the page asks directly', async () => {
  for (const engine of OTHERS) {
    const s = await serve(engine);
    assert.equal(s.page.engine, engine, `${engine} is answering`);
    assert.equal(s.page.cli, true, 'a CLI is installed');
    assert.deepEqual(await askAccount(s), { email: null }, `${engine}: no account to use`);
    assert.deepEqual(s.starts(), [['--version']], `${engine}: its CLI was never asked for a Claude account`);
  }
});

// ---------- the page ----------

/** The attribute a `[data-x]` selector names, without its "data-" prefix; null for any other selector. */
const dataAttr = (sel) => /^\[data-([\w-]+)\]$/.exec(sel)?.[1];
/** Whether the markup holds an element `sel` would find. The card only asks for `[data-x]`, `input` and `.cm`. */
function inMarkup(sel, markup) {
  const attr = dataAttr(sel);
  if (attr) return markup.includes(`data-${attr}`);
  if (sel === 'input') return markup.includes('<input');
  if (sel === '.cm') return markup.includes('class="cm"');
  throw new Error(`the stand-in element doesn't know ${sel}`);
}

/**
 * Enough of an element for the card: what a view wrote (innerHTML) decides what querySelector finds. Asking for
 * the same selector again gives the same stand-in back, so what was set on it (onclick) is still there.
 */
function element(markup = '') {
  const found = new Map();
  const child = (key) => { if (!found.has(key)) found.set(key, element()); return found.get(key); };
  const el = {
    innerHTML: markup, dataset: {}, className: '', id: '', disabled: false, value: '',
    classList: { toggle() {} }, addEventListener() {}, remove() { el.removed = true; }, focus() { el.focused = true; },
    querySelector(sel) {
      return inMarkup(sel, el.innerHTML) ? child(sel) : null;
    },
    // one stand-in per element carrying the attribute, each knowing its value (data-use="solo" → dataset.use)
    querySelectorAll(sel) {
      const attr = dataAttr(sel);
      return [...el.innerHTML.matchAll(new RegExp(`data-${attr}(?:="([\\w-]*)")?`, 'g'))].map((m) => {
        const c = child(`${sel}="${m[1] ?? ''}"`);
        c.dataset[attr] = m[1] ?? '';
        return c;
      });
    },
  };
  return el;
}

/** The card as the built page draws it for a server with these settings, up to its email step. */
async function emailStep(server) {
  const start = html.indexOf('/* ui/50-cloud.js */');
  assert.ok(start > 0, 'the cloud card is in the built page');
  const calls = [];
  const body = [];
  let tick = null;
  const ctx = {
    document: { visibilityState: 'visible', head: { appendChild() {} }, body: { appendChild: (c) => body.push(c) }, createElement: () => element(), querySelector: () => null },
    fetch: (url, init) => {
      calls.push({ url, method: init.method, token: init.headers['x-floorplan-token'] });
      return Promise.resolve({ json: async () => (url.endsWith('/prompt') ? { show: true } : { email: EMAIL }) });
    },
    setInterval: (fn) => { tick = fn; return 1; }, clearInterval() {}, setTimeout() {},
  };
  ctx.window = ctx;
  ctx.Floorplan = { h: (s) => String(s), iconI: () => '', state: { flow: null } };
  ctx.FLOORPLAN_SERVER = { token: 'test-token', ...server };
  vm.runInNewContext(html.slice(start, html.indexOf('</script>', start)), ctx);
  ctx.FloorplanCloud.show(); // ask now, instead of after two minutes
  await tick();
  const card = body.at(-1);
  card.querySelector('[data-yes]').onclick(); // "Let me know"
  card.querySelectorAll('[data-use]')[0].onclick(); // "Just me" → where should we email you?
  return { markup: card.innerHTML, input: card.querySelector('input'), mine: card.querySelector('[data-claude]'), calls };
}

test('the card offers "Use my Claude email" only when the Claude Code CLI is the engine answering', async () => {
  for (const engine of ['claude', ...OTHERS]) {
    const card = await emailStep({ cli: true, engine });
    assert.equal(card.markup.includes('data-claude'), engine === 'claude', `${engine}: the shortcut is ${engine === 'claude' ? 'offered' : 'not offered'}`);
  }
  // the engine answering decides, not the one the server wanted
  assert.ok(!(await emailStep({ cli: true, engine: 'codex', want: 'claude' })).markup.includes('data-claude'));
  // no CLI to ask: not offered, even for Claude Code
  assert.ok(!(await emailStep({ cli: false, engine: 'claude', want: 'claude' })).markup.includes('data-claude'));
});

test('clicking it asks the server for the account, and puts the email in the box', async () => {
  const card = await emailStep({ cli: true, engine: 'claude' });
  await card.mine.onclick();
  assert.deepEqual(card.calls.at(-1), { url: '/api/cloud/claude-email', method: 'POST', token: 'test-token' });
  assert.equal(card.input.value, EMAIL);
  // nothing to send yet: joining is a separate click
  assert.ok(!card.calls.some((c) => c.url.endsWith('/join')));
});
