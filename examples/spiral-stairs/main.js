// Spiral stairs: click the block its middle stands on and it winds up from there, or down into the ground. Settings
// changed afterwards change the staircase where it stands. It reads the blocks round the click ("read-clicks"), clears
// the way where something stands in it ("change-blocks") and adds the staircase as an object of its own ("add-object").
//
// The steps are slabs, each half a block above the last, so you walk up without jumping and there's no way a step has
// to face: stairs only face four ways, which breaks up a circle.

const TAU = Math.PI * 2;
const HEAD = 3;        // the room kept free over a step, in blocks
const REACH = 64;      // how far from the click a plugin may read
const WIDEST = 16;     // the largest radius
const FROM = { east: 0, south: TAU / 4, west: TAU / 2, north: TAU * 3 / 4 };

// The block's name, without "minecraft:" and without any [properties].
const base = name => String(name).replace(/^minecraft:/, "").replace(/\[.*$/, "");
const key = (...at) => at.join();
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]], ROUND = [...SIDES, [1, 1], [1, -1], [-1, 1], [-1, -1]];

// The staircase about 0, 0, its lowest step at y 0. `solid(x, y, z)` says whether something stands there already.
// Gives back its blocks, with air where the way has to be cleared.
function spiral({ way, radius, width, height, turn, from, middle, side, steps, pillar, edge, railing, clear }, solid = () => false, keepMiddle = false) {
  const spots = new Map(), slab = base(steps), post = base(pillar), string = base(edge), fence = base(railing);
  const inner = Math.max(middle === "open" ? Math.min(2, radius - 2) : 0, radius - width), sign = turn === "ccw" ? -1 : 1, down = way === "down";
  const reach = radius + 2, last = height * 2 - 1;
  const inMiddle = (x, z) => Math.hypot(x, z) <= inner + 0.3, inStep = (x, z) => !inMiddle(x, z) && Math.hypot(x, z) <= radius + 0.4;
  const free = (x, y, z) => { if (clear && solid(x, y, z) && !spots.has(key(x, y, z))) spots.set(key(x, y, z), [x, y, z, null]); };
  // what's in the way is cleared, or stays and that bit of the staircase is left out
  const put = (x, y, z, name) => { if (clear || !solid(x, y, z)) spots.set(key(x, y, z), [x, y, z, name]); };

  // Steps are counted in half blocks, `last` being the top one, and the top goes on level for a bit, to step off. You get
  // on (or off, going down) on the side asked for. A step is about two blocks long at the outer edge, but never so short
  // that it's more than half a block up from one spot to the next anywhere on it: round a thin pillar there are only
  // eight spots, so there are only eight steps in a turn. In fours, so every quarter looks the same.
  let perTurn = Math.max(8, 4 * Math.round(TAU * radius / 8)), landing, start;
  const step = (x, z) => Math.floor((((sign * Math.atan2(z, x) - start) % TAU + TAU) % TAU) / TAU * perTurn + 1e-6) % perTurn;
  const even = () => {
    for (let x = -radius; x <= radius; x++) for (let z = -radius; z <= radius; z++) if (inStep(x, z)) for (const [i, k] of SIDES) {
      const d = inStep(x + i, z + k) ? (step(x, z) - step(x + i, z + k) + perTurn) % perTurn : 0;
      if (d > 1 && d < perTurn - 1) return false;
    }
    return true;
  };
  for (;; perTurn -= 4) {
    landing = Math.max(2, Math.round(perTurn / 6));
    start = sign * FROM[from] - ((down ? last + Math.floor(landing / 2) : 0) + 0.5) * TAU / perTurn;
    if (perTurn <= 8 || even()) break;
  }

  // the spots seen from above: the steps, and the edge along them (outside, and round an open middle)
  const cells = new Map(), edges = new Map();
  for (let x = -reach; x <= reach; x++) for (let z = -reach; z <= reach; z++) {
    const mid = inMiddle(x, z), on = inStep(x, z), by = !on && side !== "none" && (!mid || (middle === "open" && inner >= 2)) && ROUND.some(([i, k]) => inStep(x + i, z + k));
    if (on) cells.set(key(x, z), [x, z, step(x, z)]); else if (by) edges.set(key(x, z), [x, z, step(x, z)]);
    if (mid && middle === "pillar") for (let y = 0; y < height + (side === "rail" ? 1 : 0); y++) { if (!(keepMiddle && !x && !z && solid(x, y, z))) put(x, y, z, post); }
    else if (down && (mid || on || by)) for (let y = 0; y < height; y++) if (!(keepMiddle && !x && !z)) free(x, y, z);
  }

  // How many steps lower the lowest neighbour of a spot is: it reaches down to just over it, so nothing shows between.
  const drop = (at, x, z, w) => Math.max(0, ...SIDES.map(([i, k]) => {
    const n = at.get(key(x + i, z + k)); if (!n) return 0;
    const d = (w - n[2] + perTurn) % perTurn; return d < perTurn / 2 ? d : 0;
  }));
  const each = (at, fn) => { for (const [x, z, w] of at.values()) for (let h = w; h <= last + landing; h += perTurn) { const to = Math.min(h, last); fn(x, z, to, Math.min(to, Math.max(0, h - drop(at, x, z, w) + 1)), h); } };
  each(cells, (x, z, to, low) => { for (let y = low >> 1; y <= (to >> 1) + HEAD; y++) if (y >= height || !down) free(x, y, z); });
  each(cells, (x, z, to, low) => {
    for (let y = low >> 1; y <= to >> 1; y++) put(x, y, z, `${slab}[type=${low <= y * 2 ? to >= y * 2 + 1 ? "double" : "bottom" : "top"}]`);
  });
  // the edge is whole blocks, so a railing stands on it; both stay open where you get on and off
  each(edges, (x, z, to, low, h) => {
    if (h < 1) return;
    for (let y = low >> 1; y <= to >> 1; y++) put(x, y, z, string);
    if (side === "rail" && h <= last) put(x, (to >> 1) + 1, z, fence);
  });
  const out = blockbrush.blocks();
  let count = 0;
  for (const [x, y, z, name] of spots.values()) if (name) { out.set(x, y, z, name); count++; } else out.erase(x, y, z);
  return { blocks: out.done(), count, turns: height * 2 / perTurn };
}

