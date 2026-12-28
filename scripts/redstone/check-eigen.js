// Paper's EIGENCRAFT dust and chance: on the first wire of a change Paper draws the order the blocks right beside it are told in
// (ThreadLocalRandom), so one build can end in up to four ways on a real server. The core takes one of the four by the server's
// eigFirst (servers.js). This runs builds where that order shows, blocks that react standing right beside the first wire, on Paper
// many times each, and checks that every way it ends is one of the core's four, and that Paper shows more than one of them.
//   node scripts/redstone/check-eigen.js [runs]   16 runs unless given; skips itself when there's no Paper server (lab.js)
"use strict";
const { trace } = require("./compare"), SRV = require("./servers");

// found by random.js (seed 119, kind all): a redstone block put beside the wire, and the comparators north and south of it, standing
// on nothing, drop as items one after the other: which goes first changes how each item flies
const BUILDS = [{
  name: "two comparators, north and south", seed: 119, rand: 119, mode: "raw", sky: [4966, "clear"],
  blocks: [[13, 56, -182, "stone"], [13, 57, -183, "comparator"], [14, 57, -183, "stone"], [13, 57, -182, "redstone_wire"], [13, 57, -181, "comparator"]],
  steps: [{ drop: [10.6776, 56.554, -180.5735, 0, 0, 0.3122, "redstone", 64] }, { put: [12, 57, -182, "redstone_block"] }, { tick: 2 }]
}, {
  // the same with one on each side, powered from above: each of the four orders drops them in another order
  name: "four comparators round it", rand: 5, mode: "raw",
  blocks: [[0, 0, 0, "stone"], [0, 1, 0, "redstone_wire"], [0, 1, -1, "comparator"], [1, 1, 0, "comparator"], [0, 1, 1, "comparator"], [-1, 1, 0, "comparator"]],
  steps: [{ put: [0, 2, 0, "redstone_block"] }, { tick: 2 }]
}, {
  // two pistons, west and north of a lone dust, push one stone: the one told first wins (check-servers.js uses it too)
  name: "two pistons beside it push one stone", rand: 1, mode: "raw",
  blocks: [...[-3, -2, -1, 0, 1, 2].flatMap(x => [-3, -2, -1, 0, 1, 2].map(z => [x, 0, z, "stone"])),
    [0, 1, 0, "redstone_wire"], [0, 1, -1, "piston[facing=west]"], [-1, 1, 0, "piston[facing=north]"], [-1, 1, -1, "stone"]],
  steps: [{ put: [0, 2, 0, "redstone_block"] }, { tick: 4 }]
}];
const SETTINGS = { redstone: "EIGENCRAFT" };

(async () => {
  const runs = Math.max(1, +process.argv[2] || 16);
  // (an error is compared by its kind, as compare.js does: the lab's message says more than the core's)
  const print = t => JSON.stringify(t.map(o => o.error ? { ...o, error: o.kind } : o));
  let lab;
  try { lab = await SRV.openLab({ server: SRV.server(SETTINGS), paper: true }); }
  catch (e) { console.log("SKIP no Paper server to check against: " + e.message); process.exit(0); }
  let bad = 0, many = 0;
  const ok = (what, good) => { if (!good) bad++; console.log((good ? "PASS " : "FAIL ") + what); };
  try {
    for (const build of BUILDS) {
      console.log(build.name);
      // the core, once with each of the four
      const mine = new Map();
      for (let f = 0; f < 4; f++) {
        const core = await require("./core").open({ server: SRV.server({ ...SETTINGS, eigFirst: f }) });
        const p = print(await trace(core, build));
        if (!mine.has(p)) mine.set(p, []);
        mine.get(p).push(f);
      }
      console.log(`  the core ends in ${mine.size} way${mine.size > 1 ? "s" : ""}: ${[...mine.values()].map(l => "eigFirst " + l.join(", ")).join(" | ")}`);
      const seen = new Map();
      for (let i = 0; i < runs; i++) { const p = print(await trace(lab, build)); seen.set(p, (seen.get(p) || 0) + 1); }
      const ways = [...seen].map(([p, n]) => (mine.has(p) ? "eigFirst " + mine.get(p).join(", ") : "none of the core's") + ": " + n + " time" + (n > 1 ? "s" : ""));
      console.log(`  Paper in ${runs} runs: ${seen.size} way${seen.size > 1 ? "s" : ""}; ${ways.join(" | ")}`);
      ok("every way Paper ended is one of the core's", [...seen.keys()].every(p => mine.has(p)));
      ok("the core's four don't all end the same here", mine.size > 1);
      if (seen.size > 1) many++;
    }
  } finally { await lab.close(); }
  ok("Paper showed more than one way", many > 0);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
