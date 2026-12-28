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
// containers, hoppers, droppers, comparators reading them
const I = (...l) => l; // what a container holds: [slot, item, count]...
add("a hopper from a chest into a barrel, read by a comparator", [...floor(3), [0, Y + 2, 0, "chest", I([0, "iron_ingot", 3], [5, "oak_sign", 2])], [0, Y + 1, 0, "hopper"],
  [1, Y + 1, 0, "stone"], [0, Y, 0, "hopper[facing=east]"], [1, Y, 0, "barrel"], [2, Y, 0, "comparator[facing=west]"], [3, Y, 0, EW], [3, Y - 1, 0, "stone"]], [{ tick: 60 }]);
add("a chain of hoppers, each a tick behind", [...floor(5), [0, Y, 0, "hopper[facing=east]", I([0, "cobblestone", 10])], [1, Y, 0, "hopper[facing=east]"], [2, Y, 0, "hopper[facing=east]"],
  [3, Y, 0, "hopper[facing=east]"], [4, Y, 0, "chest"]], [{ tick: 80 }]);
add("a chain of hoppers made back to front", [...floor(5), [4, Y, 0, "chest"], [3, Y, 0, "hopper[facing=east]"], [2, Y, 0, "hopper[facing=east]"], [1, Y, 0, "hopper[facing=east]"],
  [0, Y, 0, "hopper[facing=east]", I([0, "cobblestone", 10], [2, "oak_sign", 3])]], [{ tick: 80 }]);
add("a hopper locked by a lever and let go", [...floor(4), [0, Y, 0, "hopper[facing=east]", I([0, "redstone", 6])], [1, Y, 0, "hopper[facing=east]"], [2, Y, 0, "barrel"], [0, Y, 1, "lever[face=floor]"],
  [1, Y, -1, "lever[face=floor]"]], [{ use: [0, Y, 1] }, { tick: 20 }, { use: [1, Y, -1] }, { tick: 10 }, { use: [0, Y, 1] }, { tick: 30 }, { use: [1, Y, -1] }, { tick: 40 }], "wake");
add("a dropper into the open", [...floor(3), [0, Y, 0, "dropper[facing=east]", I([0, "iron_ingot", 2], [4, "stone", 1])], [0, Y + 1, 0, "lever[face=floor]"], [1, Y, 1, "comparator[facing=north]"]],
  [{ use: [0, Y + 1, 0] }, { tick: 6 }, { use: [0, Y + 1, 0] }, { tick: 2 }, { use: [0, Y + 1, 0] }, { tick: 6 }, { use: [0, Y + 1, 0] }, { tick: 2 }, { use: [0, Y + 1, 0] }, { tick: 6 }]);
add("a comparator reads a chest through a block", [...floor(4), [0, Y, 0, "chest", I([0, "stone", 64], [1, "stone", 64], [2, "stone", 30])], [1, Y, 0, "stone"], [2, Y, 0, "comparator[facing=west]"], [3, Y, 0, "redstone_lamp"],
  [0, Y + 2, 0, "hopper[facing=down]", I([0, "stone", 64], [1, "stone", 64])], [0, Y + 1, 0, "glass"]], [{ put: [0, Y + 1, 0, "hopper"] }, { tick: 80 }]);
add("a chest with a block on it reads as empty", [...floor(3), [0, Y, 0, "chest", I([0, "iron_ingot", 40])], [1, Y, 0, "comparator[facing=west]"], [2, Y, 0, "redstone_lamp"]],
  [{ put: [-1, Y, 0, "lever[face=floor]"] }, { tick: 4 }, { put: [0, Y + 1, 0, "stone"] }, { put: [-1, Y, 0, "air"] }, { tick: 6 }, { put: [0, Y + 1, 0, "glass"] }, { put: [-1, Y, 0, "lever[face=floor]"] }, { tick: 6 }]);
add("a double chest filled from one end, read from the other", [...floor(3, 3), [0, Y, 0, "chest[facing=south,type=right]"], [1, Y, 0, "chest[facing=south,type=left]"], [0, Y + 1, 0, "hopper", I([0, "oak_sign", 16], [1, "cake", 1], [2, "stone", 64])],
  [0, Y + 2, 0, "barrel", I([0, "oak_sign", 16], [3, "cake", 1], [8, "cake", 1])], [1, Y, 1, "comparator[facing=north]"], [1, Y, 2, "redstone_lamp"]], [{ tick: 100 }]);
add("a double chest comes apart", [...floor(3, 3), [0, Y, 0, "chest[facing=south,type=right]", I([0, "stone", 64])], [1, Y, 0, "chest[facing=south,type=left]", I([0, "stone", 64])], [1, Y, 1, "comparator[facing=north]"], [1, Y, 2, "redstone_lamp"]],
  [{ tick: 4 }, { put: [0, Y, 0, "stone"] }, { tick: 6 }], "wake");
for (const seed of [1, 2, 3]) {
  add(`a dropper into a chest, by chance from three slots (${seed})`, [...floor(4), [0, Y, 0, "dropper[facing=east]", I([0, "iron_ingot", 5], [3, "cobblestone", 5], [7, "oak_sign", 5])], [1, Y, 0, "chest"], [-1, Y, 0, "stone"], [-2, Y, 0, "stone_button[face=wall,facing=west]"]],
    [...Array(6)].flatMap((_, i) => [{ use: [-2, Y, 0] }, { tick: 22 + i }]));
  cases[cases.length - 1].script.rand = seed * 1000;
}
// an item sorter: the filter hopper holds 88 iron and three odd items, so a comparator reads 4 and only iron fits;
// the 89th makes it 5, which reaches the torch's block over five dust and lets the hopper under it take one
add("an item sorter", [[0, Y + 3, 0, "barrel", I([0, "cobblestone", 9], [1, "iron_ingot", 6], [2, "cobblestone", 3], [5, "iron_ingot", 4])],
  [0, Y + 2, 0, "hopper[facing=east]"], [1, Y + 2, 0, "hopper[facing=east]"], [2, Y + 2, 0, "barrel"],
  [0, Y + 1, 0, "hopper[facing=west]", I([0, "iron_ingot", 64], [1, "iron_ingot", 24], [2, "stick", 1], [3, "string", 1], [4, "flint", 1])],
  [0, Y, -1, "stone"], [0, Y + 1, -1, "comparator[facing=south]"],
  [0, Y, -2, "stone"], [-1, Y, -2, "stone"], [-2, Y, -2, "stone"], [-2, Y, -1, "stone"], [-2, Y, 0, "stone"],
  [0, Y + 1, -2, "redstone_wire"], [-1, Y + 1, -2, "redstone_wire"], [-2, Y + 1, -2, "redstone_wire"], [-2, Y + 1, -1, "redstone_wire"], [-2, Y + 1, 0, "redstone_wire"],
  [-1, Y, 0, "redstone_wall_torch[facing=east]"], [0, Y, 0, "hopper[facing=south]"], [0, Y, 1, "chest"], [0, Y - 1, 1, "stone"]], [{ tick: 400 }], "put");
add("a dropper into a hopper waits 8", [...floor(4), [0, Y, 0, "dropper[facing=east]", I([0, "iron_ingot", 5])], [1, Y, 0, "hopper[facing=east]"], [2, Y, 0, "hopper[facing=east]"], [3, Y, 0, "barrel"], [0, Y + 1, 0, "lever[face=floor]"]],
  [{ use: [0, Y + 1, 0] }, { tick: 12 }, { use: [0, Y + 1, 0] }, { tick: 2 }, { use: [0, Y + 1, 0] }, { tick: 30 }]);
add("a dropper into a full chest keeps its item", [...floor(3), [0, Y, 0, "dropper[facing=east]", I([0, "iron_ingot", 5])], [1, Y, 0, "hopper", I([0, "stone", 64], [1, "stone", 64], [2, "stone", 64], [3, "stone", 64], [4, "stone", 64])], [1, Y - 1, 0, "stone"],
  [0, Y + 1, 0, "lever[face=floor]"], [2, Y, 0, "comparator[facing=west]"], [2, Y + 1, 0, "comparator[facing=west]"]], [{ use: [0, Y + 1, 0] }, { tick: 10 }]);
add("a hopper into a shulker box and out of it", [...floor(3), [0, Y + 1, 0, "hopper[facing=down]", I([0, "red_shulker_box", 1], [1, "iron_ingot", 3])], [0, Y, 0, "shulker_box"], [0, Y - 1, 0, "hopper[facing=east]"], [1, Y - 1, 0, "barrel"]], [{ tick: 60 }]);
// a hopper clock: two hoppers passing a stack back and forth, each locked while the other's comparator sees anything
add("a hopper clock", [...floor(2, 4), [0, Y, 0, "hopper[facing=south]", I([0, "cobblestone", 3])], [0, Y, 1, "hopper[facing=north]"], [1, Y, 0, "comparator[facing=west]"], [1, Y, 1, "comparator[facing=west]"],
  [2, Y, 0, "redstone_wire"], [2, Y, 1, "redstone_wire"], [2, Y - 1, 0, "stone"], [2, Y - 1, 1, "stone"]], [{ tick: 120 }], "wake");
// blocks a comparator reads by their state alone: each read straight and through a block of stone
const READ = ["cake", "cake[bites=3]", "cake[bites=6]", "white_candle_cake", "candle_cake[lit=true]", "cauldron", "water_cauldron[level=2]", "powder_snow_cauldron[level=3]",
  "lava_cauldron", "end_portal_frame[eye=true]", "end_portal_frame", "composter[level=5]", "composter[level=8]", "beehive[honey_level=4]", "bee_nest[honey_level=5]",
  "respawn_anchor[charges=1]", "respawn_anchor[charges=3]", "copper_golem_statue[copper_golem_pose=running]", "oxidized_copper_golem_statue[copper_golem_pose=star]"];
add("comparators read blocks by their state", [...floor(READ.length * 2, 5, 0, -2), ...READ.flatMap((b, i) => [[2 * i, Y, 0, b], [2 * i, Y, 1, "comparator[facing=north]"], [2 * i, Y, 2, "redstone_lamp"]])], [{ tick: 6 }], "wake");
add("comparators read blocks by their state through a block", [...floor(READ.length * 2, 5, 0, -2), ...READ.flatMap((b, i) => [[2 * i, Y, -1, b], [2 * i, Y, 0, "stone"], [2 * i, Y, 1, "comparator[facing=north]"], [2 * i, Y, 2, "redstone_lamp"]])], [{ tick: 6 }], "wake");
add("a composter filled to 7 is ready a second later, read through a block", [...floor(3, 4, 0, -2), [0, Y, 0, "stone"], [0, Y, 1, "comparator[facing=north]"], [0, Y, 2, "redstone_wire"]],
  [{ put: [0, Y, -1, "composter[level=7]"] }, { tick: 25 }, { put: [0, Y, -1, "composter[level=3]"] }, { tick: 5 }, { put: [0, Y, -1, "composter[level=7]"] }, { tick: 10 }, { put: [0, Y, -1, "composter[level=6]"] }, { tick: 15 }]);
add("cake stands only on something solid", [...floor(6), [0, Y, 0, "glass"], [1, Y, 0, "stone_slab[type=bottom]"], [2, Y, 0, "stone_slab[type=top]"], [3, Y, 0, "redstone_lamp"], [4, Y, 0, "oak_trapdoor"], [5, Y, 0, "stone"],
  ...[0, 1, 2, 3, 4, 5].map(x => [x, Y + 1, 0, x % 2 ? "cake" : "red_candle_cake"])], [{ tick: 2 }, { put: [5, Y, 0, "air"] }, { tick: 2 }, { put: [3, Y, 0, "redstone_block"] }, { tick: 4 }], "put");
// copper bulbs: a flip on each signal that comes, read by a comparator
add("a copper bulb flips on each pull of a lever", [...floor(4, 2), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "redstone_wire"], [2, Y, 0, "waxed_copper_bulb"], [3, Y, 0, "comparator[facing=west]"], [2, Y, 1, "oxidized_copper_bulb[lit=true]"]],
  [...onOff(0, Y, 0, 4), ...onOff(0, Y, 0, 4), { use: [0, Y, 0] }, { tick: 6 }], "put");
add("a copper bulb flips on a button's pulse", [...floor(3), [0, Y, 0, "stone_button[face=floor]"], [1, Y, 0, "copper_bulb"], [2, Y, 0, "comparator[facing=west]"]],
  [{ use: [0, Y, 0] }, { tick: 30 }, { use: [0, Y, 0] }, { tick: 30 }], "put");
add("a copper bulb put beside a redstone block flips at once", [...floor(4), [0, Y, 0, "redstone_block"], [3, Y, 0, "comparator[facing=west]"]],
  [{ put: [1, Y, 0, "waxed_weathered_copper_bulb"] }, { tick: 4 }, { put: [2, Y, 0, "waxed_copper_bulb[powered=true]"] }, { tick: 4 }, { put: [0, Y, 0, "stone"] }, { tick: 4 }]);
add("a copper bulb clock with two observers", [...floor(5, 3, -1, 0), [0, Y, 0, "waxed_copper_bulb"], [1, Y, 0, "observer[facing=west]"], [2, Y, 0, "waxed_oxidized_copper_bulb"], [2, Y, 1, "observer[facing=north]"],
  [2, Y, 2, "redstone_wire"], [1, Y, 2, "redstone_wire"], [0, Y, 2, "redstone_wire"], [0, Y, 1, "repeater[facing=south]"], [-1, Y, 0, "stone_button[face=floor]"], [3, Y, 0, "comparator[facing=west]"]],
  [{ use: [-1, Y, 0] }, { tick: 60 }], "wake");
// dispensers firing: each fed by a button on top, read by a comparator behind
const fire = (x, n = 6, every = 12) => Array.from({ length: n }, () => [{ use: [x, Y + 1, 0] }, { tick: every }]).flat();
const disp = (x, facing, items, front) => [[x, Y, 0, `dispenser[facing=${facing}]`, I(...items)], [x, Y + 1, 0, "stone_button[face=floor]"], [x, Y, -1, "comparator[facing=south]"], ...(front ? [front] : [])];
add("a dispenser throws what it has nothing else to do with", [...floor(3, 3, 0, -1), ...disp(1, "south", [[0, "cobblestone", 2], [4, "redstone", 1]])], fire(1, 4), "wake");
add("a dispenser charges a respawn anchor till it's full, then keeps its glowstone", [...floor(3, 3, 0, -1), ...disp(1, "east", [[2, "glowstone", 7]], [2, Y, 0, "respawn_anchor[charges=1]"]), [3, Y, 0, "comparator[facing=west]"], [3, Y - 1, 0, "stone"]], fire(1, 5), "wake");
add("a dispenser fills bottles at a full beehive", [...floor(5, 3, 0, -1), ...disp(1, "east", [[0, "glass_bottle", 1], [3, "glass_bottle", 2]], [2, Y, 0, "beehive[honey_level=5]"]), [3, Y, 0, "comparator[facing=west]"]],
  [...fire(1, 2), { put: [2, Y, 0, "bee_nest[honey_level=5]"] }, { tick: 2 }, ...fire(1, 2), { put: [2, Y, 0, "beehive[honey_level=5]"] }, { tick: 2 }, ...fire(1, 2)], "wake");
add("a dispenser with no room throws the honey bottle", [...floor(3, 3, 0, -1), ...disp(1, "east", [[0, "glass_bottle", 2], [1, "stone", 64], [2, "stone", 64], [3, "dirt", 64], [4, "stone", 64], [5, "stone", 64], [6, "dirt", 64], [7, "stone", 64], [8, "stone", 64]], [2, Y, 0, "bee_nest[honey_level=5]"])],
  [{ use: [1, Y + 1, 0] }, { tick: 12 }], "wake");
add("a dispenser places shulker boxes", [...floor(4, 4, 0, -1), ...disp(1, "east", [[0, "shulker_box", 1], [5, "red_shulker_box", 1], [6, "red_shulker_box", 1], [8, "lime_shulker_box", 1]]), [3, Y, 0, "comparator[facing=west]"],
  [0, Y + 2, 2, "dispenser[facing=up]", I([0, "blue_shulker_box", 1], [4, "blue_shulker_box", 1])], [0, Y + 1, 2, "lever[face=floor]"], [0, Y, 2, "stone"]],
  [...fire(1, 2), { put: [2, Y, 0, "air"] }, { put: [2, Y - 1, 0, "air"] }, { tick: 2 }, ...fire(1, 2), { put: [2, Y, 0, "redstone_wire"] }, { tick: 2 }, ...fire(1, 2), { use: [0, Y + 1, 2] }, { tick: 10 }], "wake");
add("a dispenser waxes copper with honeycomb", [...floor(4, 3, 0, -1), ...disp(1, "east", [[1, "honeycomb", 4]], [2, Y, 0, "copper_bulb[lit=true]"]), [3, Y, 0, "comparator[facing=west]"]], fire(1, 3), "wake");
add("a dispenser waxes one half of a copper door, and the other follows", [...floor(3, 3, 0, -1), ...disp(0, "east", [[0, "honeycomb", 2]], [1, Y, 0, "exposed_copper_door[facing=east,half=lower]"]), [1, Y + 1, 0, "exposed_copper_door[facing=east,half=upper]"],
  [0, Y, 2, "dispenser[facing=north]", I([3, "honeycomb", 1])], [0, Y + 1, 2, "lever[face=floor]"], [0, Y, 1, "copper_trapdoor[facing=east,half=bottom]"]], [...fire(0, 2), { use: [0, Y + 1, 2] }, { tick: 8 }], "wake");
add("a dispenser lights candles and candle cakes", [...floor(4, 3, 0, -1), ...disp(1, "east", [[0, "flint_and_steel", 1]], [2, Y, 0, "candle_cake"]), [3, Y, 0, "comparator[facing=west]"]],
  [...fire(1, 2), { put: [2, Y, 0, "blue_candle[candles=3]"] }, { tick: 2 }, ...fire(1, 2), { put: [2, Y, 0, "stone"] }, { tick: 2 }, ...fire(1, 1)], "wake");
// dust worked out another way: Paper's Alternate Current powers a network in its own order, so these show the order
add("dust beside trapdoors, each powered another way", [...floor(5, 3), [1, Y, 1, "redstone_wire"], [0, Y, 1, "lever[face=floor]"], [2, Y, 1, "oak_trapdoor[facing=north]"],
  [1, Y + 1, 1, "oak_trapdoor[facing=north]"], [1, Y + 1, 0, "redstone_block"], [3, Y, 1, "oak_trapdoor[facing=north]"], [3, Y, 2, "redstone_block"]], onOff(0, Y, 1, 4));
const plus = (arms, lever) => { const c = 4, b = [...floor(9, 9), [c, Y, c, "redstone_wire"]], D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  arms.forEach((n, i) => { for (let k = 1; k <= n; k++) b.push([c + D[i][0] * k, Y, c + D[i][1] * k, "redstone_wire"]); b.push([c + D[i][0] * (n + 1), Y, c + D[i][1] * (n + 1), "note_block"]); });
  return [...b, [c + lever[0], Y, c + lever[1], "lever[face=floor]"]]; };
