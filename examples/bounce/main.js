// Bounce, a motion for Video mode: this file only says which settings there are and where the object is at each moment.
// The bar on the timeline, its settings, undo, cutting, copying and playing are Blockbrush's.
blockbrush.motion({
  seconds: 3,
  about: "feet", // it's squashed and turned about its feet, so it stays on the ground
  fields: [
    { id: "how", kind: "choice", label: "It", value: "jump", options: [{ value: "jump", label: "Jumps up from where it stands" }, { value: "drop", label: "Drops in from above" }] },
    { id: "height", kind: "slider", label: "How high (blocks)", min: 0.5, max: 40, step: 0.5, value: 5 },
    { id: "times", kind: "slider", label: "Bounces", min: 1, max: 12, step: 1, value: 4 },
    { id: "keeps", kind: "slider", label: "Each as high as the last (%)", min: 20, max: 100, step: 5, value: 65 },
    { id: "squash", kind: "slider", label: "Squashed as it lands (%)", min: 0, max: 60, step: 5, value: 25 },
    { id: "turn", kind: "slider", label: "Turns each bounce (°)", min: -360, max: 360, step: 45, value: 0 }
  ],
  make({ how, height, times, keeps, squash, turn }, { seconds }) {
    // How long a jump takes goes by the square root of its height; between two of them it's on the ground for a moment.
    const jumps = [];
    for (let i = 0; i < times; i++) jumps.push({ high: height * Math.pow(keeps / 100, i), half: false });
    if (how === "drop") jumps[0].half = true; // it begins at the top of the first
    const GROUND = squash ? 0.22 : 0.02, first = Math.sqrt(height);
    let total = how === "drop" ? 0 : GROUND;
    for (const j of jumps) { j.air = Math.sqrt(j.high) / first * (j.half ? 0.5 : 1); total += j.air + GROUND; }
    let at = how === "drop" ? 0 : GROUND;
    for (const j of jumps) { j.from = at * seconds / total; j.air *= seconds / total; at += j.air * total / seconds + GROUND; }
    const ground = GROUND * seconds / total;

    return {
      whole(t) {
        const n = jumps.filter(j => j.from <= t).length - 1, j = jumps[n];
        if (j && t < j.from + j.air) { // in the air: a throw, a bit longer than wide while it's fast
          const f = j.half ? 0.5 + (t - j.from) / j.air / 2 : (t - j.from) / j.air, fast = Math.abs(2 * f - 1) * squash / 100 * Math.sqrt(j.high / height) * 0.4;
          const spun = how === "drop" ? n - 1 + (j.half ? 1 : f) : n + f;
          return { move: [0, 4 * j.high * f * (1 - f), 0], turn: [0, turn * spun, 0], size: [1 - fast / 2, 1 + fast, 1 - fast / 2] };
        }
        // on the ground: flat and up again, as hard as the bounce before (or, at the start, the one to come)
        const s = (t - (j ? j.from + j.air : 0)) / ground, hard = Math.sqrt((j || jumps[0]).high / height), flat = squash / 100 * hard * Math.sin(Math.PI * Math.min(1, s));
        return { turn: [0, turn * (how === "drop" ? n : n + 1), 0], size: [1 + flat / 2, 1 - flat, 1 + flat / 2] };
      }
    };
  }
});
