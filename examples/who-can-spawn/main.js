// Who can spawn: click a floor (or water, or lava) and it says which monsters, animals or water mobs can spawn there, why the
// others can't, and how many good spots the platform has, with the spots marked in the view. Night or day, the weather, the
// height and the moon are set in its panel, only for its sums: the build and the editor stay as they are. It reads the blocks round the click (which
// "read-clicks" allows) and changes nothing.
//
// The numbers are the game's own, from Java 26.4: facts typed in here, no game files. Where each comes from, to refresh them:
//   BIOMES, LISTS, OTHERS   data/minecraft/worldgen/biome/*.json, attributes["minecraft:gameplay/natural_mob_spawns"]
//   MOBS            sizes: EntityType.getSpawnAABB (a slime is checked at its biggest); rules: SpawnPlacements and the
//                   check…SpawnRules it names, then the mob's own checkSpawnRules (getWalkTargetValue: light again) and
//                   checkSpawnObstruction; light: Monster.isDarkEnoughToSpawn and data/minecraft/dimension_type/*.json
//   ON              data/minecraft/tags/block/*_spawnable_on.json
//   DARKER, MOON    data/minecraft/timeline/day.json and moon.json, WeatherAttributes, Level.updateSkyBrightness
//   the blocks      BlockState.isValidSpawn, getCollisionShape, getLightEmission…, NaturalSpawner.isValidEmptySpawnBlock
// scripts/spawn-facts in this repo asks a game's jar for all of that and lists every block and biome where this file differs.

// ---- mobs: width and height in blocks, and what's special about them. Unless said they are monsters that need block light 0 ----
const MOBS = {
  spider: [1.4, 0.9], cave_spider: [0.7, 0.5], creeper: [0.6, 1.7], skeleton: [0.6, 1.99], stray: [0.6, 1.99, "sky cold"], frostbite: [0.6, 1.95, "sky cold"], bogged: [0.6, 1.99], parched: [0.6, 1.99, "sky"],
  zombie: [0.6, 1.95], zombie_villager: [0.6, 1.95], husk: [0.6, 1.95, "sky"], drowned: [0.6, 1.95, "water"], witch: [0.6, 1.95], enderman: [0.6, 2.9], zombie_horse: [1.3965, 1.6],
  slime: [2.08, 2.08, "slime"], sulfur_cube: [0.98, 0.98, "bright"], ocelot: [0.6, 0.7, "ocelot"],
  ghast: [4, 4, "bright fire"], magma_cube: [2.08, 2.08, "bright fire"], zombified_piglin: [0.6, 1.95, "bright fire wart dim"], piglin: [0.6, 1.95, "bright wart dim"], hoglin: [1.3965, 1.4, "bright wart"],
  sheep: [0.9, 1.3, "animal"], pig: [0.9, 0.9, "animal"], chicken: [0.4, 0.7, "animal"], cow: [0.9, 1.4, "animal"], horse: [1.3965, 1.6, "animal"], donkey: [1.3965, 1.5, "animal"], llama: [0.9, 1.87, "animal"], wolf: [0.6, 0.85, "animal"],
  rabbit: [0.49, 0.6, "animal"], armadillo: [0.7, 0.65, "animal"], parrot: [0.5, 0.9, "animal"], camel: [1.7, 2.375, "animal"], goat: [0.9, 1.3, "animal"], frog: [0.5, 0.5, "animal"], turtle: [1.2, 0.4, "animal"], polar_bear: [1.4, 1.4, "animal"],
  mooshroom: [0.9, 1.4, "animal"], fox: [0.6, 0.7, "animal anywhere"], panda: [1.3, 1.25, "animal anywhere"], bat: [0.5, 0.9, "bat"], strider: [0.9, 1.7, "lava fire"],
  cod: [0.5, 0.3, "swims"], salmon: [0.7, 0.4, "swims"], pufferfish: [0.7, 0.7, "swims"], tropical_fish: [0.5, 0.4, "swims"], squid: [0.8, 0.8, "swims"], dolphin: [0.9, 0.6, "swims"], nautilus: [0.875, 0.95, "swims"], glow_squid: [0.8, 0.8, "swims"], axolotl: [0.75, 0.42, "swims"]
};
const MANY = { enderman: "endermen", witch: "witches", drowned: "drowned", sheep: "sheep", fox: "foxes", wolf: "wolves", cod: "cod", salmon: "salmon", pufferfish: "pufferfish", tropical_fish: "tropical fish", squid: "squid", glow_squid: "glow squid", nautilus: "nautiluses" };
const mobName = m => m.replace(/_/g, " ");
const mobs = m => MANY[m] || mobName(m) + "s";

// ---- what each biome's monster list holds: the weight is how often the game tries that one ----
const COMMON = "spider 100, skeleton 100, creeper 100, slime 100, enderman 10, witch 5";
const LISTS = {
  common: "zombie 95, zombie_villager 5, " + COMMON,
  plains: "zombie 90, zombie_villager 5, zombie_horse 5, " + COMMON,
  oldpine: "zombie 100, zombie_villager 25, " + COMMON,
  jungle: "zombie 95, zombie_villager 5, ocelot 2, " + COMMON,
  ocean: "zombie 95, zombie_villager 5, drowned 5, " + COMMON,
  river: "zombie 95, zombie_villager 5, drowned 100, " + COMMON,
  frozenriver: "zombie 95, zombie_villager 5, drowned 1, stray 95, frostbite 25, " + COMMON,
  frozenocean: "zombie 95, zombie_villager 5, drowned 5, stray 95, frostbite 25, " + COMMON,
  frozenpeaks: "zombie 95, zombie_villager 5, stray 95, frostbite 25, " + COMMON,
  snowypeaks: "zombie 95, zombie_villager 5, stray 95, frostbite 10, " + COMMON,
  icecaves: "creeper 100, slime 100, spider 100, skeleton 90, zombie 50, frostbite 50, stray 10, enderman 10, witch 5, zombie_villager 5",
  dripstone: "zombie 95, zombie_villager 5, drowned 95, " + COMMON,
  swamp: "spider 100, zombie 95, zombie_villager 5, skeleton 70, bogged 30, creeper 100, slime 101, enderman 10, witch 5",
  desert: "spider 100, zombie 19, zombie_villager 1, husk 80, skeleton 50, parched 50, creeper 100, slime 100, enderman 10, witch 5",
  spikes: "spider 100, zombie 95, zombie_villager 5, skeleton 20, stray 80, frostbite 25, creeper 100, slime 100, enderman 10, witch 5",
  snowy: "spider 100, zombie 90, zombie_villager 5, zombie_horse 5, skeleton 20, stray 80, frostbite 10, creeper 100, slime 100, enderman 10, witch 5",
  sulfur: "sulfur_cube 100, creeper 50, skeleton 50, zombie 50, slime 25, cave_spider 20, enderman 10, zombie_villager 5, witch 1",
  wastes: "zombified_piglin 100, ghast 50, piglin 15, magma_cube 2, enderman 1",
  basalt: "magma_cube 100, ghast 40",
  crimson: "hoglin 9, piglin 5, zombified_piglin 1",
  soul: "ghast 50, skeleton 20, enderman 1",
  enderman: "enderman 1",
  end: "enderman 10",
  nothing: ""
};
// ---- the other lists, by the game's own categories (each has its tries apart from the rest): [who, the biomes] ----
const FARM = "sheep 12, pig 10, chicken 10, cow 8";
const DRY = "badlands beach birch_forest cherry_grove dappled_forest dark_forest desert eroded_badlands flower_forest forest frozen_peaks grove ice_spikes jagged_peaks meadow mushroom_fields old_growth_birch_forest old_growth_pine_taiga old_growth_spruce_taiga pale_garden " +
  "plains savanna savanna_plateau snowy_beach snowy_plains snowy_slopes snowy_taiga sparse_jungle stony_peaks stony_shore sunflower_plains swamp mangrove_swamp taiga jungle bamboo_jungle windswept_forest windswept_gravelly_hills windswept_hills windswept_savanna wooded_badlands " +
  "ocean deep_ocean cold_ocean deep_cold_ocean frozen_ocean deep_frozen_ocean lukewarm_ocean deep_lukewarm_ocean warm_ocean river frozen_river lush_caves dripstone_caves ice_caves";
