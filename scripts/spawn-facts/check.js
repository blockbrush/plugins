// Checks what examples/who-can-spawn says about blocks, mobs, biomes and what animals stand on against a copy of the game. No game files belong
// in this repo: both inputs are made from your own game and stay on your computer.
//
//   unzip -q ~/Library/Application\ Support/minecraft/versions/26.4.1/26.4.1.jar 'data/minecraft/worldgen/biome/*' 'data/minecraft/tags/block/*' -d /tmp/game
//   CP=<the jar and every library its .json names, joined with ":">     (the jar's names are readable since 26.1)
//   javac -cp "$CP" -d /tmp/cls scripts/spawn-facts/Dump.java && java -cp "/tmp/cls:$CP" Dump /tmp/dump.txt
//   node scripts/spawn-facts/check.js /tmp/dump.txt /tmp/game
"use strict";
const fs = require("fs"), path = require("path");
const [dump, game] = process.argv.slice(2);
if (!dump || !game) { console.error("node check.js <dump.txt> <unpacked jar>"); process.exit(2); }
const src = fs.readFileSync(path.join(__dirname, "../../examples/who-can-spawn/main.js"), "utf8");
const { facts, MOBS, biomes, ON } = new Function("blockbrush", src + "\n;return { facts, MOBS, biomes, ON };")();
const wrong = new Map(), say = (what, s) => { const k = s.replace(/\[.*/, "") + ": " + what; wrong.set(k, (wrong.get(k) || new Set()).add(s)); };
const blocks = new Set();
let states = 0;
for (const line of fs.readFileSync(dump, "utf8").split("\n")) {
  if (line.startsWith("E|")) {
    const e = line.split("|"), m = MOBS[e[1]];
    if (m && (Math.abs(m[0] - e[5]) > 0.001 || Math.abs(m[1] - e[6]) > 0.001) && !/^(slime|magma_cube|sulfur_cube)$/.test(e[1])) say(`size ${m} for ${e[5]} × ${e[6]}`, e[1]);
    if (m && !!(m[2] || "").includes("fire") !== (e[8] === "true")) say("fire immune", e[1]);
    continue;
  }
  if (!line.startsWith("Block{")) continue;
  blocks.add(line.replace(/^Block\{(?:minecraft:)?(.*?)\}.*/, "$1"));
  const c = line.split("|"), name = c[0].replace(/^Block\{(.*?)\}/, "$1"), F = facts(name), bit = v => (v ? "1" : "0"), leaves = /_leaves$/.test(F.n);
  states++;
  if (bit(F.floor) !== c[1]) say(`floor should be ${c[1]}`, name);
  if (bit(F.floor || F.n === "magma_block") !== c[2]) say(`floor for the fire immune should be ${c[2]}`, name);
  if (bit(F.floor || leaves) !== c[3]) say(`floor for an ocelot should be ${c[3]}`, name);
  const free = !F.whole && !F.water && !F.lava && !F.signal && !F.hurts;
  // (tags aren't loaded outside a world, so rails, fire and campfires come out free there)
  if (bit(free && !F.burns) !== c[4] && !/rail$|fire$/.test(F.n)) say(`room should be ${c[4]}`, name);
  if (bit(free) !== c[5] && !/rail$/.test(F.n)) say(`room for the fire immune should be ${c[5]}`, name);
  if ((F.water ? "water" : F.lava ? "lava" : "") !== c[6].replace("flowing_", "")) say(`fluid should be "${c[6]}"`, name);
  if (F.light !== +c[7]) say(`light ${F.light} should be ${c[7]}`, name);
  // (a vein or clump on no side at all isn't a block anyone has)
  if (!/^(sculk_vein|resin_clump)$/.test(F.n) && (F.stops ? 15 : F.dims ? 1 : 0) !== +c[8]) say(`dampening ${F.stops ? 15 : F.dims ? 1 : 0} should be ${c[8]}`, name);
  // faces: the game's order is down, up, north, south, west, east; ours −x, +x, −z, +z, −y, +y
  const theirs = +c[9], ours = [4, 5, 2, 3, 0, 1].reduce((n, q, i) => n | (F.faces >> q & 1) << i, 0);
  if (!F.stops && ours !== theirs) say(`faces ${ours} should be ${theirs}`, name);
  // does each monster bump into it, wherever it can be round it?
  const real = c[10].split(";").filter(s => s.trim()).map(s => s.trim().split(" ").map(Number));
  for (const [mob, [w, h]] of Object.entries(MOBS)) {
    const a = 0.5 - w / 2, b = 0.5 + w / 2, s = Math.ceil(w / 2 - 0.5);
    const hits = (boxes, dx, dy, dz) => boxes.some(q => dx + q[3] / 16 > a && dx + q[0] / 16 < b && dz + q[5] / 16 > a && dz + q[2] / 16 < b && dy + q[4] / 16 > 0 && dy + q[1] / 16 < h);
    for (let dy = -1; dy < h; dy++) for (let dz = -s; dz <= s; dz++) for (let dx = -s; dx <= s; dx++) if (hits(F.boxes, dx, dy, dz) !== hits(real, dx, dy, dz)) say(`${mob} ${hits(real, dx, dy, dz) ? "should bump into it" : "should fit"} ${dy < 0 ? "from above" : dx || dz ? "beside it" : ""}`, name);
  }
}
const dir = path.join(game, "data/minecraft/worldgen/biome"), seen = new Set();
for (const f of fs.readdirSync(dir)) {
  const id = f.replace(".json", ""), B = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")), at = (B.attributes || {})["minecraft:gameplay/natural_mob_spawns"] || {};
  const all = (at.argument || at).spawns_by_category || {}, ours = biomes.get(id);
  seen.add(id);
  if (!ours) { if (id !== "the_void") say("biome missing", id); continue; }
  for (const c of new Set([...Object.keys(all), ...Object.keys(ours.lists)])) {
    const sum = new Map(); for (const s of all[c] || []) { const t = s.type.replace("minecraft:", ""); sum.set(t, (sum.get(t) || 0) + s.weight); if (!MOBS[t]) say("no such mob here", t); }
    const a = [...sum].map(x => x.join(" ")).sort().join(), b = (ours.lists[c] || []).map(s => s.mob + " " + s.weight).sort().join();
    if (a !== b) say(`${c}: the biome has ${a || "nothing"}, ours ${b || "nothing"}`, id);
  }
}
// what each animal stands on: the game's block tags, block by block
const tags = path.join(game, "data/minecraft/tags/block"), tag = n => JSON.parse(fs.readFileSync(path.join(tags, n + ".json"), "utf8")).values.flatMap(v => { v = v.id || v; return v[0] === "#" ? tag(v.slice(11)) : [v.slice(10)]; });
const TAG = { animal: "animals", fox: "foxes", wolf: "wolves", ice_bear: "polar_bears_spawnable_on_alternate", polar_bear: "animals", turtle: "sand" };
for (const [mob, on] of Object.entries(ON)) {
  const n = TAG[mob] || mob + "s", T = new Set(tag(/_on|^sand$/.test(n) ? n : fs.existsSync(path.join(tags, n + "_spawnable_on.json")) ? n + "_spawnable_on" : mob + "_spawnable_on"));
  for (const b of blocks) if (b !== "air" && on.is.test(b) !== T.has(b)) say(`stands on it: ${T.has(b)}`, `${mob} on ${b}`);
}
for (const id of biomes.keys()) if (!seen.has(id)) say("no such biome", id);
for (const [k, s] of wrong) console.log(`${k}  (${s.size}, e.g. ${[...s][0]})`);
console.log(`${states} block states, ${seen.size} biomes, ${Object.keys(MOBS).length} mobs: ${wrong.size ? wrong.size + " differences" : "all as the game says"}`);
process.exit(wrong.size ? 1 : 0);
