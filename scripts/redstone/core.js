// Redstone as Minecraft Java 26.4 runs it, as plain JavaScript: no page, no game. A circuit goes in as blocks, clicks and
// ticks go in, and every block comes out as the game would have it after every tick, in the game's own order of updates.
//   const sim = require("./core").open();
//   sim.load([[x, y, z, "lever[face=floor]"], ...], "raw" | "wake");  sim.use(x, y, z);  sim.put(x, y, z, state);
//   sim.tick(n) → [{ waiting, changed: [[x, y, z, state]...] }...], one per tick;  sim.all() → every block that isn't air
// The same calls as lab.js, which runs the real game, so compare.js can hold one against the other.
// Rules of 26.4.1 only. Run so far: full and see-through blocks, strong and weak power, dust, torches (burning out too),
// repeaters (locking too), levers, buttons, lamps, redstone blocks, comparators (reading power, not yet what's in a
// container), observers, doors, trapdoors, fence gates, note blocks. Anything else stands there and does nothing.
"use strict";

// directions, numbered as the game numbers them
const D = 0, U = 1, N = 2, S = 3, W = 4, E = 5;
const DX = [0, 0, 0, 0, -1, 1], DY = [-1, 1, 0, 0, 0, 0], DZ = [0, 0, -1, 1, 0, 0], OPP = [1, 0, 3, 2, 5, 4];
const DIR = { down: D, up: U, north: N, south: S, west: W, east: E }, SIDE = ["down", "up", "north", "south", "west", "east"];
const ALL = [D, U, N, S, W, E];
const TELL = [W, E, D, U, N, S];      // the order a block's six neighbours hear of a change
const SHAPES = [W, E, N, S, D, U];    // the order they're asked to fit their shape to it
const FLAT = [N, E, S, W], UPDOWN = [U, D];
const RIGHT = [0, 0, E, W, N, S], LEFT = [0, 0, W, E, S, N];   // a quarter turn clockwise and back, seen from above
const bit = d => 1 << d;
// flags of a block change
const TELLS = 1, SHOWS = 2, KNOWN_SHAPE = 16, NO_DROPS = 32, MOVED = 64, NOT_WIRES = 128, NO_PLACE = 512;
const DEPTH = 512, CHAIN_MAX = 1000000;
// how early in a tick a waiting block gets its turn
const FIRST = -3, SOONER = -2, SOON = -1, USUAL = 0;

// positions as one number, which also sorts them bottom to top, north to south, west to east
const HALF = 524288, WIDE = 1048576;
const K = (x, y, z) => ((y + 2048) * WIDE + (z + HALF)) * WIDE + (x + HALF);
const unK = k => [k % WIDE - HALF, Math.floor(k / (WIDE * WIDE)) - 2048, Math.floor(k / WIDE) % WIDE - HALF];

// ---------- block states ----------
// One object per state, so two states are the same state exactly when they're the same object.
class States {
  constructor(F) { this.F = F; this.by = new Map(); this.dusts = []; this.air = this.of("air"); }
  of(text) {
    let s = this.by.get(text);
    if (s) return s;
    const { name, props } = this.F.parse(text);
    s = this.made(name, props);
    this.by.set(text, s);
    return s;
  }
  made(name, props) {
    const key = this.F.str(name, props);
    let s = this.by.get(key);
    if (s) return s;
    const f = this.F.facts(name, props), v = {};
    for (const k in props) { const t = props[k]; v[k] = t === "true" ? true : t === "false" ? false : /^\d+$/.test(t) ? +t : t; }
    s = {
      name, p: props, v, key, others: null, kind: kindOf(name),
      conductor: !!f.conductor, sturdy: f.sturdy, center: f.center, rigid: f.rigid, source: !!f.source, air: !!f.air,
      wire: name === "redstone_wire", diode: name === "repeater" || name === "comparator", trapdoor: /trapdoor$/.test(name),
      door: /_door$/.test(name), wall: /_wall$/.test(name), instrument: f.instrument || "harp",
      dir: props.facing in DIR ? DIR[props.facing] : -1,
    };
    this.by.set(key, s);
    return s;
  }
  // dust by its power and four sides, without making its name each time
  dust(power, e, n, s, w) {
    const i = (((power * 3 + ARM[e]) * 3 + ARM[n]) * 3 + ARM[s]) * 3 + ARM[w];
    return this.dusts[i] || (this.dusts[i] = this.made("redstone_wire", { east: e, north: n, power: String(power), south: s, west: w }));
  }
  // the same state with one property changed
  with(s, k, to) {
    to = String(to);
    if (s.p[k] === to) return s;
    const id = k + "=" + to;
    let t = s.others && s.others.get(id);
    if (!t) { t = this.made(s.name, { ...s.p, [k]: to }); (s.others || (s.others = new Map())).set(id, t); }
    return t;
  }
}
const ARM = { none: 0, side: 1, up: 2 };
const tables = new Map();