const OTHERS = {
  creature: [
    [FARM, "birch_forest dark_forest old_growth_birch_forest"], [FARM + ", armadillo 6", "badlands eroded_badlands"], [FARM + ", armadillo 6, wolf 2", "wooded_badlands"], [FARM + ", wolf 5", "forest"], [FARM + ", rabbit 4", "flower_forest"],
    [FARM + ", rabbit 4, fox 4", "dappled_forest"], [FARM + ", wolf 8, rabbit 4, fox 8", "taiga snowy_taiga old_growth_pine_taiga old_growth_spruce_taiga"], [FARM + ", horse 5, donkey 1", "plains sunflower_plains"],
    [FARM + ", horse 1, donkey 1, armadillo 10", "savanna windswept_savanna"], [FARM + ", horse 1, donkey 1, armadillo 10, llama 8, wolf 8", "savanna_plateau"], [FARM + ", llama 5", "windswept_hills windswept_forest windswept_gravelly_hills"],
    [FARM + ", frog 10", "swamp"], ["frog 10", "mangrove_swamp"], ["sheep 12, pig 10, chicken 20, cow 8, parrot 40, panda 1", "jungle"], ["sheep 12, pig 10, chicken 20, cow 8, parrot 40, panda 80", "bamboo_jungle"], ["sheep 12, pig 10, chicken 20, cow 8, wolf 8", "sparse_jungle"],
    ["pig 1, rabbit 2, sheep 2", "cherry_grove"], ["donkey 1, rabbit 2, sheep 2", "meadow"], ["wolf 1, rabbit 8, fox 4", "grove"], ["rabbit 4, goat 5", "snowy_slopes"], ["goat 5", "frozen_peaks jagged_peaks"], ["rabbit 10, polar_bear 1", "snowy_plains ice_spikes"],
    ["rabbit 12, camel 1", "desert"], ["turtle 5", "beach"], ["mooshroom 8", "mushroom_fields"], ["polar_bear 1", "frozen_ocean deep_frozen_ocean"], ["strider 60", "nether_wastes basalt_deltas crimson_forest soul_sand_valley warped_forest"]],
  ambient: [["bat 10", DRY + " sulfur_caves"]],
  water_ambient: [
    ["cod 15, salmon 15", "cold_ocean deep_cold_ocean"], ["salmon 15", "frozen_ocean deep_frozen_ocean"], ["cod 10", "ocean deep_ocean"], ["cod 15, pufferfish 5, tropical_fish 25", "lukewarm_ocean"], ["cod 8, pufferfish 5, tropical_fish 25", "deep_lukewarm_ocean"],
    ["pufferfish 15, tropical_fish 25", "warm_ocean"], ["salmon 5", "river frozen_river"], ["tropical_fish 25", "lush_caves mangrove_swamp"]],
  water_creature: [
    ["squid 3, nautilus 2", "cold_ocean deep_cold_ocean"], ["squid 1, nautilus 2", "frozen_ocean deep_frozen_ocean"], ["squid 1, dolphin 1, nautilus 5", "ocean deep_ocean"], ["squid 10, dolphin 2, nautilus 5", "lukewarm_ocean warm_ocean"],
    ["squid 8, dolphin 2, nautilus 5", "deep_lukewarm_ocean"], ["squid 2", "river frozen_river"]],
  underground_water_creature: [["glow_squid 10", DRY]],
  axolotls: [["axolotl 10", "lush_caves"]]
};
// what "Show" offers, and the lists each takes
const KINDS = {
  monsters: { label: "Monsters", of: ["monster"], one: "monster", mark: "Any monster" },
  animals: { label: "Animals", of: ["creature", "ambient"], one: "animal", mark: "Any animal" },
  water: { label: "In water", of: ["water_ambient", "water_creature", "underground_water_creature", "axolotls"], one: "water mob", mark: "Any water mob" }
};
const BIOMES = [
  ["Overworld", {
    plains: "plains savanna savanna_plateau sunflower_plains windswept_savanna", oldpine: "old_growth_pine_taiga", jungle: "jungle bamboo_jungle", swamp: "swamp mangrove_swamp", desert: "desert",
    spikes: "ice_spikes", snowy: "snowy_plains", frozenpeaks: "frozen_peaks", snowypeaks: "jagged_peaks snowy_slopes", nothing: "mushroom_fields",
    common: "badlands beach birch_forest cherry_grove dappled_forest dark_forest eroded_badlands flower_forest forest grove meadow old_growth_birch_forest old_growth_spruce_taiga " +
      "pale_garden snowy_beach snowy_taiga sparse_jungle stony_peaks stony_shore taiga windswept_forest windswept_gravelly_hills windswept_hills wooded_badlands" }],
  ["Oceans and rivers", { ocean: "ocean deep_ocean cold_ocean deep_cold_ocean lukewarm_ocean deep_lukewarm_ocean warm_ocean", frozenocean: "frozen_ocean deep_frozen_ocean", river: "river", frozenriver: "frozen_river" }],
  ["Caves", { common: "lush_caves", dripstone: "dripstone_caves", sulfur: "sulfur_caves", icecaves: "ice_caves", nothing: "deep_dark" }],
  ["Nether", { wastes: "nether_wastes", basalt: "basalt_deltas", crimson: "crimson_forest", soul: "soul_sand_valley", enderman: "warped_forest" }],
  ["The End", { end: "the_end end_barrens end_highlands end_midlands small_end_islands" }]
];
const biomes = new Map();
// a list as text into its mobs: how often each is tried, out of how many
const mobList = text => { const L = text.split(", ").filter(Boolean).map(s => s.split(" ")).map(([mob, w]) => ({ mob, weight: +w })).sort((a, b) => b.weight - a.weight), total = L.reduce((n, s) => n + s.weight, 0); return L.map(s => ({ ...s, total })); };
for (const [group, of] of BIOMES) for (const [list, names] of Object.entries(of)) for (const id of names.split(" "))
  biomes.set(id, { id, group, name: id.split("_").map(w => w[0].toUpperCase() + w.slice(1)).join(" "), lists: { monster: mobList(LISTS[list]) } });
for (const [what, L] of Object.entries(OTHERS)) for (const [who, names] of L) for (const id of names.split(" ")) biomes.get(id).lists[what] = mobList(who);
const spawnsIn = (biome, kind) => KINDS[kind].of.flatMap(c => biome.lists[c] || []);
// (the game keeps mobs in these apart from each other, on top of all the rest)
const SPACED = new Set(["soul_sand_valley", "warped_forest"]);

// ---- blocks: what matters for spawning, worked out from the name. Boxes are in sixteenths, as [x0, y0, z0, x1, y1, z1] ----
const re = s => new RegExp("^(" + s.replace(/\s+/g, "|") + ")$");
const FULL = [0, 0, 0, 16, 16, 16];
// nothing to bump into
const OPEN = re(`(cave_|void_)?air water lava .*_sapling mangrove_propagule .*rail cobweb short_grass (large_)?fern (dead_|firefly_)?bush .*_shrub (short|tall)_dry_grass (tall_)?seagrass moving_piston (golden_)?dandelion
  torchflower(_crop)? poppy blue_orchid allium azure_bluet .*_tulip oxeye_daisy cornflower wither_rose lily_of_the_valley (red|brown)_mushroom .*torch (soul_)?fire redstone_wire wheat .*_sign lever .*_pressure_plate .*_button cactus_flower
  sugar_cane (nether|end)_portal end_gateway .*_stem vine glow_lichen resin_clump nether_wart tripwire(_hook)? carrots potatoes light sunflower lilac rose_bush peony tall_grass .*_banner pitcher_plant beetroots
  structure_void kelp(_plant)? .*_coral .*_fan bubble_column sweet_berry_bush .*_fungus .*_roots nether_sprouts .*_vines(_plant)? powder_snow sculk_vein spore_blossom pink_petals wildflowers leaf_litter small_dripleaf
  frogspawn pale_hanging_moss (open|closed)_eyeblossom`);