add("a plus of dust with note blocks on arms of 1, 2, 3 and 2", plus([1, 2, 3, 2], [1, 1]), onOff(5, Y, 5, 6), "wake");
add("a plus of dust with note blocks on arms of 2, 1, 1 and 3", plus([2, 1, 1, 3], [1, 1]), onOff(5, Y, 5, 6), "put");
const race = lx => { const b = [...floor(5, 3), [0, Y, 0, "piston[facing=east]"], [1, Y, 0, "stone"], [3, Y, 0, "stone"], [4, Y, 0, "piston[facing=west]"]];
  for (let x = 0; x < 5; x++) b.push([x, Y, 1, "stone"], [x, Y + 1, 1, "redstone_wire"]);
  return [...b, [0, Y + 1, 0, "redstone_wire"], [4, Y + 1, 0, "redstone_wire"], [lx, Y + 1, 2, "lever[face=floor]"], [lx, Y, 2, "stone"]]; };
for (const lx of [1, 3]) add(`two pistons race for one gap, dust from a lever at ${lx}`, race(lx), onOff(lx, Y + 1, 2, 6));
add("two sticky pistons race along z, dust from the north end", (() => { const b = [...floor(3, 5), [0, Y, 0, "sticky_piston[facing=south]"], [0, Y, 1, "stone"], [0, Y, 3, "stone"], [0, Y, 4, "sticky_piston[facing=north]"]];
  for (let z = 0; z < 5; z++) b.push([1, Y, z, "stone"], [1, Y + 1, z, "redstone_wire"]);
  return [...b, [0, Y + 1, 0, "redstone_wire"], [0, Y + 1, 4, "redstone_wire"], [2, Y + 1, 0, "lever[face=floor]"], [2, Y, 0, "stone"]]; })(), onOff(2, Y + 1, 0, 6));
for (const lx of [0, 3]) add(`observers watching a line of dust, lever at ${lx}`, [...floor(6, 3), ...line(0, 6, "redstone_wire", 1), [lx, Y, 2, "lever[face=floor]"], [1, Y, 0, "observer[facing=south]"],
  [4, Y, 0, "observer[facing=south]"], [1, Y + 1, 0, "redstone_lamp"], [4, Y + 1, 0, "redstone_lamp"]], onOff(lx, Y, 2, 8));
for (const lx of [0, 5]) add(`pistons along a line of dust, lever at ${lx}`, [...floor(6, 3), ...line(0, 6, "redstone_wire", 1), [lx, Y, 2, "lever[face=floor]"], [0, Y, 0, "piston[facing=north]"],
  [2, Y, 0, "sticky_piston[facing=up]"], [3, Y, 0, "piston[facing=down]"], [5, Y, 0, "sticky_piston[facing=north]"], [2, Y + 1, 0, "stone"], [0, Y, -1, "stone"], [5, Y, -1, "stone"], [1, Y, -1, "stone"], [1, Y - 1, -1, "stone"]], onOff(lx, Y, 2, 8));
add("dust on blocks ending at pistons below and ahead", [...floor(7, 3), ...[0, 1, 2].flatMap(x => [[x, Y, 0, "stone"], [x, Y + 1, 0, EW]]), [3, Y, 0, "piston[facing=down]"], [3, Y + 1, 0, EW],
  [4, Y + 1, 0, "piston[facing=up]"], [0, Y + 1, 1, "lever[face=floor]"], [0, Y, 1, "stone"], [5, Y + 1, 0, "sticky_piston[facing=up]"], [5, Y + 1, 1, "redstone_block"]], onOff(0, Y + 1, 1, 6));
// torches, repeaters and comparators round one network, which feeds back into it
add("torches, repeaters and comparators round a network", [...floor(7, 5), ...line(1, 5, "redstone_wire", 2), [3, Y, 1, "redstone_wire"], [3, Y, 3, "redstone_wire"], [0, Y, 2, "lever[face=floor]"],
  [3, Y, 0, "repeater[facing=south]"], [3, Y, 4, "comparator[facing=north]"], [6, Y, 2, "stone"], [6, Y + 1, 2, "redstone_torch"], [6, Y, 1, "redstone_wall_torch[facing=north]"], [5, Y, 1, "redstone_lamp"],
  [2, Y, 4, "redstone_lamp"], [4, Y, 4, "repeater[facing=west]"], [5, Y, 4, "redstone_wire"], [5, Y, 3, "redstone_wire"]], onOff(0, Y, 2, 8), "wake");
// up and down blocks: a staircase of dust both ways from one lever
add("dust up and down a staircase", [...floor(9, 2), [4, Y, 1, "lever[face=floor]"], [4, Y, 0, "redstone_wire"], ...[1, 2, 3].flatMap(k => [
  ...Array.from({ length: k }, (_, j) => [[4 + k, Y + j, 0, "stone"], [4 - k, Y + j, 0, "glass"]]).flat(), [4 + k, Y + k, 0, "redstone_wire"], [4 - k, Y + k, 0, "redstone_wire"]]),
  [8, Y, 0, "redstone_lamp"], [0, Y, 0, "piston[facing=up]"], [8, Y + 3, 0, "redstone_lamp"], [0, Y + 3, 0, "note_block"]], onOff(4, Y, 1, 8));
// dust placed and broken while the network is powered
add("dust placed and broken in a powered network", [...floor(7, 3), [0, Y, 1, "lever[face=floor,powered=true]"], ...line(1, 5, "redstone_wire", 1), [3, Y, 0, "redstone_wire"], [3, Y, 2, "piston[facing=south]"],
  [6, Y, 1, "redstone_lamp"], [3, Y, -1, "note_block"]], [{ tick: 4 }, { put: [3, Y, 1, "air"] }, { tick: 4 }, { put: [3, Y, 1, "redstone_wire"] }, { tick: 4 }, { put: [5, Y, 1, "air"] }, { tick: 4 },
  { put: [5, Y, 1, "redstone_wire"] }, { tick: 4 }, { put: [4, Y, 0, "redstone_wire"] }, { tick: 4 }], "wake");
// a block pushed into a line of dust cuts it, pulled back it joins again
add("a block pushed into a line of dust and pulled out", [...floor(7, 3), [0, Y, 1, "lever[face=floor,powered=true]"], ...line(1, 5, "redstone_wire", 1), [6, Y, 1, "redstone_lamp"],
  [3, Y + 1, 0, "stone"], [3, Y + 1, -1, "sticky_piston[facing=south]"], [3, Y, -1, "stone"], [4, Y + 1, -1, "lever[face=floor]"], [4, Y, -1, "stone"], [3, Y, 0, "stone"],
  [2, Y, 2, "sticky_piston[facing=north]"], [2, Y, 3, "lever[face=floor]"], [4, Y, 2, "observer[facing=north]"]], [{ tick: 4 }, ...onOff(4, Y + 1, -1, 6), ...onOff(2, Y, 3, 6)], "wake");
// the same circuits elsewhere: the order dust updates in depends on the place
const moved = (name, dx, dy, dz) => { const c = cases.find(k => k.name === name); const s = c.script, mv = p => [p[0] + dx, p[1] + dy, p[2] + dz, ...p.slice(3)];
  cases.push({ name: `${name}, at ${dx} ${Y + dy} ${dz}`, script: { mode: s.mode, blocks: s.blocks.map(mv), steps: s.steps.map(t => t.use ? { use: mv(t.use) } : t.put ? { put: mv(t.put) } : t) } }); };
for (const n of ["dust falls by one a block over 16", "dust T", "dust step cut by a block above", "a 1-torch clock burns out and relights", "repeater locked from the north and let go", "a repeater ring clock", "dust into a block doesn't power dust on the other side"]) {
  moved(n, -137, -54, -251); moved(n, 3, 130, -9);
}
// pistons: a lever beside the piston at 1, blocks from 2 on, eastward unless said
const LV = [0, Y, 0, "lever[face=floor]"], P = (sticky, more = "") => [1, Y, 0, `${sticky ? "sticky_" : ""}piston[facing=east${more}]`];
add("piston pushes a block", [...floor(5), LV, P(0), [2, Y, 0, "stone"]], onOff(0, Y, 0, 6));
add("piston with nothing ahead", [...floor(4), LV, P(0)], onOff(0, Y, 0, 6));
add("piston pushes twelve", [...floor(16), LV, P(0), ...line(2, 12, "stone")], onOff(0, Y, 0, 6));
add("piston can't push thirteen", [...floor(17), LV, P(0), ...line(2, 13, "stone")], onOff(0, Y, 0, 6));
add("piston can't push obsidian, a chest or bedrock", [...floor(5, 3), LV, P(0), [2, Y, 0, "obsidian"], [0, Y, 1, "lever[face=floor]"], [1, Y, 1, "piston[facing=east]"], [2, Y, 1, "stone"], [3, Y, 1, "chest"],
  [0, Y, 2, "lever[face=floor]"], [1, Y, 2, "piston[facing=east]"], [2, Y, 2, "bedrock"]], [{ use: [0, Y, 0] }, { use: [0, Y, 1] }, { use: [0, Y, 2] }, { tick: 5 }]);
add("sticky piston pulls back", [...floor(5), LV, P(1), [2, Y, 0, "stone"]], onOff(0, Y, 0, 6));
add("sticky piston pulls only one", [...floor(6), LV, P(1), [2, Y, 0, "stone"], [3, Y, 0, "stone"]], onOff(0, Y, 0, 6));
add("sticky piston lets go on a short pulse", [...floor(5), LV, P(1), [2, Y, 0, "stone"]], [{ use: [0, Y, 0] }, { tick: 1 }, { use: [0, Y, 0] }, { tick: 6 }, ...onOff(0, Y, 0, 6)]);
add("sticky piston: off after two ticks", [...floor(5), LV, P(1), [2, Y, 0, "stone"]], [{ use: [0, Y, 0] }, { tick: 2 }, { use: [0, Y, 0] }, { tick: 6 }, ...onOff(0, Y, 0, 6)]);
add("sticky piston: off after three ticks", [...floor(5), LV, P(1), [2, Y, 0, "stone"]], [{ use: [0, Y, 0] }, { tick: 3 }, { use: [0, Y, 0] }, { tick: 6 }]);
add("piston: on again while it comes back", [...floor(5), LV, P(1), [2, Y, 0, "stone"]], [{ use: [0, Y, 0] }, { tick: 5 }, { use: [0, Y, 0] }, { tick: 1 }, { use: [0, Y, 0] }, { tick: 8 }]);
add("pistons up and down", [...floor(3), [0, Y + 2, 0, "stone"], [0, Y + 3, 0, "lever[face=floor]"], [1, Y + 2, 0, "piston[facing=up]"], [1, Y + 3, 0, "stone"], [2, Y + 2, 0, "sticky_piston[facing=down]"], [2, Y + 1, 0, "stone"]],
  [{ use: [0, Y + 3, 0] }, { tick: 6 }, { use: [0, Y + 3, 0] }, { tick: 6 }]);
add("piston pushes north, south and west", [...floor(7, 7), [3, Y, 3, "redstone_block"].slice(0, 3).concat("stone"), [3, Y + 1, 3, "lever[face=floor]"], [3, Y, 2, "piston[facing=north]"], [3, Y, 1, "stone"], [3, Y, 4, "piston[facing=south]"], [3, Y, 5, "stone"],
  [2, Y, 3, "sticky_piston[facing=west]"], [1, Y, 3, "stone"]], onOff(3, Y + 1, 3, 6));
add("piston powered through the block above it", [...floor(5), P(0), [2, Y, 0, "stone"], [0, Y + 1, 0, "stone"], [0, Y + 2, 0, "lever[face=floor]"], [1, Y + 2, 0, "redstone_wire"].slice(0, 3).concat("stone")],
  [{ use: [0, Y + 2, 0] }, { tick: 4 }, { put: [2, Y + 1, 0, "stone"] }, { tick: 4 }, { use: [0, Y + 2, 0] }, { tick: 4 }, { put: [2, Y + 1, 0, "air"] }, { tick: 5 }]);
add("piston waits to be told (a lever two above)", [...floor(4), P(0), [2, Y, 0, "stone"], [1, Y + 2, 0, "redstone_block"]], [{ tick: 3 }, { put: [0, Y, 0, "stone"] }, { tick: 5 }, { put: [1, Y + 2, 0, "air"] }, { tick: 3 }, { put: [0, Y, 0, "air"] }, { tick: 5 }]);
add("piston breaks a torch, a lever, dust and a door ahead", [...floor(5, 4), LV, P(0), [2, Y, 0, "redstone_torch"], [0, Y, 1, "lever[face=floor]"], [1, Y, 1, "piston[facing=east]"], [2, Y, 1, "stone"], [3, Y, 1, "redstone_wire"],
  [0, Y, 2, "lever[face=floor]"], [1, Y, 2, "piston[facing=east]"], [2, Y, 2, "oak_door[half=lower]"], [2, Y + 1, 2, "oak_door[half=upper]"], [0, Y, 3, "lever[face=floor]"], [1, Y, 3, "piston[facing=east]"], [2, Y, 3, "stone"], [3, Y, 3, "lever[face=floor]"]],
  [{ use: [0, Y, 0] }, { use: [0, Y, 1] }, { use: [0, Y, 2] }, { use: [0, Y, 3] }, { tick: 6 }]);
add("what stands on a pushed block falls off", [...floor(6), LV, P(0), [2, Y, 0, "stone"], [2, Y + 1, 0, "redstone_wire"], [3, Y, 0, "stone"], [3, Y + 1, 0, "redstone_torch"], [4, Y, 0, "air"], [3, Y, 1, "stone"].slice(0, 3).concat("air")], onOff(0, Y, 0, 6));
add("a torch on the side of a pushed block", [...floor(5, 2), LV, P(0), [2, Y, 0, "stone"], [2, Y, 1, "redstone_wall_torch[facing=south]"], [3, Y, 1, "redstone_lamp"]], onOff(0, Y, 0, 6));
add("glazed terracotta is pushed, not pulled, and doesn't stick", [...floor(6, 2), LV, P(1), [2, Y, 0, "white_glazed_terracotta"], [0, Y, 1, "lever[face=floor]"], [1, Y, 1, "sticky_piston[facing=east]"], [2, Y, 1, "slime_block"], [2, Y + 1, 1, "white_glazed_terracotta"]],
  [{ use: [0, Y, 0] }, { use: [0, Y, 1] }, { tick: 6 }, { use: [0, Y, 0] }, { use: [0, Y, 1] }, { tick: 6 }]);
add("slime takes its neighbours along", [...floor(6, 3), [0, Y, 1, "lever[face=floor]"], [1, Y, 1, "sticky_piston[facing=east]"], [2, Y, 1, "slime_block"], [2, Y, 0, "stone"], [2, Y, 2, "stone"], [2, Y + 1, 1, "stone"], [3, Y, 1, "stone"]], onOff(0, Y, 1, 6));
add("slime and honey don't stick to each other", [...floor(6, 3), [0, Y, 1, "lever[face=floor]"], [1, Y, 1, "sticky_piston[facing=east]"], [2, Y, 1, "slime_block"], [2, Y, 0, "honey_block"], [2, Y - 0, 2, "slime_block"], [2, Y + 1, 0, "stone"], [2, Y + 1, 2, "stone"]], onOff(0, Y, 1, 6));
// two fences pushed: the moving piston put down ahead of the first changes how it joins before it's moved. The game moves what was
// there when the piston began, Paper without piston duplication what's there now
add("a piston pushes two fences, the first changed under it", [...floor(5), [-1, Y, 0, "lever[face=wall,facing=west]"], [0, Y, 0, "piston[facing=east]"], [1, Y, 0, "oak_fence[east=true]"], [2, Y, 0, "oak_fence[west=true]"]],
  [{ use: [-1, Y, 0] }, { tick: 4 }]);
add("slime: too many to move", [...floor(8, 5), [0, Y, 2, "lever[face=floor]"], [1, Y, 2, "sticky_piston[facing=east]"], ...[0, 1, 2, 3, 4].flatMap(z => [[2, Y, z, "slime_block"], [3, Y, z, "stone"], [4, Y, z, "stone"]])], onOff(0, Y, 2, 6));
add("slime held by obsidian", [...floor(6, 2), LV, P(1), [2, Y, 0, "slime_block"], [2, Y, 1, "slime_block"], [3, Y, 1, "obsidian"]], onOff(0, Y, 0, 6));
add("a row of slime pulled back", [...floor(8), LV, P(1), ...line(2, 3, "slime_block"), [5, Y, 0, "stone"], [3, Y + 1, 0, "stone"]], onOff(0, Y, 0, 6));
add("slime block pushed sideways drags a line", [...floor(6, 4), [2, Y, 0, "lever[face=floor]"], [2, Y, 1, "piston[facing=south]"], [2, Y, 2, "stone"], [3, Y, 2, "slime_block"], [4, Y, 2, "stone"], [3, Y + 1, 2, "slime_block"], [4, Y + 1, 2, "stone"]], onOff(2, Y, 0, 6));
add("a piston pushes a piston, not an extended one", [...floor(7, 2), LV, P(0), [2, Y, 0, "piston[facing=east]"], [3, Y, 0, "stone"], [0, Y, 1, "lever[face=floor]"], [1, Y, 1, "piston[facing=east]"], [2, Y, 1, "piston[facing=up,extended=true]"], [2, Y + 1, 1, "piston_head[facing=up]"]],
  [{ use: [0, Y, 0] }, { use: [0, Y, 1] }, { tick: 8 }, { use: [0, Y, 0] }, { tick: 6 }]);
add("double piston extender, by hand", [...floor(7), LV, P(1), [2, Y, 0, "sticky_piston[facing=east]"], [3, Y, 0, "stone"]],
  [{ use: [0, Y, 0] }, { tick: 4 }, { put: [3, Y + 1, 0, "redstone_block"] }, { tick: 5 }, { put: [3, Y + 1, 0, "air"] }, { tick: 5 }, { use: [0, Y, 0] }, { tick: 6 }]);
add("a pushed redstone block powers as it lands", [...floor(6, 2), LV, P(1), [2, Y, 0, "redstone_block"], [3, Y, 1, "redstone_lamp"], [2, Y, 1, "redstone_wire"], [4, Y, 1, "redstone_wire"]], onOff(0, Y, 0, 6));
add("a pushed observer sees its move", [...floor(6, 2), LV, P(1), [2, Y, 0, "observer[facing=up]"], [3, Y - 0, 1, "redstone_lamp"], [2, Y, 1, "redstone_lamp"]], onOff(0, Y, 0, 8));
add("an observer watching a piston", [...floor(5, 2), LV, P(0), [2, Y, 1, "observer[facing=north]"], [2, Y, 0, "air"], [1, Y, 1, "observer[facing=north]"], [3, Y, 1, "observer[facing=north]"], [3, Y, 0, "stone"].slice(0, 3).concat("air")], onOff(0, Y, 0, 8));
add("piston clock: two sticky pistons and a redstone block", [...floor(6, 2), [1, Y, 0, "sticky_piston[facing=east]"], [4, Y, 0, "sticky_piston[facing=west]"], [2, Y, 0, "redstone_block"], [1, Y, 1, "redstone_wire"], [2, Y, 1, "redstone_wire"], [3, Y, 1, "redstone_wire"], [4, Y, 1, "redstone_wire"]],
  [{ put: [2, Y, 1, "redstone_wire"] }, { tick: 30 }], "wake");
