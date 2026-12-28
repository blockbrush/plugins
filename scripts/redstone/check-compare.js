// Does compare.js find exactly the differences there are? The lab against itself, and against lab wrappers that lie on purpose.
//   node scripts/redstone/check-compare.js
const { compare, explain } = require("./compare");
const Y = 64, floor = n => Array.from({ length: n }, (_, x) => [x, Y - 1, 0, "stone"]);
const scripts = [
  { name: "lever and 16 dust", script: { mode: "raw", blocks: [...floor(18), [0, Y, 0, "lever[face=floor]"], ...Array.from({ length: 16 }, (_, i) => [i + 1, Y, 0, "redstone_wire[east=side,west=side]"])], steps: [{ use: [0, Y, 0] }, { tick: 4 }, { use: [0, Y, 0] }, { tick: 4 }] } },
  ...[1, 2, 3, 4].map(d => ({ name: `repeater at ${d}`, script: { mode: "raw", blocks: [...floor(4), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, `repeater[facing=west,delay=${d}]`], [2, Y, 0, "redstone_lamp"]], steps: [{ use: [0, Y, 0] }, { tick: 12 }, { use: [0, Y, 0] }, { tick: 14 }] } })),
  { name: "torch on a powered block", script: { mode: "wake", blocks: [...floor(4), [0, Y, 0, "lever[face=wall,facing=west]"], [1, Y, 0, "stone"], [2, Y, 0, "redstone_wall_torch[facing=east]"]], steps: [{ use: [0, Y, 0] }, { tick: 6 }] } },
  { name: "buttons", script: { mode: "put", blocks: [...floor(3), [0, Y, 0, "stone_button[face=floor]"], [2, Y, 0, "oak_button[face=floor]"]], steps: [{ use: [0, Y, 0] }, { use: [2, Y, 0] }, { tick: 40 }] } },
  { name: "repeater loop", script: { mode: "raw", blocks: [...floor(3), ...floor(3).map(c => [c[0], c[1], 1, c[3]]), [1, Y, 0, "repeater[facing=west]"], [2, Y, 0, "redstone_wire[west=side,south=side]"], [2, Y, 1, "redstone_wire[west=side,north=side]"],
    [1, Y, 1, "repeater[facing=east]"], [0, Y, 1, "redstone_wire[east=side,north=side]"], [0, Y, 0, "redstone_wire[east=side,south=side]"]], steps: [{ put: [-1, Y, 0, "redstone_block"] }, { put: [-1, Y, 0, "air"] }, { tick: 20 }] } },
];
// a lab whose ticks are bent by f(ticks, callNumber)
function bent(lab, f) { let n = 0; return { load: (...a) => lab.load(...a), use: (...a) => lab.use(...a), put: (...a) => lab.put(...a), all: () => lab.all(), noise: () => lab.noise(), tick: async k => f(await lab.tick(k), n++) }; }
(async () => {
  const lab = await require("./lab").open(); let bad = 0;
  const ok = (what, good, more = "") => { if (!good) bad++; console.log((good ? "PASS " : "FAIL ") + what + (good ? "" : "\n" + more)); };
  try {
    for (const { name, script } of scripts) { const d = await compare(lab, lab, script); ok(`lab agrees with itself: ${name}`, d === null, explain(script, d)); }
    // a lamp lights a tick late
    const late = bent(lab, T => { for (let i = T.length - 1; i >= 0; i--) { const lit = T[i].changed.filter(c => /redstone_lamp.*lit=true/.test(c[3])); if (!lit.length) continue; T[i].changed = T[i].changed.filter(c => !lit.includes(c)); if (T[i + 1]) T[i + 1].changed.push(...lit); } return T; });
    const s = scripts[2].script, d = await compare(late, lab, s);
    ok("a lamp a tick late: missing at step 1 tick 4", d && d.kind === "missing" && d.step === 1 && d.tick === 4 && d.pos.join() === "2,64,0" && d.b === "redstone_lamp[lit=true]", JSON.stringify(d));
    console.log(explain(s, d).split("\n").slice(0, 3).join("\n"));
    // one change dropped: the first of the 2nd tick of the loop
    const drop = bent(lab, T => { if (T.length === 20) { const c = T[1].changed.shift(); drop.lost = c; } return T; });
    const d2 = await compare(drop, lab, scripts[7].script);
    ok("a change dropped: found where it was", d2 && d2.kind === "missing" && d2.step === 2 && d2.tick === 2 && drop.lost && d2.pos.join() === drop.lost.slice(0, 3).join(), JSON.stringify(d2) + " lost " + JSON.stringify(drop.lost));
    // waiting count off by one
    const wait = bent(lab, T => { T[3].waiting++; return T; });
    const d3 = await compare(wait, lab, scripts[1].script);
    ok("waiting off by one at tick 4", d3 && d3.kind === "waiting" && d3.step === 1 && d3.tick === 4 && d3.a === d3.b + 1, JSON.stringify(d3));
    // one side throws
    const thrower = { ...bent(lab, T => T), use: () => { throw new Error("boom"); } };
    const d4 = await compare(thrower, lab, scripts[1].script);
    ok("an error on one side", d4 && d4.kind === "error" && d4.step === 0, JSON.stringify(d4));
    const d5 = await compare(lab, lab, { mode: "raw", blocks: [[0, Y, 0, "stone"]], steps: [{ use: [0, Y, 0] }] });
    ok("both sides throwing the same kind agrees", d5 === null, JSON.stringify(d5));
  } finally { await lab.close(); }
  console.log(bad ? `${bad} FAILED` : "All good"); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