const NOT_OPEN = re("mangrove_roots muddy_mangrove_roots mushroom_stem .*_wall_hanging_sign (crimson|warped)_stem stripped_(crimson|warped)_stem potted_.*");
// part-height blocks and the rest, each by the box round it
const PART = [
  ["0 0 0 16 15 16", "farmland dirt_path"], ["0 0 0 16 14 16", "soul_sand mud lectern"], ["1 0 1 15 14 15", "(.*_)?chest brewing_stand"], ["1 0 1 15 15 15", "cactus honey_block"], ["1 0 1 15 8 15", "cake"],
  ["0 0 0 16 2 16", "repeater comparator"], ["1 0 1 15 1.5 15", "lily_pad"], ["0 0 0 16 12 16", "enchanting_table"], ["0 0 0 16 13 16", "end_portal_frame"], ["1 0 1 15 16 15", "dragon_egg decorated_pot"],
  ["5 0 5 11 6 11", "flower_pot potted_.*"], ["3 0 3 13 8 13", "piglin_head"], ["4 0 4 12 8 12", ".*_(skull|head) heavy_core"], ["0 0 0 16 6 16", "daylight_detector"], ["1 0 1 15 7 15", "turtle_egg"],
  ["1 0 2 15 16 14", "sniffer_egg"], ["3 0 3 13 10 13", "dried_ghast"], ["5 5 5 11 11 11", "conduit"], ["2.5 0 2.5 5.5 16 5.5", "bamboo"], ["2 0 2 14 16 14", ".*anvil"],
  ["0 0 0 16 9 16", "stonecutter"], ["5 0 5 11 9 11", "(soul_)?lantern .*copper_lantern"], ["0 0 0 16 7 16", "(soul_)?campfire"], ["0 0 0 16 16 16", "composter .*cauldron"],
  ["0 0 0 16 8 16", ".*sculk_sensor sculk_shrieker"], ["3 0 3 13 14 13", ".*copper_golem_statue"], ["0 0 0 16 5 16", "straw_bed"],
  ["1 0 1 15 14 15", "(.*_)?candle_cake"], ["0 0 0 16 1 16", ".*carpet"]
].map(([b, names]) => [[b.split(" ").map(Number)], re(names)]);
// ones with a gap in them, or that lie a way: every box they're made of
const spec = s => s.split("; ").map(b => b.split(" ").map(Number));
const AZALEA = spec("0 8 0 16 16 16; 6 0 6 10 8 10"), RACK = spec("0 0 0 2 14 2; 14 0 0 16 14 2; 0 0 14 2 14 16; 14 0 14 16 14 16; 0 14 0 16 16 16"), HOPPER = spec("0 10 0 16 16 16; 4 4 4 12 10 12; 6 0 6 10 4 10"), SPOUT = spec("0 10 0 16 16 16; 4 4 4 12 10 12");
// a stump `w` wide and `t` long, standing on the side away from `f`
const stump = (f, w, t) => { const a = 8 - w / 2, b = 8 + w / 2; return { up: [a, 0, a, b, t, b], down: [a, 16 - t, a, b, 16, b], north: [a, a, 16 - t, b, b, 16], south: [a, a, 0, b, b, t], west: [16 - t, a, a, 16, b, b], east: [0, a, a, t, b, b] }[f] || [a, 0, a, b, t, b]; };
const SIDES = { north: [0, 0, 0, 16, 16, 1], south: [0, 0, 15, 16, 16, 16], west: [0, 0, 0, 1, 16, 16], east: [15, 0, 0, 16, 16, 16] };
const BACK = { north: "south", south: "north", west: "east", east: "west" }, LEFT = { north: "west", west: "south", south: "east", east: "north" };
// a box against one side, `t` thick
const against = (side, t) => { const b = SIDES[side].slice(); if (side === "north") b[5] = t; else if (side === "south") b[2] = 16 - t; else if (side === "west") b[3] = t; else b[0] = 16 - t; return b; };
// the plate of a piston's head, on the side `f` looks away from
const BACK6 = { up: "down", down: "up", ...BACK }, against3 = f => (f === "down" ? [0, 12, 0, 16, 16, 16] : f === "up" ? [0, 0, 0, 16, 4, 16] : against(BACK[f], 4));
const rod = (f, on) => ({ up: [6, -on, 6, 10, 12, 10], down: [6, 4, 6, 10, 16 + on, 10], north: [6, 6, 4, 10, 10, 16 + on], south: [6, 6, -on, 10, 10, 12], west: [4, 6, 6, 16 + on, 10, 10], east: [-on, 6, 6, 12, 10, 10] }[f]);
// a post with arms to the sides it joins; `up` how high they reach (fences and walls: into the block above)
function joined(p, post, arm, up) {
  const out = post ? [[8 - post, 0, 8 - post, 8 + post, up, 8 + post]] : [], on = s => p[s] && p[s] !== "false" && p[s] !== "none";
  if (on("north")) out.push([8 - arm, 0, 0, 8 + arm, up, 8 + arm]); if (on("south")) out.push([8 - arm, 0, 8 - arm, 8 + arm, up, 16]);
  if (on("west")) out.push([0, 0, 8 - arm, 8 + arm, up, 8 + arm]); if (on("east")) out.push([8 - arm, 0, 8 - arm, 16, up, 8 + arm]);
  return out;
}
function stairs(p) {
  const top = p.half === "top", y = top ? 0 : 8, f = p.facing || "north", s = p.shape || "straight", out = [top ? [0, 8, 0, 16, 16, 16] : [0, 0, 0, 16, 8, 16]];
  const back = f, side = /left/.test(s) ? LEFT[f] : BACK[LEFT[f]];
  for (const [x, z] of [[0, 0], [8, 0], [0, 8], [8, 8]]) {
    const at = d => (d === "north" ? z === 0 : d === "south" ? z === 8 : d === "west" ? x === 0 : x === 8);
    if (/^inner/.test(s) ? at(back) || at(side) : /^outer/.test(s) ? at(back) && at(side) : at(back)) out.push([x, y, z, x + 8, y + 8, z + 8]);
  }
  return out;
}
function boxesOf(n, p) {
  if (/_slab$/.test(n)) return [p.type === "double" ? FULL : p.type === "top" ? [0, 8, 0, 16, 16, 16] : [0, 0, 0, 16, 8, 16]];
  if (/_stairs$/.test(n)) return stairs(p);
  if (/_trapdoor$/.test(n)) return [p.open === "true" ? against(BACK[p.facing || "north"], 3) : p.half === "top" ? [0, 13, 0, 16, 16, 16] : [0, 0, 0, 16, 3, 16]];
  if (/_door$/.test(n)) { const f = p.facing || "north", l = LEFT[f]; return [against(p.open === "true" ? (p.hinge === "right" ? BACK[l] : l) : BACK[f], 3)]; }
  if (/_fence_gate$/.test(n)) return p.open === "true" ? [] : [/west|east/.test(p.facing) ? [6, 0, 0, 10, 24, 16] : [0, 0, 6, 16, 24, 10]];
  if (/_fence$/.test(n)) return joined(p, 2, 2, 24);
  if (/_wall$/.test(n)) return joined(p, p.up === "false" ? 0 : 4, 3, 24);
  if (/_pane$|_bars$/.test(n)) return joined(p, 1, 1, 16);
  if (n === "snow") { const h = ((+p.layers || 1) - 1) * 2; return h ? [[0, 0, 0, 16, h, 16]] : []; }
  if (/_wall_hanging_sign$/.test(n)) return [/west|east/.test(p.facing) ? [6, 14, 0, 10, 16, 16] : [0, 14, 6, 16, 16, 10]];
  if (/_shelf$/.test(n)) return [against(BACK[p.facing || "north"], 5)];
  if (n === "ladder") return [against(BACK[p.facing || "north"], 3)];
  if (/_wall_(head|skull)$/.test(n)) { const b = stump(p.facing || "north", n === "piglin_wall_head" ? 10 : 8, 8); return [[b[0], 4, b[2], b[3], 12, b[5]]]; }
  if (/amethyst_(bud|cluster)$/.test(n)) return [n[0] === "s" ? stump(p.facing, 8, 3) : stump(p.facing, 10, n[0] === "m" ? 4 : n[0] === "l" ? 5 : 7)];
  if (n === "ice_crystal") return [stump(p.facing || "up", 10, 7)];
  if (/^end_rod$|lightning_rod$/.test(n)) return [stump(p.facing || "up", 4, 16)];
  if (/^(pointed_dripstone|sulfur_spike|icicle)$/.test(n)) { const o = n === "icicle" ? 2 : 0, [a, b] = ({ base: [0, 12], middle: [1, 11], frustum: [2, 10] }[p.thickness] || [3, 9]).map(v => v + o), tip = p.thickness === "tip", down = p.vertical_direction === "down"; return [[a, tip && down ? 5 : 0, a, b, tip && !down ? 11 : 16, b]]; }
  if (/_bed$/.test(n) && n !== "straw_bed") { const end = against(p.part === "head" ? p.facing || "north" : BACK[p.facing || "north"], 3); return [[0, 3, 0, 16, 9, 16], [end[0], 0, end[2], end[3], 9, end[5]]]; }
  if (n === "chorus_plant") return joined(p, 0, 5, 13).map(b => [b[0], 3, ...b.slice(2)]).concat([[3, p.down === "true" ? 0 : 3, 3, 13, p.up === "true" ? 16 : 13, 13]]);
  if (/candle$/.test(n)) return [[[7, 0, 7, 9, 6, 9], [5, 0, 6, 11, 6, 9], [5, 0, 6, 10, 6, 11], [5, 0, 5, 11, 6, 10]][(+p.candles || 1) - 1]];
  if (n === "cake") return [[1 + 2 * (+p.bites || 0), 0, 1, 15, 8, 15]];
  if (n === "sea_pickle") { const k = +p.pickles || 1, w = [2, 5, 6, 6][k - 1]; return [[8 - w, 0, 8 - w, 8 + w, k === 4 ? 7 : 6, 8 + w]]; }
  if (n === "turtle_egg" && (p.eggs || "1") === "1") return [[3, 0, 3, 12, 7, 12]];
  if (n === "pitcher_crop") return p.half === "upper" ? [] : [(+p.age || 0) ? [3, -1, 3, 13, 5, 13] : [5, -1, 5, 11, 3, 11]];
  if (n === "big_dripleaf") return p.tilt === "full" ? [] : [[0, 11, 0, 16, p.tilt === "partial" ? 13 : 15, 16]];
  if (n === "cocoa") { const a = +p.age || 0, w = 4 + 2 * a, b = stump(BACK[p.facing || "north"], w, w), k = { north: [0, 1], south: [0, -1], west: [1, 0], east: [-1, 0] }[p.facing || "north"]; return [[b[0] + k[0], 7 - 2 * a, b[2] + k[1], b[3] + k[0], 12, b[5] + k[1]]]; }
  if (n === "shelf_mushroom") {
    const old = +p.age, b = against(BACK[p.facing || "north"], old ? 10 : 7), at = (e, y) => (/west|east/.test(p.facing) ? [b[0], y, e, b[3], 11, 16 - e] : [e, y, b[2], 16 - e, 11, b[5]]);
    return old ? [at(1, 8), at(4, 6)] : [at(3, 8)];
  }
  if (n === "grindstone") {
    const turn = b => (/west|east/.test(p.facing) ? [b[2], b[1], b[0], b[5], b[4], b[3]] : b);
    if (p.face === "wall") return [[4, 2, 0, 12, 14, 12], [2, 5, 3, 14, 11, 9], [2, 6, 9, 14, 10, 16]].map(b => turn(/south|east/.test(p.facing) ? [b[0], b[1], 16 - b[5], b[3], b[4], 16 - b[2]] : b));
    return (p.face === "ceiling" ? [[4, 0, 2, 12, 12, 14], [2, 3, 5, 14, 9, 11], [2, 9, 6, 14, 16, 10]] : [[2, 0, 6, 4, 13, 10], [12, 0, 6, 14, 13, 10], [4, 4, 2, 12, 16, 14], [2, 7, 5, 14, 13, 11]]).map(turn);
  }
  if (n === "bell") return p.attachment === "floor" || !p.attachment ? [/west|east/.test(p.facing) ? [4, 0, 0, 12, 16, 16] : [0, 0, 4, 16, 16, 12]] : [[4, 4, 4, 12, 6, 12], [5, 6, 5, 11, 13, 11]].concat(p.attachment === "ceiling" ? [[7, 13, 7, 9, 16, 9]] : [p.attachment === "double_wall" ? (/west|east/.test(p.facing) ? [0, 13, 7, 16, 15, 9] : [7, 13, 0, 9, 15, 16]) : { north: [7, 13, 0, 9, 15, 13], south: [7, 13, 3, 9, 15, 16], west: [0, 13, 7, 13, 15, 9], east: [3, 13, 7, 16, 15, 9] }[p.facing || "north"]]);
  if (n === "hopper") return !p.facing || p.facing === "down" ? HOPPER : SPOUT.concat([stump(BACK[p.facing], 4, 4).map((v, a) => (a === 1 ? 4 : a === 4 ? 8 : v))]);
  if (n === "scaffolding") return RACK;
  if (/azalea$/.test(n)) return AZALEA;
  if (/chain$/.test(n)) return [p.axis === "x" ? [0, 6.5, 6.5, 16, 9.5, 9.5] : p.axis === "z" ? [6.5, 6.5, 0, 9.5, 9.5, 16] : [6.5, 0, 6.5, 9.5, 16, 9.5]];
  if (/piston$/.test(n) && p.extended === "true" ) return [{ up: [0, 0, 0, 16, 12, 16], down: [0, 4, 0, 16, 16, 16], north: [0, 0, 4, 16, 16, 16], south: [0, 0, 0, 16, 16, 12], west: [4, 0, 0, 16, 16, 16], east: [0, 0, 0, 12, 16, 16] }[p.facing || "north"]];
  if (n === "piston_head") return [rod(p.facing || "north", p.short === "true" ? 0 : 4), against3(BACK6[p.facing || "north"])];
  if (n === "pale_moss_carpet" && p.bottom === "false") return [];
  if (OPEN.test(n) && !NOT_OPEN.test(n)) return [];
  for (const [boxes, names] of PART) if (names.test(n)) return boxes;
  return [FULL];
}
// how much light a block gives
const LIT = [
  [15, "beacon conduit end_gateway end_portal fire glowstone jack_o_lantern lantern .*copper_lantern lava lava_cauldron sea_lantern shroomlight .*_froglight"], [14, "end_rod torch wall_torch copper_torch copper_wall_torch"], [11, "nether_portal"],
  [10, "crying_obsidian soul_fire soul_torch soul_wall_torch soul_lantern"], [7, "enchanting_table ender_chest"], [6, "sculk_catalyst"], [5, "amethyst_cluster"], [4, "large_amethyst_bud ice_crystal"], [3, "magma_block"], [2, "medium_amethyst_bud firefly_bush"],
  [1, "small_amethyst_bud brewing_stand brown_mushroom dragon_egg end_portal_frame .*sculk_sensor"]
].map(([v, names]) => [v, re(names)]);
function lightOf(n, p) {
  if (/^(furnace|blast_furnace|smoker)$/.test(n)) return p.lit === "true" ? 13 : 0;
  if (/redstone_ore$/.test(n)) return p.lit === "true" ? 9 : 0;
  if (/^redstone_(wall_)?torch$/.test(n)) return p.lit === "false" ? 0 : 7;
  if (/campfire$/.test(n)) return p.lit === "false" ? 0 : n === "campfire" ? 15 : 10;
  if (n === "redstone_lamp") return p.lit === "true" ? 15 : 0;
  if (/copper_bulb$/.test(n)) return p.lit === "true" ? (/exposed/.test(n) ? 12 : /weathered/.test(n) ? 8 : /oxidized/.test(n) ? 4 : 15) : 0;
  if (/candle$/.test(n)) return p.lit === "true" ? 3 * (+p.candles || 1) : 0;
  if (/candle_cake$/.test(n)) return p.lit === "true" ? 3 : 0;
  if (n === "sea_pickle") return p.waterlogged === "false" ? 0 : 3 + 3 * (+p.pickles || 1);
  if (/^cave_vines/.test(n)) return p.berries === "true" ? 14 : 0;
  if (n === "respawn_anchor") return [0, 3, 7, 11, 15][+p.charges || 0];
  if (n === "light") return p.level === undefined ? 15 : +p.level;
  if (n === "glow_lichen") return /true/.test([p.down, p.up, p.north, p.south, p.east, p.west]) ? 7 : 0;
  if (n === "trial_spawner") return { inactive: 0, cooldown: 0, waiting_for_players: 4 }[p.trial_spawner_state || "inactive"] ?? 8;
  if (n === "vault") return /^(inactive|undefined)$/.test(String(p.vault_state)) ? 6 : 12;
  for (const [v, names] of LIT) if (names.test(n)) return v;
  return 0;
}
// whole blocks nothing spawns on (leaves: only an ocelot, magma: only what fire can't hurt)
const NO_FLOOR = re(".*glass bedrock (frosted_|brittle_)?ice beacon barrier chorus_flower .*copper_grate .*_leaves magma_block");
// whole blocks light goes through
const CLEAR = re("glass .*_stained_glass .*_leaves mangrove_roots (frosted_|brittle_)?ice (trial_)?spawner vault beacon slime_block barrier chorus_flower (.*_)?shulker_box .*copper_grate test_instance_block");
const SIGNAL = re(".*_button .*_pressure_plate lever redstone_(wall_)?torch redstone_wire repeater comparator trapped_chest daylight_detector lectern .*sculk_sensor .*lightning_rod tripwire_hook .*rail");
const HURTS = re("wither_rose sweet_berry_bush cactus powder_snow"), BURNS = re("(soul_)?fire lava_cauldron");
const WHOLE_FACE = re(".*_(slab|stairs|shelf) farmland dirt_path snow enchanting_table end_portal_frame daylight_detector lectern stonecutter .*sculk_sensor sculk_shrieker piston sticky_piston piston_head");
const known = new Map();
function facts(name) {
  let F = known.get(name);
  if (F) return F;
  const m = /^(?:minecraft:)?([^[]+)(?:\[(.*)\])?$/.exec(name) || [name, name], n = m[1], p = {};
  for (const kv of (m[2] || "").split(",")) if (kv) { const [k, v] = kv.split("="); p[k] = v; }
  const boxes = boxesOf(n, p), whole = boxes[0] === FULL, light = lightOf(n, p);
  F = { n, p, boxes, whole, light, called: n.replace(/_/g, " ") };
  F.water = /^(water|bubble_column|(tall_)?seagrass|kelp(_plant)?)$/.test(n) || p.waterlogged === "true" || (n === "sea_pickle" || /coral(_fan|_wall_fan)?$/.test(n) || n === "conduit") && p.waterlogged !== "false";
  F.lava = n === "lava";
  // a floor: its top is whole, it isn't one of those that never are, and it doesn't glow (14 or more)
  F.floor = (light < 14 || /^(jack_o_lantern|redstone_lamp)$/.test(n)) && !NO_FLOOR.test(n) && (whole || boxes.some(b => b[4] === 16 && b[1] <= 8 && b[0] === 0 && b[2] === 0 && b[3] === 16 && b[5] === 16) && /_(slab|stairs)$|piston/.test(n) || /^(soul_sand|mud|(flowering_)?azalea)$/.test(n) || n === "snow" && p.layers === "8" || n === "piston_head" && p.facing === "up");
  // light loses one more on its way straight down through these
  F.dims = !F.stops && !/copper_grate$/.test(n) && (F.water || F.lava || /_leaves$|shulker_box$|ice$|spawner$|^(mangrove_roots|cobweb|vault|powder_snow|sculk_shrieker|beacon|(slime|honey|test_instance)_block|chorus_(plant|flower)|end_gateway)$/.test(n));
  F.signal = SIGNAL.test(n); F.hurts = HURTS.test(n); F.burns = BURNS.test(n) || /campfire$/.test(n) && p.lit !== "false";
  F.high = boxes.reduce((h, b) => Math.max(h, b[4]), 0);
  F.stops = whole && !CLEAR.test(n) || /^(soul_sand|mud)$/.test(n) || n === "snow" && p.layers === "8";
  // the sides that stop light, as bits: −x, +x, −z, +z, −y, +y
  F.faces = 0;
  if (!F.stops && WHOLE_FACE.test(n)) for (let q = 0; q < 6; q++) {
    const a = [0, 2, 1][q >> 1], u = (a + 1) % 3, w = (a + 2) % 3, hi = q & 1; let all = true;
    for (let i = 0.5; i < 16 && all; i += 5) for (let j = 0.5; j < 16 && all; j += 5) all = boxes.some(b => (hi ? b[a+3] === 16 : b[a] === 0) && b[u] < i && b[u+3] > i && b[w] < j && b[w+3] > j);
    if (all) F.faces |= 1 << q;
  }
  if (n === "snow" && !F.stops) F.faces |= 1 << 4;
  known.set(name, F);
  return F;
}
const AIR = facts("air");

// ---- what each animal stands on, and how that's said ----
const LOGS = "(stripped_)?[a-z_]+_(log|wood) (stripped_)?(crimson|warped)_(stem|hyphae)";
const ON = Object.fromEntries(Object.entries({
  animal: ["grass_block", "grass"], armadillo: ["grass_block (white_|yellow_|orange_|red_|brown_|light_gray_)?terracotta red_sand coarse_dirt", "grass, coarse dirt, red sand or badlands terracotta"], camel: ["(red_|suspicious_)?sand", "sand"],
  fox: ["grass_block snow snow_block podzol coarse_dirt", "grass, podzol, coarse dirt or snow"], wolf: ["grass_block snow snow_block podzol coarse_dirt", "grass, podzol, coarse dirt or snow"], frog: ["grass_block mud (muddy_)?mangrove_roots", "grass, mud or mangrove roots"],
  goat: ["grass_block stone snow snow_block packed_ice gravel", "grass, stone, gravel, snow or packed ice"], mooshroom: ["mycelium", "mycelium"], parrot: ["grass_block .*_leaves " + LOGS, "grass, leaves or logs"], rabbit: ["grass_block snow snow_block sand", "grass, sand or snow"],
  turtle: ["(red_|suspicious_)?sand", "sand"], bat: ["stone granite diorite andesite tuff deepslate", "bare stone or deepslate"], polar_bear: ["grass_block", "grass"], ice_bear: ["ice", "ice"], axolotl: ["clay", "clay"]
}).map(([k, [names, said]]) => [k, { is: re(names), said }]));

// ---- the conditions set in the panel. How many levels the open sky loses, by night and in each weather ----
const DARKER = { night: { clear: 11, rain: 11, thunder: 11 }, day: { clear: 0, rain: 3, thunder: 5 } };
const MOON = { full: 0.5, gibbous: 0.375, quarter: 0.25, crescent: 0.125, new: 0 };
// `y`: how high in the world the spot clicked is (null: not said), `level`: which block that is here
function conditions(v, biome, level) {
  const over = !/^(Nether|The End)$/.test(biome.group), time = over ? v.time : "day", weather = over ? v.weather : "clear";
  return { over, time, weather, darker: DARKER[time][weather], thunder: weather === "thunder", y: v.known ? v.y : null, level, chunk: !!v.chunk, moon: MOON[v.moon] };
}

// ---- the blocks round a click, and the light among them ----
const REACH = 64, SPAN = 2 * REACH + 1, DOWN = 24, TALL = DOWN + REACH + 1;   // read-clicks reaches 64 blocks from the click
const WIDE = REACH - 16;                                                    // a platform is followed this far, so its light is known
async function look(c) {
  const { blocks } = await blockbrush.build.read({ box: { min: [c[0] - REACH, c[1] - DOWN, c[2] - REACH], max: c.map(v => v + REACH) }, allLevels: true });
  return world(blocks, [c[0] - REACH, c[1] - DOWN, c[2] - REACH], SPAN, TALL);
}
function world(blocks, low, S, H) {
  const N = S * S * H, cell = new Uint16Array(N), light = new Uint8Array(N), sky = new Uint8Array(N), kinds = [AIR].concat(blocks.palette.map(facts)), up = S * S, STEP = [-1, 1, -S, S, -up, up];
  for (let j = 0; j < blocks.ids.length; j++) cell[(blocks.xyz[j*3] - low[0]) + S * ((blocks.xyz[j*3+2] - low[2]) + S * (blocks.xyz[j*3+1] - low[1]))] = blocks.ids[j] + 1;
  const spread = (lv, open) => {   // from the brightest down, a level less each step; `open`: cells by level
    for (let v = 15; v > 1; v--) for (const c of open[v]) {
      if (lv[c] !== v) continue;
      const x = c % S, z = (c / S | 0) % S, y = c / up | 0, K = kinds[cell[c]];
      for (let q = 0; q < 6; q++) {
        if (q === 0 ? !x : q === 1 ? x === S - 1 : q === 2 ? !z : q === 3 ? z === S - 1 : q === 4 ? !y : y === H - 1) continue;
        const n = c + STEP[q], T = kinds[cell[n]];
        if (T.stops || lv[n] >= v - 1 || K.faces >> q & 1 || T.faces >> (q ^ 1) & 1) continue;
        lv[n] = v - 1; open[v - 1].push(n);
      }
    }
  };
  const lamps = Array.from({ length: 16 }, () => []), open = Array.from({ length: 16 }, () => []);
  for (let c = 0; c < N; c++) if (cell[c] && kinds[cell[c]].light) { light[c] = kinds[cell[c]].light; lamps[light[c]].push(c); }
  spread(light, lamps);
  for (let k = 0; k < up; k++) for (let y = H - 1, v = 15; y >= 0 && v > 0; y--) {   // straight down first
    const c = k + up * y, K = kinds[cell[c]];
    if (K.stops || K.faces >> 5 & 1) break;
    if (K.dims) v--;
    if (v) { sky[c] = v; open[v].push(c); }
    if (K.faces >> 4 & 1) break;
  }
  spread(sky, open);
  const at = (x, y, z) => { x -= low[0]; y -= low[1]; z -= low[2]; return x < 0 || y < 0 || z < 0 || x >= S || z >= S || y >= H ? -1 : x + S * (z + S * y); };
  return { kind: (x, y, z) => { const c = at(x, y, z); return c < 0 ? AIR : kinds[cell[c]]; }, light: (x, y, z) => light[at(x, y, z)] || 0, sky: (x, y, z) => { const c = at(x, y, z); return c < 0 ? 15 : sky[c]; },
    covered: (x, y, z) => { for (let c = at(x, y + 1, z); c >= 0 && c < N; c += up) if (kinds[cell[c]].n !== "air") return true; return false; } };
}

// ---- the game's checks for one monster on one spot (its feet in that block): { ok, chance }, with `unsure`: what else it takes, or { why } ----
// Does its body, `w` wide and `h` high in the middle of the block, bump into something? "in", "over" or "beside", or ""
function bump(W, x, y, z, w, h) {
  const a = 0.5 - w / 2, b = 0.5 + w / 2, side = Math.ceil(w / 2 - 0.5);
  let beside = "";
  for (let dy = -1; dy < h; dy++) for (let dz = -side; dz <= side; dz++) for (let dx = -side; dx <= side; dx++) {
    for (const q of W.kind(x + dx, y + dy, z + dz).boxes) {
      if (dx + q[3] / 16 <= a || dx + q[0] / 16 >= b || dz + q[5] / 16 <= a || dz + q[2] / 16 >= b || dy + q[4] / 16 <= 0 || dy + q[1] / 16 >= h) continue;
      if (dx || dz) beside = "beside"; else return dy + q[1] / 16 > 0.4 ? "over" : "in";
    }
  }
  return beside;
}
// `chance`: how many of the game's tries for it come through here, the light and its own luck counted
const HEIGHTS = {   // [lowest, highest, how it's said]: the sea stands at 63
  drowned: [-99, 57, "below Y 58"], ocelot: [63, 999, "from Y 63 up"], turtle: [-99, 66, "below Y 67"], glow_squid: [-99, 30, "below Y 31"], nautilus: [38, 58, "at Y 38 to 58"],
  cod: [50, 63, "at Y 50 to 63"], salmon: [50, 63, "at Y 50 to 63"], pufferfish: [50, 63, "at Y 50 to 63"], tropical_fish: [50, 63, "at Y 50 to 63"], squid: [50, 63, "at Y 50 to 63"], dolphin: [50, 63, "at Y 50 to 63"]
};
function check(W, mob, biome, x, y, z, C) {
  const [w, h, rules = ""] = MOBS[mob], is = r => rules.includes(r), here = W.kind(x, y, z), over = W.kind(x, y + 1, z), under = W.kind(x, y - 1, z), no = why => ({ why });
  const real = C.y === null ? null : C.y + y - C.level;
  let unsure = "", chance = 1;
  if (is("water") || is("swims")) {
    if (mob === "axolotl") { if (!here.water) return no("only in water"); if (!ON.axolotl.is.test(under.n)) return no("only in water right over clay"); }
    else if (mob === "glow_squid") { if (here.n !== "water") return no("only in water"); }
    else if (!here.water || !under.water || is("swims") && over.n !== "water") return no(is("swims") ? "only in water with water over and under it" : "only in water, at least 2 deep");
    if (over.stops) return no("needs room over it");
  } else if (is("lava")) {
    if (!here.lava) return no("only on lava");
    let up = 1; while (W.kind(x, y + up, z).lava) up++;
    if (W.kind(x, y + up, z).n !== "air") return no("needs air over the lava");
  } else {
    const on = is("animal") || is("bat") ? ON[mob === "polar_bear" && /frozen_ocean$/.test(biome.id) ? "ice_bear" : mob] || ON.animal : null;
    if (on && !on.is.test(under.n)) return no(`only on ${on.said}`);
    const floor = under.floor || (is("ocelot") || mob === "parrot") && /_leaves$/.test(under.n) || is("fire") && under.n === "magma_block" || mob === "polar_bear" && under.n === "ice";
    if (!floor && !is("anywhere")) return no(under === AIR ? "nothing to stand on" : under.water || under.lava ? `${under.called} is no floor` : `nothing spawns on ${under.called}`);
    for (const [K, high] of [[here, 0], [over, 1]]) {
      if (is("anywhere") && high && h <= 1) continue;
      if (K.whole) return no(high ? "the ceiling is too low" : "it's filled in");
      if (K.water || K.lava) return no(`${K.lava ? "lava" : "water"} is in the way`);
      if (is("anywhere")) continue;
      if (K.signal || K.hurts && !(K.n === "powder_snow" && /^(stray|polar_bear)$/.test(mob)) && !(K.n === "sweet_berry_bush" && mob === "fox") || K.burns && !is("fire")) return no(`${K.called} keeps it away`);
    }
  }
  if (is("wart") && under.n === "nether_wart_block") return no("not on nether wart block");
  if (is("ocelot")) { if (under.n !== "grass_block" && !/_leaves$/.test(under.n)) return no("only on grass or leaves"); chance = 2 / 3; }
  const hit = bump(W, x, y, z, w, h);
  if (hit === "in") return no(`${here.called} is in the way`);
  if (hit === "over") return no(h > 2 ? `needs ${Math.ceil(h)} blocks of height` : "the ceiling is too low");
  if (hit) return no(w > 2 ? `needs ${w > 3 ? "5 × 5" : "3 × 3"} blocks of room` : "needs more room to the sides");
  // water beside it, where its body reaches into that block (a slime can come small, so only its own)
  if (w > 1 && !is("water") && mob !== "slime" && mob !== "magma_cube") {
    const s = Math.ceil(w / 2 - 0.5);
    for (let dy = 0; dy < h; dy++) for (let dz = -s; dz <= s; dz++) for (let dx = -s; dx <= s; dx++) { const K = W.kind(x + dx, y + dy, z + dz); if (K.water || K.lava) return no(`${K.lava ? "lava" : "water"} beside it`); }
  }
  const lamp = W.light(x, y, z), sky = C.over || biome.group === "The End" ? W.sky(x, y, z) : 0, now = Math.max(lamp, sky - C.darker);   // `now`: with the night and the weather taken off
  if (is("slime")) return slime(biome, C, real, now, no);
  // the height it keeps to
  const H = mob === "drowned" && /river/.test(biome.id) || mob === "tropical_fish" && biome.id === "lush_caves" ? null : HEIGHTS[mob];
  if (H) { if (real === null) unsure = `only ${H[2]}`; else if (real < H[0] || real > H[1]) return no(`only ${H[2]}`); }
  if (is("swims")) {
    if (mob === "glow_squid" && Math.max(lamp, sky)) return no("only in the dark, no light at all");
    return { ok: true, unsure, chance: /river$/.test(biome.id) && mob === "salmon" ? 0.02 : 1 };
  }
  if (is("bat")) {
    if (!W.covered(x, y, z)) return no("only with something over it");
    if (now > 3) return no(`too much light (${now}, 3 at most)`);
    return { ok: true, unsure, chance: (4 - now) / 8 };
  }
  // an animal looks at the light with the sky as bright as by day, and off its own ground once more as it is now
  const home = under.n === "grass_block" || mob === "mooshroom" || mob === "turtle";
  if (is("animal") && Math.max(lamp, sky) < 9) return no(`too dark (${Math.max(lamp, sky)}, 9 at least)`);
  if ((is("animal") || is("ocelot")) && !home && now < 12) return no(`off grass it needs light 12 (${now} now)`);
  if (is("dim") && lamp > 11) return no(`too much light (${lamp}, 11 at most)`);
  if (mob === "ghast") chance = 1 / 20;
  if (!/bright|animal|ocelot|lava/.test(rules)) {
    if (biome.group === "Nether" ? lamp > 7 : lamp) return no(`too much light (${lamp}, ${biome.group === "Nether" ? "7 at most" : "it has to be 0"})`);
    if (is("sky") && sky < 15 && !(is("cold") && biome.id === "ice_caves")) return no("only under open sky");
    // the more sky, the more tries fail, whatever the hour; then the light as it is now, against a number from 0 to 7
    if (C.over) { const dark = Math.max(0, sky - (C.thunder ? 10 : C.darker)); if (dark > 7) return no("too bright by day"); chance *= (8 - dark) / 8; }
    chance *= (32 - sky) / 32;
    if (mob === "drowned") chance *= /river/.test(biome.id) ? 1 / 15 : 1 / 40;
  }
  return { ok: true, unsure, chance };
}
// a slime: in a swamp by the moon and the light, anywhere deep down in a slime chunk, where light doesn't matter
function slime(biome, C, real, now, no) {
  const swamp = /swamp$/.test(biome.id), luck = swamp ? C.moon * Math.max(0, 8 - now) / 8 : 0;
  if (real === null) return { ok: true, chance: 1, unsure: C.chunk ? `only below Y 40${swamp ? ", or here at Y 51 to 69" : ""}` : swamp ? "in a slime chunk below Y 40, or here at Y 51 to 69" : "only in a slime chunk, below Y 40" };
  if (real < 40) return C.chunk ? { ok: true, unsure: "", chance: 0.1 } : { ok: true, unsure: "only in a slime chunk", chance: 0.1 };
  if (!swamp || real < 51 || real > 69) return no(swamp ? "only below Y 40 or at Y 51 to 69" : "only below Y 40");
  return luck ? { ok: true, unsure: "", chance: luck } : no(C.moon ? `too much light (${now}, 7 at most)` : "none at a new moon");
}
// in water a mob can start at any depth: the first one down from the spot that will do
function checkAt(W, mob, biome, x, y, z, C) {
  let r = check(W, mob, biome, x, y, z, C);
  if (!MOBS[mob][2] || !MOBS[mob][2].includes("swims") || r.ok && !r.unsure) return r;
  for (let d = 1; d < DOWN && W.kind(x, y - d, z).water; d++) { const q = check(W, mob, biome, x, y - d, z, C); if (q.ok && (!r.ok || !q.unsure)) { r = q; if (!q.unsure) break; } else if (!r.ok && /^only in water/.test(r.why)) r = q; }
  return r;
}

// ---- the platform: every spot on the same level that joins the one clicked ----
function platform(W, [x0, y, z0]) {
  const lava = W.kind(x0, y, z0).lava, wet = W.kind(x0, y, z0).water && W.kind(x0, y - 1, z0).water, seen = new Set([x0 + "," + z0]), list = [[x0, z0]];
  const part = (x, z) => { const K = W.kind(x, y, z), F = W.kind(x, y - 1, z); return lava ? K.lava : wet ? K.water : !K.whole && K.high < 12 && F.boxes.length > 0; };
  let cut = false;
  for (let i = 0; i < list.length; i++) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = list[i][0] + dx, z = list[i][1] + dz, k = x + "," + z;
    if (seen.has(k) || !part(x, z)) continue;
    if (Math.abs(x - x0) > WIDE || Math.abs(z - z0) > WIDE) { cut = true; continue; }
    seen.add(k); list.push([x, z]);
  }
  return { spots: list, cut };
}
// the spot a click means: on top of the block, in front of a wall and down to its floor, or in the block's own space (a carpet, a plant)
function spotOf(W, hit) {
  const at = hit.at, K = W.kind(...at);
  if (!K.boxes.length) return at;
  if (hit.face[1] > 0) return K.high <= 8 && !K.floor && W.kind(at[0], at[1] - 1, at[2]).floor ? at : [at[0], at[1] + 1, at[2]];
  const s = at.map((v, a) => v + hit.face[a]);
  for (let n = 0; n < DOWN - 2 && !W.kind(s[0], s[1] - 1, s[2]).boxes.length; n++) s[1]--;
  return s;
}