// ---------- the world ----------
class World {
  constructor(F) {
    if (!tables.has(F)) tables.set(F, new States(F));
    this.T = tables.get(F); this.AIR = this.T.air;
    this.clear();
  }
  clear() {
    this.m = new Map(); this.seen = new Map(); this.dirty = new Set();
    this.time = 0; this.turn = 0; this.waiting = []; this.booked = new Set(); this.dueNow = new Set();
    this.toggles = []; this.out = new Map();
    this.stack = []; this.added = []; this.count = 0;
    this.wireOn = true;
  }

  // ----- the same calls as the lab -----
  load(blocks, mode = "raw") {
    this.clear();
    for (const [x, y, z, s] of blocks) this.store(x, y, z, this.T.of(s));
    if (mode === "wake") for (const k of [...this.m.keys()].sort((a, b) => a - b)) {
      const s = this.m.get(k);
      if (s) { const [x, y, z] = unK(k); this.tellAround(x, y, z, s.name); }
    }
    return this.all();
  }
  all() {
    this.seen = new Map(this.m); this.dirty.clear();
    return [...this.m.keys()].sort((a, b) => a - b).map(k => [...unK(k), this.m.get(k).key]);
  }
  put(x, y, z, s) { this.set(x, y, z, this.T.of(s), TELLS | SHOWS); }
  use(x, y, z) {
    const s = this.get(x, y, z);
    if (!s.kind.use) throw new Error("can't use " + s.key);
    s.kind.use(this, s, x, y, z);
  }
  tick(n = 1) {
    const out = [];
    for (let i = 0; i < n; i++) { this.step(); out.push({ waiting: this.waiting.length, changed: this.changed() }); }
    return out;
  }
  changed() {
    const out = [];
    for (const k of [...this.dirty].sort((a, b) => a - b)) {
      const now = this.m.get(k), was = this.seen.get(k);
      if (now === was) continue;
      out.push([...unK(k), (now || this.AIR).key]);
      if (now) this.seen.set(k, now); else this.seen.delete(k);
    }
    this.dirty.clear();
    return out;
  }

  // ----- blocks -----
  get(x, y, z) { return this.m.get(K(x, y, z)) || this.AIR; }
  store(x, y, z, s) { const k = K(x, y, z); if (s.air) this.m.delete(k); else this.m.set(k, s); this.dirty.add(k); }
  // A block changes. What hears of it, and when, is most of what makes redstone behave as it does.
  set(x, y, z, s, flags, depth = DEPTH) {
    const old = this.get(x, y, z);
    if (old === s) return false;
    this.store(x, y, z, s);
    const other = old.name !== s.name, moved = !!(flags & MOVED);
    if (other) this.out.delete(K(x, y, z));
    if (other && (flags & TELLS || moved) && old.kind.gone) old.kind.gone(this, old, x, y, z, moved);
    if (this.get(x, y, z).name !== s.name) return false;
    if (!(flags & NO_PLACE) && s.kind.placed) s.kind.placed(this, s, x, y, z, old);
    if (this.get(x, y, z) !== s) return true;
    if (flags & TELLS) this.tellAround(x, y, z, old.name);
    if (!(flags & KNOWN_SHAPE) && depth > 0) {
      const f = flags & ~(TELLS | NO_DROPS);
      if (old.kind.farShapes) old.kind.farShapes(this, old, x, y, z, f, depth - 1);
      for (const d of SHAPES) this.fit(OPP[d], x + DX[d], y + DY[d], z + DZ[d], x, y, z, s, f, depth - 1);
      if (s.kind.farShapes) s.kind.farShapes(this, s, x, y, z, f, depth - 1);
    }
    return true;
  }
  remove(x, y, z) { return this.set(x, y, z, this.AIR, TELLS | SHOWS); }
  breakAt(x, y, z, depth) { if (this.get(x, y, z).air) return false; return this.set(x, y, z, this.AIR, TELLS | SHOWS, depth); }

