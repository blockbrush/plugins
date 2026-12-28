// Asks the real game what it says about every block state and writes facts.json (format: see facts.js).
//   node scripts/redstone/make-facts.js
const fs = require("fs"), path = require("path");
const KEYS = ["conductor", "sturdy", "center", "rigid", "source", "air", "solid", "fluid", "analog", "instrument", "firm", "replace", "drops", "push", "shape", "light"];
(async () => {
  const lab = await require("./lab").open();
  let blocks;
  try { blocks = await lab.facts(); } finally { await lab.close(); }
  // what blocks drop, every list once: 0 nothing, -1 left to chance; "." is the block's own item, "*" what grows in the pot
  const loot = [[]], lootOf = new Map([["-", 0], ["?", -1]]), DROPS = KEYS.indexOf("drops");
  for (const b of blocks) for (const s of b.states) {
    const own = b.name in blocks.stacks ? b.name : b.name.replace("wall_", ""), k = String(s[1][DROPS]).split("+").map(d => { const [i, n] = d.split(":"); return n ? (i === own ? "." : "potted_" + i === b.name ? "*" : i) + ":" + n : d; }).join("+");
    if (!lootOf.has(k)) { lootOf.set(k, loot.length); loot.push(k.split("+").map(d => { const [i, n] = d.split(":"); return n > 1 ? [i, +n] : [i]; })); }
    s[1][DROPS] = lootOf.get(k);
  }
  const kinds = [], kindOf = new Map(), kind = f => { const k = f.join(","); if (!kindOf.has(k)) { kindOf.set(k, kinds.length); kinds.push(f); } return kindOf.get(k); };
  const out = { version: lab.version, keys: KEYS, kinds, blocks: {}, stacks: blocks.stacks || {}, dispense: blocks.dispense || {}, lists: blocks.lists || {}, loot, shapes: blocks.shapes, veils: blocks.veils, items: blocks.items };
  // what furnaces make, and what burns in them, the items that burn alike together
  // water flows round a block or not mostly goes by whether it's firm: only the others are written down
  const I = blocks.items, stops = new Set(I.blocks_fluid_flow), firm = b => blocks.find(x => x.name === b).states[0][1][KEYS.indexOf("firm")];
  I.stops_flow = I.blocks_fluid_flow.filter(b => !firm(b)); I.lets_flow = blocks.filter(b => firm(b.name) && !stops.has(b.name)).map(b => b.name); delete I.blocks_fluid_flow;
  I.makes = {}; I.burns = {};
  for (const k of ["furnace", "blast_furnace", "smoker"]) {
    I.makes[k] = Object.fromEntries(Object.entries(I[k + "_makes"]).map(([i, v]) => { const [id, n, time, xp] = v.split(":"); return [i, [id, +n, +time, +xp]]; }));
    const alike = new Map();
    for (const [i, v] of Object.entries(I[k + "_burns"])) { if (!alike.has(v)) alike.set(v, []); alike.get(v).push(i); }
    I.burns[k] = [...alike].map(([v, items]) => { const [ticks, speed, left] = v.split(":"); if (left !== "-" && !left.endsWith("*1")) throw new Error("more than one left of a fuel"); return [+ticks, +speed, left === "-" ? null : left.slice(0, -2), items]; });
    delete I[k + "_makes"]; delete I[k + "_burns"];
  }
  // what crafters make: items by their number among all of them, in 36s; "~n" one of a list; recipes of the same pattern together
  const nth = new Map(Object.keys(out.stacks).sort().map((k, i) => [k, i.toString(36)])), some = [], someOf = new Map();
  const part = l => { if (l === "-") return ""; if (!l.includes("|")) return nth.get(l); if (!someOf.has(l)) { someOf.set(l, some.length); some.push(l.split("|").map(i => nth.get(i)).join(" ")); } return "~" + someOf.get(l).toString(36); };
  const shaped = {}, loose = [], turned = [], C = blocks.crafts;
  for (const [how, ...a] of C) {
    if (how === "s") {
      const cells = a[1].split(","), parts = [...new Set(cells.filter(c => c !== "-"))], k = a[0] + cells.map(c => c === "-" ? "." : String.fromCharCode(97 + parts.indexOf(c))).join("");
      (shaped[k] || (shaped[k] = [])).push([...parts.map(part), nth.get(a[2]) + (a[3] > 1 ? "*" + a[3] : "")].join(","));
    } else if (how === "l") loose.push([...a[0].split(",").map(part), nth.get(a[1]) + (a[2] > 1 ? "*" + a[2] : "")].join(","));
    else if (how === "t") turned.push([part(a[0]), part(a[1]), a[2], a[3], a[4], a[5] === "=" ? "=" : nth.get(a[5])].join(","));
  }
  I.crafts = { some, shaped: Object.fromEntries(Object.entries(shaped).map(([k, l]) => [k, l.join(" ")])), loose: loose.join(" "), turned: turned.join(" ") };
  console.log(`${C.length} recipes, ${(JSON.stringify(I.crafts).length / 1024).toFixed(0)} KB; run by a rule of their own: ${C.filter(c => c[0] === "z").map(c => c[1]).join(" ")}`);
  let states = 0;
  for (const b of blocks) {
    states += b.states.length;
    const names = b.props.map(p => p[0]), idx = b.states.map(([v, f]) => [v.map((x, i) => b.props[i][1].indexOf(x)), kind(f)]);
    // the fewest properties the facts depend on: drop each one in turn while no two states that differ only in it disagree
    let on = names.map((_, i) => i);
    for (let i = names.length - 1; i >= 0; i--) {
      const keep = on.filter(j => j !== i), seen = new Map(); let ok = true;
      for (const [v, k] of idx) { const key = keep.map(j => v[j]).join(","); if (seen.has(key) && seen.get(key) !== k) { ok = false; break; } seen.set(key, k); }
      if (ok) on = keep;
    }
    const e = {};
    if (b.props.length) e.p = Object.fromEntries(b.props);
    if (b.props.length) e.d = b.def;
    if (!on.length) e.f = idx[0][1];
    else {
      // a flat table over the chosen properties, mixed radix in the order listed, first property slowest
      const sizes = on.map(j => b.props[j][1].length), n = sizes.reduce((a, c) => a * c, 1), t = new Array(n).fill(-1);
      for (const [v, k] of idx) { let i = 0; for (let q = 0; q < on.length; q++) i = i * sizes[q] + v[on[q]]; t[i] = k; }
      if (t.includes(-1)) throw new Error("hole in the table of " + b.name);
      e.by = on.map(j => names[j]); e.f = t;
    }
    out.blocks[b.name] = e;
  }
  const file = path.join(__dirname, "facts.json"), text = JSON.stringify(out);
  fs.writeFileSync(file, text + "\n");
  console.log(`${blocks.length} blocks, ${states} states, ${kinds.length} kinds of facts, ${Object.values(out.blocks).filter(e => e.by).length} blocks keyed by properties; ${(text.length / 1024).toFixed(0)} KB`);
})().catch(e => { console.error(e); process.exit(1); });
