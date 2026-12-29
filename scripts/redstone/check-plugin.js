// The Redstone tester's own part against the simulator: every hand-made case is played through examples/redstone-tester/main.js with
// a stand-in for Blockbrush, tick by tick, and the build with its look on top must be what core.js has at every step.
//   node scripts/redstone/check-plugin.js [word]
// Contents too, as build.read hands them over, and how many items lie about. Both throw the same dice, as Start over's chance is held still here. Left out: item frames, and uses a click in the tester doesn't make.
const fs = require("fs"), path = require("path"), vm = require("vm");
const { cases } = require("./cases"), core = require("./core"), F = require("./facts");
const code = new vm.Script(fs.readFileSync(path.join(__dirname, "../../examples/redstone-tester/main.js"), "utf8"));
const at = (x, y, z) => x + "," + y + "," + z, bare = s => s.replace(/^minecraft:/, "");
const still = Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(Math), random: { value: () => 0 } });
const quiet = async () => { for (let i = 0; i < 60; i++) await null; };

// Blockbrush, as far as this plugin sees it
const given = (k, items) => {
  const at = k.split(",").map(Number), name = P => bare(P).split("[")[0];
  return s => name(s) === "lectern" ? { at, items: items.map(([, id]) => [0, "minecraft:" + id, 1, 0]), page: items[0][0], pages: items[0][2] }
    : { at, items: items.filter(i => i[1] !== "shut").map(([slot, id, n]) => [slot, "minecraft:" + bare(id).split(/[#(]/)[0], n, id.includes("(") ? 99 : +(id.split("#")[1] || 0)]), ...(items.some(i => i[1] === "shut") ? { shut: items.filter(i => i[1] === "shut").map(i => i[0]) } : null) };
};
function stand(build, held, [time, weather]) {
  const on = {}, look = new Map(), P = { values: { speed: "1", time: (time / 1000 + 6) % 24, weather }, look, build, problems: [], fields: {}, sent: 0, fire: async (e, d) => { for (const f of on[e] || []) f(d); await quiet(); } };
  const read = () => { const palette = [], xyz = [], ids = []; for (const [k, s] of build) { let i = palette.indexOf(s); if (i < 0) i = palette.push(s) - 1; xyz.push(...k.split(",").map(Number)); ids.push(i); } return { count: ids.length, blocks: { palette, xyz: Int32Array.from(xyz), ids: Uint16Array.from(ids) }, contents: [...held].filter(([k]) => build.has(k)).map(([k, i]) => given(k, i)(build.get(k))) }; };
  const take = f => { for (const g of f || []) P.fields[g.id] = { ...P.fields[g.id], ...g }; };
  P.api = {
    on: (n, f) => (on[n] || (on[n] = [])).push(f), notify: async () => {},
    build: { read: async () => read() }, selection: { read: async () => ({ count: 0 }) }, pick: { start: async () => ({ on: true }) },
    store: { get: async () => null, set: async () => {} },
    panel: { show: async s => { take(s.fields); return { values: P.values }; }, update: async s => { take(s.fields); return { values: {} }; } },
    view: { mark: async () => ({}), look: async ({ blocks: b, fresh }) => {
      if (fresh) look.clear();
      if (b) { P.sent += b.ids.length; for (let i = 0; i < b.ids.length; i++) { const k = at(...b.xyz.slice(i * 3, i * 3 + 3)), v = b.palette[b.ids[i]]; if (v === null) look.delete(k); else look.set(k, v); } }
      return { count: look.size };
    } }
  };
  return P;
}
(async () => {
  const word = process.argv[2] || "", list = cases.filter(c => c.name.includes(word));
  let good = 0, cut = 0, ticks = 0, bad = 0;
  for (const c of list) {
    const blocks = [...new Map(c.script.blocks.map(b => [at(b[0], b[1], b[2]), b])).values()].filter(b => !/item_frame/.test(b[3]) && F.canon(b[3]) !== "air").map(b => [b[0], b[1], b[2], F.canon(b[3]), ...(b[4] ? [b[4]] : [])]);
    // what hangs in the air in a case gets glass under it here too: the tester holds such blocks up, the simulator alone wouldn't
    const first = core.open(), there = new Set(blocks.map(b => at(b[0], b[1], b[2]))); first.load(blocks, "raw"); first.settle();
    for (const b of blocks.slice()) if (first.raw(b[0], b[1], b[2]).air && !there.has(at(b[0], b[1] - 1, b[2]))) blocks.push([b[0], b[1] - 1, b[2], "glass"]);
    const build = new Map(blocks.map(b => [at(b[0], b[1], b[2]), "minecraft:" + b[3]])), held = new Map(blocks.filter(b => b[4]).map(b => [at(b[0], b[1], b[2]), b[4]])), sky = c.script.sky || [6000, "clear"], P = stand(build, held, sky);
    code.runInNewContext({ blockbrush: P.api, performance: { now: () => 0 }, setTimeout: () => 0, clearTimeout: () => {}, console, Math: still });
    await quiet();
    P.values.speed = "step"; await P.fire("panel.changed", { id: "speed", values: P.values });
    const sim = core.open({ wild: true, seed: 1 });
    sim.ground = blocks.reduce((m, b) => Math.min(m, b[1]), Infinity);   // the tester has ground under the build
    sim.load(blocks, "raw"); sim.sky(...sky); sim.settle();
    let wrong = "";
    const check = where => {
      // blocks in the air are drawn off their place, each where the simulator has it to a sixteenth
      const air = sim.flying(); let drawn = 0;
      const flies = (k, l) => { const c = k.split(",").map(Number); return air.some(f => "minecraft:" + f[3] === l.name && [f[0] - 0.5, f[1], f[2] - 0.5].every((v, i) => Math.abs(c[i] + l.shift[i] - v) < 0.04)); };
      const want = new Map(sim.all().map(b => [at(b[0], b[1], b[2]), b]));
      for (const k of new Set([...want.keys(), ...build.keys(), ...P.look.keys()])) {
        const w = want.get(k), l = P.look.get(k), have = l === undefined ? build.get(k) || "air" : l;
        if (w && w[3].startsWith("moving_piston")) { const carries = w[4].split("~")[1].split("[")[0]; if (bare(have.name || have).split("[")[0] !== carries) wrong = `${where}, ${k}: shows ${JSON.stringify(have)}, moving there is ${w[4]}`; }
        else if (have.shift && flies(k, have)) { drawn++; continue; }
        else if (have.shift && /^minecraft:piston_head/.test(have.name) && !w) continue;
        else if ((have.name ? JSON.stringify(have) : bare(have)) !== (w ? w[3] : "air")) wrong = `${where}, ${k}: shows ${JSON.stringify(have)}, it's ${w ? w[3] : "air"}`;
        if (wrong) return false;
      }
      if (drawn !== air.length) wrong = `${where}: ${drawn} of ${air.length} blocks in the air shown`;
      const lie = sim.lying().reduce((n, e) => n + e[4], 0), said = P.fields.lying && !P.fields.lying.hidden ? parseInt(P.fields.lying.text) || 0 : 0;
      if (lie !== said) wrong = wrong || `${where}: the panel says ${said} items lie about, it's ${lie}`;
      return !wrong;
    };
    let ok = check("at the start"), stopped = false, i = 0;
    for (const st of c.script.steps) {
      if (!ok || stopped) break; i++;
      if (st.tick) for (let t = 0; t < st.tick && ok; t++) { sim.tick(1); await P.fire("panel.pressed", { id: "one" }); ticks++; ok = check(`step ${i}, tick ${t + 1}`); }
      else if (st.use) {
        const [x, y, z, how] = st.use, name = sim.raw(x, y, z).name;
        if (how != null || !(/^(lever|target|daylight_detector)$|_button$|_pressure_plate$|_fence_gate$/.test(name) || /_(trap)?door$/.test(name) && !/^iron_/.test(name))) { stopped = true; break; }
        sim.use(x, y, z); await P.fire("pick.clicked", { at: [x, y, z] }); ok = check(`step ${i}`);
      } else if (st.sky) {
        const [time, weather] = st.sky; sim.sky(time, weather, true);
        Object.assign(P.values, { time: (time / 1000 + 6) % 24, weather });
        for (const id of ["time", "weather"]) await P.fire("panel.changed", { id, values: P.values });
      } else if (st.drop) { stopped = true; break; } else if (st.put) {
        const [x, y, z, s] = st.put;
        if (/item_frame/.test(s)) { stopped = true; break; }
        const k = at(x, y, z), to = "minecraft:" + F.canon(s), was = build.get(k) || "minecraft:air";
        if (to === was || st.put[4]) { stopped = true; break; }
        if (to.split("[")[0] !== was.split("[")[0]) held.delete(k);
        if (to === "minecraft:air") build.delete(k); else build.set(k, to);
        P.look.delete(k); sim.put(x, y, z, s); await P.fire("build.changed", {}); ok = check(`step ${i}`);
      }
    }
    if (/wrong/.test((P.fields.status || {}).text)) { ok = false; wrong = P.fields.status.text; }
    if (ok) { good++; if (stopped) cut++; } else { bad++; console.log(`FAIL ${c.name}: ${wrong}`); }
  }
  console.log(`${good} of ${list.length} cases shown as the simulator has them, over ${ticks} ticks; ${cut} of them only up to a step a click can't make`);
  process.exit(bad ? 1 : 0);
})();