add("flying machine: observers and slime", [...floor(12), [2, Y + 1, 0, "observer[facing=west]"], [3, Y + 1, 0, "sticky_piston[facing=east]"], [4, Y + 1, 0, "slime_block"], [5, Y + 1, 0, "slime_block"], [6, Y + 1, 0, "piston[facing=west]"], [7, Y + 1, 0, "observer[facing=east]"]],
  [{ put: [1, Y + 1, 0, "stone"] }, { tick: 40 }]);
add("flying machine: one that keeps flying", [...floor(14, 2), [1, Y + 1, 0, "observer[facing=west]"], [2, Y + 1, 0, "piston[facing=east]"], [3, Y + 1, 0, "slime_block"], [4, Y + 1, 1, "observer[facing=east]"], [3, Y + 1, 1, "sticky_piston[facing=west]"], [2, Y + 1, 1, "slime_block"], [1, Y + 1, 1, "slime_block"]],
  [{ put: [0, Y + 1, 0, "stone"] }, { tick: 1 }, { put: [0, Y + 1, 0, "air"] }, { tick: 80 }]);
add("a repeater's one tick pulse on a sticky piston", [...floor(7), [0, Y, 0, "stone_button[face=floor]"], [1, Y, 0, "redstone_wire"], [2, Y, 0, "observer[facing=west]"], [3, Y, 0, "sticky_piston[facing=east]"], [4, Y, 0, "stone"]], [{ use: [0, Y, 0] }, { tick: 12 }, { tick: 30 }]);
add("head or base taken away", [...floor(6, 2), LV, P(0), [0, Y, 1, "lever[face=floor]"], [1, Y, 1, "sticky_piston[facing=east]"]],
  [{ use: [0, Y, 0] }, { use: [0, Y, 1] }, { tick: 5 }, { put: [2, Y, 0, "air"] }, { put: [1, Y, 1, "air"] }, { tick: 3 }]);
add("a block put in a moving piston's way", [...floor(6), LV, P(1), [2, Y, 0, "stone"]], [{ use: [0, Y, 0] }, { tick: 1 }, { put: [3, Y, 0, "glass"] }, { tick: 1 }, { put: [2, Y, 0, "air"] }, { tick: 5 }, { use: [0, Y, 0] }, { tick: 5 }]);
add("piston pushes a lit lamp, a target and a note block", [...floor(8, 3), LV, P(1), [2, Y, 0, "redstone_lamp[lit=true]"], [0, Y, 1, "lever[face=floor]"], [1, Y, 1, "sticky_piston[facing=east]"], [2, Y, 1, "note_block"], [3, Y, 1, "target"], [0, Y, 2, "lever[face=floor]"], [1, Y, 2, "sticky_piston[facing=east]"], [2, Y, 2, "oak_trapdoor[open=true]"], [3, Y, 2, "oak_fence_gate[facing=north]"]],
  [{ use: [0, Y, 0] }, { use: [0, Y, 1] }, { use: [0, Y, 2] }, { tick: 6 }, { use: [0, Y, 0] }, { use: [0, Y, 1] }, { use: [0, Y, 2] }, { tick: 6 }]);
add("dust on a piston, a repeater into one, a comparator beside a moved block", [...floor(8, 3), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "repeater[facing=west]"], [2, Y, 0, "sticky_piston[facing=east]"], [3, Y, 0, "redstone_block"], [4, Y, 1, "comparator[facing=north]"], [4, Y, 2, "redstone_lamp"], [2, Y + 1, 0, "redstone_wire"]],
  onOff(0, Y, 0, 8));
// rails: power runs eight along, corners don't carry it, a climbing one needs something under its high end
add("powered rails: eight along from the lever", [...floor(14), [0, Y, 0, "lever[face=floor]"], ...Array.from({ length: 12 }, (_, i) => [i + 1, Y, 0, "powered_rail[shape=east_west]"])], onOff(0, Y, 0, 4));
add("activator rails and powered rails beside each other", [...floor(8), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "activator_rail[shape=east_west]"], [2, Y, 0, "activator_rail[shape=east_west]"], [3, Y, 0, "powered_rail[shape=east_west]"], [4, Y, 0, "powered_rail[shape=east_west]"]], onOff(0, Y, 0, 4));
add("a rail that climbs loses what holds its high end", [...floor(5), [2, Y, 0, "stone"], [1, Y, 0, "rail[shape=ascending_east]"], [2, Y + 1, 0, "powered_rail[shape=east_west]"]], [{ tick: 2 }, { put: [2, Y, 0, "air"] }, { tick: 3 }]);
add("a rail set down beside honey", [[0, Y + 2, 0, "lever[face=wall,facing=north]"], [-1, Y + 2, 0, "sticky_piston[facing=down]"], [-1, Y + 1, 0, "honey_block"], [-2, Y, 0, "stone"], [-2, Y + 1, 0, "rail[shape=ascending_east]"]], [{ use: [0, Y + 2, 0] }, { tick: 5 }]);
add("a switch in a rail turns with power", [...floor(5, 5), [2, Y, 2, "rail[shape=south_east]"], [2, Y, 3, "rail[shape=north_south]"], [3, Y, 2, "rail[shape=east_west]"], [1, Y, 2, "rail[shape=east_west]"], [2, Y, 1, "lever[face=floor]"]], onOff(2, Y, 1, 3));
add("fences, panes and leaves hear of a neighbour", [...floor(8, 3), [1, Y, 0, "oak_fence"], [4, Y, 0, "glass_pane"], [6, Y, 0, "oak_leaves"]], [{ put: [2, Y, 0, "oak_fence"] }, { put: [5, Y, 0, "stone"] }, { put: [7, Y, 0, "oak_log"] }, { tick: 5 }, { put: [2, Y, 0, "air"] }, { put: [5, Y, 0, "air"] }, { put: [7, Y, 0, "air"] }, { tick: 20 }]);
// what leans on a piston's back stays while it goes out and comes in; what leans on its side falls off, and that can switch it off again
add("a torch on the back of a piston", [[-1, Y, 0, "redstone_wall_torch[facing=west]"], [0, Y, 0, "piston[facing=east]"], [1, Y + 1, 0, "lever[face=floor,facing=north]"]],
  [{ use: [1, Y + 1, 0] }, { tick: 6 }, { use: [1, Y + 1, 0] }, { tick: 6 }]);
add("a lever on the side of a piston pointing down, dust on its back", [[0, Y, -1, "lever"], [0, Y, 0, "sticky_piston[facing=down]"], [0, Y + 1, 0, "redstone_wire"]],
  [{ use: [0, Y, -1] }, { tick: 8 }]);

// a dispenser that can't place its box still tells the comparators beside it; a statue tells them as it goes (a comparator without a floor falls when told)
add("a dispenser that does nothing is heard", [[0, Y, 0, "comparator"], [1, Y, 0, "dispenser[facing=south]", [[0, "shulker_box", 1]]], [1, Y, 1, "stone"]], [{ put: [1, Y, -1, "redstone_block"] }, { tick: 5 }]);
add("a statue taken away is heard", [[0, Y, 0, "comparator"], [1, Y, 0, "stone"], [2, Y, 0, "waxed_oxidized_copper_golem_statue"]], [{ put: [2, Y, 0, "air"] }, { tick: 2 }]);
// item frames: read through the block they hang on, 1 to 8 by the turn; they look whether they can stay every 101 ticks
const FR = (x, y, z, facing, turn = 0, item = "stone") => [x, y, z, `item_frame[facing=${facing},rotation=${turn}]`, item ? [[0, item, 1]] : []];
const reader = (x, z = 0) => [[x, Y, z, "comparator[facing=west]"], [x + 1, Y, z, EW], [x + 2, Y, z, EW]];
add("a comparator reads a frame through its block, turned all the way round", [...floor(5), [0, Y, 0, "stone"], ...reader(1), FR(-1, Y, 0, "west")],
  [{ tick: 3 }, ...Array.from({ length: 9 }, () => [{ use: [-1, Y, 0, "west"] }, { tick: 3 }]).flat()]);
add("an empty frame gives 0 in place of the block's power, an item put in 1", [...floor(5, 2), [0, Y, 0, "stone"], [0, Y, 1, "lever[face=wall,facing=south]"], ...reader(1), FR(-1, Y, 0, "west", 0, null)],
  [{ use: [0, Y, 1] }, { tick: 4 }, { use: [-1, Y, 0, "west"] }, { tick: 4 }, { use: [-1, Y, 0, "west:iron_ingot"] }, { tick: 4 }, { use: [-1, Y, 0, "west"] }, { tick: 4 }, { use: [0, Y, 1] }, { tick: 4 }]);
add("frames facing other ways, or right behind the comparator, aren't read", [...floor(5, 3), [0, Y, 0, "stone"], ...reader(1), FR(0, Y, 1, "south", 5), FR(0, Y + 1, 0, "up", 5), [0, Y, 2, "stone"], ...reader(2, 2), FR(1, Y, 2, "east", 3), [4, Y, 2, "air"]],
  [{ tick: 3 }, { use: [0, Y, 1, "south"] }, { use: [1, Y, 2, "east"] }, { tick: 4 }]);
add("a glow item frame, and one put up later", [...floor(5, 2), [0, Y, 0, "stone"], ...reader(1), [-1, Y, 0, "glow_item_frame[facing=west,rotation=4]", [[0, "stone", 1]]], [0, Y, 1, "stone"], ...reader(1, 1)],
  [{ put: [-1, Y, 1, "item_frame[facing=west,rotation=6]", [[0, "stick", 1]]] }, { use: [-1, Y, 0, "west"] }, { tick: 4 }, { use: [-1, Y, 1, "west"] }, { tick: 4 }]);
add("a frame and a chest in one place: the greater is read, and the frame falls at tick 101", [...floor(5), [0, Y, 0, "stone"], ...reader(1), [-1, Y, 0, "barrel", [[0, "stone", 64], [1, "stone", 64]]], FR(-1, Y, 0, "west", 6)],
  [{ use: [-1, Y, 0, "west"] }, { tick: 110 }]);
add("a frame whose block goes falls at its 101st tick, not before", [...floor(5), [0, Y, 0, "stone"], ...reader(1), FR(-1, Y, 0, "west", 4)],
  [{ use: [-1, Y, 0, "west"] }, { tick: 30 }, { put: [0, Y, 0, "glass"] }, { tick: 5 }, { put: [0, Y, 0, "air"] }, { tick: 80 }]);
add("what frames can hang on, and what may share their place", [...floor(12, 3, 0, -1),
  ...["glass", "stone_slab[type=bottom]", "repeater", "redstone_torch", "redstone_wire", "oak_fence", "chest", "oak_leaves", "hopper", "comparator"].flatMap((s, i) => [[i, Y, 0, s], FR(i, Y, 1, "south", i % 8)]),
  ...["redstone_wire", "repeater", "stone_button[face=floor]", "stone_slab[type=bottom]", "stone_slab[type=top]", "oak_trapdoor[facing=north]", "oak_trapdoor[facing=south,open=true]", "oak_trapdoor[facing=north,open=true]", "oak_fence_gate", "redstone_torch"].map((s, i) => [i, Y, 1, s])],
  [{ tick: 105 }]);
add("frames lying and hanging, over a repeater, beside fences", [...floor(8, 2), [0, Y, 0, "repeater"], FR(0, Y + 1, 0, "up"), FR(1, Y, 0, "up"), [1, Y, 0, "repeater"], FR(2, Y, 0, "up"), [2, Y, 0, "redstone_wire"], [3, Y + 1, 0, "stone"], FR(3, Y, 0, "down"),
  [4, Y, 0, "oak_fence"], [4, Y + 2, 0, "stone"], FR(4, Y + 1, 0, "down"), [5, Y, 0, "oak_fence"], [5, Y + 1, 1, "stone"], FR(5, Y + 1, 0, "north"), [6, Y, 0, "oak_fence"], [6, Y, 1, "stone"], FR(6, Y, 0, "north"), [6, Y + 1, 1, "stone"]],
  [{ tick: 105 }]);
add("a piston pushes a block into a frame, pulls another's block away", [...floor(9, 6, -1), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, "piston[facing=east]"], [2, Y, 0, "stone"], [3, Y, 1, "stone"], FR(3, Y, 0, "north", 3), [3, Y, 2, "comparator[facing=north]"], [3, Y, 3, "redstone_wire"],
  [0, Y, 4, "lever[face=floor]"], [1, Y, 4, "sticky_piston[facing=east]"], [3, Y, 4, "stone"], FR(4, Y, 4, "east", 2), FR(3, Y, 5, "south", 1), [5, Y, 5, "stone"]],
  [{ tick: 3 }, { use: [0, Y, 0] }, { use: [0, Y, 4] }, { tick: 6 }, { use: [0, Y, 0] }, { use: [0, Y, 4] }, { tick: 100 }]);
add("a piston's head, a moved slab and end rod past frames", [...floor(9, 8, -1), ...[0, 2, 4, 6].flatMap(z => [[0, Y, z, "lever[face=floor]"], [1, Y, z, "piston[facing=east]"]]), FR(2, Y, 0, "east"), FR(2, Y, 0, "up"),
  [2, Y, 2, "stone_slab[type=bottom]"], FR(3, Y, 2, "down"), [3, Y + 1, 2, "stone"], FR(3, Y, 2, "up"), [2, Y, 4, "end_rod[facing=up]"], FR(3, Y, 4, "south"), [3, Y, 3, "stone"], FR(4, Y, 4, "west"), [5, Y, 4, "stone"], FR(4, Y, 4, "east"),
  [2, Y, 6, "stone"], FR(3, Y, 6, "west"), [4, Y, 6, "slime_block"], FR(3, Y, 6, "up"), FR(5, Y, 6, "up"), FR(5, Y, 6, "west"), [6, Y, 6, "stone"]],
  [{ use: [0, Y, 0] }, { use: [0, Y, 2] }, { use: [0, Y, 4] }, { use: [0, Y, 6] }, { tick: 2 }, { tick: 110 }]);

// lecterns: what a page reads, and the pulse on turning one
const LEC = (x, y, z, page, pages, id = "written_book") => [x, y, z, "lectern[has_book=true]", [[page, id, pages]]];
const T = n => ({ tick: n });
add("a lectern read page by page", [...floor(5), LEC(0, Y, 0, 0, 5), ...reader(1), [0, Y, 1, "redstone_lamp"]], [T(3), ...Array.from({ length: 6 }, () => [{ use: [0, Y, 0] }, T(5)]).flat(), { use: [0, Y, 0, "1"] }, T(5), { use: [0, Y, 0, "1"] }, T(3)]);
add("lecterns with one page, thirty, a book and quill, no book", [...floor(5, 7), LEC(0, Y, 0, 0, 1), ...reader(1), LEC(0, Y, 2, 13, 30), ...reader(1, 2), LEC(0, Y, 4, 2, 7, "writable_book"), ...reader(1, 4), [0, Y, 6, "lectern"], ...reader(1, 6)],
  [T(3), { use: [0, Y, 0] }, { use: [0, Y, 2] }, { use: [0, Y, 4, "3"] }, { use: [0, Y, 6] }, T(1), { use: [0, Y, 2] }, { use: [0, Y, 4, "6"] }, T(6)]);
add("a book put in a lectern and taken out, through a block too", [...floor(6), [0, Y, 0, "lectern"], [1, Y, 0, "stone"], ...reader(2)],
  [{ use: [0, Y, 0, "written_book:15"] }, T(4), { use: [0, Y, 0, "7"] }, T(1), { use: [0, Y, 0, "take"] }, T(5), { use: [0, Y, 0, "writable_book:3"] }, T(4), { use: [0, Y, 0, "written_book:3"] }, T(4)]);
add("a lectern's pulse goes through the block under it, and ends when the lectern goes", [...floor(3), [0, Y, 0, "stone"], LEC(0, Y + 1, 0, 0, 9), [1, Y, 0, "redstone_wire"], [2, Y, 0, "redstone_lamp"], [1, Y + 1, 0, "stone"], [2, Y + 1, 0, "redstone_wall_torch[facing=east]"]],
  [{ use: [0, Y + 1, 0] }, T(6), { use: [0, Y + 1, 0] }, T(1), { put: [0, Y + 1, 0, "air"] }, T(8)]);
add("an observer on a lectern, and a page turned twice in a pulse", [...floor(4), LEC(0, Y, 0, 0, 20), [1, Y, 0, "observer[facing=west]"], [2, Y, 0, EW], [3, Y, 0, "redstone_lamp"]], [{ use: [0, Y, 0] }, T(1), { use: [0, Y, 0] }, T(10)]);
// jukeboxes
const D13 = "music_disc_13", BOX = "music_disc_creator_music_box";
add("a jukebox played and stopped by hand", [...floor(6, 3), [0, Y, 0, "jukebox"], ...reader(1), [0, Y, 1, "redstone_wire"], [1, Y, 1, "redstone_lamp"], [0, Y + 1, 0, "redstone_lamp"]],
  [{ use: [0, Y, 0, D13] }, T(5), { use: [0, Y, 0, BOX] }, T(2), { use: [0, Y, 0] }, T(6), { use: [0, Y, 0, "stone"] }, { use: [0, Y, 0, "music_disc_pigstep"] }, T(4), { put: [0, Y, 0, "air"] }, T(5)]);
add("a song that ends: the power goes, the comparator stays", [...floor(5, 2), [0, Y, 0, "jukebox"], ...reader(1), [0, Y, 1, "redstone_lamp"]], [{ use: [0, Y, 0, BOX] }, T(1490), T(20)]);
add("hoppers put discs in a jukebox and take them out", [...floor(4, 2), [0, Y + 2, 0, "hopper", [[0, "stone", 2], [2, D13, 1], [3, "music_disc_cat", 1]]], [0, Y + 1, 0, "jukebox"], [0, Y, 0, "hopper[facing=east]"], [1, Y, 0, "chest"], [1, Y + 1, 0, "comparator[facing=west]"], [2, Y, 0, "stone"], [2, Y + 1, 0, "redstone_wire"]],
  [T(60)]);
add("a jukebox over a hopper locked while it plays", [...floor(3, 3), [0, Y + 1, 0, "jukebox"], [0, Y, 0, "hopper"], [1, Y + 1, 0, "redstone_wire"], [1, Y, 0, "stone"], [0, Y + 1, 1, "stone"]], [{ use: [0, Y + 1, 0, BOX] }, T(12), { use: [0, Y + 1, 0] }, T(12)]);
add("a jukebox under a chest goes through its discs", [...floor(4, 2), [0, Y + 1, 0, "chest", [[2, D13, 1], [5, "stone", 3], [9, BOX, 1], [20, "music_disc_cat", 1]]], [0, Y, 0, "jukebox"], ...reader(1), [0, Y, 1, "stone"]],
  [T(4), { put: [0, Y, 1, "air"] }, T(4), { use: [0, Y, 0] }, T(6), { use: [0, Y, 0] }, T(6), { use: [0, Y, 0] }, T(1500), { put: [0, Y + 1, 0, "air"] }, T(4)]);
