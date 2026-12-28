// Random circuits, and cutting a failing one down to what still fails.
//   circuit(seed, { kinds: [...] })   a script for compare.js, the same every time for a seed
//   await shrink(script, fails)       a smaller script for which await fails(script) is still true
// Command line: runs seeds core against lab, stops at the first difference, shrinks it, prints it and keeps it in failing/<seed>.json
//   node scripts/redstone/random.js [--server paper] [--from 1] [--count 500] [--kinds later|items|pistons|things|makers|rails|falls|flows|looks|sky|loose|sculk|wires|all]
//   later: the first kinds and comparators, observers, doors...; items: those and containers with items in them;
//   pistons: later's and pistons, slime, honey; things: item frames and other things comparators read, with items and pistons;
//   makers: crafters, furnaces, brewing stands, composters, with items; rails: rails, fences, panes, walls, string, leaves, scaffolding, with pistons;
//   falls: sand and what falls like it, plates and what it lands in, with rails'; flows: those, water, lava, buckets;
//   loose: items let fall, thrown, crafted, spilled and broken off, onto what they slide on, into hoppers, strings, plates, water, before pistons;
//   sculk: sculk sensors, wool and amethyst, with all but makers', looks' and sky's;
//   wires: networks of dust over blocks and up and down steps, from a lever, button, torch or redstone block, ending in pistons, doors,
//   lamps and the like, and dust put down and taken away, with later's and pistons;
//   sky: daylight detectors under roofs, by day, night and in bad weather, with looks'; looks: stairs, mushroom blocks and others that change beside a neighbour, ladders, signs, lanterns, with pistons; all: everything but wires,
//   so a seed of all makes the circuit it always made
const F = require("./facts");

const FLATS = ["north_south", "east_west", "north_south", "east_west", "ascending_east", "ascending_north", "ascending_west", "ascending_south"];
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const DIRS = { north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] }, H4 = Object.keys(DIRS);
const H6 = [...H4, "up", "down"], DIRS6 = { ...DIRS, up: [0, 1, 0], down: [0, -1, 0] };
const BIT = { down: 1, up: 2, north: 4, south: 8, west: 16, east: 32 };
const OPP = { north: "south", south: "north", west: "east", east: "west", up: "down", down: "up" };

