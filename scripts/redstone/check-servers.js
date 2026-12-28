// The Redstone tester's server settings, with a stand-in for Blockbrush as in check-plugin.js:
//   node scripts/redstone/check-servers.js
// - "Will it work on a server?" finds the first block that differs between Minecraft's rules and Paper's, and none where they agree
// - picking a server starts over with its rules; Custom shows its own fields, the others hide them
// - with Eigencraft's dust the check tries each order it picks by chance, and says so when the build depends on it
// - Sprint runs ahead of the clock, a typed tick rate and the server's TPS change what the status says in real time
const fs = require("fs"), path = require("path"), vm = require("vm");
const { cases } = require("./cases"), F = require("./facts");
const code = new vm.Script(fs.readFileSync(path.join(__dirname, "../../examples/redstone-tester/main.js"), "utf8"));
const at = (x, y, z) => x + "," + y + "," + z;
const still = Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(Math), random: { value: () => 0 } });
const quiet = async () => { for (let i = 0; i < 200; i++) await null; };

function stand(blocks, items) {
  const on = {}, P = { values: { what: "all", speed: "1", time: 12, weather: "clear", server: "vanilla", tps: 20, rate: 20, transfer: 8, every: 1, amount: 1, full: false, dupe: true }, fields: {}, marks: null, timers: [], now: 0 };
  P.fire = async (e, d) => { for (const f of on[e] || []) f(d); await quiet(); };
  const take = f => { for (const g of f || []) P.fields[g.id] = { ...P.fields[g.id], ...g }; };
  const read = () => {
    const palette = [], xyz = [], ids = [];
    for (const b of blocks) { const s = "minecraft:" + b[3]; let i = palette.indexOf(s); if (i < 0) i = palette.push(s) - 1; xyz.push(b[0], b[1], b[2]); ids.push(i); }
    const contents = blocks.filter(b => b[4]).map(b => ({ at: b.slice(0, 3), items: b[4].map(([slot, id, n]) => [slot, "minecraft:" + id, n, 0]) }));
    return { blocks: { palette, xyz, ids }, contents };
  };
  P.api = {
    on: (n, f) => (on[n] || (on[n] = [])).push(f), notify: async () => {},
    build: { read: async () => read() }, selection: { read: async () => ({ count: 0 }) }, pick: { start: async () => ({ on: true }) },
    panel: { show: async s => { take(s.fields); return { values: P.values }; }, update: async s => { take(s.fields); return { values: {} }; } },
    view: { mark: async m => { P.marks = m; return {}; }, look: async () => ({ count: 0 }) }
  };
  P.run = () => code.runInNewContext({ blockbrush: P.api, performance: { now: () => P.now }, setTimeout: f => { P.timers.push(f); return P.timers.length; }, clearTimeout: () => {}, console, Math: still });
  // the clock moved on: the timer the tester set runs
  P.later = async ms => { P.now += ms; const t = P.timers.splice(0); for (const f of t) f(); await quiet(); };
  return P;
}
const blocksOf = c => [...new Map(c.script.blocks.map(b => [at(b[0], b[1], b[2]), b])).values()].filter(b => F.canon(b[3]) !== "air").map(b => [b[0], b[1], b[2], F.canon(b[3]), ...(b[4] ? [b[4]] : [])]);
let bad = 0;
const ok = (what, good, more = "") => { if (!good) bad++; console.log((good ? "PASS " : "FAIL ") + what + (good || !more ? "" : "\n  " + more)); };

