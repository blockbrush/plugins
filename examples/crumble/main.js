// Crumble, a motion for Video mode, block by block: every block gets moments of its own, from letting go to lying in the heap.
const GRAVITY = 26, SLOWEST = 0.7; // blocks a second, each second; at most this share of the time goes to one fall
blockbrush.motion({
  seconds: 4,
  fields: [
    { id: "way", kind: "choice", label: "It", value: "falls", options: [{ value: "falls", label: "Falls apart" }, { value: "builds", label: "Builds itself up out of the heap" }] },
    { id: "from", kind: "choice", label: "Starting", value: "top", options: [{ value: "top", label: "At the top (building: at the ground)" }, { value: "west", label: "On the west side" }, { value: "east", label: "On the east side" }, { value: "north", label: "On the north side" }, { value: "south", label: "On the south side" }, { value: "middle", label: "Round the middle" }, { value: "all", label: "Everywhere at once" }] },
    { id: "ragged", kind: "slider", label: "How ragged (%)", min: 0, max: 100, step: 5, value: 30 },
    { id: "wide", kind: "slider", label: "How wide the heap (blocks)", min: 0, max: 20, step: 0.5, value: 3 },
    { id: "left", kind: "slider", label: "Stays standing (%)", min: 0, max: 90, step: 5, value: 0 },
    { id: "heap", kind: "choice", label: "The heap", value: "stays", options: [{ value: "stays", label: "Stays" }, { value: "sinks", label: "Shrinks away" }] },
    { id: "take", kind: "slider", label: "Another heap", min: 1, max: 50, step: 1, value: 1 }
  ],
  // Building is the falling backwards, so for it to start on a side, that side has to fall last.
  make({ way, from, ragged, wide, left, heap, take }, { seconds, object }) {
    const [w, h, d] = object.size, heights = new Map(), foot = Math.floor(h * left / 100);
    const chance = (b, n) => { const v = Math.sin((b.x + 1) * 127.1 + (b.y + 1) * 311.7 + (b.z + 1) * 74.7 + n * 53.3 + take * 19.19) * 43758.5453; return v - Math.floor(v); };
    // How far along the crumbling is when it reaches this block: 0 first, 1 last.
    const share = (v, of) => of > 1 ? v / (of - 1) : 0;
    const turned = way === "builds" && from !== "top", order = {
      top: b => 1 - share(b.y - foot, h - foot), west: b => share(b.x, w), east: b => 1 - share(b.x, w), north: b => share(b.z, d), south: b => 1 - share(b.z, d),
      middle: b => Math.hypot(b.x + 0.5 - w / 2, b.z + 0.5 - d / 2) / Math.max(1, Math.hypot(w, d) / 2), all: () => 0
    }[from], when = b => turned ? 1 - order(b) : order(b);
    // The highest block's fall has to fit in, so on a short bar everything falls faster.
    const longest = Math.min(Math.sqrt(2 * h / GRAVITY) + 0.4, seconds * SLOWEST), slow = longest / (Math.sqrt(2 * h / GRAVITY) + 0.4);

    return {
      block(b) {
        if (b.y < foot) return null; // (nothing given back: it stays)
        const r = n => chance(b, n), late = Math.max(0, Math.min(1, when(b) * (1 - ragged / 200) + (r(1) - 0.25) * ragged / 100));
        // Where it ends up: a bit outwards and a bit anywhere, on top of what lies there already.
        const out = [b.x + b.size / 2 - w / 2, b.z + b.size / 2 - d / 2], far = Math.hypot(...out) || 1, push = wide * (0.15 + 0.85 * r(2));
        let x = out[0] / far * push * 0.6 + (r(3) - 0.5) * wide, z = out[1] / far * push * 0.6 + (r(4) - 0.5) * wide;
        // (it rolls to the lowest spot beside it, or there'd be thin stacks)
        const at = (i, k) => Math.round((b.x + x) / b.size + i) + "," + Math.round((b.z + z) / b.size + k), high = (i, k) => heights.get(at(i, k)) || 0;
        const [i, k] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].reduce((a, c) => high(...c) < high(...a) ? c : a), spot = at(i, k), lies = high(i, k);
        x += i * b.size; z += k * b.size;
        if (lies * b.size * 0.6 > b.y) return null; // (it's under the heap already)
        heights.set(spot, lies + 1);
        const y = lies * b.size * 0.6 - b.y, quarter = n => 90 * (Math.floor(r(n) * 5) - 2), turn = [quarter(5), 360 * (r(6) - 0.5), quarter(7)];
        const fall = Math.sqrt(2 * Math.max(0.3, -y) / GRAVITY) * slow, up = 0.12 * slow, go = late * (seconds - fall - 2 * up - (heap === "sinks" ? 0.15 * slow : 0)), land = go + fall, hop = Math.min(0.8, -y * 0.08);
        const near = f => [x * f, 0, z * f], half = turn.map((v, i) => i === 1 ? v * 0.8 : v);
        const list = [
          { at: go },
          { at: land, move: [near(0.8)[0], y, near(0.8)[2]], turn: half, pace: "in" },
          { at: land + up, move: [near(0.92)[0], y + hop, near(0.92)[2]], turn: half.map((v, i) => i === 1 ? turn[1] * 0.92 : v), pace: "out" },
          { at: land + 2 * up, move: [x, y, z], turn, pace: "in" }
        ];
        if (heap === "sinks") { const end = list[3], gone = Math.min(seconds, end.at + 0.15 * slow); list.push({ at: gone, move: [x, y, z], turn, size: 0, pace: "in" }); }
        if (way === "falls") return list;
        // Backwards: the same moments from the last to the first. A pace is how it gets to a moment, so it moves to the other end.
        const other = { in: "out", out: "in" };
        return list.map((k, i) => ({ ...k, at: seconds - k.at, pace: list[i + 1] ? other[list[i + 1].pace] : "steady" })).reverse();
      }
    };
  }
});