  // ----- telling neighbours -----
  // Told while nothing else is being told, a neighbour hears at once. Told from inside another telling, it waits: what one
  // block starts is finished, newest first, before the block that was told beside it gets its turn.
  tellAround(x, y, z, by, skip = -1) { this.say({ how: 0, x, y, z, by, skip, i: TELL[0] === skip ? 1 : 0 }); }
  tell(x, y, z, by) { this.say({ how: 1, x, y, z, by }); }
  fit(dir, x, y, z, nx, ny, nz, ns, flags, depth) { this.say({ how: 2, dir, x, y, z, nx, ny, nz, ns, flags, depth }); }
  say(u) {
    const busy = this.count > 0, full = this.count >= CHAIN_MAX;
    this.count++;
    if (!full) (busy ? this.added : this.stack).push(u);
    if (busy) return;
    try {
      const { stack, added } = this;
      while (stack.length || added.length) {
        for (let i = added.length - 1; i >= 0; i--) stack.push(added[i]);
        added.length = 0;
        const top = stack[stack.length - 1];
        while (!added.length) if (!this.next(top)) { stack.pop(); break; }
      }
    } finally { this.stack.length = 0; this.added.length = 0; this.count = 0; }
  }
  // one step of one telling; true while it has more to do
  next(u) {
    if (u.how === 0) {
      const d = TELL[u.i++], x = u.x + DX[d], y = u.y + DY[d], z = u.z + DZ[d];
      this.hear(this.get(x, y, z), x, y, z, u.by);
      if (u.i < 6 && TELL[u.i] === u.skip) u.i++;
      return u.i < 6;
    }
    if (u.how === 1) { this.hear(this.get(u.x, u.y, u.z), u.x, u.y, u.z, u.by); return false; }
    const s = this.get(u.x, u.y, u.z);
    if (u.flags & NOT_WIRES && s.wire) return false;
    const to = s.kind.shape ? s.kind.shape(this, s, u.x, u.y, u.z, u.dir, u.nx, u.ny, u.nz, u.ns) : s;
    if (to !== s) { if (to.air) this.breakAt(u.x, u.y, u.z, u.depth); else this.set(u.x, u.y, u.z, to, u.flags & ~NO_DROPS, u.depth); }
    return false;
  }
  hear(s, x, y, z, by) { if (s.kind.heard) s.kind.heard(this, s, x, y, z, by); }

  // ----- waiting for a later tick -----
  // One wait per block and place at a time. The ones whose tick has come stop counting as waiting the moment that tick starts.
  later(x, y, z, block, delay, rank = USUAL) {
    const id = K(x, y, z) + block, turn = this.turn++;
    if (this.booked.has(id)) return;
    this.booked.add(id);
    this.waiting.push({ x, y, z, block, at: this.time + delay, rank, turn, id });
  }
  dueThisTick(x, y, z, block) { return this.dueNow.has(K(x, y, z) + block); }
  isWaiting(x, y, z, block) { return this.booked.has(K(x, y, z) + block); }
  step() {
    this.time++;
    const due = [], rest = [];
    for (const t of this.waiting) (t.at <= this.time ? due : rest).push(t);
    this.waiting = rest;
    due.sort((a, b) => a.rank - b.rank || a.turn - b.turn);
    for (const t of due) { this.booked.delete(t.id); this.dueNow.add(t.id); }
    for (const t of due) {
      this.dueNow.delete(t.id);
      const s = this.get(t.x, t.y, t.z);
      if (s.name === t.block && s.kind.tick) s.kind.tick(this, s, t.x, t.y, t.z);
    }
  }

  // ----- power -----
  // what the block at a place gives the block next to it; d points from the one asking to the one asked
  power(x, y, z, d) {
    const s = this.get(x, y, z), own = s.kind.power ? s.kind.power(this, s, x, y, z, d) : 0;
    return s.conductor ? Math.max(own, this.strongInto(x, y, z)) : own;
  }
  strong(x, y, z, d) { const s = this.get(x, y, z); return s.kind.strong ? s.kind.strong(this, s, x, y, z, d) : 0; }
  // the strong power a full block is given, which it passes on
  strongInto(x, y, z) {
    let best = 0;
    for (const d of ALL) { best = Math.max(best, this.strong(x + DX[d], y + DY[d], z + DZ[d], d)); if (best >= 15) break; }
    return best;
  }
  powered(x, y, z) { for (const d of ALL) if (this.power(x + DX[d], y + DY[d], z + DZ[d], d) > 0) return true; return false; }
  bestPower(x, y, z) {
    let best = 0;
    for (const d of ALL) { best = Math.max(best, this.power(x + DX[d], y + DY[d], z + DZ[d], d)); if (best >= 15) return 15; }
    return best;
  }
}

// ---------- the blocks ----------
const PLAIN = {};

const redstoneBlock = { power: () => 15 };

