// Runs real builds on the core and on the game, and says where they part:
//   node scripts/redstone/check-schematics.js [folder or file.litematic] [ticks]
// Each .litematic is put down as it is, left alone for a while, then every lever and button in it is used, and used again.
// The folder is ~/Documents/Projects/redstone-schematics unless given: other people's builds, so they don't belong in this repository.
const fs = require("fs"), os = require("os"), path = require("path");
const { read } = require("./schematic"), { compare, explain } = require("./compare");
const at = process.argv[2] || path.join(os.homedir(), "Documents/Projects/redstone-schematics"), T = +process.argv[3] || 60;

(async () => {
  const files = fs.statSync(at).isDirectory() ? fs.readdirSync(at).filter(f => /\.litematic$/.test(f)).map(f => path.join(at, f)) : [at];
  const core = require("./core").open(), lab = await require("./lab").open(); let bad = 0;
  try {
    for (const f of files) {
      const r = read(f), use = r.blocks.filter(b => /^lever|_button\b/.test(b[3])).map(b => ({ use: b.slice(0, 3) })), steps = [{ tick: 20 }];
      for (const u of [...use, ...use]) steps.push(u, { tick: T });
      const script = { mode: "raw", blocks: r.blocks, steps }, d = await compare(core, lab, script), n = core.lost().length;
      console.log(`${d ? "FAIL" : "PASS"} ${path.basename(f)}: ${r.blocks.length} blocks, ${use.length} to use${n ? `, ${n} places not run` : ""}${r.entities.length ? `, ${r.entities.length} entities left out` : ""}`);
      if (d) { bad++; console.log("  " + explain({ ...script, blocks: [] }, d).split("\n\nscript")[0].replace(/\n/g, "\n  ")); }
    }
  } finally { await lab.close(); }
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
