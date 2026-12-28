#!/usr/bin/env node
// Checks this repo: index.json against index.schema.json's rules, and every plugin.json here (template, examples)
// against the manifest rules in docs/api.md.
//
//   node scripts/check.js            the files in the repo
//   node scripts/check.js --fetch    also fetches each listed plugin and checks it matches its entry
//                                    (its plugin.json, and its main script's size and SHA-256)
//
// No dependencies. The rules here and in index.schema.json must stay the same.
const fs = require("fs"), path = require("path"), crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const PERMS = ["read-selection", "read-clicks", "read-build", "read-objects", "add-object", "change-blocks", "edit-timeline"];
const ID = /^[a-z0-9][a-z0-9-]{1,39}$/, VERSION = /^\d+\.\d+\.\d+$/, MAIN = /^[A-Za-z0-9_.-]+\.js$/;
const URL_PINNED = /^https:\/\/raw\.githubusercontent\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/[0-9a-f]{40}\/([A-Za-z0-9_.-]+\/)*plugin\.json$/;
const MANIFEST_MAX = 16 * 1024, MAIN_MAX = 512 * 1024, PICTURE = /^[A-Za-z0-9_-]{1,60}\.(png|jpg|webp)$/, PICTURE_MAX = 300 * 1024;
const ICON = /^M[MLHVCSQTAZ0-9 ,.+-]*$/i; // path data and nothing else
const TAGS = ["building", "terrain", "decoration", "farms", "redstone", "materials", "video"];
const problems = [];

const isText = (v, min, max) => typeof v === "string" && v.trim().length >= min && v.length <= max;
const readJSON = file => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8")); }
  catch (e) { problems.push(`${file}: not valid JSON (${e.message})`); return null; }
};

// The manifest rules (docs/api.md, "The manifest").
function checkManifest(m, where, bad = msg => problems.push(`${where}: ${msg}`)) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return bad("not a JSON object");
  if (!ID.test(m.id || "")) bad('"id" must be 2–40 lower-case letters, digits and dashes');
  if (!isText(m.name, 1, 40)) bad('"name" must be 1–40 characters');
  if (!VERSION.test(m.version || "")) bad('"version" must look like 1.0.0');
  if (!isText(m.author, 1, 40)) bad('"author" must be 1–40 characters');
  if (m.description != null && !isText(m.description, 0, 200)) bad('"description" must be up to 200 characters');
  if (m.api !== 1) bad('"api" must be 1');
  if (m.kind !== undefined && !["shape", "brush", "motion"].includes(m.kind)) bad('"kind" must be "shape", "brush" or "motion", or left out');
  if (m.tools !== undefined && (m.kind !== "brush" || !Array.isArray(m.tools) || !m.tools.length || new Set(m.tools).size !== m.tools.length || !m.tools.every(t => ["build", "paint", "sculpt"].includes(t)))) bad('"tools" is for a brush: a list of "build", "paint" and "sculpt", each at most once');
  if (m.motions !== undefined && (m.kind !== "motion" || !Array.isArray(m.motions) || !m.motions.length || m.motions.length > 20 || !m.motions.every(o => o && ID.test(o.id || "") && isText(o.name, 1, 40)) || new Set(m.motions.map(o => o.id)).size !== m.motions.length)) bad('"motions" is for "kind": "motion": 1 to 20 of { "id", "name" }, each id once');
  if (m.main !== undefined && (typeof m.main !== "string" || !MAIN.test(m.main) || m.main.startsWith("."))) bad('"main" must be a .js file name in the same folder');
  if (m.permissions !== undefined && !Array.isArray(m.permissions)) bad('"permissions" must be a list');
  else if (m.permissions) {
    for (const p of m.permissions) if (!PERMS.includes(p)) bad(`unknown permission "${p}"`);
    if (new Set(m.permissions).size !== m.permissions.length) bad("a permission is listed twice");
  }
  if (m.icon !== undefined && !(Array.isArray(m.icon) && m.icon.length <= 12 && m.icon.join("").length <= 1500 && m.icon.every(d => typeof d === "string" && ICON.test(d)))) bad('"icon" must be up to 12 SVG paths ("M4 7h3…"), 1,500 characters in all');
  if (m.tags !== undefined && !(Array.isArray(m.tags) && m.tags.length <= 3 && new Set(m.tags).size === m.tags.length && m.tags.every(t => TAGS.includes(t)))) bad(`"tags" must be up to 3 of: ${TAGS.join(", ")}`);
  if (m.homepage != null && !/^https:\/\//.test(m.homepage)) bad('"homepage" must be an https address');
}