add("a jukebox under a chest with one disc, or none, under a double chest, a barrel", [...floor(9, 3), [0, Y + 1, 0, "chest", [[0, BOX, 1]]], [0, Y, 0, "jukebox[playlist_mode=true]"], [2, Y + 1, 0, "trapped_chest"], [2, Y, 0, "jukebox"],
  [4, Y + 1, 0, "chest[type=left]", [[0, D13, 1]]], [5, Y + 1, 0, "chest[type=right]"], [4, Y, 0, "jukebox"], [6, Y + 1, 2, "barrel", [[0, D13, 1]]], [6, Y, 2, "jukebox"]],
  [T(3), { use: [2, Y, 0, BOX] }, { use: [4, Y, 0, BOX] }, { use: [6, Y, 2, BOX] }, T(1500), { put: [5, Y + 1, 0, "air"] }, T(5), T(1490)], "wake");

// chiseled bookshelves, shelves, decorated pots, copper chests
const has = (...n) => n.map(i => `slot_${i}_occupied=true`).join(",");
add("a chiseled bookshelf reads the slot changed last", [...floor(5, 2), [0, Y, 0, `chiseled_bookshelf[facing=north,${has(0, 4)}]`, [[0, "book", 1], [4, "written_book", 1]]], ...reader(1), [0, Y, 1, "observer[facing=north]"]],
  [T(3), { use: [0, Y, 0, "2:book"] }, T(4), { use: [0, Y, 0, "5:enchanted_book"] }, T(4), { use: [0, Y, 0, "4"] }, T(4), { use: [0, Y, 0, "0"] }, T(4), { use: [0, Y, 0, "0"] }, { use: [0, Y, 0, "2:book"] }, { use: [0, Y, 0, "3:stone"] }, T(4), { put: [0, Y, 0, "air"] }, T(4)]);
add("hoppers fill and empty a chiseled bookshelf", [...floor(4, 2), [0, Y + 2, 0, "hopper", [[0, "stone", 2], [1, "book", 5], [2, "writable_book", 1], [3, "enchanted_book", 1]]], [0, Y + 1, 0, "chiseled_bookshelf"], [1, Y + 1, 0, "comparator[facing=west]"], [2, Y + 1, 0, "redstone_wire"], [1, Y, 0, "stone"], [2, Y, 0, "stone"], [0, Y, 0, "hopper[facing=south]"], [0, Y, 1, "chest"]],
  [T(110), { put: [0, Y, 0, "stone"] }, T(60)]);
add("a full hopper under a chiseled bookshelf takes nothing it has no place for", [...floor(3), [0, Y + 1, 0, `chiseled_bookshelf[${has(0, 1, 2)}]`, [[0, "written_book", 1], [1, "book", 1], [2, "enchanted_book", 1]]], [0, Y, 0, "hopper", [[0, "stone", 64], [1, "book", 63], [2, "stone", 64], [3, "stone", 1], [4, "stone", 64]]], [1, Y, 0, "stone"], [1, Y + 1, 0, "comparator[facing=west]"]], [T(20)], "wake");
add("a shelf read from behind and from its side", [...floor(5, 5, 0, -2), [2, Y, 0, "oak_shelf[facing=west]", [[0, "stone", 3], [2, "stick", 1]]], [1, Y, 0, "comparator[facing=east]"], [0, Y, 0, "redstone_wire"], [2, Y, 1, "comparator[facing=north]"], [2, Y, 2, "redstone_wire"], [3, Y, 0, "comparator[facing=west]"], [4, Y, 0, "redstone_wire"], [2, Y, -1, "stone"], [2, Y, -2, "comparator[facing=south]"]],
  [T(3), { use: [2, Y, 0, "1:book"] }, T(3), { use: [2, Y, 0, "0"] }, T(3), { use: [2, Y, 0, "2:stone"] }, { use: [2, Y, 0, "1"] }, T(3), { put: [2, Y, 0, "air"] }, T(3)], "wake");
for (const f of ["north", "east"]) add(`shelves side by side join when powered, ${f}`, [...floor(8, 4, 0, -1), ...[0, 1, 2, 3, 4].map(i => [i, Y, 0, `${["oak", "pale_oak", "crimson", "oak", "bamboo"][i]}_shelf[facing=north]`, [[i % 3, "stone", i + 1]]]), ...line(0, 5, "redstone_wire", 1), [5, Y, 1, "lever[face=floor]"]].map(b => f === "north" ? b : [-b[2], b[1], b[0], b[3].replace("facing=north", "facing=east"), ...b.slice(4)]),
  (at => [{ use: at(5, 1) }, T(3), { use: [...at(1, 0), "0:book"] }, T(2), { use: at(5, 1) }, T(3), { use: at(5, 1) }, T(2), { put: [...at(1, 0), "air"] }, T(2), { use: [...at(3, 0), "0"] }, T(2), { put: [...at(1, 0), "oak_shelf[facing=" + f + "]"] }, T(3)])((x, z) => f === "north" ? [x, Y, z] : [-z, Y, x]));
add("shelves powered one after the other, from the middle out and from both ends", [...floor(7, 6), ...[0, 1, 2, 3, 4, 5].map(i => [i, Y, 1, "oak_shelf[facing=south]"]), ...[0, 1, 2, 3, 4, 5].map(i => [i, Y, 3, "birch_shelf[facing=north]"])],
  [2, 3, 1, 4, 0, 5].map(i => ({ put: [i, Y, 0, "redstone_block"] })).concat([0, 5, 1, 4, 3, 2].map(i => ({ put: [i, Y, 4, "redstone_block"] })), T(1), [1, 4].map(i => ({ put: [i, Y, 0, "air"] })), [2, 5].map(i => ({ put: [i, Y, 4, "air"] })), T(1), [1, 4].map(i => ({ put: [i, Y, 0, "redstone_block"] })), T(1), { put: [2, Y, 1, "oak_shelf[facing=north,powered=true]"] }, T(1), { put: [2, Y, 1, "oak_shelf[facing=south,powered=true,side_chain=center]"] }, T(1)));
add("a hopper into a shelf and one out of it", [...floor(3, 3), [0, Y + 2, 0, "hopper", [[0, "stone", 3], [1, "ender_pearl", 17 - 1], [2, "book", 1], [3, "stick", 2]]], [0, Y + 1, 0, "jungle_shelf[facing=west]"], [1, Y + 1, 0, "stone"], [2, Y + 1, 0, "comparator[facing=west]"], [2, Y, 0, "stone"], [1, Y, 0, "stone"], [-1, Y, 0, "stone"], [-1, Y + 1, 0, "comparator[facing=east]"], [0, Y, 0, "hopper[facing=south]"], [0, Y, 1, "barrel"]], [T(60), { put: [0, Y, 0, "stone"] }, T(200)], "wake");
add("a decorated pot filled by hand and hopper, and read", [...floor(5, 3), [0, Y, 0, "decorated_pot"], ...reader(1), [0, Y, 2, "decorated_pot", [[0, "ender_pearl", 15]]], [1, Y, 2, "comparator[facing=west]"], [2, Y, 2, "redstone_wire"], [0, Y + 1, 2, "hopper", [[0, "stone", 1], [1, "ender_pearl", 3]]]],
  [{ use: [0, Y, 0, "stone"] }, T(3), { use: [0, Y, 0, "stick"] }, ...Array.from({ length: 5 }, () => ({ use: [0, Y, 0, "stone"] })), T(12), { put: [0, Y, 0, "air"] }, T(3)]);
add("a hopper empties a decorated pot, a piston breaks it", [...floor(5, 2), [1, Y + 1, 0, "decorated_pot", [[0, "stone", 40]]], [1, Y, 0, "hopper[facing=south]"], [1, Y, 1, "chest"], [2, Y + 1, 0, "comparator[facing=west]"], [2, Y, 0, "stone"], [0, Y + 1, 0, "piston[facing=east]"], [0, Y, 0, "stone"], [0, Y + 2, 0, "lever[face=floor]"]], [T(40), { put: [1, Y, 0, "stone"] }, { use: [0, Y + 2, 0] }, T(5)]);
add("copper chests join whatever their age, and keep what they hold", [...floor(8, 3), [0, Y, 0, "copper_chest[facing=north,type=left]", [[0, "stone", 64], [5, "book", 2]]], [1, Y, 0, "waxed_oxidized_copper_chest[facing=north,type=right]", [[3, "stone", 30]]], [0, Y, 1, "comparator[facing=north]"], [0, Y, 2, "redstone_wire"], [4, Y, 0, "exposed_copper_chest[facing=north]", [[1, "stone", 64]]], [4, Y, 1, "comparator[facing=north]"], [5, Y, 1, "comparator[facing=north]"]],
  [T(2), { put: [5, Y, 0, "waxed_weathered_copper_chest[facing=north,type=right]"] }, T(4), { put: [4, Y, 0, "air"] }, T(3), { put: [4, Y, 0, "oxidized_copper_chest[facing=north,type=left]"] }, T(3), { put: [1, Y, 0, "copper_chest[facing=south,type=left]"] }, T(3), { put: [0, Y, 0, "chest[facing=north]"] }, T(3)], "wake");

// crafters, furnaces, brewing stands, composters: what a comparator reads, and hoppers in and out
add("a crafter reads its full and shut slots", [...floor(5, 2), [0, Y, 0, "crafter[orientation=up_north]", [[0, "ender_pearl", 3], [4, "saddle", 1]]], ...reader(1), [0, Y, 1, "observer[facing=north]"]],
  [T(3), { use: [0, Y, 0, "8"] }, T(3), { use: [0, Y, 0, "4"] }, { use: [0, Y, 0, "1"] }, T(3), { use: [0, Y, 0, "8"] }, T(3), { put: [0, Y, 0, "air"] }, T(3)]);
add("a crafter asked by a signal, short and long, with nothing in it", [...floor(4, 2), [1, Y, 0, "crafter[orientation=east_up]"], [0, Y, 0, "stone_button[face=floor]"], [1, Y, 1, "observer[facing=north]"], [2, Y, 0, "lever[face=floor]"], [2, Y, 1, "redstone_wire"]],
  [{ use: [2, Y, 0] }, T(2), { use: [2, Y, 0] }, T(1), { use: [2, Y, 0] }, T(8), { use: [0, Y, 0] }, { use: [2, Y, 0] }, T(30)]);
add("a hopper spreads things evenly over a crafter, past its shut slots", [...floor(5), [0, Y + 1, 0, "hopper", [[0, "ender_pearl", 16], [1, "saddle", 1], [2, "ender_pearl", 5]]], [0, Y, 0, "crafter"], ...reader(1)], [{ use: [0, Y, 0, "1"] }, { use: [0, Y, 0, "2"] }, { use: [0, Y, 0, "7"] }, T(230)]);
add("a dropper into a full crafter, a hopper out of it", [...floor(4, 2), [0, Y + 2, 0, "dropper[facing=down]", [[0, "saddle", 1], [4, "ender_pearl", 9]]], [1, Y + 2, 0, "lever[face=floor]"], [1, Y + 1, 0, "stone"], [0, Y + 1, 0, "crafter", [0, 1, 2, 3, 4, 5, 6].map(i => [i, "ender_pearl", i % 2 ? 1 : 2])], [2, Y + 1, 0, "comparator[facing=west]"], [2, Y, 0, "stone"], [0, Y, 0, "hopper[facing=south]"], [0, Y, 1, "chest"]],
  [{ use: [1, Y + 2, 0] }, T(6), { use: [1, Y + 2, 0] }, T(2), { use: [1, Y + 2, 0] }, T(6), { use: [1, Y + 2, 0] }, T(2), { use: [1, Y + 2, 0] }, T(100)], "wake");
add("hoppers into a furnace from above and the side, and out below", [...floor(5, 3), [1, Y + 2, 0, "hopper", [[0, "saddle", 1], [1, "ender_pearl", 3]]], [1, Y + 1, 0, "furnace"], [0, Y + 1, 0, "hopper[facing=east]", [[0, "stone", 2], [1, "bucket", 2], [2, "stick", 3]]], [1, Y, 0, "hopper[facing=south]"], [1, Y, 1, "chest"], [2, Y + 1, 0, "comparator[facing=west]"], [2, Y, 0, "stone"], [3, Y, 0, "stone"], [3, Y + 1, 0, "redstone_wire"], [0, Y, 0, "stone"]],
  [T(80), { put: [1, Y, 0, "stone"] }, T(40), { put: [1, Y + 1, 0, "air"] }, T(3)]);
add("a furnace's fuel and what it made come out below, the fuel only when it's a bucket", [...floor(4, 5), ...["furnace", "blast_furnace", "smoker"].flatMap((f, i) => [[0, Y + 1, i * 2, f + (i ? "[lit=true]" : ""), [[1, i === 1 ? "bucket" : "stick", i === 1 ? 1 : 5], [2, "iron_ingot", 3]]], [0, Y, i * 2, "hopper"], [1, Y, i * 2, "stone"], [1, Y + 1, i * 2, "comparator[facing=west]"]])], [T(60)], "wake");
// furnaces that cook: at x 0, 4, 8 a furnace, a blast furnace, a smoker, each read by a comparator and seen by an observer
const three = (items, more = () => []) => [...floor(12, 3), ...["furnace", "blast_furnace", "smoker"].flatMap((f, i) => [[i * 4, Y, 1, `${f}[facing=north]`, items(i)], [i * 4 + 1, Y, 1, "comparator[facing=west]"], [i * 4 + 2, Y, 1, EW], [i * 4, Y, 2, "observer[facing=north]"], ...more(i * 4, i)])];
const RAW = ["raw_iron", "raw_iron", "cod"], DONE = ["iron_ingot", "iron_ingot", "cooked_cod"];
add("furnaces cook till the fuel is gone", three(i => [[0, RAW[i], 12], [1, "coal", 1]]), [T(1), T(199), T(1), T(1500), T(130)]);
add("a furnace with nothing left to cook burns on", three(i => [[0, RAW[i], 1], [1, "oak_planks", 2]]), [T(90), T(12), T(60), T(150), T(200)]);
add("cooking goes back when the fire goes out, and on with new fuel", three(i => [[0, RAW[i], 3], [1, "stick", 1]], x => [[x, Y + 1, 1, "stone"], [x, Y, 0, "hopper[facing=south]", [[0, "coal", 1]]], [x, Y - 1, 0, "redstone_block"]]), [T(70), T(60), ...[0, 4, 8].map(x => ({ put: [x, Y - 1, 0, "stone"] })), T(300)]);
add("a new thing to cook starts afresh, the same thing goes on", three(i => [[0, RAW[i], 1], [1, "charcoal", 2]], (x, i) => [[x, Y + 1, 1, "hopper", [[0, RAW[i], 1], [1, i === 2 ? "porkchop" : "iron_ore", 2]]]]), [T(700)]);
add("what's made has no place", three(i => [[0, RAW[i], 4], [1, "coal", 2], [2, i ? DONE[i] : "stone", 62]], x => x ? [] : [[x, Y - 1, 1, "hopper[facing=south]"], [x, Y - 1, 2, "chest"], [x, Y - 2, 1, "stone"]]), [T(700)]);
add("a lava bucket burns and the bucket is left, a wet sponge fills one", [...three(i => [[0, i === 2 ? "cod" : i ? "raw_gold" : "wet_sponge", 3], [1, i ? "lava_bucket" : "oak_planks", 1]], (x, i) => i ? [[x, Y - 1, 1, "hopper[facing=south]"], [x, Y - 1, 2, "barrel"]] : [[x, Y, 0, "hopper[facing=south]", [[0, "bucket", 2]]]])], [T(120), T(560)]);
add("a smelter fed and emptied by hoppers", [...floor(6, 3), [1, Y + 2, 0, "hopper", [[0, "raw_iron", 3], [1, "raw_copper", 2]]], [1, Y + 1, 0, "blast_furnace"], [1, Y + 1, 1, "hopper[facing=north]", [[0, "coal", 1], [2, "blaze_rod", 1]]], [1, Y, 0, "hopper[facing=east]"], [2, Y, 0, "chest"], [2, Y + 1, 0, "comparator[facing=west]"], [3, Y, 0, "stone"], [3, Y + 1, 0, EW], [0, Y + 1, 0, "observer[facing=east]"], [0, Y, 0, "stone"]], [T(900)], "wake");
add("a blast furnace and a smoker leave what isn't theirs", three(i => [[0, ["saddle", "cod", "raw_iron"][i], 3], [1, "coal", 2]]), [T(250)]);
add("furnaces lit without a fire in them, and one with only fuel", [...floor(6, 2), [0, Y, 0, "furnace[lit=true]"], [2, Y, 0, "smoker[lit=true]", [[0, "cod", 1], [1, "bamboo", 1]]], [4, Y, 0, "blast_furnace[lit=true]", [[1, "coal", 3]]], [0, Y, 1, "observer[facing=north]"], [2, Y, 1, "observer[facing=north]"]], [T(40), T(40)], "wake");
add("furnaces taken away, their experience with them, while droppers pick", [...three(i => [[0, RAW[i], 9], [1, "coal", 2]], x => [[x, Y + 1, 1, "stone"], [x, Y + 1, 0, "dropper[facing=north]", [0, 1, 2, 3, 4, 5].map(k => [k, "stone", k + 1])], [x, Y + 1, -1, "chest"]])],
  [T(620), ...[0, 4, 8].flatMap(x => [{ put: [x, Y, 1, "redstone_block"] }, { put: [x, Y + 1, 1, "redstone_block"] }]), T(8)]);
add("a sorter: a filter with named items in it, read by a comparator, lets through only its own", [...floor(5, 4), [1, Y + 2, 0, "hopper", [[0, "stone", 3], [1, "iron_ingot", 5], [2, "stick", 2], [3, "stick#1", 1]]], [1, Y + 1, 0, "hopper[facing=south]", [[0, "iron_ingot", 41], [1, "stick#1", 1], [2, "stick#1", 1], [3, "stick#1", 1], [4, "stick#1", 1]]],
  [1, Y + 1, 1, "comparator[facing=north]"], [1, Y, 1, "stone"], [1, Y, 2, "redstone_wire"], [1, Y - 1, 2, "stone"], [1, Y, 0, "hopper[facing=west]"], [0, Y, 0, "chest[facing=north]"], [2, Y, 1, "stone"]], [T(120)]);
add("named things stack only with their like, in chests, crafters, furnaces and pots", [...floor(8), [0, Y + 1, 0, "hopper", [[0, "stone#1", 3], [1, "stone", 3], [2, "stone#2", 2]]], [0, Y, 0, "chest", [[0, "stone", 5], [1, "stone#1", 6]]], [2, Y + 1, 0, "hopper", [[0, "stone#1", 2], [1, "stone", 2]]], [2, Y, 0, "decorated_pot", [[0, "stone#1", 1]]], [3, Y, 0, "comparator[facing=west]"],
  [4, Y, 0, "furnace", [[0, "raw_iron#1", 2], [1, "coal#2", 1], [2, "iron_ingot#1", 1]]], [6, Y + 1, 0, "hopper", [[0, "raw_iron#1", 1], [1, "raw_iron", 1]]], [6, Y, 0, "furnace", [[0, "raw_iron", 1], [1, "coal#2", 1]]]], [T(450)]);
