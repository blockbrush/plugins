// Scatter: a brush for Build and Paint ("kind": "brush"). It only gives the blocks round one spot, 16 different ones that take
// turns; Blockbrush does the stroke, the preview, symmetry and undo.

// Chance that comes out the same for the same seed.
function random(seed) {
  let s = seed * 7919 + 17;
  return () => { s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5 | 0; const t = Math.imul(s ^ (s >>> 13), 0x297a2d39); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };
}

blockbrush.brush({
  fields: [
    { id: "picked", kind: "toggle", label: "The blocks picked in the tool", value: false },
    { id: "what", kind: "blocks", label: "What to scatter", value: ["short_grass", "poppy", "dandelion", "oxeye_daisy"] },
    { id: "much", kind: "slider", label: "How much, in percent", min: 1, max: 100, value: 20 },
    { id: "slope", kind: "toggle", label: "Build: go up and down with the ground", value: true },
    { id: "seed", kind: "number", label: "Another pattern", min: 1, max: 9999, value: 1 }
  ],
  make({ picked, what, much, slope, seed }, { size, tool }) {
    const next = random(seed), reach = size - 1, variants = [];
    // Paint: every block within reach. Build: one layer, or a few when it follows the ground: flowers and the like only
    // stay where they have something to stand on, so there's one at most in each column.
    const up = tool === "paint" ? reach : slope ? Math.min(reach, 3) : 0;
    for (let v = 0; v < 16; v++) {
      const b = blockbrush.blocks();
      for (let x = -reach; x <= reach; x++) for (let z = -reach; z <= reach; z++) {
        if (tool === "paint") {
          for (let y = -up; y <= up; y++) if (Math.hypot(x, y, z) <= reach + 0.35 && next() * 100 < much) b.set(x, y, z, picked ? "held" : what[Math.floor(next() * what.length)]);
        } else if (Math.hypot(x, z) <= reach + 0.35 && next() * 100 < much) {
          const name = picked ? "held" : what[Math.floor(next() * what.length)];
          for (let y = -up; y <= up; y++) b.set(x, y, z, name);
        }
      }
      variants.push(b);
    }
    if (variants.every(b => !b.count)) throw new Error("Nothing came up with these settings. Try more, or a bigger brush.");
    // (as far apart as the brush is wide, so a stroke is as thick everywhere as one click)
    return { variants, spacing: Math.max(1, reach * 2), note: tool === "build" && slope && size > 1 ? "Full blocks stack up on flat ground: untick going up and down for those." : "" };
  }
});
