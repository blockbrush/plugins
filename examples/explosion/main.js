// Explosion: click a block and it blows a crater there, as the game would. It reads the blocks round the click
// (which "read-clicks" allows), works out which ones go, and erases them in one undo step ("change-blocks").

// ---- how well each block stands up to a blast: the game's own numbers (Java 26.4). What's not listed has 6, as stone does ----
const WOOD = "(oak|spruce|birch|jungle|acacia|cherry|dark_oak|pale_oak|mangrove|poplar|bamboo|bamboo_mosaic|crimson|warped)";
const RESISTANCE = [
  [1200, "bedrock|(crying_)?obsidian|(chipped_|damaged_)?anvil|enchanting_table|end_portal(_frame)?|end_gateway|(repeating_|chain_)?command_block|barrier|light|structure_block|jigsaw|test(_instance)?_block|netherite_block|ancient_debris|respawn_anchor|reinforced_deepslate|heavy_core|ender_chest"],
  [100, "water|lava"], [50, "trial_spawner|vault"], [10, "creaking_heart"], [9, "end_stone.*|dragon_egg"], [6, "smooth_(red_)?sandstone.*|smooth_quartz.*|.*copper_(trap)?door|nether_brick_fence|hardened_clay"],
  [5, "spawner|iron_(trap)?door|bell"], [4.8, "hopper"], [4, "cobweb"], [2.8, "blue_ice"], [1.4, ".*glazed_terracotta"], [4.2, ".*terracotta|(smooth_|polished_)?basalt"], [1.8, ".*_concrete(_stairs|_slab)?"],
  [3.5, "(blast_)?furnace|(soul_|.*copper_)?lantern|dispenser|dropper|smoker|stonecutter|lodestone|crafter"], [0.65, "dirt_path"], [0.25, "suspicious_.*|powder_snow"], [0.75, "infested_.*|(polished_)?calcite.*"],
  [3, WOOD + "_(planks|stairs|slab|fence|fence_gate|door|trapdoor|shelf)|bamboo_mosaic|.*_ore|lapis_block|packed_mud|mud_brick.*|cocoa|beacon|observer|conduit|sculk_catalyst|sculk_shrieker|pointed_dripstone|sulfur_spike"],
  [2.5, ".*_table|(trapped_)?chest|dried_kelp_block|loom|barrel|lectern"], [2, ".*_(log|wood|hyphae)|(stripped_)?(crimson|warped)_stem|cauldron|.*_cauldron|.*shulker_box|(soul_)?campfire|(stripped_)?bamboo_block|bone_block"],
  [1.5, "(sticky_)?piston(_head)?|.*bookshelf|.*amethyst.*|ice_crystal|.*_sensor"], [1, ".*_(head|skull|sign|banner)|(carved_)?pumpkin|jack_o_lantern|melon|.*wart_block|bamboo(_sapling)?|shroomlight|dripstone_block"],
  [0.8, ".*_wool(_stairs|_slab)?|note_block|(chiseled_|cut_)?(red_)?sandstone(_stairs|_wall)?|(cut_)?red_sandstone_slab|(chiseled_)?quartz_(block|pillar|stairs|slab|bricks)"], [0.7, "(.*_)?rail|(muddy_)?mangrove_roots"],
  [0.6, "snow_brick.*|grass_block|gravel|farmland|clay|mycelium|composter|beehive|honeycomb_block|(wet_)?sponge"], [0.5, ".*dirt|(red_|soul_)?sand|.*_(pressure_plate|button|concrete_powder)|(packed_|frosted_|brittle_|chiseled_packed_)?ice|packed_ice_brick.*|icicle|(.*_)?cake|turtle_egg|sniffer_egg|podzol|lever|soul_soil|brewing_stand|hay_block|magma_block|target|mud"],
  [0.4, ".*_nylium|ladder|cactus|netherrack|chorus_plant|chorus_flower"], [0.3, ".*glass(_pane)?|.*froglight|glowstone|redstone_lamp|sea_lantern|bee_nest"], [0.2, ".*_(leaves|bed)|snow_block|.*mushroom_block|mushroom_stem|vine|glow_lichen|daylight_detector|sculk|sculk_vein"],
  [0.1, ".*_carpet|(.*_)?candle|snow|(pale_)?moss_block|big_dripleaf(_stem)?"],
  [0, "(.*_)?air|.*(sapling|propagule|roots|grass|fern|bush|seagrass|dandelion|torchflower|poppy|orchid|allium|bluet|tulip|daisy|cornflower|rose|valley|mushroom|torch|fire|crop|coral|fan|fungus|vines|vines_plant|azalea|eyeblossom|pot)|(attached_)?(melon|pumpkin)_stem|potted_.*|tnt|redstone_wire|wheat|cactus_flower|sugar_cane|nether_portal|repeater|resin_(clump|block)|lily_pad|nether_wart|tripwire(_hook)?|carrots|potatoes|comparator|slime_block|sunflower|lilac|peony|end_rod|beetroots|structure_void|kelp(_plant)?|dried_ghast|sea_pickle|bubble_column|scaffolding|nether_sprouts|honey_block|spore_blossom|pink_petals|wildflowers|leaf_litter|small_dripleaf|frogspawn|pale_hanging_moss|red_shrub|moving_piston|pitcher_plant"]
].map(([value, names]) => [value, new RegExp("^(" + names + ")$")]);