// ----- levers and buttons -----
// the side of the block they sit on that they stand out from
const outOf = s => s.p.face === "ceiling" ? D : s.p.face === "floor" ? U : s.dir;
const held = (w, s, x, y, z) => { const d = OPP[outOf(s)]; return !!(w.get(x + DX[d], y + DY[d], z + DZ[d]).sturdy & bit(outOf(s))); };
function switched(w, s, x, y, z) {
  const d = OPP[outOf(s)];
  w.tellAround(x, y, z, s.name);
  w.tellAround(x + DX[d], y + DY[d], z + DZ[d], s.name);
}
const onASide = {
  power: (w, s) => s.v.powered ? 15 : 0,
  strong: (w, s, x, y, z, d) => s.v.powered && outOf(s) === d ? 15 : 0,
  gone(w, s, x, y, z, moved) { if (!moved && s.v.powered) switched(w, s, x, y, z); },
  shape: (w, s, x, y, z, d) => d === OPP[outOf(s)] && !held(w, s, x, y, z) ? w.AIR : s,
};
const lever = {
  ...onASide,
  use(w, s, x, y, z) { const to = w.T.with(s, "powered", !s.v.powered); w.set(x, y, z, to, TELLS | SHOWS); switched(w, to, x, y, z); },
};
const button = {
  ...onASide,
  use(w, s, x, y, z) {
    if (s.v.powered) return;
    w.set(x, y, z, w.T.with(s, "powered", true), TELLS | SHOWS);
    switched(w, s, x, y, z);
    w.later(x, y, z, s.name, pressedFor(s.name));
  },
  tick(w, s, x, y, z) {
    if (!s.v.powered) return;
    w.set(x, y, z, w.T.with(s, "powered", false), TELLS | SHOWS);
    switched(w, s, x, y, z);
  },
};
const pressedFor = name => name === "stone_button" || name === "polished_blackstone_button" ? 20 : 30;

// ----- lamps -----
const lamp = {
  heard(w, s, x, y, z) {
    if (s.v.lit === w.powered(x, y, z)) return;
    if (s.v.lit) w.later(x, y, z, s.name, 4); else w.set(x, y, z, w.T.with(s, "lit", true), SHOWS);
  },
  tick(w, s, x, y, z) { if (s.v.lit && !w.powered(x, y, z)) w.set(x, y, z, w.T.with(s, "lit", false), SHOWS); },
};

// ----- torches -----
// A torch that was put out 8 times within 60 ticks stays out, and tries again 160 ticks later or when something beside it changes.
function torchKind(input, away, stays) {
  const around = (w, s, x, y, z) => { for (const d of ALL) w.tellAround(x + DX[d], y + DY[d], z + DZ[d], s.name); };
  const tooOften = (w, x, y, z, note) => {
    const k = K(x, y, z);
    if (note) w.toggles.push({ k, when: w.time });
    let n = 0;
    for (const t of w.toggles) if (t.k === k && ++n >= 8) return true;
    return false;
  };
  return {
    power: (w, s, x, y, z, d) => s.v.lit && d !== away(s) ? 15 : 0,
    strong: (w, s, x, y, z, d) => d === D && s.v.lit && d !== away(s) ? 15 : 0,
    placed: around,
    gone(w, s, x, y, z, moved) { if (!moved) around(w, s, x, y, z); },
    heard(w, s, x, y, z) { if (s.v.lit === input(w, s, x, y, z) && !w.dueThisTick(x, y, z, s.name)) w.later(x, y, z, s.name, 2); },
    tick(w, s, x, y, z) {
      const on = input(w, s, x, y, z);
      while (w.toggles.length && w.time - w.toggles[0].when > 60) w.toggles.shift();
      if (s.v.lit) {
        if (!on) return;
        w.set(x, y, z, w.T.with(s, "lit", false), TELLS | SHOWS);
        if (tooOften(w, x, y, z, true)) w.later(x, y, z, w.get(x, y, z).name, 160);
      } else if (!on && !tooOften(w, x, y, z, false)) w.set(x, y, z, w.T.with(s, "lit", true), TELLS | SHOWS);
    },
    shape: stays,
  };
}
const torch = torchKind(
  (w, s, x, y, z) => w.power(x, y - 1, z, D) > 0, () => U,
  (w, s, x, y, z, d) => d === D && !(w.get(x, y - 1, z).center & bit(U)) ? w.AIR : s);
const wallTorch = torchKind(
  (w, s, x, y, z) => { const d = OPP[s.dir]; return w.power(x + DX[d], y + DY[d], z + DZ[d], d) > 0; }, s => s.dir,
  (w, s, x, y, z, d) => { const b = OPP[s.dir]; return d === b && !(w.get(x + DX[b], y + DY[b], z + DZ[b]).sturdy & bit(s.dir)) ? w.AIR : s; });