add("a crafter with shut slots from the start", [...floor(5), [0, Y + 1, 0, "hopper", [[0, "ender_pearl", 9], [1, "ender_pearl#1", 3]]], [0, Y, 0, "crafter", [[0, "ender_pearl", 1], [1, "shut", 1], [2, "shut", 1], [5, "shut", 1]]], ...reader(1)], [T(3), { use: [0, Y, 0, "2"] }, T(100)]);
add("a brewing stand takes blaze powder, shows its bottles, and gives them below", [...floor(5, 3), [1, Y + 2, 0, "hopper", [[0, "stone", 1], [1, "nether_wart", 2]]], [1, Y + 1, 0, "brewing_stand"], [0, Y + 1, 0, "hopper[facing=east]", [[0, "saddle", 1], [1, "blaze_powder", 3], [2, "stone", 2]]], [2, Y + 1, 0, "comparator[facing=west]"], [2, Y, 0, "stone"], [3, Y, 0, "stone"], [3, Y + 1, 0, "redstone_wire"], [0, Y, 0, "stone"], [1, Y + 1, 1, "observer[facing=north]"]],
  [T(60), { put: [1, Y + 1, 0, "air"] }, T(3)]);
add("bottles in a brewing stand by hopper, and out", [...floor(4, 2), [0, Y + 1, 0, "hopper[facing=east]", [[0, "glass_bottle", 2], [1, "potion", 1], [2, "blaze_powder", 2], [3, "glass_bottle", 2]]], [1, Y + 1, 0, "brewing_stand[has_bottle_1=true]"], [2, Y + 1, 0, "comparator[facing=west]"], [2, Y, 0, "stone"], [1, Y, 0, "stone"], [0, Y, 0, "stone"]], [T(70), { put: [1, Y, 0, "hopper"] }, T(50)]);
add("a composter filled by a hopper, ready a second later, emptied by one below", [...floor(5, 2), [0, Y + 2, 0, "hopper", [[0, "stone", 1], [1, "oak_leaves", 20], [2, "cake", 1], [3, "bread", 12]]], [0, Y + 1, 0, "composter"], [0, Y, 0, "hopper[facing=south]"], [0, Y, 1, "chest"], [1, Y + 1, 0, "comparator[facing=west]"], [1, Y, 0, "stone"], [2, Y, 0, "stone"], [2, Y + 1, 0, "redstone_wire"], [-1, Y + 1, 0, "hopper[facing=east]", [[0, "cake", 1]]], [-1, Y, 0, "stone"]], [T(420)]);
add("a dropper into a composter, bone meal lost in a hopper without a place for it", [...floor(4), [0, Y + 2, 0, "dropper[facing=down]", [[0, "pumpkin_pie", 9]]], [1, Y + 2, 0, "lever[face=floor]"], [1, Y + 1, 0, "stone"], [0, Y + 1, 0, "composter[level=5]"], [0, Y, 0, "hopper", [0, 1, 2, 3, 4].map(i => [i, "stone", i ? 64 : 63])], [2, Y + 1, 0, "stone"]],
  [...Array.from({ length: 3 }, () => [{ use: [1, Y + 2, 0] }, T(6), { use: [1, Y + 2, 0] }, T(6)]).flat(), T(40)]);
const COMP = (x, z, n) => [[x, Y, z, "composter[level=1]"], [x, Y + 1, z, "hopper", [[0, "oak_leaves", n]]], [x, Y, z + 1, "comparator[facing=north]"]];
add("composters by pistons and note blocks: their sounds take random numbers too", [...floor(7, 4), ...COMP(0, 0, 40), ...COMP(6, 0, 40), [1, Y, 0, "sticky_piston[facing=south]"], [1, Y, 1, "stone"], [2, Y, 0, "lever[face=floor]"], [3, Y, 0, "piston[facing=up]"], [4, Y, 0, "note_block"], [5, Y, 0, "lever[face=floor]"]],
  Array.from({ length: 14 }, (_, i) => [{ use: [i % 3 ? 2 : 5, Y, 0] }, T(3 + i % 5), ...(i % 4 ? [] : [{ use: [4, Y, 0] }])]).flat());

const WALL = "cobblestone_wall[north=tall,south=tall,up=true]";
add("a trapdoor on a column of walls, an observer at its foot", [...floor(4, 3), ...[0, 1, 2, 3, 4].flatMap(i => [[1, Y + i, 1, WALL], [1, Y + i, 0, "stone"], [1, Y + i, 2, "stone"]]), [1, Y + 5, 1, "oak_trapdoor[facing=east,half=bottom]"],
  [2, Y, 1, "observer[facing=west]"], [3, Y, 1, "redstone_lamp"]], [T(3), { use: [1, Y + 5, 1] }, T(8), { use: [1, Y + 5, 1] }, T(8)]);
add("walls joining, with things set on top of them", [...floor(9, 5), ...[0, 2, 4, 6, 8].flatMap(x => [[x, Y, 2, "cobblestone_wall"]])],
  [[0, Y, 1, "stone"], [0, Y, 3, "stone"], [0, Y + 1, 2, "white_carpet"], [2, Y, 1, "oak_fence_gate[facing=east]"], [2, Y, 3, "glass_pane"], [2, Y + 1, 2, "torch"], [4, Y, 1, "cobblestone_wall"], [4, Y, 3, "melon"], [4, Y + 1, 2, "honey_block"], [3, Y, 2, "oak_fence"],
    [6, Y, 1, "stone"], [6, Y, 3, "observer"], [6, Y + 1, 2, "stone_slab[type=top]"], [6, Y + 1, 2, "stone_slab"], [6, Y + 1, 2, "hopper"], [8, Y, 1, "stone"], [8, Y, 3, "stone"], [8, Y + 1, 2, "cobblestone_wall"], [8, Y + 1, 2, "stone_pressure_plate"], [8, Y + 1, 2, "air"]].map(b => ({ put: b })));
add("pistons set blocks on walls, beside them, and push the walls", [...floor(9, 5), ...[1, 4, 7].flatMap(x => [[x, Y, 2, "cobblestone_wall"], [x, Y, 1, "stone"], [x, Y, 3, "stone"]]), ...["stone", "honey_block", "cobblestone_wall"].map((b, i) => [i * 3, Y + 1, 2, b]),
  ...[0, 3, 6].flatMap(x => [[x, Y + 1, 1, "sticky_piston[facing=south]"], [x, Y + 1, 0, "lever[face=wall,facing=north]"]]), [2, Y, 2, "sticky_piston[facing=west]"], [2, Y + 1, 2, "lever[face=floor]"], [5, Y + 1, 2, "sticky_piston[facing=west]"], [5, Y + 2, 2, "lever[face=floor]"], [4, Y + 1, 2, "stone"], [8, Y + 1, 2, "piston[facing=west]"], [8, Y + 2, 2, "lever[face=floor]"]],
  [T(3), ...[[2, Y + 1, 2], [5, Y + 2, 2], [8, Y + 2, 2], [0, Y + 1, 0], [6, Y + 1, 0]].flatMap(u => [{ use: u }, T(6), { use: u }, T(6)])]);

// string between two hooks along x, a stone behind each, and a lamp behind that
const LINE = (n, z = 1) => [...floor(n + 6, 3), [1, Y, z, "stone"], [0, Y, z, "redstone_lamp"], [2, Y, z, "tripwire_hook[facing=east]"], ...Array.from({ length: n }, (_, i) => [3 + i, Y, z, "tripwire"]),
  [3 + n, Y, z, "tripwire_hook[facing=west]"], [4 + n, Y, z, "stone"], [5 + n, Y, z, "redstone_lamp"]];
add("somebody passes through a string, twice", LINE(3), [T(3), { put: [4, Y, 1, "air"] }, { put: [4, Y, 1, "tripwire"] }, T(12), { use: [4, Y, 1] }, T(5), { use: [3, Y, 1] }, T(25), { use: [5, Y, 1] }, T(25)]);
add("a string cut, put back, and its hook taken away", LINE(4), [{ put: [4, Y, 1, "air"] }, { put: [4, Y, 1, "tripwire"] }, T(12), { put: [5, Y, 1, "air"] }, T(12), { put: [5, Y, 1, "tripwire"] }, T(12), { use: [3, Y, 1] }, T(2), { put: [2, Y, 1, "air"] }, T(15),
  { put: [2, Y, 1, "tripwire_hook[facing=east]"] }, { put: [3, Y, 1, "stone"] }, { put: [3, Y, 1, "tripwire"] }, T(12), { use: [3, Y, 1] }, T(3), { put: [8, Y, 1, "air"] }, T(20)]);
add("lines of 40 and of 41 strings", [...LINE(40), ...LINE(41, 3).filter(b => b[1] === Y)], [{ put: [20, Y, 1, "air"] }, { put: [20, Y, 1, "tripwire"] }, { put: [20, Y, 3, "air"] }, { put: [20, Y, 3, "tripwire"] }, T(12), { use: [3, Y, 1] }, { use: [3, Y, 3] }, T(15), { use: [42, Y, 1] }, { use: [43, Y, 3] }, T(15)]);
add("two lines crossing at one string", [...LINE(3, 2), ...[["stone", 0], ["tripwire_hook[facing=south]", 1], ["tripwire", 3], ["tripwire_hook[facing=north]", 4], ["stone", 5]].map(([b, z]) => [4, Y, z, b])],
  [{ put: [4, Y, 2, "air"] }, { put: [4, Y, 2, "tripwire"] }, T(12), { use: [4, Y, 2] }, T(15), { use: [4, Y, 3] }, T(15), { use: [3, Y, 2] }, T(15)]);
add("a string cut with shears gives no signal", LINE(3), [{ put: [4, Y, 1, "air"] }, { put: [4, Y, 1, "tripwire"] }, T(12), { put: [4, Y, 1, "tripwire[attached=true,disarmed=true,east=true,west=true]"] }, { put: [4, Y, 1, "air"] }, T(15)]);
add("pistons push string and hooks away, an observer watches the string", [...LINE(3), [4, Y + 1, 1, "observer[facing=down]"], [4, Y + 2, 1, "redstone_lamp"], [5, Y, 0, "piston[facing=south]"], [5, Y + 1, 0, "lever[face=floor]"], [2, Y + 1, 1, "sticky_piston[facing=down]"], [2, Y + 2, 1, "lever[face=floor]"]],
  [{ put: [3, Y, 1, "air"] }, { put: [3, Y, 1, "tripwire"] }, T(12), { use: [3, Y, 1] }, T(15), { use: [5, Y + 1, 0] }, T(15), { use: [2, Y + 2, 1] }, T(15)]);

add("item frames standing in strings, and a target hit", [...LINE(3), [4, Y, 0, "stone"], [4, Y, 1, "item_frame[facing=south]"], [2, Y, 2, "tripwire"], [2, Y, 2, "item_frame[facing=up]"], [4, Y, 2, "tripwire"], [6, Y + 2, 1, "target"], [7, Y + 2, 1, "redstone_lamp"]],
  [{ put: [3, Y, 1, "air"] }, { put: [3, Y, 1, "tripwire"] }, T(12), { use: [4, Y, 1] }, { use: [2, Y, 2] }, { use: [4, Y, 2] }, { use: [6, Y + 2, 1] }, T(8), { use: [6, Y + 2, 1] }, T(30)]);
