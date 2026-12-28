#!/usr/bin/env node
// Serves this repo to a Blockbrush on this computer, with a shelf of its own made from the folders here:
//
//   node scripts/serve.js            port 8910 (or: node scripts/serve.js 8911)
//
// Then open Blockbrush with ?debug&plugins=http://localhost:8910/index.json. Its index.json lists the plugins in
// examples/ as they are on disk now, so an edit shows after a reload. No dependencies.
const fs = require("fs"), path = require("path"), http = require("http"), crypto = require("crypto");
const ROOT = path.join(__dirname, ".."), PORT = +process.argv[2] || 8910, HOST = `http://localhost:${PORT}`;
const TYPES = { ".json": "application/json", ".js": "text/javascript", ".md": "text/plain", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

// not for the shelf: the Redstone tester is part of the site (its tools/redstone.js puts it there), and Floor plan isn't good enough yet
const HELD = new Set(["redstone-tester", "floor-plan"]);

function shelf() {
  const plugins = [], dir = path.join(ROOT, "examples");
  for (const name of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, name, "plugin.json");
    if (HELD.has(name) || !fs.existsSync(file)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(file, "utf8")), main = fs.readFileSync(path.join(dir, name, m.main || "main.js"));
      const picture = ["preview.jpg", "preview.png", "preview.webp"].find(f => fs.existsSync(path.join(dir, name, f)));
      plugins.push({ id: m.id, name: m.name, author: m.author, description: m.description || "", version: m.version, api: m.api, kind: m.kind, tools: m.tools, motions: m.motions, permissions: m.permissions || [], tags: m.tags,
        url: `${HOST}/examples/${name}/plugin.json`, sha256: crypto.createHash("sha256").update(main).digest("hex"), source: m.homepage, picture, added: new Date().toISOString().slice(0, 10) });
    } catch (e) { console.error(`${name}: ${e.message}`); }
  }
  return JSON.stringify({ version: 1, plugins }, null, 2);
}

http.createServer((req, res) => {
  const head = type => ({ "Content-Type": type + (/^image/.test(type) ? "" : "; charset=utf-8"), "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
  let p;
  try { p = decodeURIComponent(new URL(req.url, HOST).pathname); } catch (e) { res.writeHead(400); res.end(); return; }
  if (p === "/index.json") { res.writeHead(200, head(TYPES[".json"])); res.end(shelf()); return; }
  const file = path.join(ROOT, p), type = TYPES[path.extname(file)];
  if (!file.startsWith(ROOT + path.sep) || p.includes("/.") || !type || !fs.existsSync(file)) { res.writeHead(404, head("text/plain")); res.end("Not found"); return; }
  res.writeHead(200, head(type)); res.end(fs.readFileSync(file));
}).listen(PORT, "localhost", () => console.log(`Open Blockbrush with ?debug&plugins=${HOST}/index.json`));
