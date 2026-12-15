#!/usr/bin/env node
// Validates every skills/<name>/SKILL.md against the Agent Skills format:
// YAML frontmatter with name and description, name matches the folder, size under 24,000 bytes.
// Also checks that the plugin manifests are valid JSON. No dependencies.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.argv[2] || '.');
const MAX_BYTES = 24000; // Antigravity preloads at most 24 KB of a SKILL.md
const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const errors = [];
const fail = (file, msg) => errors.push(`${path.relative(ROOT, file)}: ${msg}`);

function frontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!m) return null;
  const fields = {};
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const top = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (top) {
      key = top[1];
      let v = top[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      fields[key] = v;
    } else if (key && /^\s+\S/.test(line) && typeof fields[key] === 'string' && !line.trim().match(/^[A-Za-z0-9_-]+:/)) {
      fields[key] = (fields[key] + ' ' + line.trim()).trim(); // folded continuation line
    }
  }
  return fields;
}

const skillsDir = path.join(ROOT, 'skills');
if (!fs.existsSync(skillsDir)) { console.error('no skills/ directory'); process.exit(1); }
const dirs = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
if (!dirs.length) fail(skillsDir, 'no skills found');

for (const d of dirs) {
  const file = path.join(skillsDir, d.name, 'SKILL.md');
  if (!fs.existsSync(file)) { fail(path.join(skillsDir, d.name), 'missing SKILL.md'); continue; }
  const bytes = fs.statSync(file).size;
  const text = fs.readFileSync(file, 'utf8');
  if (bytes >= MAX_BYTES) fail(file, `is ${bytes} bytes; keep it under ${MAX_BYTES}`);
  const fm = frontmatter(text);
  if (!fm) { fail(file, 'missing YAML frontmatter (--- ... ---) at the top'); continue; }
  if (!fm.name) fail(file, 'frontmatter has no name');
  else {
    if (fm.name !== d.name) fail(file, `name "${fm.name}" does not match folder "${d.name}"`);
    if (fm.name.length > 64 || !NAME_RE.test(fm.name)) fail(file, `name "${fm.name}" must be 1-64 lowercase letters, digits and single hyphens`);
  }
  if (!fm.description) fail(file, 'frontmatter has no description');
  else if (fm.description.length > 1024) fail(file, `description is ${fm.description.length} characters; max 1024`);
  if (fm.compatibility && fm.compatibility.length > 500) fail(file, 'compatibility is over 500 characters');
  console.log(`${errors.length ? '' : 'ok  '}skills/${d.name}/SKILL.md (${bytes} bytes)`);
}

for (const rel of ['.claude-plugin/plugin.json', '.claude-plugin/marketplace.json', '.antigravity-plugin/plugin.json']) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) { fail(file, 'missing'); continue; }
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!j.name) fail(file, 'has no name');
    console.log(`ok  ${rel}`);
  } catch (e) { fail(file, `invalid JSON: ${e.message}`); }
}

if (errors.length) {
  console.error('\n' + errors.map((e) => `error: ${e}`).join('\n'));
  process.exit(1);
}
console.log(`\n${dirs.length} skill(s) valid`);