// ----- repeaters -----
// `facing` is the side its input is on; it gives power out of the other end.
const diodeStays = (w, x, y, z) => !!(w.get(x, y - 1, z).rigid & bit(U));
function diodeIn(w, s, x, y, z) {
  const d = s.dir, bx = x + DX[d], by = y + DY[d], bz = z + DZ[d], p = w.power(bx, by, bz, d);
  if (p >= 15) return p;
  const b = w.get(bx, by, bz);
  return Math.max(p, b.wire ? b.v.power : 0);
}
// what comes in from its two sides: only other repeaters and comparators count
function fromSides(w, s, x, y, z) {
  let best = 0;
  for (const d of [RIGHT[s.dir], LEFT[s.dir]]) {
    const b = w.get(x + DX[d], y + DY[d], z + DZ[d]);
    if (b.diode) best = Math.max(best, w.strong(x + DX[d], y + DY[d], z + DZ[d], d));
  }
  return best;
}
function tellFront(w, s, x, y, z) {
  const d = OPP[s.dir], fx = x + DX[d], fy = y + DY[d], fz = z + DZ[d];
  w.tell(fx, fy, fz, s.name);
  w.tellAround(fx, fy, fz, s.name, s.dir);
}
const repeater = {
  delay: s => s.v.delay * 2,
  locked: (w, s, x, y, z) => fromSides(w, s, x, y, z) > 0,
  power: (w, s, x, y, z, d) => s.v.powered && s.dir === d ? 15 : 0,
  strong: (w, s, x, y, z, d) => s.v.powered && s.dir === d ? 15 : 0,
  placed: tellFront,
  gone(w, s, x, y, z, moved) { if (!moved) tellFront(w, s, x, y, z); },
  heard(w, s, x, y, z) {
    if (w.get(x, y, z).name !== s.name) return;
    if (!diodeStays(w, x, y, z)) {
      w.remove(x, y, z);
      for (const d of ALL) w.tellAround(x + DX[d], y + DY[d], z + DZ[d], s.name);
      return;
    }
    const k = s.kind;
    if (k.locked(w, s, x, y, z)) return;
    const on = s.v.powered, want = diodeIn(w, s, x, y, z) > 0;
    if (on === want || w.dueThisTick(x, y, z, s.name)) return;
    // one that feeds another repeater or comparator not in line with it goes first, then those turning off
    const d = OPP[s.dir], front = w.get(x + DX[d], y + DY[d], z + DZ[d]);
    w.later(x, y, z, s.name, k.delay(s), front.diode && front.dir !== d ? FIRST : on ? SOONER : SOON);
  },
  tick(w, s, x, y, z) {
    const k = s.kind;
    if (k.locked(w, s, x, y, z)) return;
    const on = s.v.powered, want = diodeIn(w, s, x, y, z) > 0;
    if (on && !want) w.set(x, y, z, w.T.with(s, "powered", false), SHOWS);
    else if (!on) {
      w.set(x, y, z, w.T.with(s, "powered", true), SHOWS);
      if (!want) w.later(x, y, z, s.name, k.delay(s), SOONER);
    }
  },
  shape(w, s, x, y, z, d, nx, ny, nz, ns) {
    if (d === D && !(ns.rigid & bit(U))) return w.AIR;
    if ((d >> 1) === (s.dir >> 1)) return s;
    return w.T.with(s, "locked", s.kind.locked(w, s, x, y, z));
  },
  use(w, s, x, y, z) { w.set(x, y, z, w.T.with(s, "delay", s.v.delay % 4 + 1), TELLS | SHOWS); },
};

