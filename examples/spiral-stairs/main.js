// Spiral stairs: a generator. It shows a panel, works the staircase out as blocks and adds it to the build as a new
// object (one undo step). It reads nothing from the build, so it asks only for "add-object".
//
// The steps are slabs, each half a block above the last, so you walk up without jumping and there's no way a step has
// to face: stairs only face four ways, which breaks up a circle.

const TAU = Math.PI * 2;
const TALL = 2;        // how high the railing's posts are

// The block's name, without "minecraft:" and without any [properties].
const base = name => String(name).replace(/^minecraft:/, "").replace(/\[.*$/, "");
const key = (x, z) => x + "," + z;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]], ROUND = [...SIDES, [1, 1], [1, -1], [-1, 1], [-1, -1]];

function spiral({ radius, width, height, turn, middle, steps, pillar, rail, railing }) {
  const b = blockbrush.blocks(), slab = base(steps), post = base(pillar), fence = base(railing);
  const inner = Math.max(0, radius - width), sign = turn === "ccw" ? -1 : 1;
  const reach = radius + 2, inStep = (x, z) => { const d = Math.hypot(x, z); return d > inner + 0.3 && d <= radius + 0.4; };

  // A step is about a block long at its outer edge. Steps are counted in half blocks, `last` being the top one, and the
  // top goes on level for a sixth of a turn, to step off.
  const perTurn = Math.max(10, Math.round(TAU * (radius - 0.2))), last = height * 2 - 1, landing = Math.round(perTurn / 6);
  const wedge = (x, z) => Math.floor(((sign * Math.atan2(z, x) + TAU) % TAU) / TAU * perTurn + 1e-6) % perTurn;

  // A column holds what's at one spot, once for each turn that passes over it: from half block `from` up to `to`. It
  // reaches down to just over the step before, so there are no gaps to see through where the steps get narrow.
  const cells = new Map(), rails = new Map();
  for (let x = -reach; x <= reach; x++) for (let z = -reach; z <= reach; z++) {
    if (inStep(x, z)) cells.set(key(x, z), [x, z, wedge(x, z)]);
    else if (Math.hypot(x, z) <= inner + 0.3) {
      if (middle === "pillar") for (let y = 0; y < height; y++) b.set(x, y, z, post);
      else if (rail && inner > 1 && ROUND.some(([i, k]) => inStep(x + i, z + k))) rails.set(key(x, z), [x, z, wedge(x, z)]);
    } else if (rail && ROUND.some(([i, k]) => inStep(x + i, z + k))) rails.set(key(x, z), [x, z, wedge(x, z)]);
  }
  // how many steps lower the lowest neighbour of a spot is
  const drop = (at, x, z, w) => Math.max(0, ...SIDES.map(([i, k]) => {
    const n = at.get(key(x + i, z + k)); if (!n) return 0;
    const d = (w - n[2] + perTurn) % perTurn; return d < perTurn / 2 ? d : 0;
  }));
  const heights = w => { const all = []; for (let h = w; h <= last + landing; h += perTurn) all.push(h); return all; };

  for (const [x, z, w] of cells.values()) for (const h of heights(w)) {
    const to = Math.min(h, last), from = Math.min(to, Math.max(0, h - drop(cells, x, z, w) + 1));
    for (let y = from >> 1; y <= to >> 1; y++) {
      const low = from <= y * 2, high = to >= y * 2 + 1;
      b.set(x, y, z, `${slab}[type=${low && high ? "double" : low ? "bottom" : "top"}]`);
    }
  }
  for (const [x, z, w] of rails.values()) for (const h of heights(w)) {
    const y = Math.min(h, last) >> 1, low = Math.min(y, Math.max(0, (Math.min(h, last) - drop(rails, x, z, w)) >> 1) + TALL - 1);
    for (let i = low; i < y + TALL; i++) b.set(x, i, z, fence);
  }
  return { blocks: b.done(), count: b.count, turns: height * 2 / perTurn };
}

(async () => {
  const shown = await blockbrush.panel.show({
    title: "Spiral stairs",
    fields: [
      { id: "radius", kind: "slider", label: "Radius", min: 2, max: 16, step: 1, value: 4 },
      { id: "width", kind: "slider", label: "Width of the steps", min: 2, max: 8, step: 1, value: 4 },
      { id: "height", kind: "number", label: "Height", min: 4, max: 256, value: 16 },
      { id: "turn", kind: "choice", label: "Going up, it turns", value: "cw",
        options: [{ value: "cw", label: "Clockwise" }, { value: "ccw", label: "Anticlockwise" }] },
      { id: "middle", kind: "choice", label: "In the middle", value: "pillar",
        options: [{ value: "pillar", label: "A pillar" }, { value: "open", label: "Open" }] },
      { id: "steps", kind: "block", label: "Steps", value: "minecraft:oak_slab", only: "slab" },
      { id: "pillar", kind: "block", label: "Pillar", value: "minecraft:stone_bricks", only: "full" },
      { id: "rail", kind: "toggle", label: "Railing", value: false },
      { id: "railing", kind: "block", label: "Railing's block", value: "minecraft:oak_fence" },
      { id: "size", kind: "note", text: "" }
    ],
    buttons: [{ id: "build", label: "Build", primary: true }]
  });

  // Say how big it will be before it's built.
  const sizeNote = async values => {
    const { count, turns } = spiral(values);
    await blockbrush.panel.update({ fields: [{ id: "size", kind: "note", text: `${count.toLocaleString("en")} blocks, ${turns.toFixed(1)} times round` }] });
  };
  await sizeNote(shown.values);
  blockbrush.on("panel.change", ({ values }) => sizeNote(values));

  blockbrush.on("panel.button", async ({ id, values }) => {
    if (id !== "build") return;
    const { blocks } = spiral(values);
    try {
      const added = await blockbrush.objects.add({
        name: `Spiral stairs ${values.radius} × ${values.height}`,
        blocks
      });
      blockbrush.notify(`Added ${added.count.toLocaleString("en")} blocks`);
    } catch (err) {
      if (err.code === "denied") blockbrush.notify("Not added: adding blocks wasn't allowed", "error");
      else if (err.code === "busy") blockbrush.notify("Blockbrush is busy, try again in a moment", "error");
      else blockbrush.notify(`Not added: ${err.message}`, "error");
    }
  });
})();