// sand and what falls like it, and what it meets on its way; water, lava, bubble columns, geysers
const row = (x0, x1, y, z, s) => Array.from({ length: x1 - x0 + 1 }, (_, i) => [x0 + i, y, z, s]);
add("sand falls", [[0, 0, 0, "stone"], [0, 4, 0, "sand"], [0, 5, 0, "sand"], [0, 6, 0, "gravel"]], [T(40)], "wake");
add("sand on a torch drops", [[0, 0, 0, "stone"], [0, 1, 0, "torch"], [0, 4, 0, "sand"]], [T(40)], "wake");
add("slime throws", [[0, 0, 0, "stone"], [0, 1, 0, "piston[facing=up]"], [1, 1, 0, "lever[face=wall,facing=east]"], [0, 2, 0, "slime_block"], [0, 3, 0, "sand"], [0, 12, 0, "glass"]], [{ use: [1, 1, 0] }, T(60)], "raw");
add("falls past scaffolding", [[0, 0, 0, "stone"], [0, 1, 0, "scaffolding[distance=0]"], [0, 2, 0, "scaffolding[distance=0]"], [0, 6, 0, "sand"]], [T(40)], "wake");
add("wood plate", [[0, 0, 0, "stone"], [0, 1, 0, "oak_pressure_plate"], [1, 1, 0, "redstone_wire"], [1, 0, 0, "stone"], [0, 6, 0, "sand"]], [T(60)], "wake");
add("sand through a string", [[0, 0, 0, "stone"], [0, 3, 0, "tripwire"], [0, 6, 0, "sand"]], [T(60)], "wake");
add("sand through a cobweb", [[0, 0, 0, "stone"], [0, 2, 0, "cobweb"], [0, 6, 0, "sand"]], [T(160)], "wake");
add("side piston hits falling", [[0, 0, 0, "stone"], [-1, 3, 0, "piston[facing=east]"], [-1, 4, 0, "stone"], [-1, 5, 0, "observer[facing=east]"], [0, 6, 0, "sand"], [1, 0, 0, "stone"], [2, 0, 0, "stone"]], [T(60)], "wake");
add("powder beside water", [[0, 0, 0, "stone"], [0, 1, 0, "oak_slab[waterlogged=true]"], [1, 1, 0, "stone"], [-1, 1, 0, "stone"], [0, 1, 1, "stone"], [0, 1, -1, "stone"], [0, 6, 0, "red_concrete_powder"]], [T(60)], "wake");
add("honey side", [[0, 0, 0, "stone"], [0, 8, 0, "sand"], [0, 9, 0, "stone"], [-1, 8, 0, "piston[facing=east]"], [-1, 7, 0, "lever[face=ceiling]"], [1, 0, 0, "stone"], [2, 0, 0, "stone"], [2, 3, 0, "honey_block"], [2, 4, 0, "honey_block"], [2, 5, 0, "honey_block"]], [{ use: [-1, 7, 0] }, T(60)], "raw");
add("dragon egg anvil", [[0, 0, 0, "stone"], [0, 2, 0, "dragon_egg"], [1, 0, 0, "stone"], [1, 2, 0, "anvil"], [2, 3, 0, "scaffolding[distance=7]"], [2, 0, 0, "stone"]], [T(60)], "wake");
add("slime sideways", [...row(0, 5, 0, 0, "stone"), [-2, 2, 0, "piston[facing=east]"], [-1, 2, 0, "slime_block"], [-3, 2, 0, "stone"], [-3, 3, 0, "lever[face=floor,facing=north]"], [0, 7, 0, "sand"]], [T(13), { use: [-3, 3, 0] }, T(40)], "wake");
add("piston lifts while on it", [[0, 0, 0, "sticky_piston[facing=up]"], [1, 0, 0, "lever[face=wall,facing=east]"], [0, 1, 0, "stone"], [0, 2, 0, "sand"], [0, 3, 0, "sand"]], [{ use: [1, 0, 0] }, T(5), { use: [1, 0, 0] }, T(20), { use: [1, 0, 0] }, T(2), { use: [1, 0, 0] }, T(20)], "raw");
add("pull away under", [[0, 0, 0, "stone"], [-2, 1, 0, "sticky_piston[facing=east,extended=true]"], [-1, 1, 0, "piston_head[facing=east,type=sticky]"], [0, 1, 0, "stone"], [0, 2, 0, "sand"], [0, 3, 0, "red_sand"], [-2, 2, 0, "lever[face=floor,facing=north,powered=true]"], [1, 0, 0, "stone"]], [{ use: [-2, 2, 0] }, T(12), { use: [-2, 2, 0] }, T(20), { use: [-2, 2, 0] }, T(3), { use: [-2, 2, 0] }, T(30)], "raw");
add("honey wall slide", [...row(0, 5, 0, 0, "stone"), [-2, 9, 0, "piston[facing=east]"], [-1, 9, 0, "slime_block"], [-3, 9, 0, "stone"], [-3, 10, 0, "lever[face=floor,facing=north]"], [0, 14, 0, "sand"], [2, 1, 0, "honey_block"], [2, 2, 0, "honey_block"], [2, 3, 0, "honey_block"], [2, 4, 0, "honey_block"], [2, 5, 0, "honey_block"], [2, 6, 0, "honey_block"], [2, 7, 0, "honey_block"], [2, 8, 0, "honey_block"], [2, 9, 0, "honey_block"], [2, 10, 0, "honey_block"], [2, 11, 0, "honey_block"], [2, 12, 0, "honey_block"], [2, 13, 0, "honey_block"]], [T(13), { use: [-3, 10, 0] }, T(80)], "wake");
add("honey wall 9", [...row(0, 5, 0, 0, "stone"), [-2, 9, 0, "piston[facing=east]"], [-1, 9, 0, "slime_block"], [-3, 9, 0, "stone"], [-3, 10, 0, "lever[face=floor,facing=north]"], [0, 12, 0, "sand"], [2, 1, 0, "honey_block"], [2, 2, 0, "honey_block"], [2, 3, 0, "honey_block"], [2, 4, 0, "honey_block"], [2, 5, 0, "honey_block"], [2, 6, 0, "honey_block"], [2, 7, 0, "honey_block"], [2, 8, 0, "honey_block"], [2, 9, 0, "honey_block"], [2, 10, 0, "honey_block"], [2, 11, 0, "honey_block"], [2, 12, 0, "honey_block"], [2, 13, 0, "honey_block"]], [T(9), { use: [-3, 10, 0] }, T(90)], "wake");
add("honey wall 12", [...row(0, 5, 0, 0, "stone"), [-2, 9, 0, "piston[facing=east]"], [-1, 9, 0, "slime_block"], [-3, 9, 0, "stone"], [-3, 10, 0, "lever[face=floor,facing=north]"], [0, 15, 0, "sand"], [2, 1, 0, "honey_block"], [2, 2, 0, "honey_block"], [2, 3, 0, "honey_block"], [2, 4, 0, "honey_block"], [2, 5, 0, "honey_block"], [2, 6, 0, "honey_block"], [2, 7, 0, "honey_block"], [2, 8, 0, "honey_block"], [2, 9, 0, "honey_block"], [2, 10, 0, "honey_block"], [2, 11, 0, "honey_block"], [2, 12, 0, "honey_block"], [2, 13, 0, "honey_block"]], [T(12), { use: [-3, 10, 0] }, T(90)], "wake");
add("honey carries", [...row(0, 5, 0, 0, "stone"), [-1, 1, 0, "piston[facing=east]"], [-1, 2, 0, "lever[face=floor,facing=north]"], [0, 1, 0, "honey_block"], [0, 2, 0, "stone"], [0, 2, 0, "sand"]], [{ use: [-1, 2, 0] }, T(30)], "raw");
add("powder snow", [[0, 0, 0, "stone"], [0, 2, 0, "powder_snow"], [0, 6, 0, "sand"]], [T(100)], "wake");
add("sweet berry", [[0, 0, 0, "grass_block"], [0, 1, 0, "sweet_berry_bush[age=3]"], [0, 6, 0, "sand"]], [T(60)], "wake");
add("slime floor", [[0, 0, 0, "slime_block"], [0, 6, 0, "sand"]], [T(60)], "wake");
add("sand on a bed", [[0, 0, 0, "stone"], [0, 1, 0, "red_bed[part=foot,facing=east]"], [1, 1, 0, "red_bed[part=head,facing=east]"], [1, 0, 0, "stone"], [0, 6, 0, "sand"]], [T(60)], "wake");
add("soul sand", [[0, 0, 0, "soul_sand"], [0, 6, 0, "sand"]], [T(60)], "wake");
add("sand on a fence", [[0, 0, 0, "stone"], [0, 1, 0, "oak_fence"], [0, 6, 0, "sand"]], [T(60)], "wake");
add("snow layer", [[0, 0, 0, "stone"], [0, 1, 0, "snow[layers=1]"], [0, 6, 0, "sand"], [1, 0, 0, "stone"], [1, 1, 0, "snow[layers=3]"], [1, 6, 0, "sand"]], [T(60)], "wake");
add("grass and torch", [[0, 0, 0, "grass_block"], [0, 1, 0, "short_grass"], [0, 6, 0, "sand"], [1, 0, 0, "grass_block"], [1, 1, 0, "dandelion"], [1, 6, 0, "sand"]], [T(60)], "wake");
add("weighted plates", [[0, 0, 0, "stone"], [0, 1, 0, "light_weighted_pressure_plate"], [0, 6, 0, "sand"], [1, 0, 0, "stone"], [1, 1, 0, "stone_pressure_plate"], [1, 6, 0, "sand"], [2, 0, 0, "stone"], [2, 1, 0, "heavy_weighted_pressure_plate"], [2, 6, 0, "anvil"]], [T(60)], "wake");
add("falling scaffolding", [[0, 0, 0, "stone"], [0, 1, 0, "scaffolding[distance=0]"], [1, 1, 0, "scaffolding[distance=1]"], [2, 1, 0, "scaffolding[distance=2]"], [2, 5, 0, "scaffolding[distance=7]"], [0, 6, 0, "scaffolding[distance=7]"]], [T(60)], "wake");
add("piston in the way 0", [...row(-1, 6, 0, 0, "stone"), [-1, 3, 0, "piston[facing=east]"], [-2, 3, 0, "stone"], [-2, 4, 0, "lever[face=floor,facing=north]"], [0, 8, 0, "sand"], [0, 9, 0, "gravel"]], [T(6), { use: [-2, 4, 0] }, T(4), { use: [-2, 4, 0] }, T(30)], "wake");
add("up piston 0", [[0, 0, 0, "sticky_piston[facing=up]"], [1, 0, 0, "lever[face=wall,facing=east]"], [0, 1, 0, "slime_block"], [0, 8, 0, "sand"], [0, 9, 0, "gravel"]], [T(6), { use: [1, 0, 0] }, T(4), { use: [1, 0, 0] }, T(30)], "wake");
add("down piston 0", [[0, 0, 0, "stone"], [0, 9, 0, "piston[facing=down]"], [1, 9, 0, "lever[face=wall,facing=east]"], [-1, 5, 0, "stone"], [0, 6, 0, "sand"], [0, 5, 0, "sand"], [0, 8, 0, "red_sand"]], [T(0), { use: [1, 9, 0] }, T(4), { use: [1, 9, 0] }, T(30)], "wake");
add("piston in the way 3", [...row(-1, 6, 0, 0, "stone"), [-1, 3, 0, "piston[facing=east]"], [-2, 3, 0, "stone"], [-2, 4, 0, "lever[face=floor,facing=north]"], [0, 8, 0, "sand"], [0, 9, 0, "gravel"]], [T(9), { use: [-2, 4, 0] }, T(4), { use: [-2, 4, 0] }, T(30)], "wake");
add("up piston 3", [[0, 0, 0, "sticky_piston[facing=up]"], [1, 0, 0, "lever[face=wall,facing=east]"], [0, 1, 0, "slime_block"], [0, 8, 0, "sand"], [0, 9, 0, "gravel"]], [T(9), { use: [1, 0, 0] }, T(4), { use: [1, 0, 0] }, T(30)], "wake");
add("down piston 3", [[0, 0, 0, "stone"], [0, 9, 0, "piston[facing=down]"], [1, 9, 0, "lever[face=wall,facing=east]"], [-1, 5, 0, "stone"], [0, 6, 0, "sand"], [0, 5, 0, "sand"], [0, 8, 0, "red_sand"]], [T(3), { use: [1, 9, 0] }, T(4), { use: [1, 9, 0] }, T(30)], "wake");
add("piston in the way 6", [...row(-1, 6, 0, 0, "stone"), [-1, 3, 0, "piston[facing=east]"], [-2, 3, 0, "stone"], [-2, 4, 0, "lever[face=floor,facing=north]"], [0, 8, 0, "sand"], [0, 9, 0, "gravel"]], [T(12), { use: [-2, 4, 0] }, T(4), { use: [-2, 4, 0] }, T(30)], "wake");
add("up piston 6", [[0, 0, 0, "sticky_piston[facing=up]"], [1, 0, 0, "lever[face=wall,facing=east]"], [0, 1, 0, "slime_block"], [0, 8, 0, "sand"], [0, 9, 0, "gravel"]], [T(12), { use: [1, 0, 0] }, T(4), { use: [1, 0, 0] }, T(30)], "wake");
add("down piston 6", [[0, 0, 0, "stone"], [0, 9, 0, "piston[facing=down]"], [1, 9, 0, "lever[face=wall,facing=east]"], [-1, 5, 0, "stone"], [0, 6, 0, "sand"], [0, 5, 0, "sand"], [0, 8, 0, "red_sand"]], [T(6), { use: [1, 9, 0] }, T(4), { use: [1, 9, 0] }, T(30)], "wake");
add("observer sees", [[0, 0, 0, "stone"], [1, 4, 0, "observer[facing=west]"], [2, 4, 0, "redstone_lamp"], [0, 4, 0, "sand"], [1, 1, 0, "observer[facing=west]"], [2, 1, 0, "redstone_wire"], [2, 0, 0, "stone"]], [T(40)], "wake");
add("powder rain into water", [[0, 0, 0, "stone"], [0, 1, 0, "oak_stairs[waterlogged=true]"], [1, 3, 0, "oak_leaves[waterlogged=true,persistent=true]"], [0, 8, 0, "red_concrete_powder"], [0, 9, 0, "blue_concrete_powder"]], [T(60)], "wake");
add("water spreads", [...row(-9, 9, 0, -3, "stone"), ...row(-9, 9, 0, -2, "stone"), ...row(-9, 9, 0, -1, "stone"), ...row(-9, 9, 0, 0, "stone"), ...row(-9, 9, 0, 1, "stone"), ...row(-9, 9, 0, 2, "stone"), ...row(-9, 9, 0, 3, "stone")], [{ put: [0, 1, 0, "water"] }, T(60), { put: [0, 1, 0, "air"] }, T(80)], "wake");
add("lava spreads", [...row(-5, 5, 0, -3, "stone"), ...row(-5, 5, 0, -2, "stone"), ...row(-5, 5, 0, -1, "stone"), ...row(-5, 5, 0, 0, "stone"), ...row(-5, 5, 0, 1, "stone"), ...row(-5, 5, 0, 2, "stone"), ...row(-5, 5, 0, 3, "stone")], [{ put: [0, 1, 0, "lava"] }, T(160), { put: [0, 1, 0, "air"] }, T(400)], "wake");
add("water seeks a hole", [[3, -1, 1, "stone"], ...row(-5, 5, 0, -3, "stone"), ...row(-5, 5, 0, -2, "stone"), ...row(-5, 5, 0, -1, "stone"), ...row(-5, 5, 0, 0, "stone"), ...row(-5, 2, 0, 1, "stone"), [4, 0, 1, "stone"], [5, 0, 1, "stone"], ...row(-5, 5, 0, 2, "stone"), ...row(-5, 5, 0, 3, "stone")], [{ put: [0, 1, 0, "water"] }, T(60)], "wake");
add("water falls", [...row(-5, 5, 0, -3, "stone"), ...row(-5, 5, 0, -2, "stone"), ...row(-5, 5, 0, -1, "stone"), ...row(-5, 5, 0, 0, "stone"), ...row(-5, 5, 0, 1, "stone"), ...row(-5, 5, 0, 2, "stone"), ...row(-5, 5, 0, 3, "stone"), [0, 6, 0, "stone"]], [{ put: [0, 7, 0, "water"] }, T(100)], "wake");
add("two sources make a third", [...row(-1, 4, 0, -1, "stone"), ...row(-1, 4, 0, 0, "stone"), ...row(-1, 4, 0, 1, "stone"), [0, 1, -1, "stone"], [1, 1, -1, "stone"], [2, 1, -1, "stone"], [-1, 1, 0, "stone"], [3, 1, 0, "stone"], [0, 1, 1, "stone"], [1, 1, 1, "stone"], [2, 1, 1, "stone"]], [{ put: [0, 1, 0, "water"] }, { put: [2, 1, 0, "water"] }, T(40)], "wake");
add("washes redstone", [...row(-5, 5, 0, -2, "stone"), ...row(-5, 5, 0, -1, "stone"), ...row(-5, 5, 0, 0, "stone"), ...row(-5, 5, 0, 1, "stone"), ...row(-5, 5, 0, 2, "stone"), [1, 1, 0, "redstone_wire"], [2, 1, 0, "repeater"], [-1, 1, 0, "redstone_torch"], [-2, 1, 0, "oak_slab"], [0, 1, 1, "oak_fence"], [0, 1, -1, "iron_trapdoor"]], [{ put: [0, 1, 0, "water"] }, T(60)], "wake");
add("water meets lava", [...row(-5, 5, 0, -2, "stone"), ...row(-5, 5, 0, -1, "stone"), ...row(-5, 5, 0, 0, "stone"), ...row(-5, 5, 0, 1, "stone"), ...row(-5, 5, 0, 2, "stone")], [{ put: [-3, 1, 0, "lava"] }, T(70), { put: [3, 1, 0, "water"] }, T(100)], "wake");
add("lava onto water", [...row(-3, 3, 0, -2, "stone"), ...row(-3, 3, 0, -1, "stone"), ...row(-3, 3, 0, 0, "stone"), ...row(-3, 3, 0, 1, "stone"), ...row(-3, 3, 0, 2, "stone"), [0, 5, 0, "stone"], [0, 1, 0, "water"]], [{ put: [0, 6, 0, "lava"] }, T(300)], "wake");
add("bubble column soul_sand", [[0, 0, 0, "soul_sand"], [0, 1, -1, "glass"], [0, 1, 1, "glass"], [0, 2, -1, "glass"], [0, 2, 1, "glass"], [0, 3, -1, "glass"], [0, 3, 1, "glass"], [0, 4, -1, "glass"], [0, 4, 1, "glass"], [0, 5, -1, "glass"], [0, 5, 1, "glass"], [0, 6, -1, "glass"], [0, 6, 1, "glass"], [0, 7, -1, "glass"], [0, 7, 1, "glass"], [-1, 1, 0, "glass"], [1, 1, 0, "glass"], [-1, 2, 0, "glass"], [1, 2, 0, "glass"], [-1, 3, 0, "glass"], [1, 3, 0, "glass"], [-1, 4, 0, "glass"], [1, 4, 0, "glass"], [-1, 5, 0, "glass"], [1, 5, 0, "glass"], [-1, 6, 0, "glass"], [1, 6, 0, "glass"], [-1, 7, 0, "glass"], [1, 7, 0, "glass"], [0, 1, 0, "water"], [0, 2, 0, "water"], [0, 3, 0, "water"], [0, 4, 0, "water"], [0, 5, 0, "water"], [0, 6, 0, "water"], [0, 7, 0, "water"]], [T(40), { put: [0, 12, 0, "sand"] }, T(60), { put: [0, 0, 0, "stone"] }, T(60)], "wake");
add("bubble column magma_block", [[0, 0, 0, "magma_block"], [0, 1, -1, "glass"], [0, 1, 1, "glass"], [0, 2, -1, "glass"], [0, 2, 1, "glass"], [0, 3, -1, "glass"], [0, 3, 1, "glass"], [0, 4, -1, "glass"], [0, 4, 1, "glass"], [0, 5, -1, "glass"], [0, 5, 1, "glass"], [0, 6, -1, "glass"], [0, 6, 1, "glass"], [0, 7, -1, "glass"], [0, 7, 1, "glass"], [-1, 1, 0, "glass"], [1, 1, 0, "glass"], [-1, 2, 0, "glass"], [1, 2, 0, "glass"], [-1, 3, 0, "glass"], [1, 3, 0, "glass"], [-1, 4, 0, "glass"], [1, 4, 0, "glass"], [-1, 5, 0, "glass"], [1, 5, 0, "glass"], [-1, 6, 0, "glass"], [1, 6, 0, "glass"], [-1, 7, 0, "glass"], [1, 7, 0, "glass"], [0, 1, 0, "water"], [0, 2, 0, "water"], [0, 3, 0, "water"], [0, 4, 0, "water"], [0, 5, 0, "water"], [0, 6, 0, "water"], [0, 7, 0, "water"]], [T(40), { put: [0, 12, 0, "sand"] }, T(60), { put: [0, 0, 0, "stone"] }, T(60)], "wake");
add("geyser", [[0, -1, 0, "lava"], [0, 0, 0, "potent_sulfur"], [0, 1, -1, "glass"], [0, 1, 1, "glass"], [0, 2, -1, "glass"], [0, 2, 1, "glass"], [0, 3, -1, "glass"], [0, 3, 1, "glass"], [0, 4, -1, "glass"], [0, 4, 1, "glass"], [0, 5, -1, "glass"], [0, 5, 1, "glass"], [0, 6, -1, "glass"], [0, 6, 1, "glass"], [0, 7, -1, "glass"], [0, 7, 1, "glass"], [-1, 1, 0, "glass"], [1, 1, 0, "glass"], [-1, 2, 0, "glass"], [1, 2, 0, "glass"], [-1, 3, 0, "glass"], [1, 3, 0, "glass"], [-1, 4, 0, "glass"], [1, 4, 0, "glass"], [-1, 5, 0, "glass"], [1, 5, 0, "glass"], [-1, 6, 0, "glass"], [1, 6, 0, "glass"], [-1, 7, 0, "glass"], [1, 7, 0, "glass"], [0, 1, 0, "water"], [0, 2, 0, "water"]], [T(10), { put: [0, 8, 0, "sand"] }, T(200)], "wake");

for (const up of [2, 3, 4, 6]) add(`sand onto powder snow from ${up} up`, [[0, Y, 0, "powder_snow"], [0, Y + up, 0, "sand"]], [T(40)], "wake");
add("snow on scaffolding", [[0, Y, 0, "scaffolding[distance=0]"], [0, Y + 1, 0, "snow"]], [{ put: [1, Y + 1, 0, "stone"] }, T(10)], "wake");
add("sand through a cobweb onto powder snow", [[0, Y, 0, "powder_snow"], [0, Y + 2, 0, "cobweb"], [0, Y + 5, 0, "sand"]], [T(160)], "wake");

// blocks that look different beside others, and what hangs on them
const EYES = [[1, Y + 1, 0, "observer[facing=down]"], [1, Y + 2, 0, "redstone_wire"]];
add("stairs turn a corner", [...floor(5), [1, Y, 0, "oak_stairs[facing=east]"], ...EYES], [{ put: [2, Y, 0, "stone_stairs[facing=north]"] }, T(6), { put: [2, Y, 0, "air"] }, T(6), { put: [0, Y, 0, "oak_stairs[facing=south]"] }, T(6), { put: [0, Y, 0, "oak_stairs[facing=south,half=top]"] }, T(6)]);
add("stairs in a row beside a corner", [...floor(5), [1, Y, 0, "oak_stairs[facing=east]"], [1, Y, 1, "oak_stairs[facing=east]"], [1, Y, -1, "oak_stairs[facing=east]"]], [{ put: [2, Y, 0, "oak_stairs[facing=north]"] }, T(4), { put: [1, Y, 1, "air"] }, T(4), { put: [1, Y, -1, "air"] }, T(4)]);
add("mushroom blocks lose their skin", [...floor(5), LV, P(1), [2, Y, 0, "mushroom_stem"], [4, Y, 0, "mushroom_stem"], [4, Y + 1, 0, "observer[facing=down]"], [3, Y, 1, "red_mushroom_block"], [4, Y - 1, 0, "mushroom_stem"]], onOff(0, Y, 0, 10));
add("grass under snow", [[0, Y, 0, "grass_block"], [1, Y, 0, "podzol"]], [{ put: [0, Y + 1, 0, "snow_block"] }, T(3), { put: [1, Y + 1, 0, "snow"] }, T(3), { put: [0, Y + 1, 0, "air"] }, T(3)]);
add("campfire over hay", [[0, Y, 0, "stone"], [0, Y + 1, 0, "campfire"]], [{ put: [0, Y, 0, "hay_block"] }, T(3), { put: [0, Y, 0, "stone"] }, T(3)]);
const HANGS = [["ladder[facing=east]", 1, 0], ["wall_torch[facing=east]", 1, 0], ["soul_wall_torch[facing=east]", 1, 0], ["oak_wall_sign[facing=east]", 1, 0], ["red_wall_banner[facing=east]", 1, 0], ["lantern", 0, 1], ["oak_sign", 0, 1], ["red_banner", 0, 1], ["white_candle", 0, 1], ["lantern[hanging=true]", 0, -1], ["oak_hanging_sign", 0, -1],
  ["oak_wall_hanging_sign[facing=south]", 1, 0], ["amethyst_cluster[facing=up]", 0, 1], ["ladder[facing=east,waterlogged=true]", 1, 0]];
for (const [what, dx, dy] of HANGS) add("its hold goes: " + what, [[0, Y, 0, "stone"], [dx, Y + dy, 0, what]], [T(2), { put: [0, Y, 0, "glass"] }, T(2), { put: [0, Y, 0, "oak_slab"] }, T(2), { put: [0, Y, 0, "air"] }, T(8)]);

