// Do the random circuits load and run in the real game, does nothing fall off them, and does shrink cut a failure down?
//   node scripts/redstone/check-random.js [count] [--kinds later]
const { circuit, shrink, KINDS } = require("./random"), { compare, trace, explain, room } = require("./compare"), F = require("./facts");
const count = +(process.argv.find(a => /^\d+$/.test(a)) || 300), kinds = process.argv.includes("later") ? KINDS.map(k => k.name) : undefined;
(async () => {
  const lab = await require("./lab").open(); let bad = 0;
  const ok = (what, good, more = "") => { if (!good) bad++; console.log((good ? "PASS " : "FAIL ") + what + (good ? "" : "\n" + more)); };
  try {
    // every circuit runs its steps without the lab throwing
    let t0 = Date.now(), errs = [], ticks = 0, modes = {};
    for (let seed = 1; seed <= count; seed++) {
      const s = circuit(seed, { kinds }); modes[s.mode] = (modes[s.mode] || 0) + 1; ticks += s.steps.reduce((n, x) => n + (x.tick || 0), 0);
      const T = await trace(lab, s), e = T.find(o => o.error); if (e) errs.push(`seed ${seed}: ${e.error}`);
    }
    const secs = (Date.now() - t0) / 1000;
    ok(`${count} circuits run in the lab (${JSON.stringify(modes)}, ${ticks} ticks in all, ${secs.toFixed(1)} s)`, !errs.length, errs.slice(0, 5).join("\n"));
    // loaded and woken, nothing falls off in 5 ticks
    const fell = [];
    for (let seed = 1; seed <= count; seed++) {
      const s = circuit(seed, { kinds }), blocks = s.blocks.map(b => [b[0], b[1], b[2], b[3]]);
      await lab.load(blocks, "wake", room(s)); await lab.tick(5);
      const now = new Set((await lab.all()).map(c => c.slice(0, 3).join())), lost = blocks.filter(b => !now.has(b.slice(0, 3).join()));
      if (lost.length || now.size !== blocks.length) fell.push(`seed ${seed}: ${lost.map(b => b[3] + "@" + b.slice(0, 3)).join(" ")} (${now.size} now, ${blocks.length} loaded)`);
    }
    ok(`nothing falls off ${count} circuits when they wake`, !fell.length, fell.slice(0, 8).join("\n"));
    // shrink with a made-up test: fails while a lit torch stands next to a lamp
    const next = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) === 1;
    const torchLamp = async s => s.blocks.some(t => /^redstone_(wall_)?torch/.test(t[3]) && F.parse(t[3]).props.lit === "true" && s.blocks.some(l => /^redstone_lamp/.test(l[3]) && next(t, l)));
    let seed = 1; while (!(await torchLamp(circuit(seed, { kinds })))) seed++;
    const big = circuit(seed, { kinds }), small = await shrink(big, torchLamp);
    ok(`shrink: seed ${seed}'s ${big.blocks.length} blocks and ${big.steps.length} steps cut to a torch and a lamp`, small.blocks.length === 2 && small.steps.length === 0 && await torchLamp(small), JSON.stringify(small));
    ok("shrink moved nothing", small.blocks.every(b => big.blocks.some(c => c.slice(0, 3).join() === b.slice(0, 3).join())));
    // shrink against a lab that lights lamps a tick late
    const late = { load: (...a) => lab.load(...a), use: (...a) => lab.use(...a), put: (...a) => lab.put(...a), all: () => lab.all(),
      tick: async k => { const T = await lab.tick(k); for (let i = T.length - 1; i >= 0; i--) { const lit = T[i].changed.filter(c => /redstone_lamp.*lit=true/.test(c[3])); if (!lit.length) continue; T[i].changed = T[i].changed.filter(c => !lit.includes(c)); if (T[i + 1]) T[i + 1].changed.push(...lit); } return T; } };
    const fails = async s => (await compare(late, lab, s)) !== null;
    seed = 1; while (!(await fails(circuit(seed, { kinds })))) seed++;
    const c = circuit(seed, { kinds }); t0 = Date.now();
    const cut = await shrink(c, fails), d = await compare(late, lab, cut);
    ok(`shrink against a late lamp: seed ${seed}'s ${c.blocks.length} blocks cut to ${cut.blocks.length}, ${cut.steps.length} steps, in ${((Date.now() - t0) / 1000).toFixed(1)} s`,
      d && d.kind === "missing" && /redstone_lamp/.test(d.b) && cut.blocks.length <= 6, explain(cut, d));
    console.log(explain(cut, d, ["late lab", "lab"]));
  } finally { await lab.close(); }
  console.log(bad ? `${bad} FAILED` : "All good"); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
