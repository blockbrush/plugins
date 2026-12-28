// Runs real builds on the core and on the game, and says where they part:
//   node scripts/redstone/check-schematics.js [folder or file] [ticks] [--server paper|'{json}'] [--only word]
// Each build (.litematic, .schem, .nbt; folders are looked through) is put down as it is, left alone for a while, then every lever and
// button in it is used, and used again; without any, up to 8 of its note blocks, repeaters, trapdoors and the like. With --server the game is Paper set that way (servers.js).
//   ... --parts   needs no game: the core as Minecraft against the core as each server, for which builds end up another way there: what
//                 stands once it has settled after each use is compared, not the order things happened in
// The folder is ~/Documents/Projects/redstone-schematics unless given: other people's builds, so they don't belong in this repository.
const fs = require("fs"), os = require("os"), path = require("path");
const { read } = require("./schematic"), { compare, explain } = require("./compare"), SRV = require("./servers");
const srv = SRV.fromArgs(process.argv.slice(2)), rest = srv.rest, parts = rest.includes("--parts"), oi = rest.indexOf("--only"), only = oi < 0 ? "" : rest[oi + 1].toLowerCase();
const args = rest.filter((a, i) => a !== "--parts" && (oi < 0 || i !== oi && i !== oi + 1));
const at = args[0] || path.join(os.homedir(), "Documents/Projects/redstone-schematics"), T = +args[1] || 60, USES = 40, BIG = 250000;
const builds = p => fs.statSync(p).isDirectory() ? fs.readdirSync(p).sort().flatMap(f => f[0] === "." ? [] : builds(path.join(p, f))) : /\.(litematic|schem|nbt)$/i.test(p) ? [p] : [];
const PAPER = SRV.SERVERS.paper, AS = [["paper", PAPER], ["paper, dust by Alternate Current", { ...PAPER, redstone: "ALTERNATE_CURRENT" }], ["paper, dust by Eigencraft", { ...PAPER, redstone: "EIGENCRAFT" }]];

(async () => {
  const open = s => require("./core").open({ server: s }), count = { PASS: 0, FAIL: 0, SKIP: 0 };
  for (const f of builds(at)) {
    const name = path.relative(fs.statSync(at).isDirectory() ? at : path.dirname(at), f); if (only && !name.toLowerCase().includes(only)) continue;
    const say = (word, t) => { count[word]++; console.log(`${word} ${name}: ${t}`); };
    let r; try { r = read(f); } catch (e) { say("SKIP", e.message); continue; }
    // (a tall one starts further down, or its top is over the height the game builds to)
    const top = r.blocks.reduce((m, b) => Math.max(m, b[1]), 0); if (top > 200) for (const b of r.blocks) b[1] -= Math.min(60, top - 200);
    if (!r.blocks.length || r.blocks.length > BIG) { say("SKIP", r.blocks.length + " blocks"); continue; }
    const by = re => r.blocks.filter(b => re.test(b[3])).map(b => ({ use: b.slice(0, 3) })), all = by(/^lever|_button\b/), other = all.length ? [] : by(/^(?!iron_)(note_block|repeater|comparator|\w+_(trapdoor|fence_gate))\b/);
    const use = all.length ? all.slice(0, USES) : other.filter((_, i) => i % Math.ceil(other.length / 8) === 0), steps = [{ tick: 20 }];
    for (const u of [...use, ...use]) steps.push(u, { tick: T });
    const script = { mode: "raw", blocks: r.blocks, steps }, short = d => explain({ ...script, blocks: [] }, d).split("\n\nscript")[0].replace(/\n/g, "\n  ").slice(0, 900);
    const what = core => { const n = core.lost ? core.lost().length : 0; return `${r.blocks.length} blocks, ${all.length ? all.length + " to use" + (all.length > USES ? ` (the first ${USES} used)` : "") : `no lever or button, ${use.length} other things used`}${n ? `, ${n} places not run` : ""}${r.entities.length ? `, ${r.entities.length} entities left out` : ""}`; };
    if (parts) try {
      const found = [], ends = async s => {
        const m = open(s), out = [], keep = async () => out.push(new Map((await m.all()).map(c => [c.slice(0, 3).join(" "), c[3] + (c[4] === undefined ? "" : " " + c[4])])));
        m.seed = 1; await m.load(r.blocks, "raw", r.blocks.map(b => b.slice(0, 3))); await m.tick(200); await keep();
        for (const u of [...use, ...use]) { await m.use(...u.use); await m.tick(200); await keep(); }
        return out;
      };
      // (against Minecraft's rules with Paper's dice, so chance alone doesn't show)
      const mc = await ends(SRV.SERVERS["vanilla-paper"]);
      for (const [as, s] of AS) {
        const sv = await ends(s), k = mc.findIndex((m, i) => m.size !== sv[i].size || [...m].some(([p, v]) => sv[i].get(p) !== v)); if (k < 0) continue;
        const off = [...new Set([...mc[k].keys(), ...sv[k].keys()])].filter(p => mc[k].get(p) !== sv[k].get(p)), p = off.find(p => !/redstone_wire/.test(mc[k].get(p) + sv[k].get(p))) || off[0];
        found.push(`${as}: ${k ? `after use ${k} of ${mc.length - 1}` : "left alone"} ${off.length} blocks differ, as at ${p}: ${mc[k].get(p) || "air"} in Minecraft, ${sv[k].get(p) || "air"} there`);
      }
      say(found.length ? "FAIL" : "PASS", what(open("vanilla")) + (found.length ? "\n  " + found.join("\n  ") : "")); continue;
    } catch (e) { say("SKIP", e.message); continue; }
    // (a big build leaves ticks behind in the game's world, so each gets a game of its own)
    // (Eigencraft picks an order by chance: its other orders are tried before the two are said to differ)
    const orders = srv.server.redstone === "EIGENCRAFT" ? [0, 1, 2, 3, ...Array.from({ length: 12 }, (_, i) => i + 1)].map((n, i) => i < 4 ? { eigFirst: n } : { eigFirst: "mixed", eigSeed: n }) : [{}];
    let first, d, core, tries = 0, ended = 0;
    try {
      for (const o of orders) {
        core = open({ ...srv.server, ...o }); const lab = await SRV.openLab(srv); tries++;
        try {
          d = await compare(core, lab, script);
          if (d && orders.length > 1) { const flat = async m => (await m.all()).map(c => c.slice(0, 4).join(" ")).sort().join("\n"); if (await flat(core) === await flat(lab)) ended++; }
        } finally { await lab.close(); }
        if (!d) break; first = first || d;
      }
      say(d ? "FAIL" : "PASS", what(core) + (d ? (tries > 1 ? `, ended the same in ${ended} of ${tries} tries` : "") + "\n  " + short(first) : tries > 1 ? `, the order chance picked found at try ${tries}` : ""));
    } catch (e) { say("SKIP", e.message); }
  }
  console.log(`${count.PASS} the same, ${count.FAIL} not, ${count.SKIP} left out`);
  process.exit(count.FAIL ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