const base = name => name.replace(/^minecraft:/, "").replace(/\[.*$/, "");
const known = new Map();
function resistance(name) {
  let v = known.get(name);
  if (v === undefined) {
    const n = base(name), row = RESISTANCE.find(([, re]) => re.test(n));
    v = row ? row[0] : 6;
    if (/waterlogged=true/.test(name) || /^(seagrass|tall_seagrass|kelp|kelp_plant|bubble_column)$/.test(n)) v = Math.max(v, 100);   // the water in its space counts too
    known.set(name, v);
  }
  return v;
}

const POWERS = { creeper: 3, tnt: 4, charged: 6 };
const REACH = 64;      // how far from the click a plugin may read
const CHAIN_MAX = 150; // blasts from one click, when TNT sets off TNT
const key = (x, y, z) => x + "," + y + "," + z;
const powerOf = v => POWERS[v.kind] || v.own;
// how far a blast gets through open air (it loses 0.225 of its strength every 0.3 blocks)
const farthest = power => Math.ceil(power * 1.3 / 0.225 * 0.3) + 1;

async function around(c, r) {
  const { blocks } = await blockbrush.build.read({ box: { min: c.map(v => v - r), max: c.map(v => v + r) } });
  const at = new Map();
  blockbrush.eachBlock(blocks, (x, y, z, name) => at.set(key(x, y, z), name));
  return at;
}

// One blast at c: rays go out to every side, each with a strength of its own, and wear down on the blocks they pass.
function blast(at, gone, c, power) {
  const G = Math.min(40, Math.max(16, Math.round(power * 2.5))) - 1, tnt = [];
  for (let i = 0; i <= G; i++) for (let j = 0; j <= G; j++) for (let k = 0; k <= G; k++) {
    if (i && i < G && j && j < G && k && k < G) continue;
    let dx = i / G * 2 - 1, dy = j / G * 2 - 1, dz = k / G * 2 - 1;
    const d = Math.hypot(dx, dy, dz) / 0.3;
    dx /= d; dy /= d; dz /= d;
    let [x, y, z] = c;
    for (let f = power * (0.7 + Math.random() * 0.6); f > 0; f -= 0.225) {
      const bx = Math.round(x), by = Math.round(y), bz = Math.round(z), spot = key(bx, by, bz), name = gone.has(spot) ? undefined : at.get(spot);
      if (name !== undefined) {
        f -= (resistance(name) + 0.3) * 0.3;
        if (f > 0) { gone.set(spot, [bx, by, bz, name]); if (base(name) === "tnt") tnt.push([bx, by, bz]); }
      }
      x += dx; y += dy; z += dz;
    }
  }
  return tnt;
}

// Some of what flew out lies round the crater: whole blocks only, on whatever is still standing there.
const LOOSE = /_(stairs|slab|wall|fence|fence_gate|door|trapdoor|pane|carpet|button|pressure_plate|sign|banner|bed|leaves|candle|torch|head|skull|sapling|coral|fan|rail|bars|chain|lantern|shelf)$|glass|ice$|^(snow|torch|lever|ladder|vine|rail|lantern|chain|water|lava|tnt|short_grass|tall_grass|fern|bush|cobweb)$/;
const solid = name => name !== undefined && !LOOSE.test(base(name)) && resistance(name) > 0;
const broken = name => ({ grass_block: "dirt", stone: "cobblestone", deepslate: "cobbled_deepslate" }[base(name)] || name);
function rubble(at, gone, c, power, out) {
  const bits = [...gone.values()].filter(g => solid(g[3])), taken = new Set();
  for (let n = Math.round(bits.length * 0.12); n > 0; n--) {
    const a = Math.random() * Math.PI * 2, r = power * (0.3 + Math.random() * 1.5), x = Math.round(c[0] + Math.cos(a) * r), z = Math.round(c[2] + Math.sin(a) * r);
    const left = y => { const k = key(x, y, z); return gone.has(k) ? undefined : at.get(k); };
    for (let y = Math.round(c[1] + power); y >= c[1] - power * 2; y--) {
      const k = key(x, y, z);
      if (left(y) !== undefined) break;            // something else stands there
      if (!solid(left(y - 1))) continue;           // nothing to lie on yet
      if (taken.has(k)) break;
      taken.add(k);
      out.set(x, y, z, broken(bits[Math.floor(Math.random() * bits.length)][3]));
      break;
    }
  }
  return taken.size;
}

const command = power => `/summon creeper ~ ~ ~ {ExplosionRadius:${Math.round(power)}b,Fuse:0,ignited:1b}`;
const many = (n, what) => `${n.toLocaleString("en")} ${what}${n === 1 ? "" : "s"}`;

(async () => {
  let values = (await blockbrush.panel.show({
    title: "Explosion",
    fields: [
      { id: "kind", kind: "choice", label: "As strong as", value: "tnt",
        options: [{ value: "creeper", label: "Creeper" }, { value: "tnt", label: "TNT" }, { value: "charged", label: "Charged creeper" }, { value: "own", label: "My own" }] },
      { id: "own", kind: "slider", label: "My own strength", min: 1, max: 20, step: 1, value: 10 },
      { id: "chain", kind: "toggle", label: "TNT sets off TNT", value: true },
      { id: "rubble", kind: "toggle", label: "Leave rubble round it", value: false },
      { id: "said", kind: "note", text: "" },
      { id: "command", kind: "copy", label: "The same blast in the game", text: command(4) }
    ]
  })).values;

  const aim = () => blockbrush.pick.start({ radius: powerOf(values), hint: "click a block to blow it up" });
  await aim();
  blockbrush.on("panel.changed", async e => {
    // moving the strength slider means you want your own
    if (e.id === "own" && e.values.kind !== "own") e.values = (await blockbrush.panel.update({ values: { kind: "own" } })).values;
    values = e.values;
    await blockbrush.panel.update({ fields: [{ id: "command", text: command(powerOf(values)) }] });
    await aim();
  });

  const say = text => blockbrush.panel.update({ fields: [{ id: "said", text }] });
  let busy = false;
  blockbrush.on("pick.clicked", async hit => {
    if (busy) return;
    busy = true;
    try {
      const power = powerOf(values), at0 = hit.at;
      // on the face clicked, as something standing against it would be
      const c = at0.map((v, a) => v + hit.face[a] * 0.51);
      let wide = Math.min(REACH, farthest(power)), at = await around(at0, wide);
      const gone = new Map(), queue = blast(at, gone, c, power);
      if (values.chain && queue.length) {
        if (wide < REACH) { wide = REACH; at = await around(at0, wide); }
        for (let n = 0; queue.length && n < CHAIN_MAX; n++) queue.push(...blast(at, gone, queue.shift(), POWERS.tnt));
      }
      if (!gone.size) { await say("Nothing there gives way: it's too tough for this blast."); return; }
      const out = blockbrush.blocks();
      for (const [x, y, z] of gone.values()) out.erase(x, y, z);
      const bits = values.rubble ? rubble(at, gone, c, power, out) : 0;
      const did = await blockbrush.build.change({ blocks: out.done(), say: "Crater", name: "Rubble" });
      await say(did.erased + did.changed ? `${many(did.erased + did.changed, "block")} blown away${bits ? `, ${many(did.added + did.changed, "bit")} of rubble` : ""}. Undo brings it back.`
        : "Nothing changed: those blocks are locked, or outside your selection.");
    } catch (err) {
      if (err.code === "denied") await say("Changing blocks isn't allowed. You can change that under Plugins.");
      else if (err.code === "busy") blockbrush.notify("Blockbrush is busy, try again in a moment", "error");
      else if (err.code !== "stopped") await say(`That didn't work: ${err.message}`);
    } finally { busy = false; }
  });
})();