(async () => {
  // a full hopper under a composter: by Minecraft's rules the bone meal is lost, Paper keeps it in the composter
  {
    const c = cases.find(c => c.name === "a dropper into a composter, bone meal lost in a hopper without a place for it"), P = stand(blocksOf(c));
    P.run(); await quiet();
    // the lever is clicked six times, as in the case
    for (const st of c.script.steps) if (st.use) await P.fire("pick.clicked", { at: st.use.slice(0, 3) }); else for (let t = 0; t < st.tick; t++) await P.fire("panel.pressed", { id: "one" });
    await P.fire("panel.pressed", { id: "check" });
    const said = P.fields.checked;
    console.log("  " + (said && said.text)); ok("the check finds where Minecraft and Paper differ", said && !said.hidden && /isn't the same/.test(said.text) && /Paper/.test(said.text), JSON.stringify(said));
    ok("the block that differs is marked red", P.marks && P.marks.marks && P.marks.marks.palette.some(p => p.color === "#ff3b3b") && [...P.marks.marks.ids].includes(2), JSON.stringify(P.marks));
  }
  // dust and a lamp run the same everywhere
  {
    const c = cases.find(c => c.name === "dust corner"), P = stand(blocksOf(c));
    P.run(); await quiet();
    await P.fire("panel.pressed", { id: "check" });
    // (it lets the page breathe every 200 ticks)
    for (let i = 0; i < 20 && /^Checking/.test(P.fields.checked.text); i++) await P.later(0);
    ok("a circuit that runs the same says so", /runs the same/.test((P.fields.checked || {}).text || ""), JSON.stringify(P.fields.checked));
  }
  // the server choice
  {
    const c = cases.find(c => c.name === "dust corner"), P = stand(blocksOf(c));
    P.run(); await quiet();
    ok("Custom's fields are hidden at first", ["transfer", "every", "amount", "full", "dupe"].every(id => P.fields[id].hidden));
    P.values.server = "custom"; await P.fire("panel.changed", { id: "server", values: P.values });
    ok("Custom shows its fields, with Spigot's numbers", ["transfer", "every", "amount", "full", "dupe"].every(id => !P.fields[id].hidden) && P.values.transfer === 8 && P.values.dupe === true);
    ok("the note says what the server does and that randomTickSpeed isn't for redstone", /own settings/.test(P.fields.srvsays.text) && /randomTickSpeed/.test(P.fields.srvsays.text));
    P.values.server = "paper"; await P.fire("panel.changed", { id: "server", values: P.values });
    ok("Paper hides them again and says what it changes", P.fields.transfer.hidden && /duplicate/.test(P.fields.srvsays.text));
  }
  // Paper's and Custom's dust: Alternate Current and its order are handed on, so the check sees the race go the other way
  {
    const c = cases.find(c => c.name === "two pistons race for one gap, dust from a lever at 3"), P = stand(blocksOf(c));
    P.run(); await quiet();
    ok("the dust choice is hidden for Minecraft's own rules", P.fields.dust.hidden && P.fields.order.hidden);
    P.values.server = "paper"; await P.fire("panel.changed", { id: "server", values: P.values });
    ok("Paper shows the dust choice, not the order yet", !P.fields.dust.hidden && P.fields.order.hidden);
    const run = async () => {
      for (const st of c.script.steps) if (st.use) await P.fire("pick.clicked", { at: st.use.slice(0, 3) }); else for (let t = 0; t < st.tick; t++) await P.fire("panel.pressed", { id: "one" });
      await P.fire("panel.pressed", { id: "check" });
      for (let i = 0; i < 20 && /^Checking/.test(P.fields.checked.text); i++) await P.later(0);
      return P.fields.checked.text;
    };
    ok("dust as in Minecraft on Paper runs the same", /runs the same/.test(await run()), P.fields.checked.text);
    P.values.dust = "ALTERNATE_CURRENT"; P.values.order = "HORIZONTAL_FIRST_OUTWARD"; await P.fire("panel.changed", { id: "dust", values: P.values });
    ok("Alternate Current shows the order and says what it changes", !P.fields.order.hidden && /Alternate Current/.test(P.fields.srvsays.text));
    const said = await run();
    console.log("  " + said); ok("with Alternate Current the check finds the race won the other way", /isn't the same/.test(said) && /Paper/.test(said), said);
    P.values.server = "custom"; await P.fire("panel.changed", { id: "server", values: P.values });
    ok("Custom keeps the dust choice and the order", !P.fields.dust.hidden && !P.fields.order.hidden);
    P.values.server = "spigot"; await P.fire("panel.changed", { id: "server", values: P.values });
    ok("Spigot hides them", P.fields.dust.hidden && P.fields.order.hidden && !/Alternate Current/.test(P.fields.srvsays.text));
  }
  // Eigencraft: the check runs the server side with each order it may pick by chance beside the first dust
  {
    const blocks = [...[-3, -2, -1, 0, 1, 2].flatMap(x => [-3, -2, -1, 0, 1, 2].map(z => [x, 0, z, "stone"])),
      [0, 1, 0, "redstone_wire"], [0, 1, -1, "piston[facing=west]"], [-1, 1, 0, "piston[facing=north]"], [-1, 1, -1, "stone"]];
    const P = stand(blocks);
    P.run(); await quiet();
    P.values.server = "paper"; await P.fire("panel.changed", { id: "server", values: P.values });
    ok("Eigencraft is one of the dust choices", P.fields.dust.options.some(o => o.value === "EIGENCRAFT" && o.label === "Eigencraft"));
    P.values.dust = "EIGENCRAFT"; await P.fire("panel.changed", { id: "dust", values: P.values });
    ok("Eigencraft hides the order and says it leaves the order beside the first dust to chance", P.fields.order.hidden && /leaves the order beside the first dust to chance/.test(P.fields.srvsays.text), P.fields.srvsays.text);
    const check = async () => {
      await P.fire("panel.pressed", { id: "check" });
      for (let i = 0; i < 20 && /^Checking/.test(P.fields.checked.text); i++) await P.later(0);
      return P.fields.checked.text;
    };
    ok("before anything is done it runs the same", /runs the same/.test(await check()), P.fields.checked.text);
    // a redstone block put over the dust: two pistons beside it push one stone, and the one told first wins
    blocks.push([0, 2, 0, "redstone_block"]); await P.fire("build.changed", {});
    for (let t = 0; t < 4; t++) await P.fire("panel.pressed", { id: "one" });
    const said = await check();
    console.log("  " + said);
    ok("the check says the build depends on an order the server picks by chance", /by chance/.test(said) && /doesn't always end the same/.test(said) && /Paper/.test(said), said);
    ok("and marks the block that differs", P.marks && P.marks.marks && P.marks.marks.palette.some(p => p.color === "#ff3b3b"), JSON.stringify(P.marks));
    // the same build with dust as in Minecraft: one way only, and Paper's rules run it as Minecraft's
    P.values.dust = "VANILLA"; await P.fire("panel.changed", { id: "dust", values: P.values });
    for (let t = 0; t < 4; t++) await P.fire("panel.pressed", { id: "one" });
    ok("dust as in Minecraft runs the same", /runs the same/.test(await check()), P.fields.checked.text);
  }
  // Eigencraft where no order shows: as for any server
  {
    const c = cases.find(c => c.name === "two pistons race for one gap, dust from a lever at 3"), P = stand(blocksOf(c));
    P.run(); await quiet();
    P.values.server = "custom"; await P.fire("panel.changed", { id: "server", values: P.values });
    P.values.dust = "EIGENCRAFT"; await P.fire("panel.changed", { id: "dust", values: P.values });
    for (const st of c.script.steps) if (st.use) await P.fire("pick.clicked", { at: st.use.slice(0, 3) }); else for (let t = 0; t < st.tick; t++) await P.fire("panel.pressed", { id: "one" });
    await P.fire("panel.pressed", { id: "check" });
    for (let i = 0; i < 20 && /^Checking/.test(P.fields.checked.text); i++) await P.later(0);
    const said = P.fields.checked.text;
    console.log("  " + said);
    ok("with Eigencraft on Custom, a build whose ending chance doesn't change is checked as before", !/by chance/.test(said) && /runs the same|isn't the same/.test(said), said);
  }
  // speeds
  {
    const c = cases.find(c => c.name === "a chain of hoppers, each a tick behind"), P = stand(blocksOf(c));
    P.run(); await quiet();
    const tick = () => +/Tick (\d+)/.exec(P.fields.status.text)[1];
    await P.later(1000);
    ok("as in the game: about 20 ticks a second", Math.abs(tick() - 20) <= 1, P.fields.status.text);
    P.values.tps = 10; await P.fire("panel.changed", { id: "tps", values: P.values });
    const t0 = tick(); await P.later(1000);
    ok("at 10 TPS: 10 ticks a second, and real time is said", Math.abs(tick() - t0 - 10) <= 1 && /10 ticks a second that's/.test(P.fields.status.text), P.fields.status.text);
    P.values.speed = "rate"; P.values.rate = 100; await P.fire("panel.changed", { id: "speed", values: P.values }); await P.fire("panel.changed", { id: "rate", values: P.values });
    ok("a typed tick rate shows its field", !P.fields.rate.hidden);
    const t1 = tick(); await P.later(500);
    ok("at a typed rate of 100: 50 ticks in half a second", Math.abs(tick() - t1 - 50) <= 2, P.fields.status.text);
    P.values.speed = "sprint"; await P.fire("panel.changed", { id: "speed", values: P.values });
    ok("Sprint hides the rate again", P.fields.rate.hidden);
    // a sprint turn runs for 30 ms of real time; here the clock stands still in a turn, so a turn stops at its count
    const t2 = tick(); await P.later(0); await P.later(250);
    ok("Sprint runs far ahead of the clock", tick() - t2 > 1000 && /Sprinting/.test(P.fields.status.text), `${tick() - t2} ticks, ${P.fields.status.text}`);
  }
  console.log(bad ? `${bad} failed` : "all passed");
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