// The index (index.schema.json).
const index = readJSON("index.json");
const KEYS = ["id", "name", "author", "description", "version", "api", "permissions", "url", "sha256", "source", "added"];
if (index) {
  for (const k of Object.keys(index)) if (!["$schema", "version", "plugins"].includes(k)) problems.push(`index.json: unknown field "${k}"`);
  if (index.version !== 1) problems.push('index.json: "version" must be 1');
  if (!Array.isArray(index.plugins)) problems.push('index.json: "plugins" must be a list');
  const ids = new Set();
  for (const [i, p] of (index.plugins || []).entries()) {
    const bad = msg => problems.push(`index.json plugins[${i}] ${p && p.id || ""}: ${msg}`);
    if (!p || typeof p !== "object") { bad("not an object"); continue; }
    for (const k of KEYS) if (!(k in p)) bad(`"${k}" is required`);
    for (const k of Object.keys(p)) if (!KEYS.includes(k) && k !== "picture" && k !== "tags" && k !== "kind" && k !== "motions" && k !== "tools") bad(`unknown field "${k}"`);
    checkManifest(p, null, bad);
    if (ids.has(p.id)) bad("id listed twice"); ids.add(p.id);
    if (!URL_PINNED.test(p.url || "")) bad('"url" must be the raw.githubusercontent.com address of its plugin.json, pinned to a 40-character commit');
    if (!/^[0-9a-f]{64}$/.test(p.sha256 || "")) bad('"sha256" must be 64 lower-case hex characters');
    if ("picture" in p && !(typeof p.picture === "string" && PICTURE.test(p.picture))) bad('"picture" must be a .png, .jpg or .webp file name beside its plugin.json');
    if (!/^https:\/\//.test(p.source || "")) bad('"source" must be an https address');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.added || "")) bad('"added" must be a date like 2026-11-10');
  }
}

// Our own manifests.
const manifests = ["template/plugin.json"];
for (const d of fs.readdirSync(path.join(ROOT, "examples"), { withFileTypes: true })) {
  if (d.isDirectory()) manifests.push(`examples/${d.name}/plugin.json`);
}
for (const file of manifests) {
  const m = readJSON(file);
  if (!m) continue;
  checkManifest(m, file);
  const main = m.main || "main.js";
  if (MAIN.test(main) && !fs.existsSync(path.join(ROOT, path.dirname(file), main))) problems.push(`${file}: "${main}" is missing`);
}

// Fetch each listed plugin and compare it with its entry.
async function fetchCapped(url, max) {
  const res = await fetch(url, { redirect: "error" });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > max) throw new Error(`${url}: ${buf.length} bytes, over the ${max} limit`);
  return buf;
}
async function fetchAll() {
  for (const p of (index && index.plugins) || []) {
    const bad = msg => problems.push(`${p.id} (fetched): ${msg}`);
    try {
      const m = JSON.parse((await fetchCapped(p.url, MANIFEST_MAX)).toString("utf8"));
      checkManifest(m, null, bad);
      for (const k of ["id", "version", "api", "kind"]) if (m[k] !== p[k]) bad(`plugin.json says ${k} ${JSON.stringify(m[k])}, the index ${JSON.stringify(p[k])}`);
      if (JSON.stringify(m.motions) !== JSON.stringify(p.motions)) bad("its motions aren't the ones in the index");
      if (JSON.stringify(m.tools) !== JSON.stringify(p.tools)) bad("the tools it's for aren't the ones in the index");
      const asked = [...(m.permissions || [])].sort().join(","), listed = [...p.permissions].sort().join(",");
      if (asked !== listed) bad(`plugin.json asks for [${asked}], the index lists [${listed}]`);
      if ((m.tags || []).join() !== (p.tags || []).join()) bad(`plugin.json's tags are [${m.tags || ""}], the index's [${p.tags || ""}]`);
      const main = await fetchCapped(new URL(m.main || "main.js", p.url).href, MAIN_MAX);
      const sha = crypto.createHash("sha256").update(main).digest("hex");
      if (sha !== p.sha256) bad(`its ${m.main || "main.js"} has SHA-256 ${sha}, the index ${p.sha256}`);
      if (p.picture) await fetchCapped(new URL(p.picture, p.url).href, PICTURE_MAX);
    } catch (e) { bad(e.message); }
  }
}

(process.argv.includes("--fetch") ? fetchAll() : Promise.resolve()).then(() => {
  if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
  console.log(`index: ${((index && index.plugins) || []).length} plugins OK; manifests: ${manifests.length} OK`);
});
