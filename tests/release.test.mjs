// Release hygiene: the plugin manifests, the README badge and the changelog agree on the version,
// so a release never ships half-bumped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, SKILL, readJson } from './helpers.mjs';

const plugin = readJson(path.join(REPO, '.claude-plugin', 'plugin.json'));
const marketplace = readJson(path.join(REPO, '.claude-plugin', 'marketplace.json'));
const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');

test('the plugin version is a semantic version', () => {
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
});

test('the marketplace lists this plugin, from this repo', () => {
  const entry = marketplace.plugins.find((p) => p.name === plugin.name);
  assert.ok(entry, `marketplace.json lists ${plugin.name}`);
  assert.equal(entry.source, './');
});

test('the Codex plugin matches the Claude Code plugin and points at the same skill', () => {
  const codex = readJson(path.join(REPO, '.codex-plugin', 'plugin.json'));
  assert.equal(codex.name, plugin.name);
  assert.equal(codex.version, plugin.version, '.codex-plugin/plugin.json version');
  assert.equal(codex.skills, './skills/');
  assert.ok(fs.existsSync(path.join(REPO, 'skills', plugin.name, 'SKILL.md')));
  for (const k of ['composerIcon', 'logo']) assert.ok(fs.existsSync(path.join(REPO, codex.interface[k])), `${k}: ${codex.interface[k]}`);
});

test('the Antigravity plugin matches the Claude Code plugin and its logo exists', () => {
  const agy = readJson(path.join(REPO, '.antigravity-plugin', 'plugin.json'));
  assert.equal(agy.name, plugin.name);
  assert.equal(agy.version, plugin.version, '.antigravity-plugin/plugin.json version');
  assert.ok(fs.existsSync(path.join(REPO, agy.logo)), `logo: ${agy.logo}`);
});

test('the root Agent Plugins 1.0 manifest and Copilot marketplace match the Claude Code plugin', () => {
  const rootPlugin = readJson(path.join(REPO, 'plugin.json'));
  assert.equal(rootPlugin.name, plugin.name);
  assert.equal(rootPlugin.version, plugin.version, 'plugin.json version');
  const ghMarket = readJson(path.join(REPO, '.github', 'plugin', 'marketplace.json'));
  const entry = ghMarket.plugins.find((p) => p.name === plugin.name);
  assert.ok(entry, `.github/plugin/marketplace.json lists ${plugin.name}`);
  assert.equal(entry.source, './');
});

test('the Codex marketplace lists this plugin, from this repo', () => {
  const codexMarket = readJson(path.join(REPO, '.agents', 'plugins', 'marketplace.json'));
  const entry = codexMarket.plugins.find((p) => p.name === plugin.name);
  assert.ok(entry, `.agents/plugins/marketplace.json lists ${plugin.name}`);
  assert.deepEqual(entry.source, { source: 'local', path: './' });
});

test('the README version badge matches plugin.json', () => {
  assert.match(read('README.md'), new RegExp(`badge/version-${plugin.version.replaceAll('.', '\\.')}-`));
});

test('the changelog has an entry for this version', () => {
  assert.match(read('CHANGELOG.md'), new RegExp(`^## ${plugin.version.replaceAll('.', '\\.')} \\(\\d{4}-\\d{2}-\\d{2}\\)$`, 'm'));
});

test('the skill has a name and description, fits harness budgets, and every file it points to exists', () => {
  const skill = fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(skill);
  assert.ok(m, 'SKILL.md has YAML frontmatter and body');
  const [, front, body] = m;
  assert.match(front, /^name: floorplan\ndescription: .{50,}/);
  const descMatch = /^description:\s*"([\s\S]*?)"$/m.exec(front) || /^description:\s*([^\n]+)$/m.exec(front);
  assert.ok(descMatch, 'SKILL.md has description');
  assert.ok(descMatch[1].length <= 1024, `SKILL.md description is ${descMatch[1].length} chars (must be <= 1024)`);
  assert.ok(Buffer.byteLength(body, 'utf8') <= 24000, `SKILL.md body is ${Buffer.byteLength(body, 'utf8')} bytes (must be <= 24000)`);
  for (const [, ref] of skill.matchAll(/\]\((references\/[\w.-]+\.md)/g)) assert.ok(fs.existsSync(path.join(SKILL, ref)), ref);
  for (const [, script] of skill.matchAll(/scripts\/(\w+\.mjs)/g)) assert.ok(fs.existsSync(path.join(SKILL, 'scripts', script)), script);
});

test('runtime assets have no stale "Claude or Codex" copy', () => {
  const uiDir = path.join(SKILL, 'assets', 'ui');
  const files = [
    path.join(SKILL, 'assets', 'viewer.html'),
    path.join(SKILL, 'assets', 'serve.mjs'),
    path.join(SKILL, 'scripts', 'open.mjs'),
    ...fs.readdirSync(uiDir).filter((n) => n.endsWith('.js')).map((n) => path.join(uiDir, n)),
  ];
  for (const f of files) {
    assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /Claude (?:Code )?or Codex/i, path.relative(REPO, f));
  }
});

test('local documentation links in README.md and docs/README.md resolve to existing files', () => {
  for (const [baseDir, mdPath] of [[REPO, 'README.md'], [path.join(REPO, 'docs'), 'docs/README.md']]) {
    const md = read(mdPath);
    for (const [, link] of md.matchAll(/\]\(([^)#\s]+\.md)(?:#[^)]*)?\)/g)) {
      if (/^https?:\/\//i.test(link)) continue;
      assert.ok(fs.existsSync(path.resolve(baseDir, link)), `${mdPath} -> ${link}`);
    }
  }
});

test('CHECKSUMS.txt is for this version, so each release ships its fingerprints', () => {
  assert.match(read('CHECKSUMS.txt'), new RegExp(`^# Floorplan ${plugin.version.replaceAll('.', '\\.')}:`), 'run node tools/checksums.mjs when bumping the version');
});
