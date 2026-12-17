// SHA-256 fingerprints of every file the plugin runs from, so anyone can check that an installed copy is
// exactly a release. Each release commits CHECKSUMS.txt; --check compares a folder with it.
// usage: node tools/checksums.mjs                              write CHECKSUMS.txt for this checkout
//        node tools/checksums.mjs --check <folder> [--skill]   compare an installed plugin or skill folder
// --list <file> reads or writes another list instead of CHECKSUMS.txt (the tests use it).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// what the plugin runs from: the skill, the plugin manifests and the marketplaces that point at them
const PARTS = ['skills', '.claude-plugin', '.codex-plugin', '.antigravity-plugin', '.agents', '.github/plugin', 'plugin.json', 'package.json'];
const SKILL_PREFIX = 'skills/floorplan/';
const li = process.argv.indexOf('--list');
const OUT = li > 0 ? path.resolve(process.argv[li + 1]) : path.join(REPO, 'CHECKSUMS.txt');

function list(root) {
  const out = [];
  for (const part of PARTS) {
    const p = path.join(root, part);
    if (!fs.existsSync(p)) continue;
    if (fs.statSync(p).isFile()) { out.push(part); continue; }
    for (const e of fs.readdirSync(p, { recursive: true, withFileTypes: true })) {
      if (e.isFile()) out.push(path.relative(root, path.join(e.parentPath ?? e.path, e.name)).replace(/\\/g, '/'));
    }
  }
  return out.sort();
}
function listDir(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (e.isFile()) out.push(path.relative(dir, path.join(e.parentPath ?? e.path, e.name)).replace(/\\/g, '/'));
  }
  return out.sort();
}
const hash = (root, f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex');

const at = process.argv.indexOf('--check');
if (at < 0) {
  const version = JSON.parse(fs.readFileSync(path.join(REPO, '.claude-plugin', 'plugin.json'), 'utf8')).version;
  const lines = list(REPO).map((f) => `${hash(REPO, f)}  ${f}`);
  fs.writeFileSync(OUT, [
    `# Floorplan ${version}: SHA-256 of every file the plugin runs from.`,
    `# Check an installed copy: clone this release, then run node tools/checksums.mjs --check <installed folder>.`,
    ...lines, '',
  ].join('\n'));
  console.log(`✓ wrote ${path.basename(OUT)} for Floorplan ${version} (${lines.length} files)`);
  process.exit(0);
}

const dir = process.argv[at + 1];
if (!dir || dir.startsWith('--') || !fs.existsSync(dir)) {
  console.error('usage: node tools/checksums.mjs --check <installed plugin or skill folder> [--skill]');
  process.exit(1);
}
const skillMode = process.argv.includes('--skill')
  || (fs.existsSync(path.join(dir, 'SKILL.md')) && !fs.existsSync(path.join(dir, 'skills')));
const text = fs.readFileSync(OUT, 'utf8');
const version = /^# Floorplan (\S+):/m.exec(text)?.[1] || '?';
const allWant = text.split('\n').filter((l) => /^[0-9a-f]{64}  /.test(l)).map((l) => [l.slice(66), l.slice(0, 64)]);
const want = new Map(
  skillMode
    ? allWant.filter(([f]) => f.startsWith(SKILL_PREFIX)).map(([f, h]) => [f.slice(SKILL_PREFIX.length), h])
    : allWant
);
const have = skillMode ? listDir(dir) : list(dir);
const changed = have.filter((f) => want.has(f) && want.get(f) !== hash(dir, f));
const extra = have.filter((f) => !want.has(f));
const missing = [...want.keys()].filter((f) => !have.includes(f));
if (!changed.length && !extra.length && !missing.length) {
  console.log(
    skillMode
      ? `✓ ${dir} matches Floorplan ${version}: all ${want.size} skill files are identical.`
      : `✓ ${dir} matches Floorplan ${version}: all ${want.size} files are identical.`
  );
  process.exit(0);
}
console.log(`✗ ${dir} doesn't match Floorplan ${version}.`);
for (const [label, files] of [['Changed', changed], ['Not in the release', extra], ['Missing', missing]]) {
  if (files.length) console.log(`${label}:\n${files.map((f) => `  ${f}`).join('\n')}`);
}
process.exit(1);
