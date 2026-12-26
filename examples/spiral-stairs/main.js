// Spiral stairs: click the block its middle stands on and it winds up from there, or down into the ground. Settings
// changed afterwards change the staircase where it stands. It reads the blocks round the click ("read-clicks"), clears
// the way where something stands in it ("change-blocks") and adds the staircase as an object of its own ("add-object").
// The settings stay with the object, so any staircase can be picked again later and changed, whatever was built since.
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
// `unseen(y)`: too far up to be told, so the way is cleared there without asking. Gives back its blocks, with air where
// the way has to be cleared.
function spiral({ way, radius, width, height, turn, from, steps, pillar, edge, railing, clear }, solid = () => false, keepMiddle = false, unseen = () => false) {
  // (pillar, edge and railing are "" when switched off; without a pillar the middle is open)
  const spots = new Map(), slab = base(steps), post = base(pillar), string = base(edge), fence = base(railing);
  const inner = Math.max(!post ? Math.min(2, radius - 2) : 0, radius - width), sign = turn === "ccw" ? -1 : 1, down = way === "down";
  const reach = radius + 2, last = height * 2 - 1;
  const inMiddle = (x, z) => Math.hypot(x, z) <= inner + 0.3, inStep = (x, z) => !inMiddle(x, z) && Math.hypot(x, z) <= radius + 0.4;
  const free = (x, y, z) => { if (clear && (unseen(y) || solid(x, y, z)) && !spots.has(key(x, y, z))) spots.set(key(x, y, z), [x, y, z, null]); };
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
    const mid = inMiddle(x, z), on = inStep(x, z), by = !on && (string || fence) && (!mid || (!post && inner >= 2)) && ROUND.some(([i, k]) => inStep(x + i, z + k));
    if (on) cells.set(key(x, z), [x, z, step(x, z)]); else if (by) edges.set(key(x, z), [x, z, step(x, z)]);
    if (mid && post) for (let y = 0; y < height + (fence ? 1 : 0); y++) { if (!(keepMiddle && !x && !z && solid(x, y, z))) put(x, y, z, post); }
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
  // the edge is whole blocks, so a railing stands on it (with no edge it runs down beside the steps instead); the railing
  // stays open where you get on and off
  each(edges, (x, z, to, low, h) => {
    if (h < 1) return;
    if (!string && h > last) { if (down) spots.delete(key(x, to >> 1, z)); return; }   // the ground stays, to step off onto
    for (let y = low >> 1; y <= to >> 1; y++) put(x, y, z, string || fence);
    if (fence && h <= last) put(x, (to >> 1) + 1, z, fence);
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
      { id: "steps", kind: "block", label: "Steps", value: "minecraft:oak_slab", only: "slab" },
      { id: "pillar", kind: "block", label: "Pillar", optional: true, value: "minecraft:dark_oak_log", only: "full" },
      { id: "edge", kind: "block", label: "Edge", optional: true, value: "minecraft:dark_oak_planks", only: "full" },
      { id: "railing", kind: "block", label: "Railing", optional: true, value: "minecraft:dark_oak_fence" },
      { id: "clear", kind: "toggle", label: "Clear what's in the way", value: true },
      { id: "said", kind: "note", text: "" }
    ]
  })).values;

  const say = text => blockbrush.panel.update({ fields: [{ id: "said", kind: "note", text }] });
  const aim = () => blockbrush.pick.start({ radius: values.radius, ground: true, hint: values.way === "up" ? "click the block its middle stands on" : "click the block its middle goes down from" });
  const waiting = () => { const { count, turns } = spiral(values); return say(`Click where the middle goes. ${many(count, "block")}, ${turns.toFixed(1)} times round.`); };

  // `spot`: the block clicked for a new staircase. `mine`: the one standing that the settings change, { uid, at, data }.
  let spot = null, mine = null, busy = false, again = false;
  async function build() {
    const v = values, down = v.way === "down";
    if (down && v.height > REACH - 4) { await say(`Going down, ${REACH - 4} blocks is the most.`); return; }
    const picked = mine, old = picked && await blockbrush.objects.get({ uid: picked.uid });   // (it may have been moved)
    // The level it starts from: over the block when its top was clicked, else at the block itself, winding round it (`side`).
    // Going down it's the top, a block higher when it winds round the block.
    const side = old ? old.data.side : spot.face[1] === 0;
    let x, y, z;
    if (old) { const was = old.data.values; [x, y, z] = old.at; if (was.way === "down") y += was.height - (side ? 1 : 0); }
    else { ({ x, y, z } = spot); if (spot.block !== null && spot.face[1] > 0) y++; }
    const low = down ? y + (side ? 1 : 0) - v.height : y, r = WIDEST + 2, top = y + REACH - 4;
    const { blocks } = await blockbrush.build.read({ box: { min: [x - r, y - REACH + 4, z - r], max: [x + r, top, z + r] }, without: old ? old.uid : undefined });
    const there = new Set(); blockbrush.eachBlock(blocks, (...b) => there.add(key(b[0], b[1], b[2])));
    const plan = spiral(v, (a, b, c) => there.has(key(a + x, b + low, c + z)), side, b => b + low > top);
    if (!plan.count) { await say("There's no room for it there. Turn on Clear what's in the way."); return; }
    const data = { values: v, side };
    const done = await blockbrush.objects.add({ name: `Spiral stairs ${v.radius} × ${v.height}`, blocks: plan.blocks, place: { at: [x, low, z] }, carve: v.clear, replace: old ? old.uid : false, data });
    if (mine !== picked) return;   // another one was picked meanwhile: that's the one the settings are for now
    mine = { uid: done.uid, at: done.at, data };
    await say(`${many(done.count, "block")}, ${plan.turns.toFixed(1)} times round${done.erased ? `, ${many(done.erased, "block")} cleared for it` : ""}.${!v.clear && low + v.height + HEAD > top ? ` Past ${REACH - 4} blocks up it can't see what's in the way.` : ""} Change a setting and it changes with it. Click somewhere else for another.`);
  }
  // one at a time: a setting changed meanwhile is built once this one stands
  async function run() {
    if (busy) { again = true; return; }
    busy = true;
    try { do { again = false; await build(); } while (again); }
    catch (err) {
      if (err.code === "changed") { mine = spot = null; await say(`${err.message} Click where the middle of a new one goes.`); }   // undone, deleted, turned…
      else if (err.code === "denied") await say("That isn't allowed. You can change it under Plugins.");
      else if (err.code === "busy") blockbrush.notify("Blockbrush is busy, try again in a moment", "error").catch(() => {});
      else if (err.code !== "stopped") await say(`That didn't work: ${err.message}`);
    } finally { busy = false; }
  }
  blockbrush.on("pick.block", hit => { if (busy) return; spot = hit; mine = null; return run(); });
  // one of its staircases was picked (or an undo gave it other settings): the panel shows its settings and changes that one
  blockbrush.on("object.open", async o => {
    mine = o;
    values = (await blockbrush.panel.update({ values: o.data.values })).values;
    aim().catch(() => {});
    await say("This staircase's settings. Change one and it changes where it stands. Click somewhere else for another.");
  });
  blockbrush.on("panel.change", async e => {
    values = e.values;
    if (e.id === "radius" || e.id === "way") aim().catch(() => {});
    await (mine || busy ? run() : waiting());
  });
  await aim(); if (!mine) await waiting();
})();