const many = (n, what) => `${n.toLocaleString("en")} ${what}${n === 1 ? "" : "s"}`;

(async () => {
  let values = (await blockbrush.panel.show({
    title: "Spiral stairs",
    fields: [
      { id: "way", kind: "choice", label: "From the block you click", value: "up", options: [{ value: "up", label: "Up" }, { value: "down", label: "Down" }] },
      { id: "height", kind: "number", label: "How many blocks", min: 3, max: 256, value: 16 },
      { id: "radius", kind: "slider", label: "Radius", min: 2, max: WIDEST, step: 1, value: 5, live: true },
      { id: "width", kind: "slider", label: "Width of the steps", min: 2, max: 8, step: 1, value: 4, live: true },
      { id: "turn", kind: "choice", label: "Going up, it turns", value: "cw",
        options: [{ value: "cw", label: "Clockwise" }, { value: "ccw", label: "Anticlockwise" }] },
      { id: "from", kind: "choice", label: "You get on from the", value: "south",
        options: [{ value: "north", label: "North" }, { value: "east", label: "East" }, { value: "south", label: "South" }, { value: "west", label: "West" }] },
      { id: "middle", kind: "choice", label: "In the middle", value: "pillar",
        options: [{ value: "pillar", label: "A pillar" }, { value: "open", label: "Open" }] },
      { id: "side", kind: "choice", label: "Along the steps", value: "rail",
        options: [{ value: "none", label: "Nothing" }, { value: "edge", label: "An edge" }, { value: "rail", label: "A railing" }] },
      { id: "steps", kind: "block", label: "Steps", value: "minecraft:oak_slab", only: "slab" },
      { id: "pillar", kind: "block", label: "Pillar", value: "minecraft:dark_oak_log", only: "full" },
      { id: "edge", kind: "block", label: "Edge", value: "minecraft:dark_oak_planks", only: "full" },
      { id: "railing", kind: "block", label: "Railing", value: "minecraft:dark_oak_fence" },
      { id: "clear", kind: "toggle", label: "Clear what's in the way", value: true },
      { id: "said", kind: "note", text: "" }
    ]
  })).values;

  const say = text => blockbrush.panel.update({ fields: [{ id: "said", kind: "note", text }] });
  const aim = () => blockbrush.pick.start({ radius: values.radius, ground: true, hint: values.way === "up" ? "click the block its middle stands on" : "click the block its middle goes down from" });
  const waiting = () => { const { count, turns } = spiral(values); return say(`Click where the middle goes. ${many(count, "block")}, ${turns.toFixed(1)} times round.`); };

  // `spot`: the block clicked. `there`: what stood round it then, before the staircase. `standing`: it's built, so a
  // setting changes it where it stands.
  let spot = null, there = null, standing = false, busy = false, again = false;
  async function build() {
    const v = values, side = spot.face[1] === 0, down = v.way === "down";
    if (down && v.height > REACH - 4) { await say(`Going down, ${REACH - 4} blocks is the most.`); return; }
    // the click's level: over the block when its top was clicked, else at the block itself, winding round it
    const over = spot.block !== null && spot.face[1] > 0 ? 1 : 0;
    const low = down ? spot.y + (side ? 1 : over) - v.height : spot.y + over;
    if (!there) {
      const r = WIDEST + 2, { blocks } = await blockbrush.build.read({ box: { min: [spot.x - r, spot.y - REACH, spot.z - r], max: [spot.x + r, spot.y + REACH, spot.z + r] } });
      there = new Set(); blockbrush.eachBlock(blocks, (x, y, z) => there.add(key(x, y, z)));
    }
    const plan = spiral(v, (x, y, z) => there.has(key(x + spot.x, y + low, z + spot.z)), side);
    if (!plan.count) { await say("There's no room for it there. Turn on Clear what's in the way."); return; }
    const done = await blockbrush.objects.add({ name: `Spiral stairs ${v.radius} × ${v.height}`, blocks: plan.blocks, place: { at: [spot.x, low, spot.z] }, carve: v.clear, replace: standing });
    standing = done.replaced !== undefined;   // (a Blockbrush from before `replace` can only add)
    await say(`${many(done.count, "block")}, ${plan.turns.toFixed(1)} times round${done.erased ? `, ${many(done.erased, "block")} cleared for it` : ""}. Change a setting and it changes with it. Click somewhere else for another.`);
  }
  // one at a time: a setting changed meanwhile is built once this one stands
  async function run() {
    if (busy) { again = true; return; }
    busy = true;
    try { do { again = false; await build(); } while (again); }
    catch (err) {
      if (err.code === "changed") { standing = false; spot = there = null; await waiting(); }   // undone, or something else was built since
      else if (err.code === "denied") await say("That isn't allowed. You can change it under Plugins.");
      else if (err.code === "busy") blockbrush.notify("Blockbrush is busy, try again in a moment", "error").catch(() => {});
      else if (err.code !== "stopped") await say(`That didn't work: ${err.message}`);
    } finally { busy = false; }
  }
  blockbrush.on("pick.block", hit => { if (busy) return; spot = hit; there = null; standing = false; return run(); });
  blockbrush.on("panel.change", async e => {
    values = e.values;
    if (e.id === "radius" || e.id === "way") aim().catch(() => {});
    await (standing ? run() : waiting());
  });
  await aim(); await waiting();
})();
