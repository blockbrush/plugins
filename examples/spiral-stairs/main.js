// Spiral stairs: click the block its middle stands on and it winds up from there, or down into the ground. It reads the
// blocks round the click ("read-clicks"), clears the way where something stands in it ("change-blocks") and adds the
// staircase as an object of its own ("add-object").
//
// The steps are slabs, each half a block above the last, so you walk up without jumping and there's no way a step has
// to face: stairs only face four ways, which breaks up a circle.

const TAU = Math.PI * 2;
const RAIL = 2;        // how high the railing's posts are, in blocks
const HEAD = 2;        // the room kept free over a step, in blocks
const REACH = 64;      // how far from the click a plugin may read
const FROM = { east: 0, south: TAU / 4, west: TAU / 2, north: TAU * 3 / 4 };

// The block's name, without "minecraft:" and without any [properties].
const base = name => String(name).replace(/^minecraft:/, "").replace(/\[.*$/, "");
const key = (...at) => at.join();
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]], ROUND = [...SIDES, [1, 1], [1, -1], [-1, 1], [-1, -1]];

// The staircase about 0, 0, its lowest step at y 0. `solid(x, y, z)` says whether something stands there already.
// Gives back its blocks and the spots to clear first.
function spiral({ way, radius, width, height, turn, from, middle, steps, pillar, rail, railing, clear }, solid = () => false, keepMiddle = false) {
  const out = blockbrush.blocks(), away = new Map(), slab = base(steps), post = base(pillar), fence = base(railing);
  const inner = Math.max(0, radius - width), sign = turn === "ccw" ? -1 : 1, down = way === "down";
  const reach = radius + 2, inMiddle = (x, z) => Math.hypot(x, z) <= inner + 0.3, inStep = (x, z) => !inMiddle(x, z) && Math.hypot(x, z) <= radius + 0.4;
  const free = (x, y, z) => { if (solid(x, y, z)) away.set(key(x, y, z), [x, y, z]); };
  // what's in the way is cleared, or stays and that bit of the staircase is left out
  const put = (x, y, z, name) => { if (!solid(x, y, z)) out.set(x, y, z, name); else if (clear) { free(x, y, z); out.set(x, y, z, name); } };

  // A step is about a block long at its outer edge. Steps are counted in half blocks, `last` being the top one, and the
  // top goes on level for a sixth of a turn, to step off. You get on (or off, going down) on the side asked for.
  const perTurn = Math.max(10, Math.round(TAU * (radius - 0.2))), last = height * 2 - 1, landing = Math.round(perTurn / 6);
  const start = sign * FROM[from] - ((down ? last + landing / 2 : 0) + 0.5) * TAU / perTurn;
  const step = (x, z) => Math.floor((((sign * Math.atan2(z, x) - start) % TAU + TAU) % TAU) / TAU * perTurn + 1e-6) % perTurn;

  const cells = new Map(), rails = new Map();
  for (let x = -reach; x <= reach; x++) for (let z = -reach; z <= reach; z++) {
    if (inMiddle(x, z)) {
      const own = keepMiddle && x === 0 && z === 0;                       // it winds round what stands there
      for (let y = 0; y < height; y++) {
        if (own && solid(x, y, z)) continue;
        if (middle === "pillar") put(x, y, z, post); else if (clear && down) free(x, y, z);
      }
    }
    if (inStep(x, z)) { cells.set(key(x, z), [x, z, step(x, z)]); if (clear && down) for (let y = 0; y < height; y++) free(x, y, z); }
    else if (rail && !(inMiddle(x, z) && (middle === "pillar" || inner < 2)) && ROUND.some(([i, k]) => inStep(x + i, z + k))) rails.set(key(x, z), [x, z, step(x, z)]);
  }

  // How many steps lower the lowest neighbour of a spot is: a step reaches down to just over it, so there are no gaps to
  // see through where the steps get narrow, and the railing joins up.
  const drop = (at, x, z, w) => Math.max(0, ...SIDES.map(([i, k]) => {
    const n = at.get(key(x + i, z + k)); if (!n) return 0;
    const d = (w - n[2] + perTurn) % perTurn; return d < perTurn / 2 ? d : 0;
  }));
  const each = (at, fn) => { for (const [x, z, w] of at.values()) for (let h = w; h <= last + landing; h += perTurn) fn(x, z, Math.min(h, last), h - drop(at, x, z, w), h); };
  each(cells, (x, z, to, below) => {
    const low = Math.min(to, Math.max(0, below + 1));
    if (clear) for (let y = low >> 1; y <= (to >> 1) + HEAD; y++) if (y >= height || !down) free(x, y, z);
    for (let y = low >> 1; y <= to >> 1; y++) put(x, y, z, `${slab}[type=${low <= y * 2 ? to >= y * 2 + 1 ? "double" : "bottom" : "top"}]`);
  });
  each(rails, (x, z, to, below, h) => {
    if (h === 0 || h > last) return;                                    // open where you get on and off
    const y = to >> 1;
    for (let i = Math.min(y, Math.max(0, Math.min(to, below) >> 1) + RAIL - 1); i < y + RAIL; i++) if (!solid(x, i, z)) out.set(x, i, z, fence);
  });
  return { blocks: out.done(), count: out.count, away: [...away.values()], turns: height * 2 / perTurn };
}