// ----- dust -----
const joined = side => side !== "none";
const dustStays = b => !!(b.sturdy & bit(U)) || b.name === "hopper";
// does dust reach out to this block? d points from the dust to it, −1 when it's a block up or down a step
function dustJoins(b, d) {
  if (b.wire) return true;
  if (b.name === "repeater") return d >= 0 && (b.dir === d || b.dir === OPP[d]);
  if (b.name === "observer") return d >= 0 && d === b.dir;
  return b.source && d >= 0;
}
function dustSide(w, x, y, z, d, openAbove) {
  const bx = x + DX[d], bz = z + DZ[d], b = w.get(bx, y, bz);
  if (openAbove && (b.trapdoor || dustStays(b)) && dustJoins(w.get(bx, y + 1, bz), -1)) return b.sturdy & bit(OPP[d]) ? "up" : "side";
  return !dustJoins(b, d) && (b.conductor || !dustJoins(w.get(bx, y - 1, bz), -1)) ? "none" : "side";
}
// the shape dust takes where it lies: a dot stays a dot, a single arm becomes a line
function dustShape(w, s, x, y, z, wasDot) {
  const open = !w.get(x, y + 1, z).conductor, side = [];
  for (const d of FLAT) side[d] = dustSide(w, x, y, z, d, open);
  const n = joined(side[N]), so = joined(side[S]), e = joined(side[E]), we = joined(side[W]);
  if (!(wasDot && !n && !so && !e && !we)) {
    const ns = !n && !so, ew = !e && !we;
    if (!we && ns) side[W] = "side";
    if (!e && ns) side[E] = "side";
    if (!n && ew) side[N] = "side";
    if (!so && ew) side[S] = "side";
  }
  return w.T.dust(s.v.power, side[E], side[N], side[S], side[W]);
}
const isDot = s => !joined(s.p.north) && !joined(s.p.south) && !joined(s.p.east) && !joined(s.p.west);
const isCross = s => joined(s.p.north) && joined(s.p.south) && joined(s.p.east) && joined(s.p.west);
const dustPower = b => b.wire ? b.v.power : 0;
function dustWants(w, x, y, z) {
  w.wireOn = false;
  const fromBlocks = w.bestPower(x, y, z);
  w.wireOn = true;
  if (fromBlocks === 15) return 15;
  let best = 0;
  const open = !w.get(x, y + 1, z).conductor;
  for (const d of FLAT) {
    const bx = x + DX[d], bz = z + DZ[d], b = w.get(bx, y, bz);
    best = Math.max(best, dustPower(b));
    if (b.conductor) { if (open) best = Math.max(best, dustPower(w.get(bx, y + 1, bz))); }
    else best = Math.max(best, dustPower(w.get(bx, y - 1, bz)));
  }
  return Math.max(fromBlocks, best - 1, 0);
}
// The game keeps the seven places to tell in a hash set, so their order goes by a hash of their coordinates:
// the same circuit somewhere else can update in another order.
function hashOrder(x, y, z) {
  const at = [[x, y, z, 0]];
  for (const d of ALL) at.push([x + DX[d], y + DY[d], z + DZ[d], 0]);
  for (const p of at) { const h = (Math.imul((Math.imul(p[2], 31) + p[1]) | 0, 31) + p[0]) | 0; p[3] = (h ^ (h >>> 16)) & 15; }
  return at.map((p, i) => [p, i]).sort((a, b) => a[0][3] - b[0][3] || a[1] - b[1]).map(a => a[0]);
}
function dustUpdate(w, s, x, y, z) {
  const want = dustWants(w, x, y, z);
  if (s.v.power === want) return;
  if (w.get(x, y, z) === s) w.set(x, y, z, w.T.with(s, "power", want), SHOWS);
  for (const p of hashOrder(x, y, z)) w.tellAround(p[0], p[1], p[2], "redstone_wire");
}
function dustCorner(w, x, y, z) {
  if (!w.get(x, y, z).wire) return;
  w.tellAround(x, y, z, "redstone_wire");
  for (const d of ALL) w.tellAround(x + DX[d], y + DY[d], z + DZ[d], "redstone_wire");
}
function dustCorners(w, x, y, z) {
  for (const d of FLAT) dustCorner(w, x + DX[d], y, z + DZ[d]);
  for (const d of FLAT) { const bx = x + DX[d], bz = z + DZ[d]; dustCorner(w, bx, w.get(bx, y, bz).conductor ? y + 1 : y - 1, bz); }
}
const dust = {
  power(w, s, x, y, z, d) {
    if (!w.wireOn || d === D || !s.v.power) return 0;
    return d === U || joined(dustShape(w, s, x, y, z, isDot(s)).p[SIDE[OPP[d]]]) ? s.v.power : 0;
  },
  strong(w, s, x, y, z, d) { return dust.power(w, s, x, y, z, d); },
  placed(w, s, x, y, z, old) {
    if (old.wire) return;
    dustUpdate(w, s, x, y, z);
    for (const d of UPDOWN) w.tellAround(x, y + DY[d], z, "redstone_wire");
    dustCorners(w, x, y, z);
  },
  gone(w, s, x, y, z, moved) {
    if (moved) return;
    for (const d of ALL) w.tellAround(x + DX[d], y + DY[d], z + DZ[d], "redstone_wire");
    dustUpdate(w, s, x, y, z);
    dustCorners(w, x, y, z);
  },
  heard(w, s, x, y, z) { if (dustStays(w.get(x, y - 1, z))) dustUpdate(w, s, x, y, z); else w.remove(x, y, z); },
  shape(w, s, x, y, z, d, nx, ny, nz, ns) {
    if (d === D) return dustStays(ns) ? s : w.AIR;
    if (d === U) return dustShape(w, s, x, y, z, isDot(s));
    const side = dustSide(w, x, y, z, d, !w.get(x, y + 1, z).conductor);
    if (joined(side) === joined(s.p[SIDE[d]]) && !isCross(s)) return w.T.with(s, SIDE[d], side);
    return dustShape(w, s, x, y, z, false);
  },
  // dust a step up or down from the end of an arm isn't a neighbour, so it's asked on its own
  farShapes(w, s, x, y, z, flags, depth) {
    for (const d of FLAT) {
      if (!joined(s.p[SIDE[d]]) || w.get(x + DX[d], y, z + DZ[d]).wire) continue;
      for (const dy of [-1, 1]) {
        const bx = x + DX[d], by = y + dy, bz = z + DZ[d];
        if (w.get(bx, by, bz).wire) w.fit(OPP[d], bx, by, bz, x, by, z, w.get(x, by, z), flags, depth);
      }
    }
  },
};