// ---- saying it ----
const share = (w, total) => (w > total * 0.999 ? "every try" : w / total > 0.4 ? `${Math.round(w / total * 10)} in 10 tries` : `1 in ${Math.round(total / w)} tries`);
const cap = s => s[0].toUpperCase() + s.slice(1);
const count = (n, what) => `${n.toLocaleString("en")} ${what}${n === 1 ? "" : "s"}`;
const listed = L => (L.length < 2 ? L.join("") : L.slice(0, -1).join(", ") + " and " + L[L.length - 1]);
// what a platform holds: per monster its good spots and, when it has none, the commonest reason
function survey(W, biome, kind, spot, C) {
  const P = platform(W, spot), all = spawnsIn(biome, kind).map(s => ({ mob: s.mob, good: new Set(), unsure: "", why: new Map() }));
  P.spots.forEach(([x, z], i) => { for (const M of all) { const r = checkAt(W, M.mob, biome, x, spot[1], z, C); if (r.ok) { M.good.add(i); if (r.unsure) M.unsure = r.unsure; } else M.why.set(r.why, (M.why.get(r.why) || 0) + 1); } });
  return { spots: P.spots, cut: P.cut, all };
}
// rows for the spot clicked: who can, the likeliest first, then those it can't tell, then who can't, those with the same reason on one line
function spotRows(W, biome, kind, spot, C) {
  const yes = [], no = new Map(), L = spawnsIn(biome, kind);
  for (const s of L) {
    const r = checkAt(W, s.mob, biome, ...spot, C), odds = r.ok ? s.weight / s.total * r.chance : 0;
    if (r.ok) yes.push({ sure: r.unsure ? 0 : 1, odds: r.unsure ? s.weight / s.total : odds, row: { text: cap(mobName(s.mob)) + (r.unsure ? `: ${r.unsure}` : ""), value: r.unsure ? "can't tell" : share(odds, 1) } });
    else no.set(r.why, (no.get(r.why) || []).concat(mobName(s.mob)));
  }
  if (!yes.length && no.size === 1 && L.length > 1) return [{ text: `No ${KINDS[kind].one}: ${[...no.keys()][0]}`, value: "no" }];
  const rows = [];
  for (const [why, who] of no) for (let part = who; part.length;) {
    let n = part.length;
    while (n > 1 && part.slice(0, n).join(", ").length + why.length + 2 > 80) n--;
    rows.push({ text: `${cap(part.slice(0, n).join(", "))}: ${why}`, value: "no" }); part = part.slice(n);
  }
  return yes.sort((a, b) => b.sure - a.sure || b.odds - a.odds).map(q => q.row).concat(rows);
}
function headline(biome, kind, S) {
  const sure = S.all.filter(M => M.good.size && !M.unsure), any = new Set(sure.flatMap(M => [...M.good])), one = KINDS[kind].one;
  if (!S.all.length) return `No ${one}s spawn in ${biome.name} by themselves.`;
  if (!sure.length) return `No ${one} is sure to spawn on this platform.`;
  const on = `${any.size.toLocaleString("en")} of ${count(S.spots.length, "spot")}`, who = sure.map(M => mobs(M.mob));
  if (sure.length === 1) return `Only ${who[0]} spawn on this platform, on ${on}.`;
  return `${sure.length < 5 ? cap(listed(who)) : `${sure.length} kinds of ${one}`} spawn on this platform. ${on} ${any.size === 1 ? "is" : "are"} good for one of them.`;
}
// what goes for the whole spot
function notesFor(W, biome, kind, spot, S, C) {
  const notes = [], sky = W.sky(...spot);
  if (kind === "monsters" && C.over && sky >= 8) notes.push(C.thunder ? "In a thunderstorm monsters come by day too. Under the open sky many tries still fail; a roof fixes that." : C.time === "day" ? "By day the open sky keeps monsters away. A roof fixes that." : "Open to the sky: only at night, and even then most tries fail. A roof fixes both.");
  if (kind === "monsters" && SPACED.has(biome.id)) notes.push("In this biome the game also keeps them apart, so fewer come than there are spots.");
  if (S.cut) notes.push(`Counted ${WIDE} blocks out from your click; the platform goes on.`);
  return notes.join(" ");
}

