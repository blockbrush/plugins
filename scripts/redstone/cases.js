// Hand-made circuits, each small and aimed at one behaviour, for compare.js (node scripts/redstone/compare.js --cases).
// Every case stands on a floor of stone at y 63, components at 64; some are copied to a negative place and another height.
const Y = 64;
const floor = (w, l = 1, x0 = 0, z0 = 0) => { const o = []; for (let x = x0; x < x0 + w; x++) for (let z = z0; z < z0 + l; z++) o.push([x, Y - 1, z, "stone"]); return o; };
const line = (from, n, s, z = 0, y = Y) => Array.from({ length: n }, (_, i) => [from + i, y, z, s]);
const EW = "redstone_wire[east=side,west=side]";
const cases = [];
const add = (name, blocks, steps, mode = "raw") => cases.push({ name, script: { mode, blocks, steps } });
const onOff = (x, y, z, n = 12) => [{ use: [x, y, z] }, { tick: n }, { use: [x, y, z] }, { tick: n }];

// dust: falling power and shapes
add("dust falls by one a block over 16", [...floor(18), [0, Y, 0, "lever[face=floor]"], ...line(1, 16, EW)], onOff(0, Y, 0, 4));
add("dust line placed by put", [...floor(6), ...line(1, 5, "redstone_wire"), [0, Y, 0, "lever[face=floor]"]], onOff(0, Y, 0, 4), "put");
add("dust corner", [...floor(3, 3), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "redstone_wire[west=side,south=side]"], [1, Y, 1, "redstone_wire[north=side,south=side]"], [1, Y, 2, "redstone_lamp"]], onOff(0, Y, 0, 6));
add("dust T", [...floor(3, 2), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "redstone_wire"], [2, Y, 0, "redstone_wire"], [1, Y, 1, "redstone_wire"]], onOff(0, Y, 0, 4), "put");
add("dust cross", [...floor(3, 3), [1, Y, 1, "redstone_wire[north=side,south=side,east=side,west=side]"], [0, Y, 1, "redstone_wire[east=side,west=side]"], [1, Y, 0, "redstone_wire[north=side,south=side]"],
  [2, Y, 1, "redstone_wire[east=side,west=side]"], [1, Y, 2, "redstone_wire[north=side,south=side]"], [0, Y, 0, "lever[face=floor]"]], onOff(0, Y, 0, 4), "wake");