// ----- comparators -----
// How strong its output is isn't in its state: the game keeps the number beside the block, and so does `w.out`.
function compIn(w, s, x, y, z) { return diodeIn(w, s, x, y, z); }
function compSides(w, s, x, y, z) {
  let best = 0;
  for (const d of [RIGHT[s.dir], LEFT[s.dir]]) {
    const bx = x + DX[d], by = y + DY[d], bz = z + DZ[d], b = w.get(bx, by, bz);
    best = Math.max(best, b.name === "redstone_block" ? 15 : b.wire ? b.v.power : b.source ? w.strong(bx, by, bz, d) : 0);
  }
  return best;
}
function compWants(w, s, x, y, z) {
  const back = compIn(w, s, x, y, z);
  if (!back) return 0;
  const side = compSides(w, s, x, y, z);
  return side > back ? 0 : s.p.mode === "subtract" ? back - side : back;
}
function compOn(w, s, x, y, z) {
  const back = compIn(w, s, x, y, z);
  if (!back) return false;
  const side = compSides(w, s, x, y, z);
  return back > side || (back === side && s.p.mode === "compare");
}
function compRefresh(w, s, x, y, z) {
  const k = K(x, y, z), want = compWants(w, s, x, y, z), had = w.out.get(k) || 0;
  w.out.set(k, want);
  if (had === want && s.p.mode !== "compare") return;
  const on = compOn(w, s, x, y, z);
  if (s.v.powered && !on) w.set(x, y, z, w.T.with(s, "powered", false), SHOWS);
  else if (!s.v.powered && on) w.set(x, y, z, w.T.with(s, "powered", true), SHOWS);
  tellFront(w, s, x, y, z);
}
const compOut = (w, s, x, y, z, d) => s.v.powered && s.dir === d ? w.out.get(K(x, y, z)) || 0 : 0;
const comparator = {
  power: compOut, strong: compOut,
  placed: tellFront,
  gone(w, s, x, y, z, moved) { if (!moved) tellFront(w, s, x, y, z); },
  heard(w, s, x, y, z) {
    if (w.get(x, y, z).name !== s.name) return;
    if (!diodeStays(w, x, y, z)) {
      w.remove(x, y, z);
      for (const d of ALL) w.tellAround(x + DX[d], y + DY[d], z + DZ[d], s.name);
      return;
    }
    if (w.dueThisTick(x, y, z, s.name)) return;
    if (compWants(w, s, x, y, z) === (w.out.get(K(x, y, z)) || 0) && s.v.powered === compOn(w, s, x, y, z)) return;
    const d = OPP[s.dir], front = w.get(x + DX[d], y + DY[d], z + DZ[d]);
    w.later(x, y, z, s.name, 2, front.diode && front.dir !== d ? SOON : USUAL);
  },
  tick: compRefresh,
  shape: (w, s, x, y, z, d, nx, ny, nz, ns) => d === D && !(ns.rigid & bit(U)) ? w.AIR : s,
  use(w, s, x, y, z) {
    const to = w.T.with(s, "mode", s.p.mode === "compare" ? "subtract" : "compare");
    w.set(x, y, z, to, SHOWS);
    if (w.get(x, y, z).name === s.name) compRefresh(w, to, x, y, z);
  },
};

