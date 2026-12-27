// Shake, a motion for Video mode: a few slow and quick waves on top of each other, so it never looks like a pattern.
blockbrush.motion({
  seconds: 2,
  about: "feet",
  fields: [
    { id: "strength", kind: "slider", label: "How far (blocks)", min: 0, max: 5, step: 0.05, value: 0.3 },
    { id: "tilt", kind: "slider", label: "How crooked (°)", min: 0, max: 30, step: 0.5, value: 2 },
    { id: "speed", kind: "slider", label: "Shakes a second", min: 1, max: 12, step: 0.5, value: 8 },
    { id: "goes", kind: "choice", label: "It", value: "fades", options: [{ value: "fades", label: "Dies away, as after a hit" }, { value: "grows", label: "Gets worse and worse" }, { value: "both", label: "Comes and goes" }, { value: "same", label: "Stays the same" }] },
    { id: "ground", kind: "toggle", label: "Stays on the ground", value: true },
    { id: "take", kind: "slider", label: "Another shake", min: 1, max: 50, step: 1, value: 1 }
  ],
  make({ strength, tilt, speed, goes, ground, take }, { seconds }) {
    // Each direction has waves of its own. Their speeds don't fit into each other, so they don't come round again.
    const wave = way => {
      const start = n => Math.abs(Math.sin(take * 12.9898 + way * 78.233 + n * 37.719) * 43758.5453) % 1 * Math.PI * 2;
      return t => (Math.sin(t * speed * 6.283 + start(1)) + 0.6 * Math.sin(t * speed * 6.283 * 0.617 + start(2)) + 0.4 * Math.sin(t * speed * 6.283 * 1.414 + start(3))) / 1.5;
    };
    const [x, y, z, tip, turn, lean] = [1, 2, 3, 4, 5, 6].map(wave);
    // It begins and ends at rest, whatever it does between.
    const edge = t => Math.min(1, t / Math.min(0.1, seconds / 4), (seconds - t) / Math.min(0.1, seconds / 4));
    const much = { fades: f => (1 - f) * (1 - f), grows: f => f * f, both: f => Math.sin(Math.PI * f), same: () => 1 }[goes];
    return {
      whole(t) {
        const k = Math.max(0, edge(t)) * much(t / seconds), up = y(t) * strength * k;
        return { move: [x(t) * strength * k, ground ? 0 : up, z(t) * strength * k], turn: [tip(t) * tilt * k, turn(t) * tilt * k / 2, lean(t) * tilt * k] };
      }
    };
  }
});