// the parts a circuit is made of; scope "first" is on by default, "later" with --kinds later, "items" with --kinds items (or by name)
// state(r) gives a state string; a block that needs something to stand on says so in need (see supported())
const KINDS = [
  { name: "stone", w: 6, state: () => "stone" },
  { name: "glass", w: 2, state: () => "glass" },
  { name: "slab", w: 1, state: r => r.p(0.5) ? "stone_slab[type=top]" : "stone_slab[type=bottom]" },
  { name: "redstone_wire", w: 12, state: () => "redstone_wire" },
  { name: "redstone_torch", w: 3, state: r => r.p(0.8) ? "redstone_torch" : "redstone_torch[lit=false]" },
  { name: "redstone_wall_torch", w: 3, state: r => `redstone_wall_torch[facing=${r.pick(H4)}${r.p(0.8) ? "" : ",lit=false"}]` },
  { name: "repeater", w: 5, state: r => `repeater[facing=${r.pick(H4)},delay=${r.int(1, 4)}]` },
  { name: "lever", w: 2, state: r => face(r, "lever") },
  { name: "stone_button", w: 1, state: r => face(r, "stone_button") },
  { name: "oak_button", w: 1, state: r => face(r, "oak_button") },
  { name: "redstone_lamp", w: 3, state: () => "redstone_lamp" },
  { name: "redstone_block", w: 1, state: () => "redstone_block" },
  { name: "comparator", w: 3, later: true, state: r => `comparator[facing=${r.pick(H4)},mode=${r.pick(["compare", "subtract"])}]` },
  { name: "observer", w: 2, later: true, state: r => `observer[facing=${r.pick([...H4, "up", "down"])}]` },
  { name: "door", w: 1, later: true, state: r => `${r.pick(["oak_door", "iron_door"])}[facing=${r.pick(H4)},hinge=${r.pick(["left", "right"])}]` },
  { name: "trapdoor", w: 1, later: true, state: r => `${r.pick(["oak_trapdoor", "iron_trapdoor"])}[facing=${r.pick(H4)},half=${r.pick(["top", "bottom"])}]` },
  { name: "note_block", w: 1, later: true, state: () => "note_block" },
  { name: "target", w: 1, later: true, state: () => "target" },
  { name: "fence_gate", w: 1, later: true, state: r => `${r.pick(["oak_fence_gate", "spruce_fence_gate"])}[facing=${r.pick(H4)}${r.p(0.3) ? ",open=true" : ""}]` },
  { name: "copper_bulb", w: 2, later: true, state: r => `${r.pick(["waxed_copper_bulb", "waxed_exposed_copper_bulb", "oxidized_copper_bulb"])}${r.p(0.4) ? "[lit=true]" : ""}` },
  { name: "reads", w: 2, later: true, state: r => readable(r) },
  { name: "chest", w: 2, items: true, state: r => `${r.p(0.75) ? "chest" : "trapped_chest"}[facing=${r.pick(H4)}]` },
  { name: "barrel", w: 2, items: true, state: r => `barrel[facing=${r.pick([...H4, "up", "down"])}]` },
  { name: "shulker_box", w: 1, items: true, state: r => r.pick(["shulker_box", "red_shulker_box"]) },
  { name: "hopper", w: 5, items: true, state: r => `hopper[facing=${r.pick([...H4, "down", "down"])}]` },
  { name: "dispenser", w: 2, items: true, state: r => `dispenser[facing=${r.pick([...H4, "up", "down"])}]` },
  { name: "dropper", w: 2, items: true, state: r => `dropper[facing=${r.pick([...H4, "up", "down"])}]` },
  { name: "piston", w: 3, pistons: true, state: r => `piston[facing=${r.pick(H6)}]` },
  { name: "sticky_piston", w: 3, pistons: true, state: r => `sticky_piston[facing=${r.pick(H6)}]` },
  { name: "slime_block", w: 2, pistons: true, state: () => "slime_block" },
  { name: "honey_block", w: 1, pistons: true, state: () => "honey_block" },
  { name: "item_frame", w: 0, things: true, state: r => `${r.p(0.8) ? "" : "glow_"}item_frame[facing=${r.pick(r.p(0.8) ? H4 : H6)},rotation=${r.int(0, 7)}]` },
  { name: "lectern", w: 2, things: true, state: r => `lectern[facing=${r.pick(H4)},has_book=${r.p(0.85)}]` },
  { name: "jukebox", w: 2, things: true, state: () => "jukebox" },
  { name: "chiseled_bookshelf", w: 2, things: true, state: r => `chiseled_bookshelf[facing=${r.pick(H4)}${[0, 1, 2, 3, 4, 5].map(i => r.p(0.3) ? `,slot_${i}_occupied=true` : "").join("")}]` },
  { name: "shelf", w: 3, things: true, state: r => `${r.pick(["oak", "oak", "warped"])}_shelf[facing=${r.pick(["north", "north", "east", "south", "west"])}]` },
  { name: "decorated_pot", w: 2, things: true, state: () => "decorated_pot" },
  { name: "copper_chest", w: 2, things: true, state: r => `${r.pick(COPPER)}[facing=${r.pick(["north", "north", "east", "south", "west"])}]` },
  { name: "crafter", w: 3, makers: true, state: r => `crafter[orientation=${r.pick(["north_up", "east_up", "down_south", "up_west"])}]` },
  { name: "furnace", w: 2, makers: true, state: r => `${r.pick(["furnace", "blast_furnace", "smoker"])}[facing=${r.pick(H4)}]` },
  { name: "brewing_stand", w: 2, makers: true, state: r => r.pick(["brewing_stand", "brewing_stand", "brewing_stand[has_bottle_0=true]"]) },
  { name: "composter", w: 2, makers: true, state: r => `composter[level=${r.int(0, 8)}]` },
  { name: "powered_rail", w: 4, rails: true, state: r => `${r.pick(["powered_rail", "powered_rail", "activator_rail"])}[shape=${r.pick(FLATS)}${r.p(0.2) ? ",powered=true" : ""}]` },
  { name: "rail", w: 2, rails: true, state: r => `rail[shape=${r.pick([...FLATS, "south_east", "north_west"])}]` },
  { name: "detector_rail", w: 1, rails: true, state: r => `detector_rail[shape=${r.pick(FLATS)}]` },
  { name: "joined", w: 3, rails: true, state: r => r.pick(["glass_pane", "iron_bars", "oak_fence", "spruce_fence", "nether_brick_fence", "white_stained_glass_pane"]) },
  { name: "tripwire", w: 6, rails: true, state: () => "tripwire" },
  { name: "tripwire_hook", w: 4, rails: true, state: r => `tripwire_hook[facing=${r.pick(H4)}]` },
  { name: "wall", w: 4, rails: true, state: r => r.pick(["cobblestone_wall", "cobblestone_wall", "blackstone_wall"]) },
  { name: "oak_leaves", w: 1, rails: true, state: r => r.pick(["oak_leaves", "spruce_leaves[distance=3]", "oak_log"]) },
  { name: "scaffolding", w: 1, rails: true, state: r => r.pick(["scaffolding[distance=0]", "scaffolding[distance=1]"]) },
  { name: "sand", w: 14, falls: true, state: r => r.pick(["sand", "sand", "red_sand", "gravel", "red_concrete_powder", "dragon_egg", "scaffolding[distance=7]"]) },
  { name: "path", w: 4, falls: true, state: r => r.pick(["dirt_path", "farmland"]) },
  { name: "plate", w: 3, falls: true, state: r => r.pick(["oak_pressure_plate", "stone_pressure_plate", "light_weighted_pressure_plate", "heavy_weighted_pressure_plate"]) },
  { name: "landing", w: 4, falls: true, state: r => r.pick(["cobweb", "powder_snow", "soul_sand", "snow[layers=1]", "snow[layers=3]", "short_grass", "oak_slab[waterlogged=true]", "oak_leaves[persistent=true,waterlogged=true]", "red_carpet", "ice", "mud"]) },
  { name: "water", w: 7, flows: true, state: r => r.p(0.7) ? "water" : "lava" },
  { name: "wet", w: 5, flows: true, state: r => r.pick(["soul_sand", "magma_block", "potent_sulfur", "oak_slab", "oak_fence", "oak_stairs[facing=east]", "iron_trapdoor", "iron_bars", "oak_stairs[facing=north,half=top]", "blue_ice", "soul_soil", "short_grass", "white_candle[lit=true]", "scaffolding[distance=0]", "cobweb"]) },
  { name: "looks", w: 10, looks: true, state: r => r.pick(["oak_stairs", "stone_stairs"].map(n => `${n}[facing=${r.pick(H4)},half=${r.pick(["top", "bottom", "bottom"])}]`)) },
  { name: "skins", w: 5, looks: true, state: r => r.pick(["mushroom_stem", "red_mushroom_block", "brown_mushroom_block", "mushroom_stem", "grass_block", "snow_block", "podzol", "campfire", "hay_block"]) },
  { name: "hung", w: 5, looks: true, state: r => r.pick([`ladder[facing=${r.pick(H4)}]`, `wall_torch[facing=${r.pick(H4)}]`, `oak_wall_sign[facing=${r.pick(H4)}]`, `red_wall_banner[facing=${r.pick(H4)}]`, "lantern", "lantern[hanging=true]", "oak_sign", "red_banner", "oak_hanging_sign",
    `oak_wall_hanging_sign[facing=${r.pick(H4)}]`, "white_candle", `amethyst_cluster[facing=${r.pick(H6)}]`, "soul_lantern[hanging=true]", `soul_wall_torch[facing=${r.pick(H4)}]`]) },
  { name: "sculk_sensor", w: 26, sculk: true, state: r => r.p(0.85) ? "sculk_sensor" : r.pick(["sculk_sensor[waterlogged=true]", `sculk_sensor[sculk_sensor_phase=${r.pick(["active", "cooldown", "inactive"])},power=${r.int(0, 15)}]`]) },
  { name: "calibrated_sculk_sensor", w: 20, sculk: true, state: r => `calibrated_sculk_sensor[facing=${r.pick(H4)}]` },
  { name: "wool", w: 22, sculk: true, state: r => r.pick(["white_wool", "red_wool", "white_wool", "white_carpet", "moss_carpet", "white_wool_slab", "white_wool_slab[type=double]", `white_wool_stairs[facing=${r.pick(H4)}]`]) },
  { name: "amethyst", w: 8, sculk: true, state: () => "amethyst_block" },
  { name: "daylight_detector", w: 9, sky: true, state: r => r.p(0.7) ? "daylight_detector" : `daylight_detector[inverted=${r.p(0.5)},power=${r.int(0, 15)}]` },
  { name: "roof", w: 14, sky: true, state: r => r.pick(["stone", "glass", "tinted_glass", "stone_slab[type=top]", "stone_slab[type=bottom]", "oak_leaves[persistent=true]", "snow[layers=8]", "snow[layers=3]", "ice", "enchanting_table", "stonecutter", "end_portal_frame",
    `oak_stairs[facing=${r.pick(H4)},half=${r.pick(["top", "bottom"])},shape=${r.pick(["straight", "inner_left", "outer_right"])}]`, `piston[facing=${r.pick(H6)}]`]) },
  { name: "dropped", w: 0, loose: true, state: () => "air" },   // items let fall into it: a kind of step, not a block
  { name: "wires", w: 0, wires: true, state: () => "air" },   // dust networks: a kind of motif, not a block
  { name: "ground", w: 9, loose: true, state: r => r.pick(["ice", "blue_ice", "slime_block", "honey_block", "soul_sand", "cobweb", "powder_snow", "oak_slab", "mud", "snow[layers=4]", "white_carpet", "campfire[lit=false]"]) },
  { name: "taker", w: 8, loose: true, state: r => r.pick(["hopper[facing=down]", `hopper[facing=${r.pick(H4)}]`, "tripwire", "oak_pressure_plate", "stone_pressure_plate", "light_weighted_pressure_plate", "heavy_weighted_pressure_plate", "composter[level=3]"]) },
  { name: "unmoved", w: 1, pistons: true, state: r => r.pick(["obsidian", "white_glazed_terracotta", "white_glazed_terracotta"]) },
];
const COPPER = ["copper_chest", "waxed_copper_chest", "weathered_copper_chest", "waxed_oxidized_copper_chest"];
// blocks a comparator reads by their state; a composter at 7 becomes 8 a second later, a cake falls without a solid block under it
function readable(r) {
  return r.pick([() => `composter[level=${r.p(0.4) ? 7 : r.int(0, 8)}]`, () => `cake[bites=${r.int(0, 6)}]`, () => r.pick(["candle_cake", "lime_candle_cake[lit=true]"]),
    () => r.pick(["cauldron", "lava_cauldron", `water_cauldron[level=${r.int(1, 3)}]`, `powder_snow_cauldron[level=${r.int(1, 3)}]`]),
    () => `end_portal_frame[eye=${r.p(0.5)},facing=${r.pick(H4)}]`, () => `${r.pick(["beehive", "bee_nest"])}[honey_level=${r.int(0, 5)}]`,
    () => `respawn_anchor[charges=${r.int(0, 4)}]`, () => { const pose = r.pick(["standing", "sitting", "running", "star"]);   // waxed or oxidized: plain copper weathers in the lab
      return `${{ standing: "waxed", sitting: "oxidized", running: "waxed_weathered", star: "waxed_oxidized" }[pose]}_copper_golem_statue[copper_golem_pose=${pose}]`; }])();
}
// what a container holds: how many slots, and the items given to it (stack sizes from the game)
const SLOTS = { chest: 27, trapped_chest: 27, barrel: 27, hopper: 5, dropper: 9, dispenser: 9, chiseled_bookshelf: 6, decorated_pot: 1, crafter: 9, furnace: 3, blast_furnace: 3, smoker: 3, brewing_stand: 5 };
const slotsOf = s => { const n = F.parse(s).name; return SLOTS[n] || (/shulker_box$|copper_chest$/.test(n) ? 27 : /_shelf$/.test(n) ? 3 : 0); };
const ITEMS = ["cobblestone", "cobblestone", "iron_ingot", "iron_ingot", "redstone", "oak_sign", "cake", "stick", "red_shulker_box"];
// what a dispenser is given: things it throws, and things it uses on a block in front; nothing that makes an entity or fire
const D_ITEMS = ["cobblestone", "redstone", "stick", "glowstone", "glass_bottle", "honeycomb", "red_shulker_box", "shulker_box", "bucket", "water_bucket", "lava_bucket", "powder_snow_bucket"];
// with crafters, furnaces, brewing stands about: mostly things nothing is made of, so what isn't run seldom starts
const LOOSE = ["stick", "stick", "stick", "cobblestone", "redstone", "oak_sign", "cake", "netherite_ingot"];
const DULL = ["ender_pearl", "ender_pearl", "saddle", "rabbit_foot", "stick", "glass_bottle", "blaze_powder", "bucket", "pumpkin_pie", "written_book"], ROTTING = ["oak_leaves", "bread", "melon_slice", "pumpkin_pie", "cake", "apple"];
const FOR = { brewing_stand: ["glass_bottle", "potion", "blaze_powder"], furnace: ["stick", "saddle", "bucket", "coal", "bamboo", "lava_bucket", "wet_sponge", "raw_iron", "raw_iron", "cod", "cod", "cobblestone", "oak_log"] }; FOR.blast_furnace = FOR.smoker = FOR.furnace;
const COOKED = ["raw_iron", "raw_iron", "iron_ore", "cod", "cod", "cobblestone", "oak_log", "wet_sponge", "saddle"], FUELS = [["coal", 2], ["stick", 1], ["stick", 5], ["bamboo", 9], ["oak_planks", 1], ["lava_bucket", 1], ["bucket", 1]];
function stuff(r, s, items = /^dispenser/.test(s) ? D_ITEMS : ITEMS) {
  const own = HOLDS[F.parse(s).name]; if (own) return own(r, s);
  if (/furnace|smoker/.test(s) && r.p(0.75)) return [[0, r.pick(COOKED), r.int(1, 6)], [1, ...r.pick(FUELS)], [2, r.pick(["iron_ingot", "cooked_cod", "stone", "charcoal", "sponge"]), r.pick([1, 62, 63, 64])]].filter((_, i) => r.p([0.9, 0.85, 0.25][i]));
  const n = slotsOf(s), used = new Set(), out = [];
  for (let i = r.int(1, Math.min(n, r.p(0.3) ? n : 4)); i--;) {
    const slot = r.int(0, n - 1); if (used.has(slot)) continue; used.add(slot);
    const id = r.pick(items), max = F.stack(id);
    out.push([slot, id, r.p(0.25) ? max : r.int(1, max)]);
  }
  for (const t of out) if ((t[0] + t[2]) % 9 === 4) t[1] += "#" + (1 + t[2] % 2);   // now and then a named one, which stacks only with its like
  return out.sort((a, b) => a[0] - b[0]);
}
function face(r, name) {
  const f = r.pick(["floor", "floor", "wall", "wall", "ceiling"]);
  return `${name}[face=${f},facing=${r.pick(H4)}]`;
}
const DISCS = ["music_disc_13", "music_disc_cat", "music_disc_creator_music_box", "music_disc_otherside", "music_disc_pigstep", "stone"];
const BOOKS = r => [r.p(0.8) ? "written_book" : "writable_book", r.pick([1, 2, 5, 15, 16, 40])];
// what's in a block that isn't a plain container, and how one with several uses is used (undefined: a plain click)
const LAID = [[[0, "oak_planks"], [3, "oak_planks"]], [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => [i, "iron_ingot"]), [[4, "oak_log"]], [[2, "paper"], [6, "gunpowder"]], [[1, "paper"], [6, "gunpowder"], [7, "gunpowder"]],
  [[0, "milk_bucket"], [1, "milk_bucket"], [2, "milk_bucket"], [3, "sugar"], [4, "egg"], [5, "sugar"], [6, "wheat"], [7, "wheat"], [8, "wheat"]], [[1, "shulker_box(0.stone.3)"], [2, "red_dye"]], [[4, "iron_block"]], [[0, "honey_bottle"], [1, "honey_bottle"], [3, "honey_bottle"], [4, "honey_bottle"]]];
