// Motion pack: four motions for Video mode in one plugin. Each says which settings it has and where the object (or each of its
// blocks) is at each moment. The bars on the timeline, their settings, undo, cutting, copying and playing are Blockbrush's.
// Their ids and names are in plugin.json, under "motions".

// Bounce: jumps with a squash at each landing.
blockbrush.motion({
  id: "bounce",
  seconds: 3,
  about: "feet", // it's squashed and turned about its feet, so it stays on the ground
  fields: [
    { id: "how", kind: "choice", label: "It", value: "jump", options: [{ value: "jump", label: "Jumps up from where it stands" }, { value: "drop", label: "Drops in from above" }] },
    { id: "height", kind: "slider", label: "How high, in blocks", min: 0.5, max: 40, step: 0.5, value: 5 },
    { id: "times", kind: "slider", label: "Bounces", min: 1, max: 12, step: 1, value: 4 },
    { id: "keeps", kind: "slider", label: "Each as high as the last, in %", min: 20, max: 100, step: 5, value: 65 },
    { id: "squash", kind: "slider", label: "Squashed as it lands, in %", min: 0, max: 60, step: 5, value: 25 },
    { id: "turn", kind: "slider", label: "Turns each bounce, in degrees", min: -360, max: 360, step: 45, value: 0 }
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

// Shake: a few slow and quick waves on top of each other, so it never looks like a pattern.
blockbrush.motion({
  id: "shake",
  seconds: 2,
  about: "feet",
  fields: [
    { id: "strength", kind: "slider", label: "How far, in blocks", min: 0, max: 5, step: 0.05, value: 0.3 },
    { id: "tilt", kind: "slider", label: "How crooked, in degrees", min: 0, max: 30, step: 0.5, value: 2 },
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

// Orbit: rings round the point set in the view (the red dot), or round one beside the object.
const RAD = Math.PI / 180;
blockbrush.motion({
  id: "orbit",
  seconds: 6,
  fields: [
    { id: "said", kind: "note", text: "It circles the point set in the view. With no point set, one that far to its side:" },
    { id: "radius", kind: "slider", label: "Side point, blocks away", min: 1, max: 60, step: 1, value: 10 },
    { id: "rounds", kind: "slider", label: "Rounds", min: 0.25, max: 12, step: 0.25, value: 2 },
    { id: "way", kind: "choice", label: "Way round", value: "left", options: [{ value: "left", label: "Anticlockwise, from above" }, { value: "right", label: "Clockwise, from above" }] },
    { id: "tilt", kind: "slider", label: "Ring tilted, in degrees", min: -80, max: 80, step: 5, value: 20 },
    { id: "oval", kind: "slider", label: "Ring's width, in %", min: 20, max: 100, step: 5, value: 100 },
    { id: "ends", kind: "slider", label: "Ring's size at the end, in %", min: 0, max: 300, step: 10, value: 100 },
    { id: "climbs", kind: "slider", label: "Climbs each round, in blocks", min: -20, max: 20, step: 0.5, value: 0 },
    { id: "faces", kind: "toggle", label: "Turns to where it's going", value: false },
    { id: "eases", kind: "toggle", label: "Starts and stops gently", value: false }
  ],
  make({ radius, rounds, way, tilt, oval, ends, climbs, faces, eases }, { seconds, point }) {
    // From the middle of the ring to where the object stands: how far, and at which angle.
    const to = point || [radius, 0, 0], far = Math.hypot(to[0], to[2]), angle0 = Math.atan2(-to[2], -to[0]), sign = way === "left" ? -1 : 1;
    if (far < 0.05) throw new Error("The point is in its own middle. Set it beside the object.");
    const slope = Math.tan(tilt * RAD), cos0 = Math.cos(angle0), sin0 = Math.sin(angle0);
    return {
      whole(t) {
        let f = t / seconds; if (eases) f = f * f * (3 - 2 * f);
        const a = sign * f * rounds * 2 * Math.PI, big = far * (1 + (ends / 100 - 1) * f);
        // along the line it starts on, and across it; the ring is tilted across that line, so it starts and ends level
        const along = Math.cos(a) * big, across = Math.sin(a) * big * oval / 100, lean = across * Math.cos(tilt * RAD);
        const x = along * cos0 - lean * sin0, z = along * sin0 + lean * cos0, up = lean * slope + climbs * rounds * f;
        const turn = faces ? -a / RAD : 0, c = Math.cos(turn * RAD), s = Math.sin(turn * RAD);
        // Turning goes about the point when there is one, which moves the object too: that part is taken off here.
        const own = point ? [to[0] - (to[0] * c + to[2] * s), to[2] - (to[2] * c - to[0] * s)] : [0, 0];
        return { move: [to[0] + x - own[0], up, to[2] + z - own[1]], turn: [0, turn, 0] };
      },
      note: point ? "" : "Set a point in the view to have it circle something."
    };
  }
});

// Crumble, block by block: every block gets moments of its own, from letting go to lying in the heap.
const GRAVITY = 26, SLOWEST = 0.7; // blocks a second, each second; at most this share of the time goes to one fall
blockbrush.motion({
  id: "crumble",
  seconds: 4,
  fields: [
    { id: "way", kind: "choice", label: "It", value: "falls", options: [{ value: "falls", label: "Falls apart" }, { value: "builds", label: "Builds itself up out of the heap" }] },
    { id: "from", kind: "choice", label: "Starting", value: "top", options: [{ value: "top", label: "Top first, or ground up when building" }, { value: "west", label: "On the west side" }, { value: "east", label: "On the east side" }, { value: "north", label: "On the north side" }, { value: "south", label: "On the south side" }, { value: "middle", label: "Round the middle" }, { value: "all", label: "Everywhere at once" }] },
    { id: "ragged", kind: "slider", label: "How ragged", min: 0, max: 100, step: 5, value: 30 },
    { id: "wide", kind: "slider", label: "How wide the heap, in blocks", min: 0, max: 20, step: 0.5, value: 3 },
    { id: "left", kind: "slider", label: "Stays standing, in %", min: 0, max: 90, step: 5, value: 0 },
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