// daylight detectors: the time, the weather, and what stands over them
const DD = "daylight_detector", sunny = (name, blocks, sky, steps, mode) => { add("daylight detector " + name, blocks, steps, mode); cases[cases.length - 1].script.sky = sky; };
const EYE = [...floor(4), [1, Y, 0, DD], [2, Y, 0, "redstone_wire"], [3, Y, 0, "redstone_lamp"]];
for (const [name, time] of [["at noon", 6000], ["in the morning", 23500], ["at nightfall", 11900], ["when it gets dark", 13300]]) sunny(name, EYE, [time, "clear"], [T(45), { use: [1, Y, 0] }, T(45)], "wake");
sunny("through a whole evening", EYE, [11000, "clear"], [T(3000)], "wake");
sunny("in rain, then thunder", EYE, [6000, "clear"], [T(25), { sky: [6000, "rain", true] }, T(130), { sky: [6000, "thunder", true] }, T(130), { sky: [6000, "clear", true] }, T(130), { sky: [18000, "thunder"] }, T(30)], "wake");
// a room four high with walls of stone, its roof whole but for what's given
const room = (r, over) => { const o = []; for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) for (let y = -1; y <= 4; y++) if (y < 0 || y > 3 || Math.abs(x) === r || Math.abs(z) === r) o.push([x, Y + y, z, "stone"]); return [...o.filter(b => !over.some(c => c[0] === b[0] && c[1] === b[1] && c[2] === b[2])), ...over.filter(b => b[3])]; };
for (const [name, r, over] of [["in a shut room", 3, []], ["under a hole in the roof", 3, [[2, Y + 4, 1, null]]], ["far from a hole", 6, [[5, Y + 4, 5, null]]], ["under glass", 3, [[0, Y + 4, 0, "glass"]]], ["under tinted glass", 3, [[0, Y + 4, 0, "tinted_glass"]]],
  ["under leaves", 3, [[0, Y + 4, 0, "oak_leaves[persistent=true]"]]], ["under a slab", 3, [[0, Y + 4, 0, "stone_slab[type=bottom]"]]], ["beside a slab in the wall", 3, [[3, Y, 0, "stone_slab[type=bottom]"]]], ["behind stairs", 3, [[3, Y + 1, 0, "oak_stairs[facing=east]"]]],
  ["behind stairs the other way", 3, [[3, Y + 1, 0, "oak_stairs[facing=west]"]]], ["under water", 3, [[0, Y + 4, 0, "glass"], [0, Y + 5, 0, "ice"]]], ["with a door", 3, [[3, Y, 0, "oak_door[facing=east,half=lower]"], [3, Y + 1, 0, "oak_door[facing=east,half=upper]"]]]])
  sunny(name, [...room(r, over), [0, Y, 0, DD], [1, Y, 0, "redstone_wire"], [-1, Y, 0, DD + "[inverted=true]"]], [6000, "clear"], [T(45)]);
sunny("under a piston's block", [...floor(5), [1, Y, 0, DD], ...room(3, [[0, Y + 4, 0, null]]).map(([x, y, z, s]) => [x + 1, y + 10, z, s]), [4, Y, 0, "redstone_lamp"]], [6000, "clear"], [T(25), { put: [1, Y + 14, 0, "stone"] }, T(25), { put: [1, Y + 14, 0, "air"] }, T(25)]);

// items: thrown, lying, afloat, stuck, burning, joining, taken in, on plates and in strings, dropped by what breaks. Written with
// their floor at y 0 and set down like the rest
{
  const floor = (b, r = 3, y = 0) => { const o = []; for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) o.push([x, y, z, b]); return o; }, t = n => ({ tick: n });
  const down = p => [p[0], p[1] + Y - 1, ...p.slice(2)];
  const add = (name, blocks, steps) => cases.push({ name: "item: " + name, script: { mode: "raw", blocks: blocks.map(down), steps: steps.map(s => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === "tick" ? v : down(v)]))) } });
  add("falls on stone", floor("stone"), [{ drop: [.5, 3, .5, 0, 0, 0, "stick", 1] }, t(60)]);
  for (const b of ["stone", "ice", "blue_ice", "slime_block", "honey_block", "soul_sand", "oak_slab", "white_bed"]) add("slides on " + b, floor(b), [{ drop: [-1.3, 2, -.7, .15, .1, .08, "stick", 3] }, t(90)]);
  add("two join", floor("stone"), [{ drop: [.5, 2, .5, 0, 0, 0, "stick", 3] }, { drop: [.7, 2, .9, 0, 0, 0, "stick", 5] }, t(90)]);
  add("many join", floor("stone"), [...Array(6)].map((_, i) => ({ drop: [.2+i*.31, 2+i*.4, .5, 0, 0, 0, "stick", 3+i%3*20] })).concat([t(120)]));
  add("cobweb", floor("stone").concat([[0, 1, 0, "cobweb"], [0, 2, 0, "cobweb"]]), [{ drop: [.5, 4, .5, 0, 0, 0, "stick", 3] }, t(120)]);
  add("stuck in stone", floor("stone").concat([[0, 1, 0, "stone"], [1, 1, 0, "stone"]]), [{ drop: [.4, 1.4, .45, 0, 0, 0, "stick", 3] }, t(60)]);
  for (const [n, h] of [["hopper", "hopper"], ["locked hopper", "hopper[enabled=false]"]]) add(n + " takes", floor("stone").concat([[0, 1, 0, h]]), [{ drop: [.5, 3, .5, 0, 0, 0, "stick", 3] }, { drop: [.5, 4, .5, 0, 0, 0, "stone", 64] }, t(60)]);
  add("hopper chain", floor("stone").concat([[0, 1, 0, "hopper[facing=east]"], [1, 1, 0, "hopper[facing=east]"], [2, 1, 0, "chest"]]), [...Array(5)].map((_, i) => ({ drop: [.5, 3+i, .5, 0, 0, 0, "stick", 3] })).concat([t(100)]));
  add("hopper under slab, soul sand", floor("hopper", 1).concat(floor("soul_sand", 1, 1)), [{ drop: [.5, 3, .5, 0.1, 0, 0, "stick", 3] }, t(60)]);
  add("hopper under stone", floor("hopper", 1).concat(floor("stone", 1, 1)), [{ drop: [.5, 3, .5, 0.1, 0, 0, "stick", 3] }, t(60)]);
  add("full hopper", [[0, 0, 0, "hopper", [0, 1, 2, 3, 4].map(i => [i, "stick", 62])], [0, -1, 0, "stone"]], [{ drop: [.5, 2, .5, 0, 0, 0, "stick", 40] }, t(60)]);
  for (const f of ["east", "up", "down", "north"]) for (const k of ["dropper", "dispenser"]) add(`${k} throws ${f}`, floor("stone").concat([[0, 2, 0, `${k}[facing=${f}]`, [[0, "stick", 5]]]]), [{ put: [0, 3, 0, "redstone_block"] }, t(70)]);
  for (const p of ["oak_pressure_plate", "stone_pressure_plate", "heavy_weighted_pressure_plate", "light_weighted_pressure_plate"]) add("on " + p, floor("stone").concat([[0, 1, 0, p]]), [{ drop: [.5, 2, .5, 0, 0, 0, "stick", 40] }, { drop: [.4, 2.4, .5, 0, 0, 0, "stone", 40] }, t(60)]);
  add("string", floor("stone").concat([[-1, 1, 0, "tripwire_hook[facing=east,attached=true]"], [0, 1, 0, "tripwire[attached=true,east=true,west=true]"], [1, 1, 0, "tripwire_hook[facing=west,attached=true]"], [-2, 1, 0, "stone"], [2, 1, 0, "stone"]]), [{ drop: [.5, 2, .5, 0, 0, 0, "stick", 40] }, t(60)]);
  add("water", floor("stone", 4).concat([[-3, 1, 0, "water"]]), [t(40), { drop: [-2.5, 2, .5, 0, 0, 0, "stick", 40] }, { drop: [1.5, 2, 1.5, 0, 0, 0, "stick", 40] }, t(120)]);
  add("still water", floor("stone", 3).concat(floor("water", 2, 1), floor("water", 2, 2), floor("stone", 3, 1).filter(([x, , z]) => Math.max(Math.abs(x), Math.abs(z)) === 3), floor("stone", 3, 2).filter(([x, , z]) => Math.max(Math.abs(x), Math.abs(z)) === 3)), [{ drop: [.5, 5, .5, .05, 0, 0.02, "stick", 40] }, { drop: [.5, 1.2, 1.5, 0, 0, 0, "stone", 40] }, t(120)]);
  for (const b of ["water[level=8]", "water[level=3]"]) add("in " + b, floor("stone", 2).concat([[0, 1, 0, b], [0, 2, 0, "water[level=8]"], [0, 3, 0, "water"], [1, 1, 0, "stone"]]), [{ drop: [.5, 2.5, .5, 0, 0, 0, "stick", 40] }, t(60)]);
  for (const b of ["lava", "fire", "soul_fire", "cactus", "lava_cauldron", "sweet_berry_bush", "campfire", "magma_block"]) add("in " + b, floor("netherrack", 2).concat([[0, 1, 0, b]]), [{ drop: [.5, 3, .5, 0, 0, 0, "stick", 40] }, { drop: [.5, 4, .5, 0, 0, 0, "netherite_ingot", 4] }, t(100)]);
  add("powder snow", floor("stone").concat([[0, 1, 0, "powder_snow"], [0, 2, 0, "powder_snow"]]), [{ drop: [.5, 7, .5, 0, 0, 0, "stick", 40] }, { drop: [.5, 3.5, .5, 0, 0, 0, "stone", 40] }, t(60)]);
  for (const b of ["torch", "redstone_torch", "repeater", "comparator", "redstone_wire", "rail", "white_carpet", "oak_sign", "oak_pressure_plate", "lantern", "shelf_mushroom", "candle", "poppy", "snow[layers=3]", "oak_door"]) add("breaks " + b, floor("stone").concat([[0, 1, 0, b]]), [{ put: [0, 0, 0, "air"] }, t(40)]);
  add("piston breaks", floor("stone").concat([[0, 1, 0, "piston[facing=east]"], [1, 1, 0, "redstone_wire"]]), [{ put: [-1, 1, 0, "redstone_block"] }, t(40)]);
  for (const b of ["chest", "barrel", "hopper", "dropper", "dispenser", "furnace"]) add("spills " + b, floor("stone").concat([[0, 1, 0, b, [[0, "stone", 64], [2, "stick", 7]]]]), [{ put: [0, 1, 0, "air"] }, t(60)]);
  for (const b of ["shulker_box", "red_shulker_box"]) add("piston pops " + b, floor("stone").concat([[0, 1, 0, "piston[facing=east]"], [1, 1, 0, b, [[0, "stone", 64], [20, "stick", 7]]]]), [{ put: [-1, 1, 0, "redstone_block"] }, t(60)]);
  add("shulker pops into hopper into dispenser", floor("stone").concat([[0, 2, 0, "piston[facing=down]"], [0, 1, 0, "shulker_box", [[0, "stone", 64], [20, "stick", 7]]], [0, 0, 0, "hopper[facing=down]"], [0, -1, 0, "dispenser[facing=down]"], [0, -3, 0, "stone"]]), [{ put: [1, 2, 0, "redstone_block"] }, t(30), { put: [1, -1, 0, "redstone_block"] }, t(20)]);
  for (const f of ["north", "up", "down"]) add("frame falls " + f, floor("stone").concat([[0, 3, 0, "stone"], [0, 3+(f === "up")-(f === "down"), f === "north" ? -1 : 0, `item_frame[facing=${f}]`, [[0, "stone", 1]]]]), [{ put: [0, 3, 0, "air"] }, t(160)]);
  add("sand on torch", floor("stone").concat([[0, 1, 0, "torch"], [0, 5, 0, "sand"], [0, 4, 0, "stone"]]), [{ put: [0, 4, 0, "air"] }, t(60)]);
  add("jukebox", floor("stone").concat([[0, 1, 0, "jukebox"]]), [{ use: [0, 1, 0, "music_disc_13"] }, t(3), { use: [0, 1, 0] }, t(40), { use: [0, 1, 0, "music_disc_13"] }, t(3), { put: [0, 1, 0, "air"] }, t(40)]);
  add("lectern", floor("stone").concat([[0, 1, 0, "lectern[facing=east]"]]), [{ use: [0, 1, 0, "written_book:15"] }, t(3), { put: [0, 1, 0, "air"] }, t(40)]);
  for (const b of ["stone", "slime_block", "honey_block"]) for (const f of ["east", "up"]) add(`piston with ${b} ${f}`, floor("stone").concat([[0, 1, 0, `sticky_piston[facing=${f}]`], [f === "east", 1+(f === "up"), 0, b]].map(q => [+q[0], ...q.slice(1)])), [{ drop: [1.5, 3.2, .5, 0, 0, 0, "stick", 4] }, { drop: [2.3, 1.2, .5, 0, 0, 0, "stone", 4] }, { drop: [.5, 3.2, .5, 0, 0, 0, "dirt", 4] }, t(20), { put: [-1, 1, 0, "redstone_block"] }, t(12), { put: [-1, 1, 0, "air"] }, t(40)]);
  add("bubbles", floor("stone", 2).concat([[0, 0, 0, "soul_sand"], ...[1, 2, 3, 4].flatMap(y => [[0, y, 0, "bubble_column[drag=false]"], [1, y, 0, "stone"], [-1, y, 0, "stone"], [0, y, 1, "stone"], [0, y, -1, "stone"]])]), [{ drop: [.5, 1.2, .5, 0, 0, 0, "stick", 4] }, t(80)]);
  add("a bottle over a string into a dispenser's way", floor("stone").concat([[0, 2, 0, "dispenser[facing=east]", [[0, "glass_bottle", 4], [3, "stick", 60]]], [2, 1, -1, "tripwire_hook[facing=south,attached=true]"], [2, 1, 0, "tripwire[attached=true,north=true,south=true]"], [2, 1, 1, "tripwire_hook[facing=north,attached=true]"], [2, 1, -2, "stone"], [2, 1, 2, "stone"], [3, 1, 2, "redstone_lamp"]]), [{ put: [0, 3, 0, "redstone_block"] }, t(30), { put: [0, 3, 0, "air"] }, t(6), { put: [0, 3, 0, "redstone_block"] }, t(60)]);
  // crafters
  const nine = (...ids) => ids.map((id, i) => id && [i, ...[].concat(id)]).filter(Boolean).map(([i, id, n = 1]) => [i, id, n]), pulse = [{ put: [0, 2, 0, "redstone_block"] }, t(12), { put: [0, 2, 0, "air"] }, t(8)];
  const crafts = (name, held, ahead, times = 1) => add("crafter: " + name, floor("stone").concat([[0, 1, 0, "crafter[orientation=east_up]", nine(...held)], ...(ahead ? [[1, 1, 0, ...ahead]] : []), [0, 1, 1, "comparator[facing=north]"], [0, 1, 2, "redstone_wire"]]), [...Array(times)].flatMap(() => pulse).concat([t(40)]));
  crafts("planks thrown out", [["oak_log", 3]], null, 4);
  crafts("into a chest", [["oak_log", 3]], ["chest"], 4);
  crafts("into a hopper with no room", [["oak_log", 3]], ["hopper[enabled=false]", [0, 1, 2, 3, 4].map(i => [i, "oak_planks", 63])], 3);
  crafts("into a crafter", [["oak_log", 9]], ["crafter[orientation=east_up]", [[1, "shut", 1], [4, "stick", 1]]], 9);
  crafts("nothing by these", ["oak_log", "stone"], ["chest"]);
  crafts("a cake and its buckets", ["milk_bucket", "milk_bucket", "milk_bucket", "sugar", "egg", "sugar", "wheat", "wheat", "wheat"], ["chest"]);
  crafts("a cake and its buckets thrown out", ["milk_bucket", "milk_bucket", "milk_bucket", "sugar", "egg", "sugar", "wheat", "wheat", "wheat"], null);
  crafts("honey and its bottles", [["honey_bottle", 2], ["honey_bottle", 2], null, ["honey_bottle", 2], ["honey_bottle", 2]], null, 3);
  crafts("a dyed box keeps what's in it", ["shulker_box(0.stone.3+4.dirt.1)", "red_dye"], null);
  crafts("a dispenser", ["cobblestone", "cobblestone", "cobblestone", "cobblestone", "bow", "cobblestone", "cobblestone", "redstone", "cobblestone"], ["chest"], 2);
  for (const n of [1, 2, 3, 4]) crafts("rockets of " + n, ["paper", ...Array(n).fill("gunpowder")], ["chest"]);
}
// sculk sensors: how long a sound takes and how strong it comes out, wool, two sounds at once, calibrated ones, resting, amethyst
const SS = "sculk_sensor", CS = "calibrated_sculk_sensor", PULL = "lever[face=floor]", ears = (n, ear = SS) => [...floor(n + 3), [0, Y, 0, PULL], [n, Y, 0, ear], [n + 1, Y, 0, "redstone_wire"], [n + 2, Y, 0, "redstone_lamp"]];
for (const n of [1, 2, 5, 8, 9]) add(`sculk sensor ${n} from a lever`, ears(n), onOff(0, Y, 0, 60), "wake");
for (const n of [3, 8, 13, 16, 17]) add(`calibrated sculk sensor ${n} from a lever`, ears(n, CS + "[facing=west]"), onOff(0, Y, 0, 40), "wake");
add("a sculk sensor hears nothing while it's on or resting", ears(3), [{ use: [0, Y, 0] }, T(20), { use: [0, Y, 0] }, T(18), { use: [0, Y, 0] }, T(6), { use: [0, Y, 0] }, T(60)], "wake");
for (const s of ["white_wool", "white_wool_slab", "white_wool_slab[type=double]", "white_wool_stairs", "white_carpet", "glass", "stone"]) add(`${s} between a lever and a sculk sensor`, [...ears(4), [2, Y, 0, s]], onOff(0, Y, 0, 60), "wake");
add("wool beside the line to a sculk sensor", [...ears(4), ...floor(5, 1, 0, 1), [2, Y, 1, "white_wool"], [2, Y + 1, 0, "white_wool"]], onOff(0, Y, 0, 60), "wake");
for (const [x, y, z] of [[3, 0, 3], [3, 3, 3], [2, 1, 4], [4, 2, 1]]) for (const at of [[1, 0, 1], [1, 1, 1], [2, 1, 2], [2, 0, 1]]) add(`wool at ${at} on a slant to ${[x, y, z]}`, [...floor(6, 6), [0, Y, 0, PULL], [x, Y + y - 1, z, "stone"], [x, Y + y, z, SS], [at[0], Y + at[1], at[2], "white_wool"]], [{ use: [0, Y, 0] }, T(20)], "wake");
for (const s of ["white_wool", "white_wool_slab", "white_wool_stairs", "stone", "sand"]) add(`a piston and ${s} by a sculk sensor`, [...floor(8), [0, Y, 0, PULL], [1, Y, 0, "piston[facing=east]"], [2, Y, 0, s], [6, Y, 0, SS]], [{ use: [0, Y, 0] }, T(60), { put: [3, Y, 0, "white_carpet"] }, T(3), { use: [0, Y, 0] }, T(50)], "wake");
add("two sounds in one tick, the nearer heard", [...floor(10), [0, Y, 0, PULL], [4, Y, 0, SS], [6, Y, 0, "note_block"], [5, Y, 0, "comparator[facing=west]"]], [{ use: [0, Y, 0] }, { use: [6, Y, 0] }, T(60), { use: [6, Y, 0] }, { use: [0, Y, 0] }, T(60)], "wake");
add("two sounds as near, the higher heard", [...floor(10, 2), [0, Y, 0, PULL], [3, Y, 0, SS], [6, Y, 0, "composter[level=8]"], [3, Y, 1, "comparator[facing=north]"]], [{ use: [0, Y, 0] }, { use: [6, Y, 0] }, T(60), { use: [6, Y, 0] }, { use: [0, Y, 0] }, T(60)], "wake");
for (const power of [15, 12, 10, 9, 6]) add(`calibrated sculk sensor with ${power} at its back`, [...floor(20, 5), [0, Y, 0, PULL], [4, Y, 0, CS + "[facing=south]"], [4, Y, 1, "redstone_wire"], [3, Y, 0, "comparator[facing=east]"], ...Array.from({ length: 16 - power }, (_, i) => [4 + i, Y, -1, "redstone_wire"]), [4 + 16 - power, Y, -1, "redstone_block"], ...floor(20, 1, 0, -1)], [T(2), ...onOff(0, Y, 0, 40), { put: [2, Y, 2, "stone"] }, { put: [2, Y, 2, "air"] }, T(30)], "wake");
add("amethyst sounds on to the next sculk sensor", [...floor(16), [0, Y, 0, PULL], [4, Y, 0, SS], [5, Y, 0, "amethyst_block"], [11, Y, 0, SS], [12, Y, 0, "comparator[facing=west]"], [13, Y, 0, "redstone_wire"]], onOff(0, Y, 0, 70), "wake");
add("a sculk sensor powers the block under it", [...floor(8), [0, Y, 0, PULL], [3, Y, 0, "stone"], [3, Y + 1, 0, SS], [4, Y, 0, "redstone_wire"], [2, Y, 0, "redstone_wall_torch[facing=west]"]], onOff(0, Y, 0, 60), "wake");
add("a sculk sensor taken while it's on", [...ears(3), [3, Y - 1, 0, "glass"]], [{ use: [0, Y, 0] }, T(8), { put: [3, Y, 0, "air"] }, T(8), { put: [3, Y, 0, SS] }, T(8), { use: [0, Y, 0] }, T(50)], "wake");
add("a piston pushes a sculk sensor", [...floor(8), [0, Y, 0, PULL], [1, Y, 0, "piston[facing=east]"], [2, Y, 0, SS], [5, Y, 0, SS]], onOff(0, Y, 0, 60), "wake");
for (const p of ["active", "cooldown"]) add(`a sculk sensor given ${p}`, ears(3, `${SS}[sculk_sensor_phase=${p},power=${p === "active" ? 9 : 0}]`), onOff(0, Y, 0, 60), "wake");
add("doors, trapdoors, gates and plates by a sculk sensor", [...floor(8, 2), [0, Y, 0, "oak_door[half=lower]"], [0, Y + 1, 0, "oak_door[half=upper]"], [1, Y, 0, "oak_trapdoor"], [2, Y, 0, "oak_fence_gate"], [5, Y, 0, SS], [6, Y, 0, "comparator[facing=west]"]], [0, 1, 2].flatMap(x => onOff(x, Y, 0, 60)), "wake");
add("sand comes down by a sculk sensor", [...floor(6), [0, Y + 6, 0, "sand"], [3, Y, 0, SS], [4, Y, 0, "comparator[facing=west]"]], [T(70)], "wake");
for (const s of ["water", "lava", "oak_slab[waterlogged=true]", "stone"]) add(`a dispenser with bottles at ${s}`, [...floor(3), [0, Y, 0, "dispenser[facing=east]", [[2, "glass_bottle", 5]]], [1, Y, 0, s], [0, Y + 1, 0, PULL]], [...onOff(0, Y + 1, 0, 8), ...onOff(0, Y + 1, 0, 8)], "wake");
add("a water bottle filled, then made into mud", [...floor(3), [0, Y, 0, "dispenser[facing=east]", [[2, "glass_bottle", 1]]], [1, Y, 0, "water"], [0, Y + 1, 0, PULL]], [...onOff(0, Y + 1, 0, 8), { put: [1, Y, 0, "dirt"] }, ...onOff(0, Y + 1, 0, 8)], "wake");