add("dust dot beside a lamp", [...floor(3, 2), [1, Y, 0, "redstone_wire"], [1, Y, 1, "lever[face=floor]"], [2, Y, 0, "redstone_lamp"], [0, Y, 0, "redstone_lamp"]], onOff(1, Y, 1, 8));
add("dust cross beside lamps", [...floor(3, 2), [1, Y, 0, "redstone_wire[north=side,south=side,east=side,west=side]"], [1, Y, 1, "lever[face=floor]"], [2, Y, 0, "redstone_lamp"], [0, Y, 0, "redstone_lamp"]], onOff(1, Y, 1, 8));
add("dust up a step", [...floor(4), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "redstone_wire[west=side,east=up]"], [2, Y, 0, "stone"], [2, Y + 1, 0, "redstone_wire[west=side,east=side]"], [3, Y, 0, "stone"], [3, Y + 1, 0, "redstone_lamp"]], onOff(0, Y, 0, 6));
add("dust down a step", [...floor(4), [0, Y, 0, "stone"], [0, Y + 1, 0, "lever[face=floor]"], [1, Y, 0, "stone"], [1, Y + 1, 0, "redstone_wire"], [2, Y, 0, "redstone_wire"], [3, Y, 0, "redstone_lamp"]], onOff(0, Y + 1, 0, 6), "put");
add("dust step cut by a block above", [...floor(4), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "redstone_wire"], [1, Y + 1, 0, "stone"], [2, Y, 0, "stone"], [2, Y + 1, 0, "redstone_wire"], [2, Y + 1, 1, "redstone_lamp"]], onOff(0, Y, 0, 6), "put");
add("dust step not cut by glass above", [...floor(4), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "redstone_wire"], [1, Y + 1, 0, "glass"], [2, Y, 0, "stone"], [2, Y + 1, 0, "redstone_wire"], [2, Y + 1, 1, "redstone_lamp"]], onOff(0, Y, 0, 6), "put");
// what dust powers
add("dust powers the block under it", [...floor(3), [0, Y, 0, "stone"], [0, Y + 1, 0, "lever[face=floor]"], [1, Y, 0, "stone"], [1, Y + 1, 0, "redstone_wire"], [2, Y, 0, "redstone_wall_torch[facing=east]"]], onOff(0, Y + 1, 0, 6), "put");
add("dust powers the block it points into", [...floor(5), [0, Y, 0, "lever[face=floor]"], ...line(1, 2, EW), [3, Y, 0, "stone"], [4, Y, 0, "redstone_wall_torch[facing=east]"]], onOff(0, Y, 0, 6));
add("dust passing beside a block doesn't power it", [...floor(4, 2), [0, Y, 0, "lever[face=floor]"], ...line(1, 3, EW), [2, Y, 1, "stone"], [2, Y, 2, "redstone_wall_torch[facing=south]"], [2, Y - 1, 2, "stone"]], onOff(0, Y, 0, 6));
// strong and weak power
add("a lever on a block powers dust beside the block", [...floor(4), [0, Y, 0, "lever[face=wall,facing=west]"], [1, Y, 0, "stone"], [2, Y, 0, "redstone_wire[east=side,west=side]"], [3, Y, 0, "redstone_lamp"]], onOff(0, Y, 0, 6));
add("dust into a block doesn't power dust on the other side", [...floor(5), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, EW], [2, Y, 0, "stone"], [3, Y, 0, EW], [4, Y, 0, "redstone_lamp"]], onOff(0, Y, 0, 6));
add("a repeater into a block powers dust on the other side", [...floor(5), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "repeater[facing=west]"], [2, Y, 0, "stone"], [3, Y, 0, EW], [4, Y, 0, "redstone_lamp"]], onOff(0, Y, 0, 8));
add("a torch powers the block above it", [...floor(3), [0, Y, 0, "redstone_torch"], [0, Y + 1, 0, "stone"], [1, Y, 0, "stone"], [1, Y + 1, 0, "redstone_wire"], [2, Y + 1, 0, "redstone_lamp"], [2, Y, 0, "stone"]], [{ tick: 6 }], "wake");
// torches
add("floor torch inverts", [...floor(3), [0, Y, 0, "lever[face=wall,facing=west]"], [1, Y, 0, "stone"], [1, Y + 1, 0, "redstone_torch"], [2, Y + 1, 0, "redstone_lamp"], [2, Y, 0, "stone"]], onOff(0, Y, 0, 8), "wake");
add("wall torch inverts", [...floor(4), [0, Y, 0, "lever[face=wall,facing=west]"], [1, Y, 0, "stone"], [2, Y, 0, "redstone_wall_torch[facing=east]"], [3, Y, 0, "redstone_lamp"]], onOff(0, Y, 0, 8), "wake");
add("torch tower", [...floor(2), [0, Y, 0, "lever[face=wall,facing=west]"], ...[0, 2, 4, 6].flatMap(i => [[1, Y + i, 0, "stone"], [1, Y + i + 1, 0, "redstone_torch"]])], onOff(0, Y, 0, 14), "wake");
add("torch chain into a lamp", [...floor(6), [0, Y, 0, "lever[face=wall,facing=west]"], [1, Y, 0, "stone"], [2, Y, 0, "redstone_wall_torch[facing=east]"], [3, Y, 0, EW], [4, Y, 0, "stone"], [5, Y, 0, "redstone_wall_torch[facing=east]"], [5, Y - 1, 1, "stone"], [5, Y, 1, "redstone_lamp"]], onOff(0, Y, 0, 10), "wake");
const burnout = [...floor(2), [0, Y, 0, "stone"], [1, Y, 0, "redstone_wall_torch[facing=east]"], [1, Y + 1, 0, "stone"], [0, Y + 1, 0, "redstone_wire"]];
// a burnt-out torch waits for something round it to change (26.4: nothing is scheduled), then lights again
add("a 1-torch clock burns out and relights", burnout, [{ tick: 220 }, { put: [2, Y, 0, "glass"] }, { tick: 40 }], "wake");
// repeaters
for (const d of [1, 2, 3, 4]) add(`repeater at delay ${d}`, [...floor(3), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, `repeater[facing=west,delay=${d}]`], [2, Y, 0, "redstone_lamp"]], onOff(0, Y, 0, 14));
add("a pulse shorter than the delay", [...floor(4), [1, Y, 0, "repeater[facing=west,delay=4]"], [2, Y, 0, "redstone_lamp"]], [{ put: [0, Y, 0, "redstone_block"] }, { tick: 1 }, { put: [0, Y, 0, "air"] }, { tick: 20 }]);
for (const side of ["north", "south"]) {
  const z = side === "north" ? -1 : 1;
  add(`repeater locked from the ${side} and let go`, [...floor(3, 3, 0, -1), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "repeater[facing=west]"], [2, Y, 0, "redstone_lamp"], [1, Y, z, `repeater[facing=${side}]`], [1, Y, 2 * z, "lever[face=floor]"], [1, Y - 1, 2 * z, "stone"]],
    [{ use: [1, Y, 2 * z] }, { tick: 4 }, { use: [0, Y, 0] }, { tick: 10 }, { use: [1, Y, 2 * z] }, { tick: 12 }, { use: [0, Y, 0] }, { tick: 10 }]);
}
const ring = [...floor(3, 2), [1, Y, 0, "repeater[facing=west]"], [2, Y, 0, "redstone_wire[west=side,south=side]"], [2, Y, 1, "redstone_wire[west=side,north=side]"],
  [1, Y, 1, "repeater[facing=east]"], [0, Y, 1, "redstone_wire[east=side,north=side]"], [0, Y, 0, "redstone_wire[east=side,south=side]"]];
