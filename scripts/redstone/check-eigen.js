// Paper's EIGENCRAFT dust and chance: on the first wire of a change Paper draws the order the blocks right beside it are told in
// (ThreadLocalRandom), so one build can end in up to four ways on a real server. The core takes one of the four by the server's
// eigFirst (servers.js), or draws anew each time with eigFirst "mixed". This runs builds where that order shows, blocks that react standing right beside the first wire, on Paper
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
}, {
  // found by random.js (seed 115, kind wires): dust put down and clicked several times, so Paper draws an order at every change; it
  // ends in more ways than the four fixed orders give, and every one of them must be among the core's runs with a new draw each time
  name: "dust changed several times", seed: 115, rand: 115, mode: "put", runs: 24, mixed: 32,
    blocks: [[-101,61,-77,"stone"],[-100,61,-77,"stone"],[-99,61,-77,"stone"],[-98,61,-77,"stone"],[-97,61,-77,"stone"],[-96,61,-77,"stone"],[-101,61,-76,"stone"],[-100,61,-76,"stone"],[-99,61,-76,"glass"],[-98,61,-76,"stone"],[-97,61,-76,"stone"],[-96,61,-76,"stone"],[-101,61,-75,"stone"],[-100,61,-75,"stone"],[-99,61,-75,"stone"],[-98,61,-75,"stone"],[-97,61,-75,"stone"],[-96,61,-75,"stone"],[-101,61,-74,"stone"],[-100,61,-74,"stone"],[-99,61,-74,"stone"],[-98,61,-74,"stone"],[-97,61,-74,"stone"],[-96,61,-74,"glass"],[-101,62,-77,"stone"],[-100,62,-77,"oak_fence_gate[facing=south]"],[-99,62,-76,"sticky_piston[facing=down]"],[-98,62,-76,"redstone_block"],[-97,62,-76,"stone"],[-98,62,-75,"note_block"],[-97,62,-74,"redstone_block"],[-96,62,-74,"stone"],[-99,63,-77,"stone"],[-98,63,-77,"stone"],[-96,63,-77,"stone"],[-97,63,-75,"spruce_fence_gate[facing=west]"],[-100,63,-74,"stone"],[-99,63,-74,"stone"],[-98,63,-74,"stone"],[-97,63,-74,"stone"],[-100,64,-77,"beehive[honey_level=4]"],[-101,64,-76,"stone"],[-100,64,-76,"stone"],[-99,64,-76,"stone"],[-98,64,-76,"stone"],[-96,64,-76,"stone"],[-100,64,-75,"sticky_piston[facing=east]"],[-99,64,-75,"redstone_block"],[-97,64,-75,"sticky_piston[facing=west]"],[-101,64,-74,"stone"],[-99,65,-76,"redstone_block"],[-99,65,-74,"glass"],[-97,65,-74,"glass"],[-99,66,-77,"sticky_piston[facing=west]"],[-97,66,-77,"stone"],[-99,66,-76,"observer[facing=east]"],[-96,66,-75,"stone"],[-100,66,-74,"redstone_lamp"],[-100,67,-75,"target"],[-100,67,-74,"slime_block"],[-98,65,-76,"redstone_wire"],[-97,63,-76,"redstone_wire"],[-100,64,-74,"redstone_wire"],[-101,62,-74,"stone_button[face=floor,facing=north]"],[-97,64,-74,"redstone_wire"],[-97,67,-77,"redstone_wire"],[-99,62,-75,"oak_door[facing=north,hinge=right,half=lower]"],[-99,64,-74,"redstone_wire"],[-96,67,-75,"redstone_wire"],[-96,65,-76,"redstone_wire"],[-99,63,-75,"oak_door[facing=north,hinge=right,half=upper]"],[-98,64,-74,"redstone_wire"],[-100,65,-75,"redstone_wire"],[-96,64,-77,"redstone_torch"],[-101,65,-76,"repeater[facing=south,delay=2]"],[-98,64,-77,"redstone_wire"],[-99,64,-77,"comparator[facing=west]"],[-97,66,-74,"redstone_wire"],[-101,63,-77,"redstone_wire"],[-101,65,-74,"redstone_wire"],[-100,65,-76,"redstone_wire"]],
    steps: [{"put":[-101,63,-77,"redstone_wire"]},{"tick":13},{"use":[-99,63,-75,null]},{"tick":3},{"use":[-99,64,-77,null]},{"tick":7},{"put":[-99,66,-77,"redstone_wire"]},{"tick":15}]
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
      // the core, once with each of the four, then (where the build asks for it) with a new draw at every change, from several seeds
      const mine = new Map(), add = (p, w) => { if (!mine.has(p)) mine.set(p, []); mine.get(p).push(w); };
      for (let f = 0; f < 4; f++) add(print(await trace(await require("./core").open({ server: SRV.server({ ...SETTINGS, eigFirst: f }) }), build)), "eigFirst " + f);
      const fixed = mine.size;
      for (let n = 1; n <= (build.mixed || 0); n++) add(print(await trace(await require("./core").open({ server: SRV.server({ ...SETTINGS, eigFirst: "mixed", eigSeed: n }) }), build)), "mixed " + n);
      const named = p => mine.get(p).length > 3 ? mine.get(p).slice(0, 3).join(", ") + "…" : mine.get(p).join(", ");
      console.log(`  the core ends in ${fixed} way${fixed > 1 ? "s" : ""} with the four` + (build.mixed ? `, ${mine.size} with ${build.mixed} mixed runs as well` : "") + `: ${[...mine.keys()].map(named).join(" | ")}`);
      const seen = new Map(), n = build.runs || runs;
      for (let i = 0; i < n; i++) { const p = print(await trace(lab, build)); seen.set(p, (seen.get(p) || 0) + 1); }
      const ways = [...seen].map(([p, k]) => (mine.has(p) ? named(p) : "none of the core's") + ": " + k + " time" + (k > 1 ? "s" : ""));
      console.log(`  Paper in ${n} runs: ${seen.size} way${seen.size > 1 ? "s" : ""}; ${ways.join(" | ")}`);
      ok("every way Paper ended is one of the core's", [...seen.keys()].every(p => mine.has(p)));
      ok("the core's four don't all end the same here", fixed > 1);
      if (build.mixed) ok("the mixed runs end in ways the four don't", mine.size > fixed);
      if (seen.size > 1) many++;
    }
  } finally { await lab.close(); }
  ok("Paper showed more than one way", many > 0);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
