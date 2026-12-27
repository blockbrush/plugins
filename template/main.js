// A Blockbrush plugin: a shape for the Shape tool. It says which settings there are and which blocks they make;
// placing it, undo and changing it again later are Blockbrush's (docs/api.md). It runs in a sandbox and talks to
// Blockbrush only through the `blockbrush` global.
blockbrush.shape({
  fields: [
    { id: "radius", kind: "slider", label: "Radius", min: 2, max: 30, value: 8 },
    { id: "block", kind: "block", label: "Block", value: "stone_bricks" }
  ],
  // 0, 0, 0 is where the player clicks
  make({ radius, block }) {
    const b = blockbrush.blocks();
    for (let x = -radius; x <= radius; x++) for (let z = -radius; z <= radius; z++)
      if (Math.round(Math.hypot(x, z)) === radius) b.set(x, 0, z, block);
    return b;
  }
});