// ----- observers -----
// `facing` is the side it watches; the pulse comes out of its back.
const seesFrom = (w, s, x, y, z, d) => s.v.powered && s.dir === d ? 15 : 0;
const observer = {
  power: seesFrom, strong: seesFrom,
  shape(w, s, x, y, z, d) {
    if (s.dir === d && !s.v.powered && !w.isWaiting(x, y, z, s.name)) w.later(x, y, z, s.name, 2);
    return s;
  },
  tick(w, s, x, y, z) {
    if (s.v.powered) w.set(x, y, z, w.T.with(s, "powered", false), SHOWS);
    else { w.set(x, y, z, w.T.with(s, "powered", true), SHOWS); w.later(x, y, z, s.name, 2); }
    tellFront(w, s, x, y, z);
  },
  // one put down already on, with nothing to turn it off, is turned off
  placed(w, s, x, y, z, old) {
    if (old.name === s.name || !s.v.powered || w.isWaiting(x, y, z, s.name)) return;
    const off = w.T.with(s, "powered", false);
    w.set(x, y, z, off, SHOWS | KNOWN_SHAPE);
    tellFront(w, off, x, y, z);
  },
  gone(w, s, x, y, z) { if (s.v.powered && w.isWaiting(x, y, z, s.name)) tellFront(w, w.T.with(s, "powered", false), x, y, z); },
};

// ----- doors, trapdoors, fence gates -----
const byHand = name => !/^iron_/.test(name);
const door = {
  // a door doesn't listen to its own kind: its other half changing, or the same door beside it
  heard(w, s, x, y, z, by) {
    const on = w.powered(x, y, z) || w.powered(x, s.p.half === "lower" ? y + 1 : y - 1, z);
    if (by !== s.name && on !== s.v.powered) w.set(x, y, z, w.T.with(w.T.with(s, "powered", on), "open", on), SHOWS);
  },
  // each half copies the other, and goes when the other does
  shape(w, s, x, y, z, d, nx, ny, nz, ns) {
    const lower = s.p.half === "lower";
    if (d < 2 && lower === (d === U)) return ns.door && ns.p.half !== s.p.half ? w.T.with(ns, "half", s.p.half) : w.AIR;
    return lower && d === D && !(ns.sturdy & bit(U)) ? w.AIR : s;
  },
  use(w, s, x, y, z) { if (!byHand(s.name)) throw new Error("can't use " + s.key); w.set(x, y, z, w.T.with(s, "open", !s.v.open), SHOWS | 8); },
};
const trapdoor = {
  heard(w, s, x, y, z) {
    const on = w.powered(x, y, z);
    if (on !== s.v.powered) w.set(x, y, z, w.T.with(w.T.with(s, "open", on), "powered", on), SHOWS);
  },
  use(w, s, x, y, z) { if (!byHand(s.name)) throw new Error("can't use " + s.key); w.set(x, y, z, w.T.with(s, "open", !s.v.open), SHOWS); },
};
const gate = {
  heard(w, s, x, y, z) {
    const on = w.powered(x, y, z);
    if (on !== s.v.powered) w.set(x, y, z, w.T.with(w.T.with(s, "powered", on), "open", on), SHOWS);
  },
  // lower between walls
  shape(w, s, x, y, z, d, nx, ny, nz, ns) {
    if ((d >> 1) !== (RIGHT[s.dir] >> 1)) return s;
    const o = OPP[d];
    return w.T.with(s, "in_wall", ns.wall || w.get(x + DX[o], y + DY[o], z + DZ[o]).wall);
  },
};

// ----- note blocks -----
const HEADS = new Set(["zombie", "skeleton", "creeper", "dragon", "wither_skeleton", "piglin", "custom_head"]);
const noteBlock = {
  heard(w, s, x, y, z) { const on = w.powered(x, y, z); if (on !== s.v.powered) w.set(x, y, z, w.T.with(s, "powered", on), TELLS | SHOWS); },
  // its sound is the block under it, or the head on top
  shape(w, s, x, y, z, d) {
    if (d > 1) return s;
    const above = w.get(x, y + 1, z).instrument, below = w.get(x, y - 1, z).instrument;
    return w.T.with(s, "instrument", HEADS.has(above) ? above : HEADS.has(below) ? "harp" : below);
  },
  use(w, s, x, y, z) { w.set(x, y, z, w.T.with(s, "note", (s.v.note + 1) % 25), TELLS | SHOWS); },
};

const KINDS = {
  redstone_block: redstoneBlock, lever, redstone_lamp: lamp, redstone_torch: torch, redstone_wall_torch: wallTorch,
  repeater, redstone_wire: dust, comparator, observer, note_block: noteBlock,
};
function kindOf(name) {
  return KINDS[name] || (/_button$/.test(name) ? button : /_trapdoor$/.test(name) ? trapdoor : /_door$/.test(name) ? door :
    /_fence_gate$/.test(name) ? gate : PLAIN);
}

// facts: what facts.js gives (parse, str, facts); left out, the table beside this file
function open(opts = {}) { return new World(opts.facts || require("./facts")); }
module.exports = { open, World, hashOrder };
