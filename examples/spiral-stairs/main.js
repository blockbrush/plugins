// Spiral stairs: a generator. It shows a panel, works the staircase out as blocks and adds it to the build as a new
// object (one undo step). It reads nothing from the build, so it asks only for "add-object".

const TAU = Math.PI * 2;

// The base block name, without "minecraft:" and without any [properties].
const base = name => String(name).replace(/^minecraft:/, "").replace(/\[.*$/, "");

// Which way a stair climbs, as the game's facing: the compass direction nearest to (dx, dz). x is east, z south.
function facingOf(dx, dz) {
  if (Math.abs(dx) >= Math.abs(dz)) return dx > 0 ? "east" : "west";
  return dz > 0 ? "south" : "north";
}

// The staircase: a pillar at 0,0, and round it rings of stairs, each step a wedge of the ring one block higher than
// the last. A step is about one block wide at the outside, so a turn takes about 2π × radius steps.
function spiral({ radius, height, turn, steps, pillar, rail, railing }) {
  const b = blockbrush.blocks();
  const perTurn = Math.max(6, Math.round(TAU * radius));
  const wedge = TAU / perTurn;
  const sign = turn === "ccw" ? -1 : 1;   // seen from above with north up, angles from east towards south go clockwise
  const stair = base(steps), post = base(pillar), fence = base(railing);

  for (let y = 0; y < height; y++) b.set(0, y, 0, post);

  const reach = Math.ceil(radius + 1.5);
  for (let x = -reach; x <= reach; x++) {
    for (let z = -reach; z <= reach; z++) {
      const d = Math.hypot(x, z);
      if (d === 0 || d > radius + 1.5) continue;
      const a = (sign * Math.atan2(z, x) + TAU) % TAU;     // the angle along the way up
      const w = Math.floor(a / wedge) % perTurn;           // which step of a turn this spot belongs to
      const mid = (w + 0.5) * wedge * sign;                // the step's middle, so a whole step faces one way
      const facing = facingOf(-Math.sin(mid) * sign, Math.cos(mid) * sign);
      const onStep = d <= radius + 0.5;
      for (let y = w; y < height; y += perTurn) {
        if (onStep) b.set(x, y, z, `${stair}[facing=${facing},half=bottom,shape=straight]`);
        else if (rail) b.set(x, y + 1, z, fence);
      }
    }
  }
  return { blocks: b.done(), count: b.count };
}

(async () => {
  const shown = await blockbrush.panel.show({
    title: "Spiral stairs",
    fields: [
      { id: "radius", kind: "slider", label: "Radius", min: 2, max: 16, step: 1, value: 4 },
      { id: "height", kind: "number", label: "Height", min: 4, max: 256, value: 24 },
      { id: "turn", kind: "choice", label: "Going up, it turns", value: "cw",
        options: [{ value: "cw", label: "Clockwise" }, { value: "ccw", label: "Anticlockwise" }] },
      { id: "steps", kind: "block", label: "Steps", value: "minecraft:oak_stairs", only: "stairs" },
      { id: "pillar", kind: "block", label: "Pillar", value: "minecraft:stone_bricks", only: "full" },
      { id: "rail", kind: "toggle", label: "Railing round the outside", value: true },
      { id: "railing", kind: "block", label: "Railing", value: "minecraft:oak_fence" },
      { id: "size", kind: "note", text: "" }
    ],
    buttons: [{ id: "build", label: "Build", primary: true }]
  });

  // Say how big it will be before it's built.
  const sizeNote = async values => {
    const { count } = spiral(values);
    await blockbrush.panel.update({ fields: [{ id: "size", kind: "note", text: `${count.toLocaleString("en")} blocks` }] });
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