const many = (n, what) => `${n.toLocaleString("en")} ${what}${n === 1 ? "" : "s"}`;

(async () => {
  let values = (await blockbrush.panel.show({
    title: "Spiral stairs",
    fields: [
      { id: "way", kind: "choice", label: "From the block you click", value: "up", options: [{ value: "up", label: "Up" }, { value: "down", label: "Down" }] },
      { id: "height", kind: "number", label: "How many blocks", min: 3, max: 256, value: 16 },
      { id: "radius", kind: "slider", label: "Radius", min: 2, max: 16, step: 1, value: 4 },
      { id: "width", kind: "slider", label: "Width of the steps", min: 2, max: 8, step: 1, value: 4 },
      { id: "turn", kind: "choice", label: "Going up, it turns", value: "cw",
        options: [{ value: "cw", label: "Clockwise" }, { value: "ccw", label: "Anticlockwise" }] },
      { id: "from", kind: "choice", label: "You get on from the", value: "south",
        options: [{ value: "north", label: "North" }, { value: "east", label: "East" }, { value: "south", label: "South" }, { value: "west", label: "West" }] },
      { id: "middle", kind: "choice", label: "In the middle", value: "pillar",
        options: [{ value: "pillar", label: "A pillar" }, { value: "open", label: "Open" }] },
      { id: "steps", kind: "block", label: "Steps", value: "minecraft:oak_slab", only: "slab" },
      { id: "pillar", kind: "block", label: "Pillar", value: "minecraft:oak_log", only: "full" },
      { id: "rail", kind: "toggle", label: "Railing", value: false },
      { id: "railing", kind: "block", label: "Railing's block", value: "minecraft:oak_fence" },
      { id: "clear", kind: "toggle", label: "Clear what's in the way", value: true },
      { id: "said", kind: "note", text: "" }
    ],
    buttons: [{ id: "again", label: "Build it there again" }]
  })).values;

  const say = text => blockbrush.panel.update({ fields: [{ id: "said", kind: "note", text }] });
  const aim = async () => {
    const { count, turns } = spiral(values);
    await blockbrush.pick.start({ radius: values.radius, ground: true, hint: values.way === "up" ? "click the block its middle stands on" : "click the block its middle goes down from" });
    await say(`Click where the middle goes. ${many(count, "block")}, ${turns.toFixed(1)} times round.`);
  };
  await aim();
  blockbrush.on("panel.change", async e => { values = e.values; await aim(); });

  let busy = false, spot = null;
  async function build() {
    if (busy) return;
    if (!spot) { await say("Click the block its middle goes on first."); return; }
    busy = true;
    try {
      const v = values, side = spot.face[1] === 0, down = v.way === "down";
      if (down && v.height > REACH - 4) { await say(`Going down, ${REACH - 4} blocks is the most.`); return; }
      // the click's level: over the block when its top was clicked, else at the block itself, winding round it
      const over = spot.block !== null && spot.face[1] > 0 ? 1 : 0;
      const low = down ? spot.y + (side ? 1 : over) - v.height : spot.y + over;
      const r = v.radius + 2, cap = (n, c) => Math.max(c - REACH, Math.min(c + REACH, n));
      const { blocks } = await blockbrush.build.read({ box: { min: [spot.x - r, cap(low, spot.y), spot.z - r], max: [spot.x + r, cap(low + v.height + 3, spot.y), spot.z + r] } });
      const there = new Set();
      blockbrush.eachBlock(blocks, (x, y, z) => there.add(key(x - spot.x, y - low, z - spot.z)));
      const plan = spiral(v, (x, y, z) => there.has(key(x, y, z)), side);
      if (!plan.count) { await say("There's no room for it there. Turn on Clear what's in the way."); return; }
      let cleared = 0;
      if (plan.away.length) {
        const out = blockbrush.blocks();
        for (const [x, y, z] of plan.away) out.erase(x + spot.x, y + low, z + spot.z);
        cleared = (await blockbrush.build.change({ blocks: out.done(), say: "Room for the stairs" })).erased;
      }
      const added = await blockbrush.objects.add({ name: `Spiral stairs ${v.radius} × ${v.height}`, blocks: plan.blocks, place: { at: [spot.x, low, spot.z] } });
      await say(`${many(added.count, "block")} added${cleared ? `, ${many(cleared, "block")} cleared for it. Undo twice` : ". Undo"} to take it back, change something, then Build it there again.`);
    } catch (err) {
      if (err.code === "denied") await say("That isn't allowed. You can change it under Plugins.");
      else if (err.code === "busy") blockbrush.notify("Blockbrush is busy, try again in a moment", "error");
      else if (err.code !== "stopped") await say(`That didn't work: ${err.message}`);
    } finally { busy = false; }
  }
  blockbrush.on("pick.block", hit => { if (busy) return; spot = hit; return build(); });
  blockbrush.on("panel.button", ({ id }) => id === "again" ? build() : undefined);
})();