const HOLDS = {
  crafter: r => { const often = r.pick([1, 3, 16]); if (r.p(0.65)) return r.pick(LAID).map(([i, id]) => [i, id, Math.min(F.stack(id.replace(/\(.*/, "")), often)]);
    const on = new Set(Array.from({ length: r.int(1, 5) }, () => r.int(0, 8))); return [...on].sort().map(i => { const id = r.pick([...DULL, "oak_planks", "iron_ingot", "redstone"]); return [i, id, r.int(1, F.stack(id))]; }); },
  lectern: (r, s) => { if (!/has_book=true/.test(s)) return null; const [id, n] = BOOKS(r); return [[r.int(0, n - 1), id, n]]; },
  jukebox: r => r.p(0.3) ? [[0, r.pick(DISCS), 1]] : null,
  chiseled_bookshelf: (r, s) => { const p = F.parse(s).props, l = [0, 1, 2, 3, 4, 5].filter(i => p[`slot_${i}_occupied`] === "true").map(i => [i, r.pick(TOMES), 1]); return l.length ? l : null; },
};
const TOMES = ["book", "written_book", "enchanted_book", "writable_book", "knowledge_book"], nameOf = s => F.parse(s).name;
const HOW = {
  lectern: r => r.pick([undefined, undefined, undefined, String(r.int(0, 20)), "take", BOOKS(r).join(":")]),
  jukebox: r => r.pick([undefined, r.pick(DISCS)]),
  chiseled_bookshelf: r => r.int(0, 5) + (r.p(0.6) ? ":" + r.pick([...TOMES, "stone"]) : ""),
  decorated_pot: r => r.pick([undefined, ...ITEMS]),
  crafter: r => String(r.int(0, 8)),
};
const shelfHow = r => r.int(0, 2) + (r.p(0.6) ? ":" + r.pick(ITEMS) : "");
const howTo = s => HOW[nameOf(s)] || (/_shelf$/.test(nameOf(s)) ? shelfHow : null);
const USABLE = /^(daylight_detector|lectern|jukebox|chiseled_bookshelf|decorated_pot|crafter|oak_shelf|warped_shelf|lever|stone_button|oak_button|repeater|comparator|oak_door|oak_trapdoor|note_block|oak_fence_gate|spruce_fence_gate)\b|^tripwire(\[|$)/;

function rng(seed) {
  const f = mulberry32(seed * 2654435761 >>> 0);
  const r = { f, p: q => f() < q, int: (a, b) => a + Math.floor(f() * (b - a + 1)), pick: a => a[Math.floor(f() * a.length)],
    weighted: list => { let t = list.reduce((s, k) => s + k.w, 0) * f(); for (const k of list) if ((t -= k.w) < 0) return k; return list[list.length - 1]; } };
  return r;
}

// what a block needs around it to stay, as [x, y, z, face bit, which mask] (the block there must have that face)
function needs(s, x, y, z) {
  const { name, props: p } = F.parse(s), below = (m = "sturdy") => [[x, y - 1, z, BIT.up, m]];
  if (name === "redstone_wire") return below();
  if (name === "redstone_torch") return below("center");
  if (name === "repeater" || name === "comparator" || /rail$/.test(name)) return below("rigid");
  if (name === "redstone_wall_torch" || name === "tripwire_hook") { const d = DIRS[p.facing]; return [[x - d[0], y, z - d[2], BIT[p.facing], "sturdy"]]; }
  if (/(lever|_button)$/.test(name)) {
    if (p.face === "floor") return below();
    if (p.face === "ceiling") return [[x, y + 1, z, BIT.down, "sturdy"]];
    const d = DIRS[p.facing]; return [[x - d[0], y, z - d[2], BIT[p.facing], "sturdy"]];
  }
  if (/_door$/.test(name)) return p.half === "lower" ? below() : [];
  return [];
}
const key = (x, y, z) => x + "," + y + "," + z;

function circuit(seed, opts = {}) {
  const r = rng(seed);
  const allow = opts.kinds || KINDS.filter(k => !k.later && !k.items && !k.pistons && !k.things && !k.makers && !k.rails && !k.falls && !k.flows && !k.looks && !k.sky && !k.loose && !k.sculk && !k.wires).map(k => k.name), kinds = KINDS.filter(k => allow.includes(k.name));
  const has = n => allow.includes(n);
  const W = r.int(3, 7), L = r.int(3, 7), levels = r.int(1, 3), H = 1 + 2 * levels;
  const g = new Map(), inside = (x, y, z) => x >= 0 && x < W && z >= 0 && z < L && y >= 0 && y < H;
  const get = (x, y, z) => g.get(key(x, y, z)) || "air";
  const set = (x, y, z, s, force) => { if (!inside(x, y, z) || (!force && g.has(key(x, y, z)))) return false; g.set(key(x, y, z), s); return true; };
  const solid = () => r.p(0.85) ? "stone" : "glass";
  // the floor, now and then glass or a top slab
  for (let x = 0; x < W; x++) for (let z = 0; z < L; z++) set(x, 0, z, r.p(0.85) ? "stone" : r.p(0.5) ? "glass" : "stone_slab[type=top]");
  const spot = () => [r.int(0, W - 1), r.int(1, H - 1), r.int(0, L - 1)];
  const step = (p, d, n = 1) => [p[0] + DIRS[d][0] * n, p[1], p[2] + DIRS[d][2] * n];
  const under = (x, y, z) => { if (y > 1 && get(x, y - 1, z) === "air") set(x, y - 1, z, solid()); };
  const onTop = (x, y, z, s) => { under(x, y, z); return set(x, y, z, s); };
  const given = new Map(), keep = new Set(), want = [], frames = [];   // frames: [x, y, z, state, items], beside what stands there
  const hang = (p, d, s = KINDS.find(k => k.name === "item_frame").state(r)) => {
    s = s.replace(/facing=\w+/, "facing=" + d);
    if (inside(...p) && !frames.some(f => key(...f) === key(...p) && f[3].includes("facing=" + d))) frames.push([...p, s, r.p(0.85) ? [[0, r.pick(ITEMS), 1]] : []]);
  };
  // hand-shaped motifs
  const motifs = [
    () => { const d = r.pick(H4); let p = spot(); for (let i = r.int(2, 6); i--; p = step(p, d)) onTop(...p, "redstone_wire"); },                          // a line of dust
    () => { const d = r.pick(H4), p = spot(); set(...p, solid()); onTop(...step(p, OPP[d]), "redstone_wire");                                               // a torch inverter
      if (r.p(0.5)) set(...step(p, d), `redstone_wall_torch[facing=${d}]`); else set(p[0], p[1] + 1, p[2], "redstone_torch"); },
    () => { const d = r.pick(H4); let p = spot(); for (let i = r.int(2, 5); i--; p = step(p, d)) onTop(...p, i % 2 ? `repeater[facing=${OPP[d]},delay=${r.int(1, 4)}]` : "redstone_wire"); },
    () => { const [x, y, z] = spot(), w = r.int(2, 3);                                                                                                        // a repeater ring
      const ring = [[0, 0, `repeater[facing=west,delay=${r.int(1, 4)}]`], [w, 0, "redstone_wire"], [w, 1, "redstone_wire"], [0, 1, "redstone_wire"], [-1, 0, "redstone_wire"], [-1, 1, `repeater[facing=east,delay=${r.int(1, 4)}]`]];
      for (const [a, b, s] of ring) onTop(x + a, y, z + b, s); for (let a = 1; a < w; a++) { onTop(x + a, y, z, "redstone_wire"); onTop(x + a, y, z + 1, "redstone_wire"); } },
    () => { const d = r.pick(H4), p = spot(), t = step(p, d), top = [t[0], t[1] + 1, t[2]];                                                                  // a torch that burns out
      set(...p, solid()); set(...t, `redstone_wall_torch[facing=${d}]`); set(...top, "stone"); set(p[0], p[1] + 1, p[2], "redstone_wire"); },
    () => { const [x, y, z] = spot(); for (let i = 0; y + i < H; i += 2) { set(x, y + i, z, solid()); set(x, y + i + 1, z, "redstone_torch"); } },            // a torch tower
    () => { const d = r.pick(H4); let p = spot(); p[1] = 1;                                                                                                   // a dust staircase
      for (let i = 0; i < 4 && p[1] < H; i++, p = step(p, d), p[1]++) { for (let y = 1; y < p[1]; y++) set(p[0], y, p[2], "stone"); set(...p, "redstone_wire"); } },
    () => { const d = r.pick(H4); let p = spot(); for (let i = r.int(2, 4); i--; p = step(p, d)) set(...p, "redstone_lamp"); },                              // a lamp row
    () => { const d = r.pick(H4), p = spot(), side = r.pick(H4.filter(e => e !== d && e !== OPP[d]));                                                        // a locked repeater
      onTop(...p, `repeater[facing=${d}]`); onTop(...step(p, side), `repeater[facing=${side}]`); onTop(...step(step(p, side), side), "redstone_wire"); },
    () => { const p = spot(); set(...p, "redstone_lamp"); const d = r.pick(H4); set(...step(p, d), r.p(0.5) ? "redstone_block" : `lever[face=wall,facing=${d}]`); },
  ];
  // with containers: hoppers into chests read by comparators, a hopper clock, a double chest, a dropper fed and fired
  const pipe = d => `hopper[facing=${d}]`;
  if (has("hopper")) motifs.push(
    () => { const d = r.pick(H4); let p = spot(); set(p[0], p[1] + 1, p[2], "chest");                                                                       // a chest, hoppers and a barrel, a comparator on it
      for (let i = r.int(1, 3); i--; p = step(p, d)) set(...p, pipe(d)); set(...p, "barrel"); onTop(...step(p, d), `comparator[facing=${OPP[d]}]`); },
    () => { const d = r.pick(H4), p = spot(), q = step(p, d), side = r.pick(H4.filter(e => e !== d && e !== OPP[d]));                                       // a hopper clock
      set(...p, pipe(d)); set(...q, pipe(OPP[d])); onTop(...step(p, side), `comparator[facing=${OPP[side]}]`); onTop(...step(step(p, side), side), "redstone_wire");
      onTop(...step(q, side), `comparator[facing=${OPP[side]}]`); },
    () => { const p = spot(); set(p[0], p[1] + 1, p[2], pipe("down")); set(...p, pipe(r.pick(H4))); });                                                      // a hopper fed from one above
  if (has("chest")) motifs.push(
    () => { const f = r.pick(H4), p = spot(), cw = { north: "east", east: "south", south: "west", west: "north" }[f], q = step(p, cw);                      // a double chest
      set(...p, `chest[facing=${f},type=left]`); set(...q, `chest[facing=${f},type=right]`); onTop(...step(p, f), `comparator[facing=${OPP[f]}]`); });
  if (has("dropper")) motifs.push(
    () => { const d = r.pick([...H4, "down"]), p = spot(); set(...p, `dropper[facing=${d}]`);                                                               // a dropper into a container, fired by hand
      set(...(d === "down" ? [p[0], p[1] - 1, p[2]] : step(p, d)), r.pick(["chest", "barrel", "hopper[facing=down]", "dropper[facing=up]"]));
      set(p[0], p[1] + 1, p[2], r.pick(["lever[face=floor,facing=north]", "stone_button[face=floor,facing=north]"])); want.push([p[0], p[1] + 1, p[2]]); });
  if (has("dispenser")) motifs.push(motifs[motifs.length - 1], motifs[motifs.length - 1]);
  if (has("reads")) motifs.push(
    () => { const d = r.pick(H4), p = spot(), q = step(p, d); set(...p, readable(r));                                                                    // a comparator reading one, now and then through a block
      const c = r.p(0.4) && set(...q, solid()) ? step(q, d) : q; onTop(...c, `comparator[facing=${OPP[d]}]`); onTop(...step(c, d), "redstone_wire"); });
  if (has("item_frame")) { const m =
    () => { const d = r.pick(H4), p = spot(), q = step(p, d); hang(p, OPP[d]); set(...q, r.p(0.8) ? "stone" : solid());                                   // a comparator reading a frame through its block
      onTop(...step(q, d), `comparator[facing=${OPP[d]}]`); onTop(...step(q, d, 2), "redstone_wire"); if (r.p(0.2)) set(...p, r.pick(["redstone_wire", "stone_slab", "glass"])); };
    motifs.push(m, m, m); }
  const readBy = s => () => { const d = r.pick(H4), p = spot(), q = step(p, d); set(...p, s(r)); want.push(p);                                            // one read by a comparator, now and then through a block
    const c = r.p(0.3) && set(...q, solid()) ? step(q, d) : q; onTop(...c, `comparator[facing=${OPP[d]}]`); onTop(...step(c, d), "redstone_wire"); return p; };
  if (has("sculk_sensor")) { const src = () => r.pick(["lever[face=floor]", "stone_button[face=floor]", "note_block", `oak_trapdoor[facing=${r.pick(H4)}]`, "lever[face=floor]"]), ear = () => r.p(0.6) ? "sculk_sensor" : `calibrated_sculk_sensor[facing=${r.pick(H4)}]`;
    motifs.push(...Array(3).fill(() => { const a = spot(), b = spot(); if (onTop(...a, src())) want.push(a); if (onTop(...b, ear()) && r.p(0.7)) { const q = step(b, r.pick(H4)); onTop(...q, r.pick(["redstone_wire", "redstone_lamp", "amethyst_block", "white_wool"])); } }),   // one hears the other
      () => { const d = r.pick(H4), p = spot(), q = step(p, d); onTop(...p, `calibrated_sculk_sensor[facing=${OPP[d]}]`); onTop(...q, r.pick(["redstone_wire", "redstone_wire", "redstone_block", "stone", `comparator[facing=${d}]`]));   // one with a signal at its back
        const l = step(q, d); if (onTop(...l, r.pick(["lever[face=floor]", "redstone_wire", "lectern"]))) want.push(l); const a = spot(); if (onTop(...a, src())) want.push(a); },
      () => { const d = r.pick(H4), p = spot(); set(...p, ear()); onTop(...step(p, d), `comparator[facing=${OPP[d]}]`); onTop(...step(p, d, 2), "redstone_wire"); const a = spot(); if (onTop(...a, src())) want.push(a); }); }
  if (has("lectern")) { const m = readBy(KINDS.find(k => k.name === "lectern").state); motifs.push(m, () => { const p = m(); under(...p); const d = r.pick(H4); onTop(...step([p[0], p[1] - 1, p[2]], d), "redstone_wire"); }); }
  if (has("jukebox")) { const m = readBy(() => "jukebox"); motifs.push(m,
    () => { const p = m(); set(p[0], p[1] + 1, p[2], r.pick(["chest", "chest", "trapped_chest", "hopper[facing=down]", "barrel"])); if (r.p(0.4)) set(p[0], p[1] - 1, p[2], `hopper[facing=${r.pick([...H4, "down"])}]`); }); }
  for (const n of ["chiseled_bookshelf", "decorated_pot", "copper_chest"]) if (has(n)) { const m = readBy(KINDS.find(k => k.name === n).state); motifs.push(m,
    () => { const p = m(); if (set(p[0], p[1] + 1, p[2], r.pick(["hopper[facing=down]", "hopper[facing=down]", "dropper[facing=down]"]))) given.set(key(p[0], p[1] + 1, p[2]), [[0, r.pick(["stone", "book"]), r.int(1, 9)], [1, "enchanted_book", 1], [3, r.pick(ITEMS), 1]]);
      if (r.p(0.5)) set(p[0], p[1] - 1, p[2], `hopper[facing=${r.pick([...H4, "down"])}]`); }); }
  if (has("copper_chest")) motifs.push(
    () => { const f = r.pick(H4), p = spot(), cw = { north: "east", east: "south", south: "west", west: "north" }[f], q = step(p, cw), c = r.pick(COPPER);
      set(...p, `${c}[facing=${f},type=left]`); set(...q, `${r.p(0.7) ? c : r.pick(COPPER)}[facing=${f},type=right]`); onTop(...step(p, f), `comparator[facing=${OPP[f]}]`); });
  for (const n of ["crafter", "furnace", "brewing_stand", "composter"]) if (has(n)) { const m = readBy(KINDS.find(k => k.name === n).state), what = () => n === "composter" && r.p(0.7) ? ROTTING : FOR[n] || DULL;
    const fed = () => { const p = m(), from = r.pick(["up", "up", ...H4]), d = DIRS6[from], q = [p[0] + d[0], p[1] + d[1], p[2] + d[2]];                     // read, fed from above or a side, emptied below, a signal beside it
      const s = `${r.pick(["hopper", "hopper", "dropper"])}[facing=${OPP[from]}]`; if (set(...q, s)) given.set(key(...q), stuff(r, s, r.p(0.8) ? what() : DULL));
      if (r.p(0.6)) set(p[0], p[1] - 1, p[2], `hopper[facing=${r.pick([...H4, "down"])}]`); if (r.p(0.5)) { const l = step(p, r.pick(H4)); if (onTop(...l, r.pick(["lever[face=floor]", "stone_button[face=floor]", "redstone_wire"]))) want.push(l); } return p; };
    motifs.push(m, fed, fed); }
  if (has("tripwire_hook")) { const line = () => { const d = r.pick(H4), n = r.int(1, 5), p = spot(), q = step(p, d, n + 1);                              // string between two hooks, something at the block behind one
    set(...step(p, d, -1), "stone", true); set(...step(q, d), "stone", true); set(...p, `tripwire_hook[facing=${d}]`, true); set(...q, `tripwire_hook[facing=${OPP[d]}]`, true);
    for (let i = 1; i <= n; i++) { set(...step(p, d, i), r.p(0.95) ? "tripwire" : "stone", r.p(0.9)); want.push(step(p, d, i)); }
    const b = step(p, d, r.p(0.7) ? -2 : 1); if (r.p(0.6)) set(b[0], b[1] - 1, b[2], "stone"); set(...b, r.pick(["redstone_wire", "redstone_lamp", `observer[facing=${d}]`, `repeater[facing=${d}]`, "sticky_piston[facing=up]"])); };
    motifs.push(line, line, line); }
  if (has("powered_rail")) { const line = () => { const d = r.pick(H4), n = r.pick(["powered_rail", "powered_rail", "activator_rail"]), w = /north|south/.test(d) ? "north_south" : "east_west"; let p = spot(); const from = p;   // a line of rails, now and then climbing, with power at one end
      for (let i = r.int(2, 6); i--; p = step(p, d)) { const up = r.p(0.12); onTop(...p, `${r.p(0.93) ? n : r.pick(["rail", "detector_rail", "activator_rail"])}[shape=${up ? "ascending_" + d : w}]`); if (up) { set(...step(p, d), "stone"); p = [p[0], p[1] + 1, p[2]]; } }
      const l = step(from, r.pick(H4)); if (onTop(...l, r.pick(["lever[face=floor]", "lever[face=floor]", "stone_button[face=floor]", "redstone_wire"]))) want.push(l); };
    motifs.push(line, line, line); }
  if (has("shelf")) { const row = () => { const d = r.pick(["east", "south"]), f = r.pick(H4.filter(e => e !== d && e !== OPP[d])); let p = spot();                    // a row of shelves with dust or a comparator behind, now and then a lever or power on one
      const from = p, n = r.int(2, 7), dust = r.p(0.7), lit = r.p(0.4);
      for (let i = n; i--; p = step(p, d)) {
        if (set(...p, `${r.pick(["oak", "warped"])}_shelf[facing=${r.p(0.93) ? f : r.pick(H4)}]`)) want.push(p);
        const back = step(p, OPP[f]), up = [p[0], p[1] + 1, p[2]], down = [p[0], p[1] - 1, p[2]];
        if (r.p(0.25)) onTop(...back, `comparator[facing=${f}]`); else if (r.p(0.5)) { if (onTop(...back, r.pick(["lever[face=floor]", "lever[face=floor]", "stone_button[face=floor]", "redstone_torch", `repeater[facing=${OPP[f]}]`]))) want.push(back, back); } else if (dust) onTop(...back, "redstone_wire");
        if (r.p(lit ? 0.8 : 0.3)) set(...up, lit ? "redstone_block" : r.pick(["redstone_block", "redstone_lamp", "lever[face=wall,facing=" + f + "]"])); if (r.p(0.15)) set(...down, "redstone_torch");
      }
      const l = step(from, OPP[f]), q = step(l, OPP[d]); if (dust && onTop(...q, "lever[face=floor]")) want.push(q); };
    motifs.push(row, row, row); }
  // pistons: with blocks ahead and something to power them, a clock, slime, an observer between two, power from above
  if (has("piston")) {
    const go = (p, d, n = 1) => [p[0] + DIRS6[d][0] * n, p[1] + DIRS6[d][1] * n, p[2] + DIRS6[d][2] * n];
    const pist = d => `${has("sticky_piston") && r.p(0.5) ? "sticky_" : ""}piston[facing=${d}]`;
    const load = () => r.pick(["stone", "stone", "stone", "redstone_block", "redstone_lamp", "glass", "target", has("slime_block") ? "slime_block" : "stone", has("honey_block") ? "honey_block" : "stone",
      has("observer") ? `observer[facing=${r.pick(H6)}]` : "stone", "white_glazed_terracotta", "note_block"]);
    const power = p => { const q = go(p, r.pick(H6));
      if (r.p(0.6)) { if (onTop(...q, `${r.pick(["lever", "lever", "stone_button"])}[face=floor,facing=north]`)) want.push(q); } else set(...q, r.pick(["redstone_block", "redstone_torch", "redstone_wire"])); };
    const own = [
      () => { const d = r.pick(H6), p = spot(); set(...p, pist(d)); for (let i = 1, n = r.int(0, 4); i <= n; i++) set(...go(p, d, i), load()); power(p); },
      () => { const d = r.pick(H4), p = spot(), side = r.pick(H4.filter(e => e !== d && e !== OPP[d]));                                                     // two sticky pistons and a redstone block
        set(...p, `sticky_piston[facing=${d}]`); set(...go(p, d), "redstone_block"); set(...go(p, d, 3), `sticky_piston[facing=${OPP[d]}]`);
        for (let i = 0; i <= 3; i++) if (r.p(0.9)) onTop(...go(go(p, d, i), side), "redstone_wire"); },
      () => { const d = r.pick(H6), p = spot(); set(...p, `sticky_piston[facing=${d}]`); let q = go(p, d);                                                  // slime with blocks on it
        for (let i = r.int(1, 3); i--; q = go(q, d)) { set(...q, r.p(0.8) ? "slime_block" : "honey_block"); for (const e of H6) if (r.p(0.3)) set(...go(q, e), load()); }
        power(p); },
      () => { const d = r.pick(H6), p = spot(), e = r.pick(H6.filter(x => x !== d && x !== OPP[d])), q = go(p, d);                                         // an observer watching what one piston moves, into another
        set(...p, pist(d)); if (r.p(0.6)) set(...q, load()); set(...go(q, e), `observer[facing=${OPP[e]}]`); set(...go(q, e, 2), pist(r.pick(H6))); power(p); },
      () => { const d = r.pick(H6), p = spot(), e = r.pick(H4); set(...p, pist(d)); if (r.p(0.7)) set(...go(p, d), load());                                // powered only through the place above it
        set(...go([p[0], p[1] + 1, p[2]], r.pick(["up", e])), r.pick(["redstone_block", "redstone_torch", "lever[face=floor,facing=north]"])); if (r.p(0.5)) power(p); },
      () => { const d = r.pick(H4), p = spot(), q = go(p, d); set(...p, pist(d)); set(...q, "stone");                                                      // things standing on and hanging off a pushed block
        set(q[0], q[1] + 1, q[2], r.pick(["redstone_wire", "redstone_torch", "repeater[facing=north]", "lever[face=floor,facing=north]"]));
        const e = r.pick(H4.filter(x => x !== d && x !== OPP[d])); set(...go(q, e), `redstone_wall_torch[facing=${e}]`); power(p); },
    ];
    motifs.push(...own, ...own);
  }
  // a dispenser fired by hand at what its item works on; `given` holds what it has, `keep` the places no put may empty
  if (has("dispenser")) motifs.push(
    () => { let d, p, f;
      for (let tries = 0; ; tries++) {
        if (tries === 8) return;
        d = r.pick([...H4, "down"]); p = spot(); p[1] = Math.min(p[1], H - 2); f = d === "down" ? [p[0], p[1] - 1, p[2]] : step(p, d);
        if (inside(...f) && !g.has(key(...f)) && !g.has(key(p[0], p[1] + 1, p[2])) && set(...p, `dispenser[facing=${d}]`)) break;
      }
      const [front, item] = r.pick([
        [`respawn_anchor[charges=${r.int(0, 4)}]`, "glowstone"], [`${r.pick(["beehive", "bee_nest"])}[honey_level=${r.p(0.7) ? 5 : r.int(0, 4)}]`, "glass_bottle"],
        [r.pick(["copper_bulb", "exposed_copper_bulb", "copper_bulb[lit=true]", "waxed_copper_bulb"]), "honeycomb"],
        [r.pick(["candle_cake", "red_candle_cake", `candle[candles=${r.int(1, 4)}]`, "candle_cake[lit=true]"]), "flint_and_steel"], [null, r.pick(["red_shulker_box", "shulker_box"])]]);
      if (front) set(...f, front); else g.delete(key(...f));
      const n = F.stack(item), out = [[r.int(0, 8), item, Math.min(n, r.int(1, 4))]];
      if (r.p(0.4)) out.push([(out[0][0] + 1 + r.int(0, 7)) % 9, r.pick(D_ITEMS), 1]);
      given.set(key(...p), out.sort((a, b) => a[0] - b[0]));
      if (item === "flint_and_steel") { keep.add(key(...f)); keep.add(key(f[0], f[1] - 1, f[2])); under(...f); }
      set(p[0], p[1] + 1, p[2], r.pick(["lever[face=floor,facing=north]", "stone_button[face=floor,facing=north]"])); });
  // a network of dust from one source, branching, up and down steps, with things at its ends
  if (has("wires")) { const tree = () => {
    const p = spot(), src = r.pick(["lever[face=floor,facing=north]", "stone_button[face=floor,facing=north]", "redstone_block", "redstone_torch"]), heads = [p];
    if (onTop(...p, src) && !/block|torch/.test(src)) want.push(p);
    for (let i = r.int(4, 12); i--;) {
      const h = r.pick(heads), up = r.p(0.25) ? r.pick([1, -1]) : 0, q = step(h, r.pick(H4)); q[1] += up;
      if (q[1] < 1 || !inside(...q)) continue;
      if (up > 0) set(q[0], q[1] - 1, q[2], r.p(0.8) ? "stone" : "glass");
      if (onTop(...q, "redstone_wire")) heads.push(q);
    }
    for (let i = r.int(1, 4); i--;) { const q = step(r.pick(heads), r.pick(H4)); q[1] += r.pick([0, 0, 1, -1]); set(...q, r.pick([`piston[facing=${r.pick(H6)}]`, `sticky_piston[facing=${r.pick(H6)}]`, `oak_trapdoor[facing=${r.pick(H4)}]`,
      "redstone_lamp", "note_block", `observer[facing=${r.pick(H6)}]`, `repeater[facing=${r.pick(H4)}]`, `comparator[facing=${r.pick(H4)}]`, `oak_door[facing=${r.pick(H4)},half=lower]`, "stone"])); }
  }; motifs.push(tree, tree, tree, tree); }
  for (let i = r.int(1, has("hopper") ? 5 : 4); i--;) r.pick(motifs)();
  // plain random filling
  const fill = Math.round(W * L * (H - 1) * (0.15 + 0.25 * r.f()));
  for (let i = 0; i < fill; i++) {
    const k = r.weighted(kinds), p = spot(), s = k.state(r);
    if (k.name === "door") { const lower = s.replace("]", ",half=lower]"), upper = s.replace("]", ",half=upper]"); if (get(...p) === "air" && get(p[0], p[1] + 1, p[2]) === "air" && inside(p[0], p[1] + 1, p[2])) { under(...p); set(...p, lower); set(p[0], p[1] + 1, p[2], upper); } continue; }
    if (!set(...p, s)) continue;
    // give it something to stand on now and then
    for (const [x, y, z] of needs(s, ...p)) if (get(x, y, z) === "air" && r.p(0.7)) set(x, y, z, r.p(0.8) ? solid() : "stone_slab[type=top]");
  }
  // a roof over it all, with holes
  if (has("roof") && r.p(0.6)) { const y = r.p(0.6) ? H - 1 : r.int(2, H - 1), holes = r.pick([0, 0.05, 0.2]), k = KINDS.find(k => k.name === "roof"); for (let x = 0; x < W; x++) for (let z = 0; z < L; z++) if (!r.p(holes)) set(x, y, z, r.p(0.7) ? "stone" : k.state(r)); }
  const skies = () => [r.p(0.7) ? r.pick([r.int(10500, 14000), r.int(21500, 23999), r.int(0, 1500)]) : r.int(0, 23999), r.pick(["clear", "clear", "rain", "thunder"])], sky = has("roof") ? skies() : null;
  settle(g);
  // frames hung on what's there, some where they can't stay
  if (has("item_frame")) for (let i = r.int(0, 4); i--;) { const s = KINDS.find(k => k.name === "item_frame").state(r), d = /facing=(\w+)/.exec(s)[1], p = spot(), o = OPP[d], b = [p[0] + DIRS6[o][0], p[1] + DIRS6[o][1], p[2] + DIRS6[o][2]];
    if (r.p(0.2) || (get(...b) !== "air" && get(...p) === "air")) hang(p, d, s); }
  // how dust is given: as a dot, as a cross, or left to the game (wake or put)
  const mode = r.pick(["raw", "raw", "wake", "put"]), cross = r.p(0.5);
  if (mode === "raw") for (const [k, s] of g) {
    if (s === "redstone_wire" && (cross ? r.p(0.8) : r.p(0.2))) g.set(k, "redstone_wire[north=side,south=side,east=side,west=side]");
    else if (/^repeater/.test(s) && r.p(0.15)) g.set(k, s.replace("]", ",powered=true]"));
  }
  // where it stands: the dust's update order depends on the place
  const ox = r.int(-200, 200), oy = r.int(0, 120 - H), oz = r.int(-200, 200);
  // put: blocks that hold others first, then the rest in a random order
  let cells = [...g].map(([k, s]) => [...k.split(",").map(Number), s]);
  const holds = c => needs(c[3], c[0], c[1], c[2]).length === 0 && !/_door/.test(c[3]);
  cells.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]);
  if (mode === "put") { const a = cells.filter(holds), b = cells.filter(c => !holds(c)); shuffle(r, b); cells = [...a, ...b.sort((p, q) => /_door/.test(p[3]) && /_door/.test(q[3]) ? p[1] - q[1] : 0)]; }
  const blocks = cells.map(c => { const b = [c[0] + ox, c[1] + oy, c[2] + oz, c[3]]; const k = key(c[0], c[1], c[2]); if (given.has(k) && g.get(k) === c[3]) b.push(given.get(k)); else if (HOLDS[F.parse(c[3]).name] || slotsOf(c[3]) && r.p(0.7)) { const h = stuff(r, c[3], has("jukebox") && !/^dispenser/.test(c[3]) && r.p(0.4) ? [...DISCS, ...ITEMS] : has("crafter") && !/^dispenser/.test(c[3]) && r.p(0.9) ? FOR[nameOf(c[3])] || DULL : undefined); if (h) b.push(h); } return b; });
  for (const f of frames) blocks.push([f[0] + ox, f[1] + oy, f[2] + oz, f[3], f[4]]);
  // what is done to it
  const steps = [], long = r.p(0.08), hung = has("item_frame") ? frames.filter(f => settledFrame(get, f)) : []; let total = 0;
  const cooks = cells.some(c => /furnace|smoker/.test(c[3])) && r.p(0.7), most = cooks ? 600 : 120;   // long enough for something to be done
  // the steps follow what stands where: a put replaces a block, and what it leaves without a hold falls
  const usable = () => [...g].filter(([, s]) => USABLE.test(s)).map(([k]) => k.split(",").map(Number));
  for (let i = r.int(3, 10); i--;) {
    // some items let fall, still or thrown
    if (has("dropped") && r.p(0.4)) {
      for (let n = r.int(1, 4); n--;) { const id = r.pick(LOOSE); steps.push({ drop: [ox + r.f() * W, oy + r.f() * (H - 1) + 1, oz + r.f() * L, ...[0, 1, 2].map(() => r.p(0.4) ? 0 : (r.f() - 0.5) * 0.8), id, r.p(0.2) ? F.stack(id) : r.int(1, Math.min(9, F.stack(id)))].map(v => typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v) }); }
      const n = r.int(1, 60); steps.push({ tick: n }); total += n; continue;
    }
    if (sky && r.p(0.12)) { steps.push({ sky: [...skies(), r.p(0.5)] }, { tick: r.int(20, 130) }); continue; }
    const u = usable();
    const w = want.filter(c => USABLE.test(g.get(key(...c)) || ""));
    if (hung.length && r.p(0.35)) { const f = r.pick(hung), d = /facing=(\w+)/.exec(f[3])[1]; steps.push({ use: [f[0] + ox, f[1] + oy, f[2] + oz, d + (r.p(0.5) ? ":" + r.pick(ITEMS) : "")] }); }
    else if (u.length && r.p(0.65)) { const c = w.length && r.p(0.5) ? r.pick(w) : r.pick(u); const how = howTo(g.get(key(...c))), w1 = how && how(r); steps.push({ use: [c[0] + ox, c[1] + oy, c[2] + oz, ...(w1 === undefined ? [] : [w1])] }); }
    else {
      const p = spot(), b = r.pick(has("wires") ? ["redstone_block", "redstone_wire", "stone", "air"] : ["redstone_block", "redstone_block", "stone", "air"]);
      if (keep.has(key(...p))) continue;
      steps.push({ put: [p[0] + ox, p[1] + oy, p[2] + oz, b] });
      if (b === "air") g.delete(key(...p)); else g.set(key(...p), b);
      settle(g);
      // a frame there or on it falls at its next look, and can't be used after
      for (let j = hung.length - 1; j >= 0; j--) if (key(...hung[j]) === key(...p) || !settledFrame(get, hung[j])) hung.splice(j, 1);
    }
    const n = Math.min(r.int(1, cooks ? 160 : 40), Math.max(1, most - total)); steps.push({ tick: n }); total += n;
  }
  // a long wait, then something changes: a burnt-out torch lights again only when a neighbour changes
  if (long) { const p = spot(); steps.push({ tick: r.int(200, 260) }, { put: [p[0] + ox, p[1] + oy, p[2] + oz, r.pick(["stone", "glass", "air"])] }, { tick: 20 }); }
  return { seed, rand: seed, mode, ...(sky ? { sky } : null), blocks, steps };
}
// has a frame a block to hang on still, and nothing solid in its place
function settledFrame(get, f) {
  const d = OPP[/facing=(\w+)/.exec(f[3])[1]], s = get(f[0] + DIRS6[d][0], f[1] + DIRS6[d][1], f[2] + DIRS6[d][2]);
  return s !== "air" && !!F.facts(F.parse(s)).firm && get(f[0], f[1], f[2]) === "air";
}
// take away what can't stay where it is, until nothing changes; a door or trapdoor holds nothing, as it opens (g: Map "x,y,z" → state)
function settle(g) {
  const get = (x, y, z) => g.get(key(x, y, z)) || "air";
  for (let changed = true; changed;) {
    changed = false;
    for (const [k, s] of [...g]) {
      const [x, y, z] = k.split(",").map(Number);
      const ok = needs(s, x, y, z).every(([a, b, c, bit, m]) => { const t = get(a, b, c); return t !== "air" && !/door/.test(t) && (F.facts(F.parse(t))[m] & bit); });
      const door = !/_door/.test(s) || (() => { const half = F.parse(s).props.half, o = get(x, half === "lower" ? y + 1 : y - 1, z); return /_door/.test(o) && F.parse(o).name === F.parse(s).name; })();
      if (!ok || !door) { g.delete(k); changed = true; }
    }
  }
}
function shuffle(r, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r.f() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// something was made or done that isn't run: from there on the two may differ
const caught = core => core.unmade.size + core.unrun.size > 0;

// cut a script down while it still fails; never moves it
async function shrink(script, fails, log = () => {}) {
  let s = JSON.parse(JSON.stringify(script)), tries = 0;
  const attempt = async t => { tries++; try { if (await fails(t)) { s = t; return true; } } catch {} return false; };
  for (let progress = true; progress;) {
    progress = false;
    // blocks: halves, quarters... then one at a time
    for (let n = Math.ceil(s.blocks.length / 2); n >= 1; n = n === 1 ? 0 : Math.ceil(n / 2))
      for (let i = 0; i < s.blocks.length;) {
        const t = { ...s, blocks: [...s.blocks.slice(0, i), ...s.blocks.slice(i + n)] };
        if (s.blocks.length > n && await attempt(t)) progress = true; else i += n;
      }
    // steps, from the end
    for (let i = s.steps.length - 1; i >= 0; i--) if (await attempt({ ...s, steps: s.steps.filter((_, j) => j !== i) })) progress = true;
    // fewer ticks
    for (let i = 0; i < s.steps.length; i++) {
      const n = s.steps[i].tick; if (!n) continue;
      for (const m of [1, Math.floor(n / 2), n - 1]) if (m >= 1 && m < s.steps[i].tick) {
        const steps = s.steps.slice(); steps[i] = { tick: m };
        if (await attempt({ ...s, steps })) { progress = true; break; }
      }
    }
    // fewer items: none in a container, or only its first stack
    for (let i = 0; i < s.blocks.length; i++) if (s.blocks[i][4]) for (const t of [null, s.blocks[i][4].slice(0, 1)]) if (!t || s.blocks[i][4].length > 1) {
      const blocks = s.blocks.slice(); blocks[i] = t ? [...blocks[i].slice(0, 4), t] : blocks[i].slice(0, 4);
      if (await attempt({ ...s, blocks })) { progress = true; break; }
    }
    // simpler blocks: plain stone, or the bare block with its default state
    for (let i = 0; i < s.blocks.length; i++) {
      const b = s.blocks[i]; if (/item_frame/.test(b[3])) continue;
      const bare = F.parse(b[3]).name;
      for (const t of ["stone", bare]) if (t !== b[3] && F.canon(t) !== F.canon(b[3]) && !(t === "stone" && bare === "stone")) {
        const blocks = s.blocks.slice(); blocks[i] = [b[0], b[1], b[2], t];
        if (await attempt({ ...s, blocks })) { progress = true; break; }
      }
    }
    log(`${s.blocks.length} blocks, ${s.steps.length} steps after ${tries} tries`);
  }
  return s;
}

// the parts behind a word after --kinds
function kindsOf(k) {
  const names = f => KINDS.filter(x => f(x) && (!x.looks || k === "all" || k === "looks" || k === "sky") && (!x.sky || k === "all" || k === "sky") && (!x.loose || k === "all" || k === "loose") && (!x.sculk || k === "all" || k === "sculk") && (!x.wires || k === "wires")).map(x => x.name);
  return k === "wires" ? names(x => !x.items && !x.things && !x.makers && !x.rails && !x.falls && !x.flows) : k === "sculk" ? names(x => !x.makers) : k === "loose" ? names(x => !x.things && (!x.makers || x.name === "crafter")) : k === "sky" ? names(x => x.sky || !x.items && !x.things && !x.makers && !x.falls && !x.flows) : k === "looks" ? names(x => x.looks || !x.items && !x.things && !x.makers && !x.rails && !x.falls && !x.flows) : k === "falls" ? names(x => !x.items && !x.things && !x.makers && !x.flows) : k === "flows" ? names(x => !x.items && !x.things && !x.makers || x.name === "dispenser") : k === "later" ? names(x => !x.items && !x.pistons && !x.things && !x.makers && !x.rails && !x.falls && !x.flows) : k === "items" ? names(x => !x.pistons && !x.things && !x.makers && !x.rails && !x.falls && !x.flows) : k === "pistons" ? names(x => !x.items && !x.things && !x.makers && !x.rails && !x.falls && !x.flows) : k === "things" ? names(x => !x.makers && !x.rails && !x.falls && !x.flows && (!x.pistons || /piston$/.test(x.name))) : k === "makers" ? names(x => !x.pistons && !x.things && !x.rails && !x.falls && !x.flows) : k === "rails" ? names(x => !x.items && !x.things && !x.makers && !x.falls && !x.flows) : k === "all" ? names(() => true) : k ? k.split(",") : undefined;
}

module.exports = { circuit, shrink, KINDS, kindsOf, needs, mulberry32 };

if (require.main === module) (async () => {
  const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i < 0 ? d : process.argv[i + 1]; };
  const srv = require("./servers").fromArgs(process.argv);
  const from = +arg("from", 1), count = +arg("count", 500), k = arg("kinds", null);
  const kinds = kindsOf(k);
  const { compare, explain } = require("./compare"), fs = require("fs"), path = require("path");
  let core;
  try { core = await require("./core").open({ server: srv.server }); } catch (e) { console.error("No core to compare: " + e.message); process.exit(2); }
  const lab = await require("./servers").openLab(srv), t0 = Date.now(); let run = 0, agreed = 0, drops = 0;
  try {
    for (let seed = from; seed < from + count; seed++) {
      const s = circuit(seed, { kinds }); run++;
      const d = await compare(core, lab, s);
      if (!d) { agreed++; continue; }
      if (caught(core)) { drops++; continue; }
      console.log(`seed ${seed} differs:\n` + explain(s, d).split("\nscript:")[0] + "\nshrinking");
      let small = await shrink(s, async t => { const e = await compare(core, lab, t); return e !== null && !caught(core); }, m => console.log("  " + m));
      const d2 = await compare(core, lab, small);
      // agreeing now: the difference came from what ran before, not from this circuit; keep it whole
      if (!d2) { console.log("It agrees when run again: the lab or the core kept something from an earlier circuit."); small = s; }
      else console.log(explain(small, d2));
      const dir = path.join(__dirname, "failing"); fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, seed + ".json"), JSON.stringify({ ...small, seed }, null, 1) + "\n");
      console.log(`kept in ${path.join(dir, seed + ".json")}`);
      break;
    }
  } finally { await lab.close(); }
  console.log(`${run} seeds run, ${agreed} agreed, ${drops ? drops + " left out (something isn't run there: a drop left to chance, a dispenser making an entity, a brew), " : ""}${((Date.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(run === agreed + drops ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