// dust in another order: Paper's EIGENCRAFT works a network out wire by wire in layers and tells the rest straight away, writing each wire
// in the state it was first seen in (put leaves dots, so a line's end can turn back into one); each holds on every server
add("dust order: two pistons off one line push into one place", [...floor(10, 2), [1, Y, 1, "lever[face=floor]"], ...line(2, 7, "redstone_wire", 1), [4, Y, 0, "piston[facing=east]"], [5, Y, 0, "stone"], [8, Y, 0, "piston[facing=west]"], [7, Y, 0, "oak_planks"]], onOff(1, Y, 1, 6), "put");
add("dust order: observers watching a dust line", [...floor(9, 3), [0, Y, 1, "lever[face=floor]"], ...line(1, 7, "redstone_wire", 1), [3, Y, 0, "observer[facing=south]"], [6, Y, 0, "observer[facing=south]"], [3, Y, 2, "observer[facing=north]"], [5, Y, 2, "observer[facing=north]"]], onOff(0, Y, 1, 8), "put");
add("dust order: dust put into a powered line and taken out", [...floor(10, 2), [0, Y, 0, "lever[face=floor]"], ...line(1, 3, "redstone_wire"), ...line(5, 3, "redstone_wire"), [8, Y, 0, "redstone_lamp"], [6, Y, 1, "piston[facing=south]"], [3, Y, 1, "redstone_lamp"]],
  [{ use: [0, Y, 0] }, { tick: 3 }, { put: [4, Y, 0, "redstone_wire"] }, { tick: 6 }, { put: [4, Y, 0, "air"] }, { tick: 6 }, { put: [2, Y, 0, "air"] }, { tick: 6 }], "put");
add("dust order: dust broken in a powered network", [...floor(8, 5), [0, Y, 2, "lever[face=floor]"], ...line(1, 6, "redstone_wire", 2), [3, Y, 1, "redstone_wire"], [3, Y, 0, "redstone_wire"], [3, Y, 3, "redstone_wire"], [3, Y, 4, "redstone_wire"], [5, Y, 1, "redstone_wire"], [5, Y, 0, "redstone_lamp"], [5, Y, 3, "redstone_wire"], [5, Y, 4, "piston[facing=south]"], [7, Y, 2, "redstone_lamp"]],
  [{ use: [0, Y, 2] }, { tick: 3 }, { put: [3, Y, 2, "air"] }, { tick: 6 }, { put: [3, Y, 2, "redstone_wire"] }, { tick: 6 }, { put: [4, Y, 2, "air"] }, { tick: 6 }, { use: [0, Y, 2] }, { tick: 6 }], "put");
add("dust order: up and down steps, torches on the blocks under it", [...floor(10, 3), [0, Y, 1, "lever[face=floor]"], [1, Y, 1, "redstone_wire"], [2, Y, 1, "stone"], [2, Y + 1, 1, "redstone_wire"], [3, Y, 1, "stone"], [3, Y + 1, 1, "stone"], [3, Y + 2, 1, "redstone_wire"], [4, Y, 1, "stone"], [4, Y + 1, 1, "redstone_wire"], [5, Y, 1, "redstone_wire"], [6, Y, 1, "stone"], [6, Y + 1, 1, "redstone_wire"], [7, Y, 1, "redstone_wire"], [8, Y, 1, "redstone_lamp"],
  [2, Y, 0, "redstone_wall_torch[facing=north]"], [3, Y + 1, 2, "redstone_wall_torch[facing=south]"], [4, Y, 2, "redstone_wall_torch[facing=south]"], [6, Y, 0, "redstone_wall_torch[facing=north]"], [3, Y, 0, "redstone_wall_torch[facing=north]"]], onOff(0, Y, 1, 8), "put");
add("dust order: repeaters off a dust line into pistons", [...floor(10, 4), [0, Y, 3, "lever[face=floor]"], ...line(1, 8, "redstone_wire", 3), [3, Y, 2, "repeater[facing=south]"], [3, Y, 1, "piston[facing=north]"], [7, Y, 2, "repeater[facing=south]"], [7, Y, 1, "stone"], [6, Y, 1, "piston[facing=west]"], [6, Y, 0, "redstone_wall_torch[facing=north]"]], onOff(0, Y, 3, 8), "put");
add("dust order: comparators and repeaters off a dust line", [...floor(10, 4), [0, Y, 3, "lever[face=floor]"], ...line(1, 8, "redstone_wire", 3), [2, Y, 2, "comparator[facing=south]"], [4, Y, 2, "repeater[facing=south]"], [6, Y, 2, "comparator[facing=south,mode=subtract]"], [8, Y, 2, "repeater[facing=south,delay=2]"],
  ...line(2, 7, "redstone_wire", 1), [1, Y, 1, "redstone_lamp"], [5, Y, 0, "piston[facing=north]"]], onOff(0, Y, 3, 10), "put");
add("dust order: torches under a dust line into pistons", [...floor(10, 3), [0, Y + 1, 2, "lever[face=floor]"], ...line(0, 9, "stone", 2), ...line(1, 8, "redstone_wire", 2, Y + 1), [3, Y, 1, "redstone_wall_torch[facing=north]"], [3, Y, 0, "sticky_piston[facing=east]"], [4, Y, 0, "stone"], [7, Y, 1, "redstone_wall_torch[facing=north]"], [7, Y, 0, "sticky_piston[facing=west]"], [6, Y, 0, "oak_planks"]], onOff(0, Y + 1, 2, 8), "put");
for (const n of ["dust order: repeaters off a dust line into pistons", "dust order: torches under a dust line into pistons"]) { const c = cases.find(c => c.name === n); add(n + ", woken", c.script.blocks, c.script.steps, "wake"); }

// builds people reported as going otherwise on Paper, with the number of the report there; each holds on every server. What shows them:
// hopper-check as high as hopper-transfer (#14392: everything skips the lower hopper), hopper-amount over 1 (#12847), cooldown-when-full (#13018)
const LW = [0, Y, 1, "lever[face=wall,facing=west]"], railed = (p, r, n) => [...floor(8, 3), LW, [1, Y, 1, p], ...line(2, n, "slime_block", 1), ...line(2, n, r + "[shape=east_west]", 1, Y + 1)];
add("reported: rails on slime pushed by a piston (Paper #5561)", railed("piston[facing=east]", "rail", 3), onOff(0, Y, 1, 20));
add("reported: powered rails on slime pushed and pulled", railed("sticky_piston[facing=east]", "powered_rail", 2), onOff(0, Y, 1, 20));
const ROOM1 = [0, Y, 0, "barrel", Array.from({ length: 27 }, (_, i) => [i, "dirt", i === 26 ? 63 : 64])];
add("reported: a hopper with no room below for what it holds, and items sliding past (Paper #13018)", [...floor(4), ROOM1, [0, Y + 1, 0, "hopper[facing=down]", [[0, "stick", 1]]], ...[-1, 1, 2].map(x => [x, Y + 1, 0, "packed_ice"])],
  [...[0, 1, 2, 3, 4].flatMap(() => [{ drop: [-0.6, Y + 2, 0.5, 0.4, 0, 0, "stone", 1] }, T(5)]), T(30)]);
add("reported: a hopper with something in every slot under a dispenser with one thing (Paper #8441)", [...floor(4), [0, Y, 0, "hopper[facing=down]", ["stone", "dirt", "sand", "gravel", "clay"].map((n, i) => [i, n, 1])], [0, Y + 1, 0, "dispenser[facing=up]", [[0, "stick", 1]]],
  [1, Y, 0, "stone"], [2, Y, 0, "stone"], [1, Y + 1, 0, "comparator[facing=west]"], [2, Y + 1, 0, "redstone_wire"]], [T(40)]);
const FED = [0, Y + 2, 0, "hopper[facing=east]", [[0, "stone", 20]]], UPPER = [1, Y + 2, 0, "hopper[facing=east]"], UNDER = [1, Y + 1, 0, "hopper[facing=down]"], ENDS = [[1, Y, 0, "barrel"], [2, Y + 2, 0, "barrel"]];
add("reported: a line of hoppers with one under it (Paper #14392)", [...floor(4), ...ENDS, UNDER, UPPER, FED], [T(180)]);
add("reported: a line of hoppers with one under it, that one last", [...floor(4), ...ENDS, FED, UPPER, UNDER], [T(180)]);
add("reported: a hopper feeding a crafter two things (Paper #12847)", [...floor(4), [0, Y + 1, 0, "hopper[facing=down]", [[0, "iron_ingot", 20], [1, "stick", 5]]], [0, Y, 0, "crafter[orientation=north_up]"], ...reader(1)], [T(260)]);

// found by running builds people share: paths and farmland under something solid turn to dirt; a stack that joins another as it lands in water still splashes
for (const n of ["dirt_path", "farmland"]) {
  const on = [...floor(3), [1, Y, 0, n]], OVER = [1, Y + 1, 0];
  for (const b of ["stone", "glass", "oak_slab", "oak_fence_gate", "redstone_wire", "oak_trapdoor"]) add(`${n} with ${b} put over it`, on, [{ put: [...OVER, b] }, T(5), { put: [...OVER, "air"] }, T(5)], "put");
  add(`${n} with something over it from the start`, [...on, [...OVER, "stone"]], [T(5), { put: [2, Y, 0, "stone"] }, T(5), { put: [...OVER, "glass"] }, T(5)]);
  add(`${n} with a block gone over it the same tick`, on, [{ put: [...OVER, "stone"] }, { put: [...OVER, "air"] }, T(5)], "put");
  for (const p of ["piston", "sticky_piston"]) add(`${n} under what a ${p} moves`, [...floor(5), [1, Y, 0, n], [2, Y, 0, n], [0, Y + 1, 0, p + "[facing=east]"], [1, Y + 1, 0, "stone"], [0, Y + 2, 0, "lever[face=floor]"]], onOff(0, Y + 2, 0, 12));
  add(`${n} with things on it, covered`, on, [{ drop: [1.95, Y + 1.2, 0.5, 0, 0, 0, "stick", 1] }, { drop: [1.5, Y + 1.2, 0.5, 0, 0, 0, "bone", 1] }, T(20), { put: [...OVER, "oak_slab[type=top]"] }, T(30)]);
  add(`${n} turning to dirt near a sculk sensor`, [...floor(6), [1, Y, 0, n], [4, Y, 0, "sculk_sensor"], [5, Y, 0, "redstone_wire"], [0, Y + 1, 0, "observer[facing=down]"], [0, Y, 0, "stone"]], [T(5), { put: [...OVER, "stone"] }, T(60)]);
}
for (const [a, t, x, v, h] of [[4.67, 3, 5.11, -0.02, 1.11], [5.12, 3, 5.98, 0.12, 2.23], [5.5, 4, 6.49, 0.07, 1.54], [5.49, 7, 6.16, 0.12, 1.3], [6.16, 5, 6.15, 0.12, 1.58], [4.53, 6, 7.28, -0.04, 1.53]])
  add(`a stack that joins another as it lands in shallow water at ${x}`, [...floor(9, 3), ...line(0, 8, "glass", 0), ...line(0, 8, "glass", 2), [8, Y, 1, "glass"], [0, Y, 1, "water"], ...[1, 2, 3, 4, 5, 6, 7].map(i => [i, Y, 1, `water[level=${i}]`])],
    [{ drop: [a, Y + 0.3, 1.5, 0, 0, 0, "stick", 3] }, T(t), { drop: [x, Y + h, 1.5, v, 0, 0, "stick", 1] }, T(20)]);

// found by random builds
add("a waterlogged block a piston lets go of early runs over", [[0, Y, 0, "observer[facing=west]"], [1, Y, 0, "sticky_piston[facing=up]"], [-1, Y + 1, 0, "piston[facing=down]"], [-1, Y + 1, -1, "lever[face=wall,facing=north]"], [1, Y + 1, 0, "oak_slab[waterlogged=true]"], [2, Y + 1, 0, "stone"]], [{ use: [-1, Y + 1, -1] }, T(40)]);
for (const f of ["lava", "water"]) for (const [d, n] of [[-1, "before"], [1, "after"]]) add(`an item in powder snow as ${f} comes, the snow ${n} it`, [...floor(3, 3), [1 + d, Y, 1, "powder_snow"], [1, Y, 0, "stone"], [1, Y, 2, "stone"], [1, Y + 2, 1, "stone"]],
  [{ drop: [1.5 + d * 0.45, Y + 0.3, 1.5, 0, 0, 0, "stick", 7] }, T(20), { put: [1, Y, 1, f + "[level=8]"] }, T(10), { put: [1, Y, 1, f === "lava" ? "water" : "lava"] }, T(20)]);
add("an item a hopper takes as it meets water", [[0, Y, 0, "hopper"], [0, Y + 2, 1, "water"]], [T(14), { drop: [0.7232, Y + 0.7147, 0.4958, 0, 0.0912, -0.077, "netherite_ingot", 64] }, T(20)], "put");
for (const i of ["white_carpet", "white_wool", "moss_carpet", "stick"]) {
  add(`${i} on a plate near a sculk sensor`, [...floor(5), [0, Y, 0, "oak_pressure_plate"], [3, Y, 0, "sculk_sensor"], [4, Y, 0, "redstone_lamp"]], [{ drop: [0.5, Y + 0.3, 0.5, 0, 0, 0, i, 1] }, T(60)]);
  add(`${i} on a sculk sensor beside amethyst, another near`, [...floor(6), [1, Y, 0, "sculk_sensor"], [2, Y, 0, "amethyst_block"], [4, Y, 0, "sculk_sensor"], [5, Y, 0, "redstone_lamp"]], [{ drop: [1.5, Y + 0.7, 0.5, 0, 0, 0, i, 1] }, T(80)]);
}
for (const b of ["tripwire", "oak_pressure_plate", "hopper"]) add(`an item burning up in lava as it touches ${b}`, [[0, Y, 0, "stone"], [0, Y + 1, 0, "lava[level=2]"], [1, Y + 1, 0, "stone"], [-1, Y + 1, 0, "stone"], [0, Y + 1, 1, "stone"], [0, Y + 1, -1, "stone"], ...(b === "tripwire" ? [[0, Y + 2, 0, b]] : [[1, Y + 1, 0, b], [1, Y, 0, "stone"]])],
  [{ drop: [b === "tripwire" ? 0.5 : 0.9, Y + 1.5, 0.5, 0, 0.196, 0, "string", 1] }, T(10)]);

module.exports = { cases };

// run them all in the lab once: do they load and run?
if (require.main === module) (async () => {
  const { trace } = require("./compare"), lab = await require("./lab").open(); let bad = 0; const t0 = Date.now();
  try { for (const c of cases) { const e = (await trace(lab, c.script)).find(o => o.error); if (e) { bad++; console.log(`FAIL ${c.name}: ${e.error}`); } } }
  finally { await lab.close(); }
  console.log(`${cases.length - bad} of ${cases.length} cases load and run in the lab, ${((Date.now() - t0) / 1000).toFixed(1)} s`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