const ringSteps = [{ put: [-1, Y, 0, "redstone_block"] }, { put: [-1, Y, 0, "air"] }, { tick: 40 }];
add("a repeater ring clock", ring, ringSteps);
add("a repeater lights dust and a lamp", [...floor(5), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "repeater[facing=west,delay=2]"], ...line(2, 2, EW), [4, Y, 0, "redstone_lamp"]], onOff(0, Y, 0, 10));
// levers and buttons on floor, wall, ceiling
const mount = (b) => ({
  floor: [[1, Y, 0, `${b}[face=floor]`], [2, Y, 0, "redstone_lamp"]],
  wall: [[1, Y, 0, "stone"], [2, Y, 0, `${b}[face=wall,facing=east]`], [3, Y, 0, "redstone_lamp"]],
  ceiling: [[1, Y + 2, 0, "stone"], [1, Y + 1, 0, `${b}[face=ceiling]`], [2, Y + 1, 0, "redstone_lamp"], [2, Y, 0, "stone"]],
});
for (const b of ["lever", "stone_button", "oak_button"]) for (const [where, blocks] of Object.entries(mount(b))) {
  const at = blocks.find(c => c[3].startsWith(b)).slice(0, 3);
  add(`${b} on the ${where}`, [...floor(4), ...blocks], b === "lever" ? onOff(...at, 8) : [{ use: at }, { tick: 40 }], "wake");
}
// lamps
add("a lamp goes off 4 ticks late", [...floor(2), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "redstone_lamp"]], onOff(0, Y, 0, 8));
add("a lamp next to a redstone block", [...floor(2), [0, Y, 0, "redstone_block"], [1, Y, 0, "redstone_lamp"]], [{ tick: 4 }], "wake");
add("a lamp row by a redstone block put and taken", [...floor(5), ...line(1, 4, "redstone_lamp")], [{ put: [0, Y, 0, "redstone_block"] }, { tick: 4 }, { put: [0, Y, 0, "air"] }, { tick: 8 }]);
add("a redstone block put by dust and taken", [...floor(5, 2), ...line(0, 4, EW), [4, Y, 0, "redstone_lamp"]], [{ put: [0, Y, 1, "redstone_block"] }, { tick: 4 }, { put: [0, Y, 1, "air"] }, { tick: 8 }]);
// taking away what things stand on
add("the block under a floor torch taken", [...floor(2), [0, Y, 0, "stone"], [0, Y + 1, 0, "redstone_torch"], [1, Y + 1, 0, "redstone_lamp"]], [{ tick: 4 }, { put: [0, Y, 0, "air"] }, { tick: 8 }], "wake");
add("the block behind a wall torch taken", [...floor(3), [0, Y, 0, "stone"], [1, Y, 0, "redstone_wall_torch[facing=east]"], [2, Y, 0, "redstone_lamp"]], [{ tick: 4 }, { put: [0, Y, 0, "air"] }, { tick: 8 }], "wake");
add("the block behind a lever taken", [...floor(3), [0, Y, 0, "stone"], [1, Y, 0, "lever[face=wall,facing=east,powered=true]"], [2, Y, 0, "redstone_lamp"]], [{ tick: 2 }, { put: [0, Y, 0, "air"] }, { tick: 8 }], "wake");
add("the block behind a button taken", [...floor(3), [0, Y, 0, "stone"], [1, Y, 0, "stone_button[face=wall,facing=east]"], [2, Y, 0, "redstone_lamp"]], [{ use: [1, Y, 0] }, { tick: 3 }, { put: [0, Y, 0, "air"] }, { tick: 10 }], "wake");
add("the block under dust taken", [...floor(4), [0, Y, 0, "lever[face=floor,powered=true]"], [1, Y, 0, EW], [2, Y, 0, EW], [3, Y, 0, "redstone_lamp"]], [{ tick: 4 }, { put: [1, Y - 1, 0, "air"] }, { tick: 8 }], "wake");
add("the block under a repeater taken", [...floor(3), [0, Y, 0, "lever[face=floor,powered=true]"], [1, Y, 0, "repeater[facing=west]"], [2, Y, 0, "redstone_lamp"]], [{ tick: 6 }, { put: [1, Y - 1, 0, "air"] }, { tick: 8 }], "wake");
// the same circuits elsewhere: the order dust updates in depends on the place
const moved = (name, dx, dy, dz) => { const c = cases.find(k => k.name === name); const s = c.script, mv = p => [p[0] + dx, p[1] + dy, p[2] + dz, ...p.slice(3)];
  cases.push({ name: `${name}, at ${dx} ${Y + dy} ${dz}`, script: { mode: s.mode, blocks: s.blocks.map(mv), steps: s.steps.map(t => t.use ? { use: mv(t.use) } : t.put ? { put: mv(t.put) } : t) } }); };
for (const n of ["dust falls by one a block over 16", "dust T", "dust step cut by a block above", "a 1-torch clock burns out and relights", "repeater locked from the north and let go", "a repeater ring clock", "dust into a block doesn't power dust on the other side"]) {
  moved(n, -137, -54, -251); moved(n, 3, 130, -9);
}
module.exports = { cases };

// run them all in the lab once: do they load and run?
if (require.main === module) (async () => {
  const { trace } = require("./compare"), lab = await require("./lab").open(); let bad = 0; const t0 = Date.now();
  try { for (const c of cases) { const e = (await trace(lab, c.script)).find(o => o.error); if (e) { bad++; console.log(`FAIL ${c.name}: ${e.error}`); } } }
  finally { await lab.close(); }
  console.log(`${cases.length - bad} of ${cases.length} cases load and run in the lab, ${((Date.now() - t0) / 1000).toFixed(1)} s`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