(async () => {
  if (typeof blockbrush === "undefined") return;   // (loaded by scripts/spawn-facts, to be checked)
  const choices = (biome, kind) => { const L = [{ value: "any", label: KINDS[kind].mark }].concat(spawnsIn(biome, kind).map(s => ({ value: s.mob, label: cap(mobName(s.mob)) }))); return L.length > 1 ? L : L.concat({ value: "none", label: "Nothing" }); };
  const UNKNOWN = {
    monsters: "It can't know which chunks are slime chunks, structures with mobs of their own (a Nether fortress, a witch hut), where you stand, or mobs per hour.",
    animals: "Most animals come with new land. After that the game tries them only every 20 seconds, and stops at about 10 round you.",
    water: "It looks at every depth under each spot, down to 24 blocks. It can't know structures with mobs of their own (a monument), or where you stand."
  };
  let biome = biomes.get("plains"), W = null, hit = null, spot = null, S = null;
  const opt = o => Object.entries(o).map(([value, label]) => ({ value, label }));
  // which conditions matter for this biome and these mobs
  const shown = v => {
    const over = !/^(Nether|The End)$/.test(biome.group), slimes = v.kind === "monsters" && spawnsIn(biome, "monsters").some(s => s.mob === "slime");
    return { time: over && v.kind !== "water", weather: over && v.kind !== "water", known: over, y: over && !!v.known, chunk: slimes, moon: slimes && /swamp$/.test(biome.id) };
  };
  const asked = v => { const on = shown(v); return [
    { id: "time", kind: "choice", label: "Time", value: v.time, options: opt({ night: "Night", day: "Day" }), hidden: !on.time },
    { id: "weather", kind: "choice", label: "Weather", value: v.weather, options: opt({ clear: "Clear", rain: "Rain", thunder: "Thunder" }), hidden: !on.weather },
    { id: "moon", kind: "choice", label: "Moon", value: v.moon, options: opt({ full: "Full", gibbous: "Gibbous", quarter: "Half", crescent: "Crescent", new: "New" }), hidden: !on.moon }
  ]; };
  // asked for under the answers: most farms never need them
  const extra = v => { const on = shown(v); return [
    { id: "chunk", kind: "toggle", label: "It's a slime chunk", value: v.chunk, hidden: !on.chunk },
    { id: "known", kind: "toggle", label: "I know how high it is (Y)", value: v.known, hidden: !on.known },
    { id: "y", kind: "number", label: "Y of the spot you click", min: -63, max: 319, value: v.y, hidden: !on.y }
  ]; };
  const start = { kind: "monsters", time: "night", weather: "clear", moon: "full", chunk: false, known: false, y: 64 };
  let values = (await blockbrush.panel.show({
    title: "Who can spawn",
    fields: [
      { id: "biome", kind: "choice", label: "Biome", value: "plains", options: BIOMES.flatMap(([g]) => [...biomes.values()].filter(b => b.group === g).sort((a, b) => (a.name < b.name ? -1 : 1))).map(b => ({ value: b.id, label: b.name, group: b.group })) },
      { id: "kind", kind: "choice", label: "Show", value: start.kind, options: Object.entries(KINDS).map(([value, k]) => ({ value, label: k.label })) },
      ...asked(start),
      { id: "said", kind: "note", text: "Click the floor of your farm." },
      { id: "mark", kind: "choice", label: "Mark the spots for", value: "any", options: choices(biome, start.kind) },
      { id: "here", kind: "note", text: "" },
      { id: "all", kind: "note", text: "" },
      { id: "sky", kind: "note", text: "" },
      ...extra(start),
      { id: "unknown", kind: "note", text: UNKNOWN.monsters }
    ]
  })).values;

  // green where the chosen mob can spawn, a red cross where it can't, a frame round the spot clicked
  async function mark() {
    if (!S) return;
    const who = S.all.filter(M => values.mark === "any" || M.mob === values.mark), palette = [{ color: "#ffffff", shape: "box" }], at = new Map(), xyz = [...spot], ids = [0];
    S.spots.forEach(([x, z], i) => {
      const good = who.some(M => M.good.has(i) && (values.mark !== "any" || !M.unsure)), K = W.kind(x, spot[1], z), low = K.high / 16, up = K.water || K.lava ? 0.9 : low < 1 ? low : 0, k = good + "," + up;   // (on top of a carpet or a slab lying there, or of the water)
      if (!at.has(k)) { at.set(k, palette.length); palette.push({ color: good ? "#37c25a" : "#e5484d", shape: good ? "floor" : "cross", up }); }
      xyz.push(x, spot[1], z); ids.push(at.get(k));
    });
    await blockbrush.view.mark({ marks: { palette, xyz, ids } });
  }
  async function tell() {
    const kind = values.kind, C = conditions(values, biome, spot[1]);
    S = survey(W, biome, kind, spot, C);
    const good = S.all.filter(M => M.good.size);
    await blockbrush.panel.update({ fields: [
      { id: "said", kind: "note", text: headline(biome, kind, S) },
      S.all.length ? { id: "here", kind: "list", label: "On the spot you clicked", rows: spotRows(W, biome, kind, spot, C) } : { id: "here", kind: "note", text: "" },
      good.some(M => M.good.size < S.spots.length) ? { id: "all", kind: "list", label: "Good spots on the platform", rows: good.map(M => ({ text: cap(mobName(M.mob)) + (M.unsure ? `, ${M.unsure}` : ""), value: `${M.good.size.toLocaleString("en")} of ${S.spots.length.toLocaleString("en")}` })) } : { id: "all", kind: "note", text: "" },
      { id: "sky", kind: "note", text: notesFor(W, biome, kind, spot, S, C) }
    ] });
    await mark();
  }
  // One round at a time: what came meanwhile waits in `todo` for the next. "click", "build", or the id of a setting.
  let busy = false, todo = new Set();
  async function work(what) {
    if ([...what].some(id => !/^(click|build|mark)$/.test(id))) {
      biome = biomes.get(values.biome);
      // (no values sent back: a newer one may have been picked since)
      const fields = asked(values).concat(extra(values)).map(({ value, ...f }) => f);
      if (what.has("biome") || what.has("kind")) fields.push({ id: "mark", kind: "choice", label: "Mark the spots for", options: choices(biome, values.kind) }, { id: "unknown", kind: "note", text: UNKNOWN[values.kind] });
      values = (await blockbrush.panel.update({ fields })).values;
    }
    if (!hit) return;
    const at = hit, first = what.has("click") || !spot;
    if (first || what.has("build")) W = await look(at.at);
    if (first) spot = spotOf(W, at);
    if (what.size === 1 && what.has("mark")) await mark(); else await tell();
  }
  async function run(id) {
    todo.add(id);
    if (busy) return;
    busy = true;
    try { while (todo.size) { const what = todo; todo = new Set(); await work(what); } }
    catch (err) { if (err.code !== "stopped") await blockbrush.panel.update({ fields: [{ id: "said", kind: "note", text: `That didn't work: ${err.message}` }] }).catch(() => {}); }
    busy = false;
    if (todo.size) run([...todo][0]);
  }
  blockbrush.on("pick.clicked", h => { hit = h; run("click"); });
  // the farm changed: the same spot again, so you see each trapdoor count
  blockbrush.on("build.changed", () => { if (hit) run("build"); });
  blockbrush.on("panel.changed", e => { values = e.values; run(e.id); });
  await blockbrush.pick.start({ hint: "click the floor of your farm" });
})();
