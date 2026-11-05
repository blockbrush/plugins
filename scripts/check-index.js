#!/usr/bin/env node
// Checks index.json: every plugin has the fields Blockbrush needs, and its URL points at a fixed version.
const fs = require('fs'), path = require('path');
const PERMS = new Set(['read-selection', 'read-build', 'edit-build', 'ui-panel', 'download']);
const problems = [];
let index;
try { index = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'index.json'), 'utf8')); }
catch (e) { console.error(`index.json is not valid JSON (${e.message})`); process.exit(1); }
const ids = new Set();
for (const [i, p] of (index.plugins || []).entries()) {
  const bad = msg => problems.push(`plugins[${i}] ${p.id || ''}: ${msg}`);
  for (const k of ['id', 'name', 'author', 'url']) if (typeof p[k] !== 'string' || !p[k].trim()) bad(`"${k}" is required`);
  if (ids.has(p.id)) bad('id used twice'); ids.add(p.id);
  if (p.url && !/^https:\/\//.test(p.url)) bad('url must be https');
  if (p.url && /\/(main|master)\//.test(p.url)) bad('url must point at a tag or commit, not a branch');
  for (const perm of p.permissions || []) if (!PERMS.has(perm)) bad(`unknown permission "${perm}"`);
}
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log(`${(index.plugins || []).length} plugins OK`);
