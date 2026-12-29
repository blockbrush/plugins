// Redstone as Minecraft Java 26.4 runs it, as plain JavaScript: no page, no game. A circuit goes in as blocks, clicks and
// ticks go in, and every block comes out as the game would have it after every tick, in the game's own order of updates.
//   const sim = require("./core").open();      ({ facts, seed, wild }: see "chance" below)
//   sim.load([[x, y, z, "lever[face=floor]"], ...], "raw" | "wake");  sim.use(x, y, z);  sim.put(x, y, z, state);
//   sim.tick(n) → [{ waiting, changed: [[x, y, z, state]...], falling, items }...], one per tick;  sim.all() → every block that isn't air
//   sim.fill(x, y, z, [[slot, item, count]...]) puts what a container holds, as it is: nothing hears of it ("stick#1" is a stick
// that only stacks with others of the same number, named or enchanted say; [3, "shut", 1] a crafter's shut slot)
//   sim.drop(x, y, z, vx, vy, vz, item, count) lets an item fly;  sim.lying() → the items about, [x, y, z, item, count, speed x, y, z, number]
//   sim.settle() after a raw load: a saved build has its signals written in it already, so only what goes by them without having
// been told (a lamp, a hopper, a torch...) looks again; the build stays at rest where a "wake" would knock doors over.
// The same calls as lab.js, which runs the real game, so compare.js can hold one against the other. A block may have a fifth
// part, what a container holds; cells come back with it, "{slot:item:count,...}", a comparator's with its output, "=n", and a
// moving piston's with the block it carries, "~state~XYn" (X e extending or r retracting, Y s the piston's own part or b a
// block, n how many halves of the way it has gone).
// An item frame is written like a block, "item_frame[facing=north,rotation=3]" with [[0, "stone", 1]] in it, and comes back so,
// "gone" when it has fallen; use(x, y, z, "north") turns the one facing north, "north:stone" puts an item in.
// Rules of 26.4.1 only. Run so far: full and see-through blocks, strong and weak power, dust, torches (burning out too),
// repeaters (locking too), levers, buttons, lamps, redstone blocks, comparators (reading power and containers), observers,
// doors, trapdoors, fence gates, note blocks, chests (double too), barrels, shulker boxes, hoppers, droppers into containers,
// and what comparators read off a block's state: cake, candle cakes, cauldrons, composters (7 turning 8), end portal frames,
// beehives, respawn anchors, copper golem statues. Copper bulbs flip on each signal that comes.
// Pistons and sticky pistons: block events, blocks on their way for two ticks, twelve at most, slime and honey taking their
// neighbours, what breaks and what won't move, power through the block above, a short pulse leaving the block behind.
// Rails: laying, corners turning, powered and activator rails eight along; detector rails lie there, as carts aren't run. Plates
// go down and up again on a use, a target gives what an arrow in its middle would. Fences, panes and walls join, leaves
// count their way to a log, scaffolding its way to the ground. Sand and what falls like it falls as an entity, pushed by
// pistons, thrown by slime, carried by honey, bubble columns and geysers. Water and lava flow, wash things away, turn to stone where they
// meet; dispensers fill and empty buckets. Daylight detectors see the sky's light through the build, by the time of day and the weather
// (`sim.sky(time, "clear" | "rain" | "thunder", slow)`: noon and clear unless told; time goes on with the ticks). Not run there: anvils cracking, geysers over magma, lava setting fire.
// Sculk sensors, calibrated ones too, hear what the game sends round, wool keeping them from it (see "sculk sensors"; `w.noise()` gives
// all there was to hear), but nobody's steps, as nobody walks here.
// Items are thrown by dispensers, droppers and crafters, drop from blocks that break and spill out of containers; they fly, lie, float,
// burn, join, are pushed by pistons, taken in by hoppers, and press plates and tripwires (see "items"). Dispensers also do what they do
// without making another entity (see "droppers and dispensers"). Item frames, which share a place with what stands there: read through their
// block, turned, falling when they can't stay (see "item frames"). Lecterns, jukeboxes (songs ending, a chest's discs), chiseled
// bookshelves, shelves (joined rows too), decorated pots, copper chests, crafters, furnaces, brewing stands and composters as
// containers: filled, emptied, read; furnaces, blast furnaces and smokers cook, crafters craft. Not run: brewing, and recipes that go by
// what's written on an item (`w.unmade` keeps where one would have started: from there on the game goes another way), drops left to chance,
// other entities, dispensers making them or fire (`w.unrun` keeps where). A comparator reads 0 from what the core has nothing for: a detector rail (its carts aren't run),
// command blocks, creaking hearts. Anything else stands there and does nothing.
// Chance: which slot a dropper picks, how fast and which way a thrown item flies, where a drop lands. The draws are the game's own, one
// after the other, those for a sound's pitch or a flake of snow too. So that lab and simulator throw the same dice, both start them again from
// `seed` + the tick's number at every tick and before everything done between two ticks, and every item's own dice from that and how many
// were made since (Lab.java's agent puts that into the game). The game itself does none of that: `wild` leaves the dice running on from
// `seed`, so a contraption that only works most of the time does so here too.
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
      conductor: !!f.conductor, analog: !!f.analog, sturdy: f.sturdy, center: f.center, rigid: f.rigid, source: !!f.source, air: !!f.air, firm: !!f.firm, boxes: this.F.shape(f.shape), light: f.light, dims: f.light & 15, veil: this.F.veil(f.light >> 4), replace: !!f.replace, fluid: !!f.fluid, drops: f.drops ?? 0, push: f.push ?? 0,
      moving: name === "moving_piston", wire: name === "redstone_wire", diode: name === "repeater" || name === "comparator", trapdoor: /trapdoor$/.test(name),
      rail: name === "rail" || /_rail$/.test(name), door: /_door$/.test(name), wall: /_wall$/.test(name), instrument: f.instrument || "harp",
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
    this.T = tables.get(F); this.AIR = this.T.air; this.ground = -Infinity;
    this.clear();
  }
  clear() {
    this.m = new Map(); this.seen = new Map(); this.dirty = new Set();
    this.time = 0; this.passed = -1e9; this.feet = new Set(); this.beat = 0; this.orders = 0; this.turn = 0; this.waiting = []; this.booked = new Set(); this.dueNow = new Set();
    this.toggles = []; this.out = new Map();
    this.stack = []; this.added = []; this.count = 0;
    this.wireOn = true;
    this.be = new Map(); this.tickers = []; this.pending = []; this.extras = new Set(); this.seenMore = new Map();
    this.rand = new JavaRandom(this.wild ? this.seed : 0); this.dice = new JavaRandom((this.seed || 0) + 77);
    // On Paper every entity throws the same dice (Entity.SHARED_RANDOM), where the game gives each its own: `shared`, started again with the level's
    this.shared = this.srv && this.srv.onPaper ? new JavaRandom(this.wild ? this.dice.next(31) : 0) : null; this.unrun = new Set(); this.unmade = new Set(); this.copied = new Map();
    this.events = []; this.asked = new Set(); this.handling = false;
    this.frames = []; this.seenFrames = new Map(); this.turning = false;
    this.bodies = []; this.fell = 0; this.made = 0; this.entered = 0; this.flows = [];
    this.ears = []; this.told = null;
    this.ac = { nodes: new Map(), q: [], B: Array.from({ length: 16 }, () => []), busy: false };
    this.eig = { at: new Map(), q0: [], q1: [], q2: [], layer: 0, dice: null };
    this.top = -Infinity; this.low = Infinity; this.lights = 0; this.days = []; this.columns = null;
    this.sky(6000, "clear");
  }

  // ----- the same calls as the lab -----
  // what a sculk sensor could have heard since this was last asked, [event, x, y, z, state or "-"]: kept once somebody has asked
  ear(x, y, z) { return earOf(this, x, y, z); }
  noise() { const n = this.told || []; this.told = []; return n; }
  load(blocks, mode = "raw") {
    const told = this.told; this.clear(); this.told = told && [];
    const real = blocks.filter(b => !isFrame(b[3]));
    for (const [x, y, z, s] of real) this.store(x, y, z, this.T.of(s));
    for (const [x, y, z, s, items] of blocks) if (isFrame(s)) this.hang(x, y, z, s, items);
    for (const b of real) if (b[4]) this.fill(b[0], b[1], b[2], b[4]);
    if (mode === "wake") this.between();
    if (mode === "wake") for (const k of [...this.m.keys()].sort((a, b) => a - b)) {
      const s = this.m.get(k);
      if (s) { const [x, y, z] = unK(k); this.tellAround(x, y, z, s.name); }
    }
    return this.all();
  }
  // For a circuit put together outside the game, where blocks don't look at each other as they're placed: dust joins up and takes
  // its power, a lamp beside a lit torch comes on, a piston beside a redstone block goes out. Only what the game couldn't have
  // left so is touched, so one built in the game stays as it is: pistons held by power from above, observers, doors half-way.
  // The lab has no such call: it's a guess at what was meant, not a rule of the game.
  settle() {
    const cells = [...this.m.keys()].sort((a, b) => a - b).map(unK);
    for (const [x, y, z] of cells) {
      const s = this.raw(x, y, z);
      if (!s.wire && s.name !== "repeater") continue;
      const to = this.fitAll(s, x, y, z);
      if (to !== s && to.name === s.name) this.store(x, y, z, to);
    }
    // how much a comparator gives out isn't in its state: the dust in front of it knows
    for (const [x, y, z] of cells) {
      const s = this.raw(x, y, z); if (s.name !== "comparator" || !s.v.powered) continue;
      const d = OPP[s.dir], front = this.raw(x + DX[d], y, z + DZ[d]);
      this.out.set(K(x, y, z), front.wire && front.v.power || compWants(this, s, x, y, z));
    }
    for (const [x, y, z] of cells) {
      const s = this.get(x, y, z);
      if (isBase(s)) { if (s.v.extended || !ALL.some(d => d !== s.dir && this.power(x + DX[d], y + DY[d], z + DZ[d], d) > 0)) continue; }
      else if (s.name === "comparator") { if (s.v.powered && this.emptyBehind(s, x, y, z)) continue; }
      else if (!s.wire && s.name !== "repeater" && !s.kind.settles) continue;
      this.tell(x, y, z, "air");
    }
  }
  // does this comparator read a container with nothing in it? Builds often come without what their chests hold
  emptyBehind(s, x, y, z) {
    for (const n of [1, 2]) { const e = this.be.get(K(x + n * DX[s.dir], y, z + n * DZ[s.dir])); if (e && e.items && e.items.length && e.items.every(t => !t || !(t.n > 0))) return true; }
    return false;
  }
  all() {
    this.seen = new Map(this.m); this.dirty.clear(); this.seenMore.clear(); this.seenFrames.clear();
    return [...this.m.keys()].sort((a, b) => a - b).map(k => {
      const c = [...unK(k), this.m.get(k).key], more = this.more(k);
      if (more !== undefined) { c.push(more); this.seenMore.set(k, more); }
      return c;
    }).concat(this.framesChanged());
  }
  fill(x, y, z, items) {
    const e = this.be.get(K(x, y, z));
    if (!e || !e.items) throw new Error(`no container at ${x} ${y} ${z}`);
    if (e.kind.fill) { e.kind.fill(this, e, items); return; }
    e.items.fill(null);
    for (const [slot, id, n] of items) {
      const name = String(id).replace(/^minecraft:/, "");
      if (!(slot >= 0 && slot < e.items.length)) throw new Error("no slot " + slot);
      stackOf(this.T.F, name);
      e.items[slot] = { id: name, n: +n };
    }
    if (e.kind.filled) e.kind.filled(this, e);
  }
  // the same by hand: the comparators round it hear of it
  refill(x, y, z, items) { this.fill(x, y, z, items); this.outputs(x, y, z, this.raw(x, y, z).name); }
  // a container's contents, a comparator's output or what a moving piston carries, as the lab writes them; undefined for other blocks
  more(k) {
    const e = this.be.get(k);
    if (e && e.mover) return `~${e.moved.key}~${e.extending ? "e" : "r"}${e.source ? "s" : "b"}${Math.round(e.progress * 2)}`;
    if (e && e.kind.more) return e.kind.more(e);
    if (e) return "{" + e.items.map((t, i) => t && t.n > 0 ? `${i}:${t.id}:${t.n}` : "").filter(Boolean).join(",") + "}";
    const s = this.m.get(k);
    return s && s.name === "comparator" ? "=" + (this.out.get(k) || 0) : undefined;
  }
  // An item in the air at x y z, moving so far a tick
  drop(x, y, z, vx, vy, vz, id, n = 1) { this.between(); stackOf(this.T.F, id); newItem(this, plain(id), +n, x, y, z, Object.assign([vx, vy, vz], { given: true })); }
  // before something done between two ticks: see "chance" at the top
  between() { if (!this.wild) { this.rand.setSeed(this.beat = this.seed + this.time + 500000 * ++this.orders); this.made = 0; this.reshare(); } }
  reshare() { if (this.shared) this.shared.setSeed(BigInt(this.beat) * 2654435761n + 104729n); }
  put(x, y, z, s, items) { if (isFrame(s)) { this.hang(x, y, z, s, items); return; } this.between(); this.set(x, y, z, this.T.of(s), TELLS | SHOWS); }
  // how: only for what has more than one use, as text (see each block's `use`); "north" or "north:stone" is the frame facing north
  use(x, y, z, how) {
    this.between();
    if (how !== undefined && String(how).split(":")[0] in DIR) { frameUse(this, x, y, z, ...String(how).split(":")); return; }
    const s = this.get(x, y, z);
    if (!s.kind.use) throw new Error("can't use " + s.key);
    s.kind.use(this, s, x, y, z, how);
  }
  // somebody stands in these places, [[x, y, z]...], and nowhere else: plates stay down under them, and a string is walked through. The lab has
  // no such call either
  stand(cells) {
    this.between();
    const was = this.feet; this.feet = new Set(cells.map(c => K(...c)));
    for (const [x, y, z] of cells) {
      const s = this.get(x, y, z); if (was.has(K(x, y, z))) continue;
      if (/_pressure_plate$/.test(s.name)) plateLook(this, s, x, y, z); else if (s.name === "tripwire") s.kind.use(this, s, x, y, z);
    }
  }
  // from here on by another server's rules, everything where it is
  serve(server) {
    const s = this.srv = require("./servers").server(server);
    this.shared = s.onPaper ? this.shared || new JavaRandom(this.wild ? this.dice.next(31) : 0) : null;
    for (const f of this.be.values()) if (f.transfer) f.transfer = s.hopperTransfer;
    this.ac = { nodes: new Map(), q: [], B: Array.from({ length: 16 }, () => []), busy: false };
    this.eig = { at: new Map(), q0: [], q1: [], q2: [], layer: 0, dice: null };
  }
  // the time of day, 0 to 23999, and "clear", "rain" or "thunder"; slow: rain and thunder take five seconds to come and go, as in the game
  sky(time, weather = "clear", slow = false) {
    this.day = time; this.raining = weather !== "clear"; this.thundering = weather === "thunder";
    if (!slow) { this.rain = +this.raining; this.thunder = +this.thundering; }
  }
  tick(n = 1) {
    const out = [];
    for (let i = 0; i < n; i++) { this.step(); out.push({ waiting: this.waiting.length, changed: this.changed(), falling: this.flying(), items: this.lying(), noise: this.told ? this.noise() : [] }); }
    return out;
  }
  // is anything still on its way: a tick booked, a block moving or in the air, water flowing, a hopper that passed something on just now
  // (`passed`: the tick one last did). Not the game's: for the tester, which says when a circuit has come to rest
  busy() {
    const v = this.srv || {}, moves = e => !e.over && !e.f.dead && e.f.mover;
    return this.waiting.length + this.events.length + this.flows.length > 0 || this.time - this.passed <= (v.hopperTransfer || 8) + (v.hopperCheck || 1)
      || this.tickers.some(moves) || this.pending.some(moves) || this.bodies.some(e => e.s && !e.dead);
  }
  // the blocks in the air right now, [x, y, z, state, speed x, y, z, number]: x and z of its middle, y of its underside; the number stays its own
  flying() { return this.bodies.filter(e => e.s && !e.dead).map(e => [e.x, e.y, e.z, e.s.key, e.vx, e.vy, e.vz, e.id]); }
  // the items lying or flying about, [x, y, z, item, how many, speed x, y, z, number]
  lying() { return this.bodies.filter(e => e.item && !e.dead).map(e => [e.x, e.y, e.z, e.item, e.n, e.vx, e.vy, e.vz, e.id]); }
  // where something wasn't run: blocks that drop something by chance, dispensers doing what makes an entity...
  // (`w.unmade`: where crafting or brewing would have started, which isn't run either)
  lost() { return [...this.unrun].map(unK); }
  unmadeAt() { return [...this.unmade].map(unK); }
  // where a piston moved a block that had changed under it (`w.copied`): a duplicator, which servers without piston duplication stop
  copiedAt() { return [...this.copied].map(([k, name]) => [...unK(k), name]); }
  moreAt(x, y, z) { return this.more(K(x, y, z)); }
  // an observer set off by hand, as if the block it watches had changed
  poke(x, y, z) {
    const s = this.raw(x, y, z), d = ["down", "up", "north", "south", "west", "east"].indexOf(s.p.facing), n = [x + DX[d], y + DY[d], z + DZ[d]];
    this.fit(d, x, y, z, ...n, this.get(...n), 2, 512);
  }
  changed() {
    const out = [];
    for (const k of [...new Set([...this.dirty, ...this.extras])].sort((a, b) => a - b)) {
      const now = this.m.get(k), was = this.seen.get(k), more = this.more(k);
      if (now === was && more === this.seenMore.get(k)) continue;
      const c = [...unK(k), (now || this.AIR).key];
      if (more !== undefined) c.push(more);
      out.push(c);
      if (now) this.seen.set(k, now); else this.seen.delete(k);
      if (more !== undefined) this.seenMore.set(k, more); else this.seenMore.delete(k);
    }
    this.dirty.clear();
    return out.concat(this.framesChanged());
  }
  hang(x, y, z, text, items) {
    const m = /^(?:minecraft:)?((?:glow_)?item_frame)(?:\[([^\]]*)\])?$/.exec(text);
    if (!m) throw new Error("can't read the frame " + text);
    const p = Object.fromEntries((m[2] || "").split(",").filter(Boolean).map(kv => kv.split("="))), facing = p.facing || "north";
    if (!(facing in DIR)) throw new Error("unknown direction " + facing);
    const t = items && items.length ? bare(items[0][1]) : null;
    if (t) stackOf(this.T.F, t);
    // (on Paper a frame counts from its number, here always one more than a multiple of 100, as the lab numbers them)
    if (this.shared) for (let k = 0; k < 4; k++) this.shared.next(32);   // (its long name)
    this.frames.push({ x, y, z, name: m[1], dir: DIR[facing], turn: +(p.rotation || 0) % 8, item: t, since: this.srv && this.srv.onPaper ? 1 % this.srv.hangingCheck : 0, dead: false });
  }
  // the frames that aren't as they were last shown, and those that went
  framesChanged() {
    if (!this.frames.length && !this.seenFrames.size) return [];
    const out = [], now = new Map();
    for (const f of this.frames) if (!f.dead) now.set(`${f.x} ${f.y} ${f.z} ${f.name}[facing=${SIDE[f.dir]}`, [f, `,rotation=${f.turn}] {${f.item ? `0:${f.item}:1` : ""}}`]);
    for (const [id, [f, text]] of now) if (this.seenFrames.get(id) !== text) out.push([f.x, f.y, f.z, ...(id.split(" ")[3] + text).split(" ")]);
    for (const id of this.seenFrames.keys()) if (!now.has(id)) { const a = id.split(" "); out.push([+a[0], +a[1], +a[2], a[3] + "]", "gone"]); }
    this.seenFrames = new Map([...now].map(([id, v]) => [id, v[1]]));
    return out;
  }

  // ----- blocks -----
  get(x, y, z) { const k = K(x, y, z), s = this.m.get(k); return !s ? this.AIR : s.moving ? moverSeen(this, s, k) : s; }
  // the state as stored: a moving piston's own, whatever it carries
  raw(x, y, z) { return this.m.get(K(x, y, z)) || this.AIR; }
  store(x, y, z, s) {
    const k = K(x, y, z), old = this.m.get(k) || this.AIR;
    if (s.air) this.m.delete(k); else this.m.set(k, s);
    this.dirty.add(k);
    if (old.light !== s.light) this.lights++;
    if (!s.air) { if (y > this.top) this.top = y; if (y < this.low) this.low = y; }
    // a block entity goes with its block, and a new one comes with a new block: the same block in another state keeps it
    const e = this.be.get(k);
    if (e && old.kind.keeps && old.kind.keeps(s)) { e.name = s.name; return; }
    if (old.name === s.name) { if (e && s.kind.turns) this.taking(e, s.kind.turns(s)); return; }
    if (e) { e.dead = true; this.be.delete(k); }
    if (old.name === "comparator" || old.name === "moving_piston") this.extras.delete(k);
    if (s.name === "moving_piston") {
      // it carries nothing till it's told what (see mover)
      const f = { x, y, z, k, mover: true, moved: this.AIR, dir: D, extending: false, source: false, progress: 0, progressO: 0, lastTicked: -1, dead: false };
      this.be.set(k, f); this.extras.add(k); this.taking(f, true);
    } else if (s.kind.slots || s.kind.entity) {
      const f = { x, y, z, k, name: s.name, kind: s.kind, items: new Array(s.kind.slots || 0).fill(null), dead: false, ...(s.kind.entity ? s.kind.entity(this) : null) };
      if (s.kind.slots) f.c = (s.kind.box || boxOf)(this, f);
      this.be.set(k, f); this.extras.add(k);
      if (s.kind === daylight) this.days.push(f);
      if (s.kind === sensor) this.ears.push(f);
      if (s.kind.turn) this.taking(f, !s.kind.turns || s.kind.turns(s));
    } else if (s.name === "comparator") this.extras.add(k);
    else if (e) this.extras.delete(k);
  }
  // Does a block entity get a turn every tick? One that starts to is last in the row, from the next tick when it starts during
  // the block entities' turns; one that stops and starts again loses its place.
  taking(f, on) {
    if (!on) { if (f.turn) { f.turn.over = true; f.turn = null; } return; }
    if (!f.turn) (this.turning ? this.pending : this.tickers).push(f.turn = { f, over: false });
  }
  // A block changes. What hears of it, and when, is most of what makes redstone behave as it does.
  set(x, y, z, s, flags, depth = DEPTH) {
    const old = this.raw(x, y, z);
    if (old === s) return false;
    const had = this.be.get(K(x, y, z));
    this.store(x, y, z, s);
    const other = old.name !== s.name, moved = !!(flags & MOVED);
    if (other) this.out.delete(K(x, y, z));
    if (other && had && had.dead && old.kind.leaves) old.kind.leaves(this, x, y, z, had, old);
    if ((other || s.rail) && (flags & TELLS || moved) && old.kind.gone) old.kind.gone(this, old, x, y, z, moved);
    if (this.get(x, y, z).name !== s.name) return false;
    if (!(flags & NO_PLACE) && s.kind.placed) s.kind.placed(this, s, x, y, z, old);
    if (this.raw(x, y, z) !== s) return true;
    if (flags & TELLS) { this.tellAround(x, y, z, old.name); if (s.analog) this.outputs(x, y, z, s.name); }
    if (!(flags & KNOWN_SHAPE) && depth > 0) {
      const f = flags & ~(TELLS | NO_DROPS);
      if (old.kind.farShapes) old.kind.farShapes(this, old, x, y, z, f, depth - 1);
      for (const d of SHAPES) this.fit(OPP[d], x + DX[d], y + DY[d], z + DZ[d], x, y, z, s, f, depth - 1);
      if (s.kind.farShapes) s.kind.farShapes(this, s, x, y, z, f, depth - 1);
    }
    return true;
  }
  // Below `ground`, when it's set, everything is solid: what falls lands there. The lab has nothing under a circuit, so there it's left out.
  isGround(y) { return y < this.ground; }
  remove(x, y, z) { return this.set(x, y, z, this.AIR, TELLS | SHOWS); }
  // what a block becomes when it looks at its six neighbours in turn, without being put there
  fitAll(s, x, y, z) {
    for (const d of SHAPES) {
      if (!s.kind.shape) break;
      const nx = x + DX[d], ny = y + DY[d], nz = z + DZ[d];
      s = s.kind.shape(this, s, x, y, z, d, nx, ny, nz, this.get(nx, ny, nz));
    }
    return s;
  }
  // what the moving piston at a place carries; one already moving there keeps its turn among the block entities
  mover(x, y, z, o) {
    const f = this.be.get(K(x, y, z));
    if (f && f.mover) Object.assign(f, { progress: 0, progressO: 0, lastTicked: -1 }, o);
  }
  dropEntity(f) { f.dead = true; if (this.be.get(f.k) === f) this.be.delete(f.k); }
  // a block broken by a shape change drops its items first, unless told not to
  breakAt(x, y, z, depth, drop, quiet) {
    const s = this.get(x, y, z); if (s.air) return false;
    if (drop) dropsOf(this, s, x, y, z);
    const went = this.set(x, y, z, fluidBlock(this, fluidOf(s)), TELLS | SHOWS, depth);
    if (went && !quiet) this.sound("block_destroy", x, y, z, s);
    return went;
  }

  // ----- what sculk sensors hear -----
  // Something that can be heard, at a block (s: the state it's about, when the game says) or at a point of its own; by: the body
  // that made it, when it was one. A wool or carpet item makes no sound a sensor hears.
  sound(what, x, y, z, s, by) { if (this.told || this.ears.length) this.soundAt(what, x + 0.5, y + 0.5, z + 0.5, s, by); }
  soundAt(what, x, y, z, s, by) {
    if (this.told) this.told.push([what, x, y, z, s ? s.key : "-"]);
    if (!this.ears.length || hushed(by)) return;
    this.ears = this.ears.filter(f => !f.dead);
    for (const f of this.ears) hearSound(this, f, what, x, y, z, s);
  }

  // ----- telling neighbours -----
  // Told while nothing else is being told, a neighbour hears at once. Told from inside another telling, it waits: what one
  // block starts is finished, newest first, before the block that was told beside it gets its turn.
  tellAround(x, y, z, by, skip = -1) { this.say({ how: 0, x, y, z, by, skip, i: TELL[0] === skip ? 1 : 0 }); }
  tell(x, y, z, by) { this.say({ how: 1, x, y, z, by }); }
  // told as the block it was when told, whatever it is when its turn comes
  tellAs(s, x, y, z, by) { this.say({ how: 3, s, x, y, z, by }); }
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
    if (u.how === 3) { this.hear(u.s, u.x, u.y, u.z, u.by); return false; }
    this.shapeNow(u);
    return false;
  }
  // a block fits its shape to a neighbour at once, wherever that comes from
  shapeNow(u) {
    const s = this.get(u.x, u.y, u.z);
    if (u.flags & NOT_WIRES && s.wire) return;
    if (s.p.waterlogged === "true") this.flow(u.x, u.y, u.z, false);
    const to = s.kind.shape ? s.kind.shape(this, s, u.x, u.y, u.z, u.dir, u.nx, u.ny, u.nz, u.ns) : s;
    if (to !== s) { if (to.air) this.breakAt(u.x, u.y, u.z, u.depth, !(u.flags & NO_DROPS)); else this.set(u.x, u.y, u.z, to, u.flags & ~NO_DROPS, u.depth); }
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
  // water and lava wait apart from the blocks, and have their turn after them
  flow(x, y, z, lava, wait = flowWait(lava)) {
    const id = K(x, y, z) + (lava ? "~lava" : "~water"), turn = this.turn++;
    if (this.booked.has(id)) return;
    this.booked.add(id); this.flows.push({ x, y, z, lava, at: this.time + wait, turn, id });
  }
  dueThisTick(x, y, z, block) { return this.dueNow.has(K(x, y, z) + block); }
  isWaiting(x, y, z, block) { return this.booked.has(K(x, y, z) + block); }
  // A block event: asked for now, run after this tick's waiting blocks (the next tick's, when asked for after them). The same
  // one asked for twice runs once. Pistons move by these.
  event(x, y, z, block, a, b) {
    const id = K(x, y, z) + block + ":" + a + ":" + b;
    if (this.asked.has(id)) return;
    this.asked.add(id); this.events.push({ x, y, z, block, a, b, id });
  }
  step() {
    if (!this.wild) { this.rand.setSeed(this.beat = this.seed + this.time); this.made = 0; this.reshare(); }
    this.time++; this.handling = true;
    this.day++;
    this.rain = toward(this.rain, this.raining); this.thunder = toward(this.thunder, this.thundering);
    // light is worked out beside the game, between its ticks: a detector sees it as it was when this one began
    if (this.days.length && this.time % 20 === 0) { this.days = this.days.filter(f => !f.dead); for (const f of this.days) lightFor(this, f); }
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
    if (this.flows.length) {
      const now = [], rest = [];
      for (const t of this.flows) (t.at <= this.time ? now : rest).push(t);
      this.flows = rest; now.sort((a, b) => a.turn - b.turn);
      for (const t of now) this.booked.delete(t.id);
      for (const t of now) flowTick(this, this.get(t.x, t.y, t.z), t.x, t.y, t.z, t.lava);
    }
    // Paper's chunks, ticked between those and the block events, take a long from the level's random numbers every tick
    if (this.srv && this.srv.onPaper) { this.rand.next(32); this.rand.next(32); }
    // then the block events, those asked for while they run too
    for (let n = 0; this.events.length && n < CHAIN_MAX; n++) {
      const e = this.events.shift(); this.asked.delete(e.id);
      const s = this.get(e.x, e.y, e.z);
      if (s.name === e.block && s.kind.event) s.kind.event(this, s, e.x, e.y, e.z, e.a, e.b);
    }
    this.handling = false;
    // then the entities: item frames, falling blocks and items are run, those there as their turns began
    const bodies = this.bodies.slice();
    if (this.frames.length) { for (const f of [...this.frames]) if (!f.dead) frameTick(this, f); this.frames = this.frames.filter(f => !f.dead); }
    if (bodies.length) { for (const e of bodies) if (!e.dead) (e.item ? itemTick : fallTick)(this, e); this.bodies = this.bodies.filter(e => !e.dead); }
    // then the block entities, in the order they were made: hoppers and moving pistons
    this.turning = true;
    this.tickers.push(...this.pending); this.pending = [];
    this.tickers = this.tickers.filter(e => !e.over && !e.f.dead);
    for (const e of this.tickers) {
      const f = e.f;
      if (e.over || f.dead) continue;
      const s = this.get(f.x, f.y, f.z);
      if (f.mover) { if (s.name === "moving_piston") moverTick(this, f); }
      else if (s.name === f.name) f.kind.turn(this, f, s);
    }
    this.turning = false;
  }

  // ----- what's in containers -----
  // A comparator beside a container, or behind a block beside it, hears of every change to what it holds.
  outputs(x, y, z, name) {
    for (const d of FLAT) {
      let bx = x + DX[d], bz = z + DZ[d], b = this.get(bx, y, bz);
      if (b.name !== "comparator") {
        if (!b.conductor) continue;
        bx += DX[d]; bz += DZ[d]; b = this.get(bx, y, bz);
        if (b.name !== "comparator") continue;
      }
      this.tellAs(b, bx, y, bz, name);
    }
  }
  // what a hopper or dropper reaches at a place: a container block's own, both halves of a double chest
  containerAt(x, y, z) {
    const s = this.get(x, y, z);
    if (s.kind.container) return s.kind.container(this, s, x, y, z);
    if (!s.kind.slots) return null;
    return s.kind.chest ? chestBox(this, s, x, y, z, true) : this.be.get(K(x, y, z)).c;
  }
  // what a comparator reads from a block; d points from the comparator to it
  analog(x, y, z, s, d) {
    if (s.kind.reads) return s.kind.reads(s, this, x, y, z, d);
    if (!s.kind.slots) return 0;
    return signalOf(this.T.F, s.kind.chest ? chestBox(this, s, x, y, z, false) : this.be.get(K(x, y, z)).c);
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

// ---------- random numbers, as java.util.Random and the game's LegacyRandomSource make them ----------
class JavaRandom {
  constructor(seed) { this.setSeed(seed); }
  setSeed(seed) { this.s = (BigInt(seed) ^ 0x5DEECE66Dn) & 0xFFFFFFFFFFFFn; }
  next(bits) { this.s = (this.s * 0x5DEECE66Dn + 0xBn) & 0xFFFFFFFFFFFFn; return Number(BigInt.asIntN(32, this.s >> BigInt(48 - bits))); }
  nextInt(bound) {
    if ((bound & -bound) === bound) return Number((BigInt(bound) * BigInt(this.next(31))) >> 31n);
    let r, v;
    do { r = this.next(31); v = r % bound; } while (r - v + (bound - 1) > 0x7FFFFFFF);
    return v;
  }
  nextFloat() { return this.next(24) / 16777216; }
  nextDouble() { return (this.next(26) * 134217728 + this.next(27)) / 9007199254740992; }
}

// ---------- containers ----------
// A stack is { id, n }; a slot is null or a stack, and a stack whose n has fallen to 0 counts as nothing, as in the game.
const empty = t => !t || t.n <= 0;
const stackOf = (F, id) => F.stack(bare(id));
// An item with more to it than its kind (a name, enchantments...) is written "stick#2": what follows the # says which, and only
// equal ones stack. A shulker box with things in it is written with them, "shulker_box(0.stone.3+4.dirt.1)". bare: the kind alone; plain: with the rest.
const bare = id => String(id).replace(/^minecraft:|[#(].*$/g, ""), plain = id => String(id).replace(/^minecraft:/, "");
// One container's slots as the game's code sees them. Hoppers change their slots quietly; every other container tells the
// comparators round it of each change, taking out included. Where a container is choosy: canPut(i, t) may this stack go in slot i,
// canGive(to, i, t, face) may it be taken out into `to`, slotsFor(face) the slots reached from that side (-1: from none).
function boxOf(w, f) {
  const told = () => { if (w.be.get(f.k) === f) w.outputs(f.x, f.y, f.z, f.name); };
  return {
    size: f.items.length, hopper: f.hopper ? f : null, canPut: /shulker_box$/.test(f.name) ? (i, t) => !/shulker_box$/.test(bare(t.id)) : null,
    get: i => f.items[i],
    set(i, t) { f.items[i] = t; if (!f.hopper) told(); },
    remove(i, n) {
      const t = f.items[i];
      if (empty(t)) return null;
      const k = Math.min(n, t.n); t.n -= k;
      if (!f.hopper) told();
      return { id: t.id, n: k };
    },
    changed: told,
    isEmpty: () => f.items.every(empty),
  };
}
function pair(a, b) {
  const at = i => i >= a.size ? [b, i - a.size] : [a, i];
  return {
    size: a.size + b.size, hopper: null,
    get(i) { const [c, j] = at(i); return c.get(j); },
    set(i, t) { const [c, j] = at(i); c.set(j, t); },
    remove(i, n) { const [c, j] = at(i); return c.remove(j, n); },
    changed() { a.changed(); b.changed(); },
    isEmpty: () => a.isEmpty() && b.isEmpty(),
  };
}
// a chest's container: with its other half when there is one; none when a block that carries power is on either half, unless
// whoever asks doesn't care (hoppers and droppers don't)
function chestBox(w, s, x, y, z, anyway) {
  const e = w.be.get(K(x, y, z));
  if (!e) return null;
  const shut = (x, y, z) => w.get(x, y + 1, z).conductor;
  if (!anyway && shut(x, y, z)) return null;
  if (s.p.type === "single") return e.c;
  const d = s.p.type === "left" ? RIGHT[s.dir] : LEFT[s.dir], nx = x + DX[d], nz = z + DZ[d], n = w.get(nx, y, nz), ne = w.be.get(K(nx, y, nz));
  if (n.name !== s.name || n.p.type === "single" || n.p.type === s.p.type || n.p.facing !== s.p.facing || !ne) return e.c;
  if (!anyway && shut(nx, y, nz)) return null;
  return s.p.type === "right" ? pair(e.c, ne.c) : pair(ne.c, e.c);
}
// how full it is, 0 to 15, worked out in floats as the game does
function signalOf(F, c) {
  if (!c) return 0;
  const f32 = Math.fround;
  let f = 0;
  for (let i = 0; i < c.size; i++) { const t = c.get(i); if (!empty(t)) f = f32(f + f32(t.n / stackOf(F, t.id))); }
  f = f32(f / c.size);
  return Math.floor(f32(f * 14)) + (f > 0 ? 1 : 0);
}
// a stack moved into a container, slot by slot; what's left of it (null when all of it went)
function addItem(F, from, to, t, face) {
  for (const i of slotsOf(to, face)) if (!empty(t)) t = moveIn(F, from, to, t, i, face);
  return empty(t) ? null : t;
}
function moveIn(F, from, to, t, i, face) {
  if (to.canPut && !to.canPut(i, t)) return t;
  const here = to.get(i), wasEmpty = to.isEmpty();
  let moved = false;
  if (empty(here)) {
    // as much as the slot holds: a composter's or chiseled bookshelf's one (a hopper moves more at once only on a server set so)
    const most = Math.min(stackOf(F, t.id), to.max || 99);
    if (t.n > most) { to.set(i, { id: t.id, n: most }); t.n -= most; } else { to.set(i, t); t = null; }
    moved = true;
  }
  else if (here.n <= stackOf(F, here.id) && here.id === t.id) {
    const k = Math.min(t.n, stackOf(F, t.id) - here.n);
    t.n -= k; here.n += k; moved = k > 0;
  }
  if (moved) {
    const h = to.hopper;
    // a hopper that was empty waits before passing it on: one tick less when the hopper it came from has already had its turn
    if (wasEmpty && h && !(h.cooldown > 8)) h.cooldown = h.transfer - (from.hopper && h.ticked >= from.hopper.ticked ? 1 : 0);
    to.changed();
  }
  return t;
}
const full = (F, c, slots) => slots.every(i => { const t = c.get(i); return !empty(t) && t.n >= stackOf(F, t.id); });
const slotsOf = (c, face) => c.slotsFor && face >= 0 ? c.slotsFor(face) : [...Array(c.size).keys()];

// ----- hoppers -----
// Every tick a hopper counts its wait down; when it's over and nothing powers it, it passes one item on to what it faces,
// then takes one from the container above, and waits 8 ticks if either worked.
function hopperTick(w, f, s) {
  const F = w.T.F;
  f.cooldown--; f.ticked = w.time;
  if (f.cooldown > 0) return;
  f.cooldown = 0;
  let moved = false;
  if (s.v.enabled) {
    if (!f.c.isEmpty()) moved = hopperPush(w, f, s);
    if (!f.items.every(t => !empty(t) && t.n === stackOf(F, t.id))) moved = hopperPull(w, f) || moved;
  }
  if (moved) { w.passed = w.time; f.cooldown = f.transfer; f.c.changed(); }
  // a server (a locked one too) may have it look again only every so many ticks when nothing moved
  else if (w.srv && w.srv.hopperCheck > 1) f.cooldown = w.srv.hopperCheck;
}
// Paper's way of moving: a few items of a stack tried on a copy and only taken from where they were when some went,
// so a hopper without room never empties a composter; and with cooldown-when-full a hopper that found nothing to move waits
function paperMove(w, f, from, to, i, face) {
  const t = from.get(i), had = t.n, n = Math.min(w.srv.hopperAmount, had);
  t.n = n;
  const left = addItem(w.T.F, from, to, t, face), went = n - (left ? left.n : 0);
  if (!went) { t.n = had; return false; }
  // the stack goes back as it is now; one emptied this way leaves a chiseled bookshelf's look as it was (it never hears of it)
  from.set(i, had - went ? { id: t.id, n: had - went } : left || null);
  return true;
}
function hopperPush(w, f, s) {
  const F = w.T.F, d = DIR[s.p.facing], to = w.containerAt(f.x + DX[d], f.y + DY[d], f.z + DZ[d]);
  if (!to || full(F, to, slotsOf(to, OPP[d]))) return false;
  if (w.srv && w.srv.onPaper) {
    let found = false;
    for (let i = 0; i < f.items.length; i++) {
      if (empty(f.items[i])) continue;
      found = true;
      if (paperMove(w, f, f.c, to, i, OPP[d])) { to.changed(); return true; }
    }
    if (found && w.srv.whenFull) f.cooldown = f.transfer;
    return false;
  }
  for (let i = 0; i < f.items.length; i++) {
    const t = f.items[i];
    if (empty(t)) continue;
    const had = t.n, left = addItem(F, f.c, to, f.c.remove(i, 1), OPP[d]);
    if (!left) { to.changed(); return true; }
    t.n = had;
    if (had === 1) f.c.set(i, t);
  }
  return false;
}
function hopperPull(w, f) {
  const F = w.T.F, from = w.containerAt(f.x, f.y + 1, f.z);
  if (!from) {
    // with no container above it takes in whole stacks lying there, unless a full block is in the way
    if (!w.bodies.length) return false;
    const b = w.get(f.x, f.y + 1, f.z);
    if (isWhole(boxesAt(w, b, f.x, f.y + 1, f.z)) && !F.is("does_not_block_hoppers", b.name)) return false;
    return bodiesIn(w, shifted(SUCKS, f.x, f.y, f.z), e => e.item).some(e => takesIn(w, f, e));
  }
  for (const i of slotsOf(from, D)) {
    const t = from.get(i);
    if (empty(t) || from.canGive && !from.canGive(f.c, i, t, D)) continue;
    if (w.srv && w.srv.onPaper) {
      if (paperMove(w, f, from, f.c, i, -1)) { from.changed(); return true; }
      from.changed();
      if (w.srv.whenFull) f.cooldown = f.transfer;
      continue;
    }
    const had = t.n, left = addItem(F, from, f.c, from.remove(i, 1), -1);
    if (!left) { from.changed(); return true; }
    t.n = had;
    if (had === 1) from.set(i, t);
  }
  return false;
}
// what it takes in from: the hollow in its top and the place above
const SUCKS = [0, 0.6875, 0, 1, 2, 1], NOWHERE = {};
// a stack lying about goes in as far as there's room; true when all of it did
function takesIn(w, f, e) {
  const left = addItem(w.T.F, NOWHERE, f.c, { id: e.item, n: e.n }, -1);
  if (left) { e.n = left.n; return false; }
  e.dead = true; return true;
}
const hopper = {
  settles: true, leaves: spill,
  // An item that comes into its place is taken at once, if it isn't waiting: first it passes one on, as at its turn
  inside(w, s, x, y, z, e) {
    const f = w.be.get(K(x, y, z));
    if (!e.item || !f || !meet(box(e), shifted(SUCKS, x, y, z)) || f.cooldown > 0 || !s.v.enabled) return;
    let moved = false;
    if (!f.c.isEmpty()) moved = hopperPush(w, f, s);
    if (!f.items.every(t => !empty(t) && t.n === stackOf(w.T.F, t.id))) moved = takesIn(w, f, e) || moved;
    if (moved) { w.passed = w.time; f.cooldown = f.transfer; f.c.changed(); }
  },
  slots: 5, turn: hopperTick, entity: w => ({ hopper: true, cooldown: -1, ticked: -1, transfer: w.srv ? w.srv.hopperTransfer : 8 }),
  placed(w, s, x, y, z, old) { if (old.name !== s.name) hopperLock(w, s, x, y, z); },
  heard: (w, s, x, y, z) => hopperLock(w, s, x, y, z),
  gone: (w, s, x, y, z) => w.outputs(x, y, z, s.name),
};
function hopperLock(w, s, x, y, z) {
  const on = !w.powered(x, y, z);
  if (on !== s.v.enabled) w.set(x, y, z, w.T.with(s, "enabled", on), SHOWS);
}

// ----- droppers and dispensers -----
// Powered, from beside or from the block above, they wait 4 ticks, then use one item from a slot picked at random. A dropper
// passes it into the container it faces. A dispenser tries the game's list of behaviours for the item in turn (facts.json:
// dispense): one that stops the list takes the item (success) or keeps it (a stopping failure); when none stops, nothing
// happens. Run: throwing it into the open, charging a respawn anchor, a bottle filled at a full
// beehive, placing a shulker box, honeycomb waxing copper, lighting a candle or candle cake. Anything that would meet an entity
// finds none. What makes an entity, a fluid or fire, or uses shears, isn't run: `unrun` notes where, and nothing changes.
function randomSlot(w, f) {
  let at = -1, n = 1;
  for (let i = 0; i < f.items.length; i++) if (!empty(f.items[i]) && w.rand.nextInt(n++) === 0) at = i;
  return at;
}
// Thrown out of a side: from a little in front of it, a fifth to three tenths of a block a tick that way and a fifth up, each give or take a little.
const spread = (w, a, b) => a + b * (w.rand.nextDouble() - w.rand.nextDouble());
function thrown(w, x, y, z, d, id, n = 1) {
  const v = w.rand.nextDouble() * 0.1 + 0.2, by = 0.0172275 * 6;
  newItem(w, id, n, x + 0.5 + 0.7 * DX[d], y + 0.5 + 0.7 * DY[d] - (d < 2 ? 0.125 : 0.15625), z + 0.5 + 0.7 * DZ[d], [spread(w, DX[d] * v, by), spread(w, 0.2, by), spread(w, DZ[d] * v, by)]);
}
// the dispenser's own slots take what a used item leaves (a filled bottle), first the same item, then an empty slot
function insertBack(w, f, t, x, y, z) {
  const max = stackOf(w.T.F, t.id);
  for (let i = 0; i < f.items.length && t.n > 0; i++) {
    const h = f.items[i];
    if (!empty(h) && plain(h.id) !== plain(t.id)) continue;
    const k = Math.min(t.n, max - (empty(h) ? 0 : h.n));
    if (k <= 0) continue;
    if (empty(h)) f.c.set(i, { id: t.id, n: k }); else h.n += k;
    t = { id: t.id, n: t.n - k };
  }
  if (t.n > 0) thrown(w, x, y, z, w.get(x, y, z).dir, t.id, t.n);
}
// one item used up, leaving another in its place: the slot takes it when emptied, else the slots or a throw
function useUp(w, f, t, left, x, y, z) {
  t.n--;
  if (t.n <= 0) return left;
  insertBack(w, f, left, x, y, z);
  return t;
}
const OK = r => ({ stop: true, keep: r }), FAIL = { stop: false }, STOP = { stop: true, keep: null };
// each behaviour: (w, dispenser's place, its facing, the place in front, the stack) → FAIL, STOP, or OK(the slot's stack after)
const DISPENSE = {
  equip_sulfur_cube: () => FAIL, equip: () => FAIL, equip_chest: () => FAIL,
  drop_item(w, f, d, x, y, z, t) { t.n--; thrown(w, x, y, z, d, t.id); return OK(t); },
  charge_respawn_anchor(w, f, d, x, y, z, t, ax, ay, az) {
    const a = w.get(ax, ay, az);
    if (a.name !== "respawn_anchor") return FAIL;
    if (a.v.charges === 4) return STOP;
    const to = w.T.with(a, "charges", a.v.charges + 1); w.set(ax, ay, az, to, TELLS | SHOWS); w.sound("block_change", ax, ay, az, to); t.n--; return OK(t);
  },
  fill_bottle(w, f, d, x, y, z, t, ax, ay, az) {
    const a = w.get(ax, ay, az);
    if ((a.name === "beehive" || a.name === "bee_nest") && a.v.honey_level >= 5) {
      w.set(ax, ay, az, w.T.with(a, "honey_level", 0), TELLS | SHOWS);
      w.sound("fluid_pickup", x, y, z);
      return OK(useUp(w, f, t, { id: "honey_bottle", n: 1 }, x, y, z));
    }
    if (!a.fluid || fluidOf(a).lava) return FAIL;
    w.sound("fluid_pickup", x, y, z);
    return OK(useUp(w, f, t, { id: "potion", n: 1 }, x, y, z));
  },
  // a water bottle makes mud of dirt (a potion with more to it may be another one: that isn't known)
  convert_to_mud(w, f, d, x, y, z, t, ax, ay, az) {
    if (!/^(coarse_|rooted_)?dirt$/.test(w.get(ax, ay, az).name)) return FAIL;
    if (/#/.test(t.id)) { w.unrun.add(K(x, y, z)); return STOP; }
    for (let i = 0; i < 10; i++) w.rand.nextDouble();   // where it splashes
    w.sound("fluid_place", x, y, z);
    w.set(ax, ay, az, w.T.of("mud"), TELLS | SHOWS);
    return OK(useUp(w, f, t, { id: "glass_bottle", n: 1 }, x, y, z));
  },
  // an empty bucket takes a source, the water in a block or powder snow; a full one puts its own where there's room
  fill_bucket(w, f, d, x, y, z, t, ax, ay, az) {
    const a = w.get(ax, ay, az), g = fluidOf(a);
    if (/^(water|lava|bubble_column)$/.test(a.name) && g.source || a.name === "powder_snow") w.set(ax, ay, az, w.AIR, TELLS | SHOWS);
    else if (a.v.waterlogged === true) w.set(ax, ay, az, w.T.with(a, "waterlogged", false), TELLS | SHOWS);
    else return FAIL;
    w.sound("fluid_pickup", ax, ay, az);
    return OK(useUp(w, f, t, { id: a.name === "powder_snow" ? "powder_snow_bucket" : g.lava ? "lava_bucket" : "water_bucket", n: 1 }, x, y, z));
  },
  empty_bucket(w, f, d, x, y, z, t, ax, ay, az) {
    const a = w.get(ax, ay, az), kind = bare(t.id);
    if (kind === "powder_snow_bucket") { if (!a.air) return FAIL; w.set(ax, ay, az, w.T.of("powder_snow"), TELLS | SHOWS); }
    else if (kind === "water_bucket" || kind === "lava_bucket") {
      const g = still(kind === "lava_bucket");
      const gives = a.replace || !a.firm;
      if (!gives && !(holdsWater(a) && canTake(a, g))) return FAIL;
      if (holdsWater(a) && !g.lava) fillWith(w, a, g, ax, ay, az);
      else {
        if (gives && a.name !== "water" && a.name !== "lava" && !a.air) w.breakAt(ax, ay, az, DEPTH, true);
        if (!w.set(ax, ay, az, fluidBlock(w, g), TELLS | SHOWS) && !fluidIn(a).source) return FAIL;
      }
    } else { w.unrun.add(K(x, y, z)); return STOP; }
    w.sound("fluid_place", ax, ay, az);
    return OK(useUp(w, f, t, { id: "bucket", n: 1 }, x, y, z));
  },
  // a block item put in front, facing the dispenser's way, or up when nothing is under that place
  place_block(w, f, d, x, y, z, t, ax, ay, az) {
    if (!w.T.F.has(bare(t.id)) || !w.get(ax, ay, az).replace) return FAIL;
    if (w.bodies.some(e => !e.dead && !e.item && meet(box(e), [ax, ay, az, ax + 1, ay + 1, az + 1]))) return FAIL;   // something falling is in the way (an item isn't)
    const s = w.T.of(bare(t.id)), face = w.get(ax, ay - 1, az).air ? d : U;
    w.set(ax, ay, az, s.p.facing ? w.T.with(s, "facing", SIDE[face]) : s, TELLS | SHOWS | 8);
    w.sound("block_place", ax, ay, az, w.get(ax, ay, az));
    const e = w.be.get(K(ax, ay, az)), held = /\((.*)\)$/.exec(t.id);
    if (held && e) for (const h of held[1].split("+")) { const [i, id, n] = h.split("."); e.items[i] = { id, n: +n }; }
    if (/^[^(]*#/.test(t.id)) w.unrun.add(K(x, y, z));   // (what's in it isn't known, only that there's more to it)
    t.n--; return OK(t);
  },
  transform_block(w, f, d, x, y, z, t, ax, ay, az) {
    const a = w.get(ax, ay, az), to = "waxed_" + a.name;
    if (/^waxed_/.test(a.name) || !/copper/.test(a.name) || !w.T.F.has(to)) return FAIL;
    w.set(ax, ay, az, w.T.of(w.T.F.str(to, a.p)), TELLS | SHOWS | 8);
    w.sound("block_change", ax, ay, az, w.get(ax, ay, az));
    t.n--; return OK(t);
  },
  ignite(w, f, d, x, y, z, t, ax, ay, az) {
    const a = w.get(ax, ay, az);
    if (a.air || a.name === "tnt") { w.unrun.add(K(x, y, z)); return STOP; }
    if ((/candle$/.test(a.name) && a.v.lit === false && !a.v.waterlogged) || (/candle_cake$/.test(a.name) && a.v.lit === false)) {
      w.set(ax, ay, az, w.T.with(a, "lit", true), TELLS | SHOWS);
      w.sound("block_change", ax, ay, az);
      w.rand.nextFloat(); // the striking sound's pitch
      return OK(t);
    }
    if (/campfire$/.test(a.name)) { w.unrun.add(K(x, y, z)); return STOP; }
    return FAIL;
  },
};
const dispenserKind = drops => ({
  slots: 9, leaves: spill,
  heard(w, s, x, y, z) {
    const on = w.powered(x, y, z) || w.powered(x, y + 1, z);
    if (on && !s.v.triggered) { w.later(x, y, z, s.name, 4); w.set(x, y, z, w.T.with(s, "triggered", true), SHOWS); }
    else if (!on && s.v.triggered) w.set(x, y, z, w.T.with(s, "triggered", false), SHOWS);
  },
  tick(w, s, x, y, z) {
    const f = w.be.get(K(x, y, z)), i = f ? randomSlot(w, f) : -1;
    if (i < 0) { w.sound("block_activate", x, y, z, s); return; }
    const t = f.items[i], d = s.dir, ax = x + DX[d], ay = y + DY[d], az = z + DZ[d];
    if (drops) {
      const to = w.containerAt(ax, ay, az);
      if (!to) { f.c.set(i, { id: t.id, n: t.n - 1 }); thrown(w, x, y, z, d, t.id); return; }
      const left = addItem(w.T.F, f.c, to, { id: t.id, n: 1 }, OPP[d]);
      f.c.set(i, left ? t : { id: t.id, n: t.n - 1 });
      return;
    }
    // the behaviours change the slot's stack where it lies, as the game's do, and the slot is set to what's left at the end
    for (const b of w.T.F.dispense(bare(t.id))) {
      const run = DISPENSE[b];
      if (!run) { w.unrun.add(K(x, y, z)); return; }
      const r = run(w, f, d, x, y, z, t, ax, ay, az);
      if (!r.stop) continue;
      const left = r.keep || t;
      f.c.set(i, left.n > 0 ? left : null);
      return;
    }
    f.c.set(i, t);   // nothing came of it: the slot is set all the same, and comparators hear
  },
  gone: (w, s, x, y, z) => w.outputs(x, y, z, s.name),
});

// ----- chests, barrels, shulker boxes -----
const store = (slots, more) => ({ slots, leaves: spill, gone: (w, s, x, y, z) => w.outputs(x, y, z, s.name), ...more });
// a chest joins the chest beside it that points back at it, and is single again when that one goes
const chest = store(27, {
  chest: true,
  shape(w, s, x, y, z, d, nx, ny, nz, ns) {
    if (d < 2) return s;
    if (joins(s, ns)) {
      if (s.p.type === "single" && ns.p.type !== "single" && ns.p.facing === s.p.facing && halfAt(ns) === OPP[d])
        return w.T.with(s, "type", ns.p.type === "left" ? "right" : "left");
    } else if (s.p.type !== "single" && halfAt(s) === d) return w.T.with(s, "type", "single");
    return s;
  },
});
// a copper chest joins copper chests of any age, and takes the kind of the one beside it, its things staying where they are
const isCopperChest = s => s.kind === copperChest;
const joins = (s, ns) => ns.name === s.name || isCopperChest(s) && isCopperChest(ns);
const halfAt = s => s.p.type === "left" ? RIGHT[s.dir] : LEFT[s.dir];
const copperChest = {
  ...chest, keeps: s => isCopperChest(s),
  shape(w, s, x, y, z, d, nx, ny, nz, ns) {
    const to = chest.shape(w, s, x, y, z, d, nx, ny, nz, ns);
    return isCopperChest(ns) && to.p.type !== "single" && halfAt(to) === d ? w.T.made(ns.name, to.p) : to;
  },
};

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
  use(w, s, x, y, z) { const to = w.T.with(s, "powered", !s.v.powered); w.set(x, y, z, to, TELLS | SHOWS); switched(w, to, x, y, z); w.sound(to.v.powered ? "block_activate" : "block_deactivate", x, y, z); },
};
const button = {
  ...onASide,
  use(w, s, x, y, z) {
    if (s.v.powered) return;
    w.set(x, y, z, w.T.with(s, "powered", true), TELLS | SHOWS);
    switched(w, s, x, y, z);
    w.later(x, y, z, s.name, pressedFor(s.name));
    w.sound("block_activate", x, y, z);
  },
  tick(w, s, x, y, z) {
    if (!s.v.powered) return;
    w.set(x, y, z, w.T.with(s, "powered", false), TELLS | SHOWS);
    switched(w, s, x, y, z);
    w.sound("block_deactivate", x, y, z);
  },
};
const pressedFor = name => name === "stone_button" || name === "polished_blackstone_button" ? 20 : 30;

// ----- lamps -----
const lamp = {
  settles: true,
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
    shape: stays, settles: true,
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
      dropsOf(w, s, x, y, z); w.remove(x, y, z);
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
  if (w.srv && w.srv.redstone === "EIGENCRAFT") return eigenDust(w, s, x, y, z);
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
    if (isAC(w)) acAdded(w, s, x, y, z); else dustUpdate(w, s, x, y, z);
    for (const d of UPDOWN) w.tellAround(x, y + DY[d], z, "redstone_wire");
    dustCorners(w, x, y, z);
  },
  gone(w, s, x, y, z, moved) {
    if (moved) return;
    for (const d of ALL) w.tellAround(x + DX[d], y + DY[d], z + DZ[d], "redstone_wire");
    if (isAC(w)) acRemoved(w, s, x, y, z); else dustUpdate(w, s, x, y, z);
    dustCorners(w, x, y, z);
  },
  heard(w, s, x, y, z) { if (isAC(w)) acUpdated(w, s, x, y, z); else if (dustStays(w.get(x, y - 1, z))) dustUpdate(w, s, x, y, z); else { dropsOf(w, s, x, y, z); w.remove(x, y, z); } },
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

// ----- dust as Paper's Alternate Current works it out -----
// Alternate Current, copyright (c) 2022 Space Walker, MIT License: the way of working out dust below follows it.
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files
//   (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge,
//   publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
//   subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or
//   substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
//   NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
//   COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
//   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
// A server with redstone-implementation ALTERNATE_CURRENT (w.srv.redstone) hands the dust's three hooks to this: dust put down, taken
// away, told of a neighbour. It finds every wire whose power must change, takes them all down, then up again strongest first, and
// writes each one once, straight to its new power, without the usual side effects. The blocks round a changed wire are told at
// once, not through the queue of tellings; what they do in turn goes through it as ever. Blocks seen are kept as nodes till the
// whole update is over, so a block read once is read as it was then; a hook reached again meanwhile adds to the work under way.
// Its directions: 0 west, 1 north, 2 east, 3 south, 4 down, 5 up
const isAC = w => w.srv && w.srv.redstone === "ALTERNATE_CURRENT";
const AC_C = [W, N, E, S, D, U], acOpp = a => a < 4 ? a ^ 2 : a ^ 1;
// which way power flows on, from the sides it came in by
const AC_FLOW = [-1, 0, 1, 1, 2, -1, 2, 1, 3, 0, -1, 0, 3, 3, 2, -1];
const acCard = f => [f, (f + 2) & 3, (f + 1) & 3, (f + 3) & 3];   // ahead, back, right, left
// The order a changed wire's 24 neighbours are told in, by the way it flows: steps of [ahead, right, back, left, down, up], by update order
const acSteps = s => s.split(" ").map(p => [...p].map(Number));
const AC_NEAR = { H: acSteps("0 2 1 3 4 5"), V: acSteps("4 5 0 2 1 3") };
const AC_SIDE = { H: acSteps("01 23 03 21 04 25 05 24 14 35 15 34"), V: acSteps("40 52 42 50 41 53 43 51 01 23 03 21") };
const AC_FAR = { H: acSteps("00 22 11 33 44 55"), V: acSteps("44 55 00 22 11 33") };
function acOrder(w) {
  const o = w.srv.acOrder || "HORIZONTAL_FIRST_OUTWARD", v = o[0] === "V" ? "V" : "H";
  return { v, around: o.endsWith("INWARD") ? [AC_FAR[v], AC_SIDE[v], AC_NEAR[v]] : [AC_NEAR[v], AC_SIDE[v], AC_FAR[v]] };
}
function acNew(x, y, z, s) {
  const n = { x, y, z, s, wire: !!s.wire, inv: false, pri: 0, inQ: false, by: null };
  if (n.wire) Object.assign(n, { cur: s.v.power, vir: s.v.power, ext: 0, fin: 0, fd: 0, add: false, rem: false, brk: false, root: false, disc: false, srch: false, con: [], cfd: -1, pri: s.v.power });
  else { n.cond = s.conductor; n.src = s.source; }
  return n;
}
function acNode(w, x, y, z, s) {
  const A = w.ac, k = K(x, y, z); let n = A.nodes.get(k);
  if (!n) A.nodes.set(k, n = acNew(x, y, z, s || w.get(x, y, z)));
  else if (n.inv) A.nodes.set(k, n = acCheck(w, n));
  return n;
}
// a node seen before the hook was reached again is looked at afresh; a wire keeps what it knows of its power
function acCheck(w, n) {
  if (!n.inv) return n;
  const s = w.get(n.x, n.y, n.z);
  if (!!s.wire !== n.wire) return acNew(n.x, n.y, n.z, s);
  n.inv = false;
  if (n.wire) n.root = n.disc = n.srch = false; else { n.s = s; n.cond = s.conductor; n.src = s.source; }
  return n;
}
const acNb = (w, n, a) => { const d = AC_C[a]; return acNode(w, n.x + DX[d], n.y + DY[d], n.z + DZ[d]); };
function acStart(w) {
  const A = w.ac; A.o = acOrder(w);
  if (A.busy) for (const n of A.nodes.values()) n.inv = true;
}
function acUpdated(w, s, x, y, z) {
  const n = acNode(w, x, y, z, s);
  if (!n.wire) return;
  acStart(w); acCheck(w, n); acRoot(w, n, -1);
  // where the wire powers a block, the wires round that block may have to change too
  if (n.srch) for (const a of (w.ac.o.v === "V" ? [4, 5, ...acCard(n.fd)] : [...acCard(n.fd), 4, 5])) {
    const b = acNb(w, n, a);
    if (b.cond || b.src) for (const c of acCard(n.fd)) { const m = acNb(w, b, c); if (m.wire) acRoot(w, m, c); }
  }
  acTry(w);
}
function acAdded(w, s, x, y, z) {
  const n = acNode(w, x, y, z, s);
  if (!n.wire) return;
  n.add = true; acStart(w); acCheck(w, n); acRoot(w, n, -1); acTry(w);
}
function acRemoved(w, s, x, y, z) {
  const A = w.ac, k = K(x, y, z); let n = A.nodes.get(k);
  A.nodes.delete(k);
  if (!n || !n.wire) n = acNew(x, y, z, s);
  n.inv = n.rem = true;
  if (A.busy && n.brk) return;
  acStart(w); acCheck(w, n); acRoot(w, n, -1); acTry(w);
}
function acRoot(w, n, dir) {
  if (n.disc) return;
  acSee(w, n); acOutside(w, n); acPower(n, false);
  if (acNeeds(n)) acSearch(w, n, true, n.cfd >= 0 ? n.cfd : dir < 0 ? 0 : dir);
}
function acSee(w, n) {
  if (n.disc) return;
  n.disc = true; n.srch = false;
  if (!n.rem && !n.brk && !dustStays(w.get(n.x, n.y - 1, n.z))) n.brk = true;
  n.vir = n.cur; n.ext = -1;
  // the wires it's joined to: beside it, or a step down or up where nothing blocks the way
  n.con = []; n.cfd = -1;
  const down = acNb(w, n, 4).cond, up = acNb(w, n, 5).cond;
  let sides = 0;
  const add = (m, a, offer, accept) => { n.con.push({ m, a, offer, accept }); sides |= 1 << a; };
  for (let a = 0; a < 4; a++) {
    const b = acNb(w, n, a);
    if (b.wire) { add(b, a, true, true); continue; }
    if (!b.cond) { const m = acNb(w, b, 4); if (m.wire) add(m, a, down, true); }
    if (!up) { const m = acNb(w, b, 5); if (m.wire) add(m, a, true, b.cond); }
  }
  if (n.con.length) n.cfd = AC_FLOW[sides];
}
// its links in the order the way it flows gives
function acEach(n, f) { for (const a of acCard(n.fd)) for (const c of n.con) if (c.a === a) f(c); }
function acPower(n, skipSearched) {
  n.vir = n.ext; n.fin = 0;
  if (n.rem || n.brk || n.ext >= 14) return;
  for (const c of n.con) if (c.accept && !(skipSearched && c.m.srch)) acOffer(n, Math.max(0, c.m.vir - 1), acOpp(c.a));
}
function acOffer(n, p, a) {
  if (n.rem || n.brk) return false;
  if (p === n.vir) { n.fin |= 1 << a; return false; }
  if (p > n.vir) { n.vir = p; n.fin = 1 << a; return true; }
  return false;
}
// power from anything but wires
function acOutside(w, n) {
  if (n.rem || n.brk || n.ext >= 0) return;
  let p = 0;
  for (let a = 0; a < 6 && p < 15; a++) {
    const b = acNb(w, n, a);
    if (b.wire) continue;
    if (b.cond) for (let c = 0; c < 6 && p < 15; c++) { const m = acNb(w, b, c); if (m.src && m.s.kind.strong) p = Math.max(p, m.s.kind.strong(w, m.s, m.x, m.y, m.z, AC_C[c])); }
    if (b.src && b.s.kind.power) p = Math.max(p, b.s.kind.power(w, b.s, b.x, b.y, b.z, AC_C[a]));
  }
  n.ext = Math.min(p, 15);
  if (n.ext > n.vir) n.vir = n.ext;
}
const acNeeds = n => n.rem || n.brk || n.vir !== n.cur;
function acSearch(w, n, root, fd) { w.ac.q.push(n); n.root = root; n.srch = true; n.fd = fd; }
function acTry(w) {
  const A = w.ac;
  if (A.q.length) {
    // the network: every wire it reaches that will change
    for (let i = 0; i < A.q.length; i++) acEach(A.q[i], c => {
      const m = c.m;
      if (!c.offer || m.srch) return;
      acSee(w, m); acPower(m, false);
      if (m.vir < m.cur) acOutside(w, m);
      if (acNeeds(m)) acSearch(w, m, false, c.a);
    });
    // down: what each has without the wires that will change
    const all = A.q; A.q = [];
    for (const n of all) { acPower(n, true); if (n.root || n.rem || n.brk || n.vir > 0) acQueueWire(w, n); else n.vir--; }
    // up, strongest first
    if (!A.busy) {
      A.busy = true;
      try {
        for (let n; (n = acPoll(A));) {
          if (!n.wire) { if (n.by) w.hear(w.get(n.x, n.y, n.z), n.x, n.y, n.z, "redstone_wire"); continue; }
          if (!acNeeds(n)) continue;
          acFlow(n); acSend(w, n);
          if (acSet(w, n)) { acTellAround(w, n); acShapes(w, n); }
        }
      } finally { A.busy = false; }
    }
  }
  if (!A.busy) A.nodes.clear();
}
function acFlow(n) { const f = AC_FLOW[n.fin]; if (f >= 0) n.fd = f; else if (n.cfd >= 0) n.fd = n.cfd; }
function acSend(w, n) { acEach(n, c => { if (c.offer && acOffer(c.m, Math.max(0, n.vir - 1), c.a)) acQueueWire(w, c.m); }); }
function acQueueWire(w, n) { if (acNeeds(n)) acQueue(w.ac, n); else { acFlow(n); acSend(w, n); } }
// The queue: strongest first, in the order they came. A block or wire queued again at another strength moves to the end of that one.
function acQueue(A, n) {
  const p = n.wire ? Math.max(0, Math.min(15, n.vir)) : n.by.pri;
  if (n.inQ) { if (n.pri === p) return; const b = A.B[n.pri]; b.splice(b.indexOf(n), 1); }
  n.pri = p; n.inQ = true; A.B[p].push(n);
}
function acPoll(A) { for (let p = 15; p >= 0; p--) if (A.B[p].length) { const n = A.B[p].shift(); n.inQ = false; return n; } return null; }
// The wire's new power, written straight in: one that can't stay breaks; one just put down also tells its neighbours its shape
function acSet(w, n) {
  if (n.rem) return true;
  const { x, y, z } = n, s = n.s = w.get(x, y, z);
  if (!s.wire) return false;
  if (n.brk) { dropsOf(w, s, x, y, z); w.set(x, y, z, w.AIR, SHOWS); return true; }
  n.cur = Math.max(0, Math.min(15, n.vir));
  const to = n.s = w.T.with(s, "power", n.cur);
  if (to === s) return false;
  w.store(x, y, z, to);
  if (n.add) {
    if (s.kind.farShapes) s.kind.farShapes(w, s, x, y, z, SHOWS, DEPTH);
    for (const d of SHAPES) w.fit(OPP[d], x + DX[d], y + DY[d], z + DZ[d], x, y, z, to, SHOWS, DEPTH);
    if (to.kind.farShapes) to.kind.farShapes(w, to, x, y, z, SHOWS, DEPTH);
  }
  return true;
}
function acTellAround(w, n) {
  const f = n.fd, abs = r => r < 4 ? (f + r) & 3 : r;
  for (const group of w.ac.o.around) for (const p of group) {
    let m = n;
    for (const r of p) m = acNb(w, m, abs(r));
    if (!m.wire && !m.s.air) { m.by = n; acQueue(w.ac, m); }
  }
}
// what isn't wire or air beside it fits its shape to it at once
function acShapes(w, n) {
  for (const a of [0, 2, 1, 3, 4, 5]) {
    const m = acNb(w, n, a);
    if (!m.wire && !m.s.air) w.shapeNow({ dir: AC_C[acOpp(a)], x: m.x, y: m.y, z: m.z, nx: n.x, ny: n.y, nz: n.z, ns: n.s, flags: SHOWS, depth: DEPTH });
  }
}

// ----- dust on Paper with redstone-implementation EIGENCRAFT -----
// How it works was learnt from theosib's RedstoneWireTurbo as fabric-carpet publishes it (carpet/helpers/RedstoneWireTurbo.java),
// under this licence:
//   MIT License. Copyright (c) 2020 gnembon
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files
//   (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge,
//   publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
//   subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or
//   substantial portions of the Software.
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
//   MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR
//   ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH
//   THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
// Placed, gone and told, dust goes here in place of dustUpdate. The dust's own power is worked out as vanilla's, written without
// shape updates (they're made at once, not queued), then a walk goes out over the wire in layers: each wire that changes lists the
// 24 places within two steps, in an order set by the way the change came, and the next layer works out those wires or tells the
// other blocks there, straight away. A wire keeps the state it was first seen in, so what it writes may undo a shape change since.
// Where the way can't be told (always so at the first wire, as nothing gives a direction outside redstone experiments) Paper draws
// it at random; here it is the server's eigFirst (servers.js), north unless set, or drawn by the core's own dice with "mixed".
const EG_AT = [[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1],[-2,0,0],[-1,-1,0],[-1,1,0],[-1,0,-1],[-1,0,1],[2,0,0],[1,-1,0],[1,1,0],
  [1,0,-1],[1,0,1],[0,-2,0],[0,-1,-1],[0,-1,1],[0,2,0],[0,1,-1],[0,1,1],[0,0,-2],[0,0,2]];
const EG_WIRES = 0b1101100011000110110011;   // which of those a wire hears of; another wire's place is otherwise left out
// the order they're told in, going north, east, south, west: below, above, two below, two above, then the rest
const EG_ORDER = [[0,4,1,5,7,8,17,20,12,13,18,21,6,9,22,14,11,10,23,15], [4,1,5,0,17,20,12,13,18,21,7,8,22,14,11,15,23,9,6,10],
  [1,5,0,4,12,13,18,21,7,8,17,20,11,15,23,10,6,14,22,9], [5,0,4,1,18,21,7,8,17,20,12,13,23,10,6,9,22,15,11,14]].map(o => [2, 3, 16, 19, ...o]);
const EG_WIRE = 1, EG_OTHER = 2;
const egHeading = (dx, dz) => dz < 0 ? 0 : dz > 0 ? 2 : dx > 0 ? 1 : dx < 0 ? 3 : 0;
function egSeen(w, n) {
  const s = n.s = w.get(n.x, n.y, n.z);
  if (!s.wire) { n.type = EG_OTHER; return; }
  if (!dustStays(w.get(n.x, n.y - 1, n.z))) { dropsOf(w, s, n.x, n.y, n.z); w.remove(n.x, n.y, n.z); n.type = EG_OTHER; return; }
  n.type = EG_WIRE;
}
function egNode(w, x, y, z, seen) {
  const E = w.eig, k = K(x, y, z);
  let n = E.at.get(k);
  if (!n) { n = { x, y, z, s: null, type: 0, nb: null, layer: 0, visited: seen, xb: 0, zb: 0 }; E.at.set(k, n); egSeen(w, n); }
  return n;
}
function egNeighbours(w, n) {
  const raw = EG_AT.map(([dx, dy, dz], i) => { const m = egNode(w, n.x + dx, n.y + dy, n.z + dz, false); return EG_WIRES >> i & 1 || m.type !== EG_WIRE ? m : null; });
  const from = (a, b, c) => raw[a].visited || raw[b].visited || raw[c].visited;
  let cx = from(0, 7, 8) - from(1, 12, 13), cz = from(4, 17, 20) - from(5, 18, 21);
  if (!cx && !cz) { cx = n.xb; cz = n.zb; }
  else if (cx && cz) { if (n.xb) cz = 0; if (n.zb) cx = 0; }
  for (const m of raw) if (m) { m.xb = cx; m.zb = cz; }
  n.nb = EG_ORDER[cx || cz ? egHeading(cx, cz) : egChance(w)].map(i => raw[i]);
}
// the order Paper draws by chance: the server's eigFirst, or with "mixed" a new draw each time from eigSeed (started again with the world)
function egChance(w) {
  const f = w.srv.eigFirst;
  if (f !== "mixed") return f || 0;
  const E = w.eig;
  return (E.dice || (E.dice = new JavaRandom(w.srv.eigSeed || 0))).nextInt(4);
}
function egQueue(w, n, layer) {
  const E = w.eig;
  if (!n.nb) egNeighbours(w, n);
  for (const m of n.nb) if (m && m.layer < layer + 1) { m.layer = layer + 1; E.q1.push(m); }
  for (let i = 0; i < 4; i++) { const m = n.nb[i]; if (m && m.layer < layer + 2) { m.layer = layer + 2; E.q2.push(m); } }
}
// the new power written with its shapes made at once: the far ones queued, the six round it straight away
function egWrite(w, s, x, y, z) {
  if (!w.set(x, y, z, s, SHOWS | KNOWN_SHAPE)) return;
  dust.farShapes(w, s, x, y, z, SHOWS | KNOWN_SHAPE, DEPTH);
  for (const d of SHAPES) w.shapeNow({ dir: OPP[d], x: x + DX[d], y: y + DY[d], z: z + DZ[d], nx: x, ny: y, nz: z, ns: s, flags: SHOWS, depth: DEPTH });
}
const egPower = n => n.type === EG_WIRE ? n.s.v.power : 0;
function egWork(w, n) {
  const was = n.s, x = n.x, y = n.y, z = n.z;
  w.wireOn = false;
  const k = w.bestPower(x, y, z);
  w.wireOn = true;
  let l = 0;
  if (k < 15) {
    if (!n.nb) egNeighbours(w, n);
    const open = !n.nb[1].s.conductor;
    for (let m = 0; m < 4; m++) {
      const b = n.nb[4 + m];
      l = Math.max(l, egPower(b));
      if (!b.s.conductor) l = Math.max(l, egPower(n.nb[8 + 2 * m]));
      else if (open) l = Math.max(l, egPower(n.nb[9 + 2 * m]));
    }
  }
  const j = Math.max(k, l - 1);
  if (was.v.power === j) return was;
  const s = w.T.with(was, "power", j);
  if (dustStays(w.get(x, y - 1, z))) egWrite(w, s, x, y, z);
  return s;
}
function eigenDust(w, s, x, y, z) {
  const E = w.eig;
  const want = dustWants(w, x, y, z);
  if (s.v.power === want || w.get(x, y, z) !== s) return;
  const to = w.T.with(s, "power", want);
  egWrite(w, to, x, y, z);
  if (E.layer > 0 || E.at.size) {
    // told again while a walk is on: it joins the walk from where it is
    const n = egNode(w, x, y, z, true);
    n.s = to;
    if (n.nb) for (const m of n.nb) if (m) { m.type = 0; m.s = null; egSeen(w, m); }
    egQueue(w, n, E.layer);
    return;
  }
  const root = { x, y, z, s: to, type: EG_WIRE, nb: null, layer: 0, visited: true, xb: 0, zb: 0 };
  E.at.set(K(x, y, z), root);
  egQueue(w, root, 0);
  const shift = () => { const t = E.q0; t.length = 0; E.q0 = E.q1; E.q1 = E.q2; E.q2 = t; };
  shift();
  for (E.layer = 1; E.q0.length || E.q1.length; E.layer++) {
    for (const n of E.q0) {
      if (n.type !== EG_WIRE) { w.hear(w.get(n.x, n.y, n.z), n.x, n.y, n.z, "redstone_wire"); continue; }
      n.visited = true;
      const was = n.s, now = egWork(w, n);
      if (now !== was) { n.s = now; egQueue(w, n, E.layer); }
    }
    shift();
  }
  E.layer = 0;
  E.at.clear();
}

// ----- comparators -----
// How strong its output is isn't in its state: the game keeps the number beside the block, and so does `w.out`.
// a container behind it, or behind a block behind it, gives how full it is in place of any power
function compIn(w, s, x, y, z) {
  let p = diodeIn(w, s, x, y, z);
  const d = s.dir, bx = x + DX[d], by = y + DY[d], bz = z + DZ[d], b = w.get(bx, by, bz);
  if (b.analog) return w.analog(bx, by, bz, b, d);
  if (p < 15 && b.conductor) {
    const cx = bx + DX[d], cz = bz + DZ[d], b2 = w.get(cx, by, cz), f = frameRead(w, cx, by, cz, d);
    if (b2.analog || f !== null) p = Math.max(b2.analog ? w.analog(cx, by, cz, b2, d) : 0, f || 0);
  }
  return p;
}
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
      dropsOf(w, s, x, y, z); w.remove(x, y, z);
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

// ----- lecterns -----
// A comparator reads how far the book is open, 1 to 15. Turning to another page powers it for 2 ticks, on all sides and through
// the block under it. use: the page to turn to (left out, the next), "take", or a book to put in and its pages, "written_book:15".
// It's filled with [[page, "written_book", pages]].
const lecternAt = (w, x, y, z) => w.be.get(K(x, y, z));
function lecternSet(w, s, x, y, z, ...to) {
  for (const [k, v] of to) s = w.T.with(s, k, v);
  w.set(x, y, z, s, TELLS | SHOWS);
  if (to.length > 1) w.sound("block_change", x, y, z, s);
  w.tellAround(x, y - 1, z, s.name);
}
const lectern = {
  entity: () => ({ book: null, page: 0, pages: 0 }),
  leaves(w, x, y, z, e, s) { const d = s.dir; if (e.book) newItem(w, e.book, 1, x + 0.5 + 0.25 * DX[d], y + 1, z + 0.5 + 0.25 * DZ[d]); },
  more: e => `{${e.book ? `${e.page}:${e.book}:${e.pages}` : ""}}`,
  fill(w, e, items) { const [page, id, pages] = items[0] || [0, null, 0]; if (id) stackOf(w.T.F, bare(id)); Object.assign(e, { book: id && bare(id), page, pages: +pages }); },
  reads(s, w, x, y, z) {
    const e = lecternAt(w, x, y, z);
    if (!s.v.has_book || !e) return 0;
    return Math.floor(Math.fround(Math.fround(e.pages > 1 ? e.page / (e.pages - 1) : 1) * 14)) + (e.book ? 1 : 0);
  },
  power: (w, s) => s.v.powered ? 15 : 0,
  strong: (w, s, x, y, z, d) => s.v.powered && d === U ? 15 : 0,
  gone(w, s, x, y, z) { if (s.v.powered) w.tellAround(x, y - 1, z, s.name); },
  tick(w, s, x, y, z) { lecternSet(w, s, x, y, z, ["powered", false]); },
  use(w, s, x, y, z, how) {
    const e = lecternAt(w, x, y, z), has = s.v.has_book;
    how = how === undefined ? undefined : String(how);
    if (how && how.includes(":")) {
      if (has) return;
      const [id, pages] = how.split(":"); stackOf(w.T.F, id);
      Object.assign(e, { book: id, page: 0, pages: +pages });
      w.outputs(x, y, z, s.name);
      lecternSet(w, s, x, y, z, ["powered", false], ["has_book", true]);
    } else if (!has) return;
    else if (how === "take") {
      Object.assign(e, { book: null, page: 0, pages: 0 });
      lecternSet(w, s, x, y, z, ["powered", false], ["has_book", false]);
      w.outputs(x, y, z, s.name);
    } else {
      if (!e.book) return;   // (shown with a book, but none in it: nothing to turn)
      const page = Math.min(Math.max(how === undefined ? e.page + 1 : +how, 0), e.pages - 1);
      if (page === e.page) return;
      e.page = page;
      w.outputs(x, y, z, s.name);
      lecternSet(w, s, x, y, z, ["powered", true]);
      w.later(x, y, z, s.name, 2);
    }
  },
};

// ----- jukeboxes -----
// It powers all its sides while a song plays, and a comparator reads which disc it holds. Hoppers put discs in and take them out
// (only into a hopper with an empty slot), and each starts or stops the song. Under a single chest it goes through the
// discs in it: when a song ends, its disc changes places with the next one in the chest.
const isDisc = (w, t) => !empty(t) && !!w.T.F.song(bare(t.id));
function discsAbove(w, x, y, z) {
  const s = w.get(x, y + 1, z);
  return w.T.F.is("jukebox_containers", s.name) && s.p.type === "single" && !!s.kind.slots;
}
function jukeSet(w, f, t) {
  f.items[0] = t;
  const { x, y, z } = f, s = w.get(x, y, z), has = !empty(t);
  if (s.name === f.name) {
    w.set(x, y, z, w.T.with(s, "has_record", has), SHOWS);
    if (!has || !discsAbove(w, x, y, z)) w.sound("block_change", x, y, z, w.get(x, y, z));
  }
  if (has && isDisc(w, t)) { f.song = bare(t.id); f.played = 0; } else if (f.song) { f.song = null; f.played = 0; } else return;
  jukeHeard(w, f);
}
function jukeHeard(w, f) {
  const { x, y, z } = f;
  if (!f.song && isDisc(w, f.items[0]) && discsAbove(w, x, y, z)) jukeNext(w, f, true);
  w.tellAround(x, y, z, f.name);
  w.outputs(x, y, z, f.name);
}
function jukeNext(w, f, again) {
  const e = w.be.get(K(f.x, f.y + 1, f.z)), c = e && e.c;
  if (!c) return;
  const from = Math.min(Math.max(f.at, -1), c.size - 1);
  f.at = -1;
  for (let k = 1; k <= c.size; k++) if (isDisc(w, c.get((from + k) % c.size))) { f.at = (from + k) % c.size; break; }
  if (f.at < 0) { if (again) jukeSet(w, f, f.items[0]); return; }
  const t = c.get(f.at);
  c.set(f.at, f.items[0]);
  jukeSet(w, f, t);
}
// a disc comes out on top, or over the chest that stands there
function discOut(w, s, x, y, z, t) {
  if (discsAbove(w, x, y, z)) { newItem(w, t.id, t.n, x + 0.5, y + 2.200000047683716, z + 0.5); return; }
  const off = () => Math.fround(Math.fround(w.rand.nextFloat() - 0.5) * Math.fround(0.7));
  const dx = off(), dz = off();
  newItem(w, t.id, t.n, x + 0.5 + dx, y + 1.01, z + 0.5 + dz);
}
const jukeMode = (w, s, x, y, z) => w.T.with(s, "playlist_mode", discsAbove(w, x, y, z));
const jukebox = {
  slots: 1, entity: () => ({ song: null, played: 0, at: -1 }),
  box: (w, f) => ({
    ...boxOf(w, f), hopper: null,
    set: (i, t) => jukeSet(w, f, t),
    remove() { const t = f.items[0]; jukeSet(w, f, null); return empty(t) ? null : t; },
    canPut: (i, t) => isDisc(w, t) && empty(f.items[0]),
    canGive: to => [...Array(to.size).keys()].some(i => empty(to.get(i))),
  }),
  more: e => `{${empty(e.items[0]) ? "" : `0:${plain(e.items[0].id)}:1`}}` + (e.song ? "*" : ""),
  reads(s, w, x, y, z) { const e = w.be.get(K(x, y, z)), t = e && e.items[0]; return isDisc(w, t) ? w.T.F.song(bare(t.id))[0] : 0; },
  power(w, s, x, y, z) { const e = w.be.get(K(x, y, z)); return e && e.song ? 15 : 0; },
  heard(w, s, x, y, z) { w.set(x, y, z, jukeMode(w, s, x, y, z), SHOWS); },
  shape: jukeMode,
  // the disc comes out before the block entity goes: its neighbours hear twice more
  leaves(w, x, y, z, f) {
    if (empty(f.items[0])) return;
    const played = f.song; discOut(w, w.raw(x, y, z), x, y, z, f.items[0]); f.items[0] = null; f.song = null;
    for (let i = played ? 2 : 1; i--;) { w.tellAround(x, y, z, f.name); w.outputs(x, y, z, f.name); }
  },
  gone: (w, s, x, y, z) => w.outputs(x, y, z, s.name),
  turns: s => s.v.has_record || s.v.playlist_mode,
  turn(w, f, s) {
    if (!s.v.has_record) { jukeNext(w, f, false); return; }
    if (!f.song) { if (isDisc(w, f.items[0]) && discsAbove(w, f.x, f.y, f.z)) jukeNext(w, f, true); return; }
    if (f.played >= w.T.F.song(f.song)[1] + 20) { f.song = null; f.played = 0; jukeHeard(w, f); return; }
    if (f.played % 20 === 0) w.rand.nextInt(4);
    f.played++;
  },
  use(w, s, x, y, z, how) {
    const f = w.be.get(K(x, y, z));
    if (how !== undefined) { stackOf(w.T.F, how); if (!s.v.has_record && w.T.F.song(how)) jukeSet(w, f, { id: how, n: 1 }); return; }
    if (!s.v.has_record || empty(f.items[0])) return;
    const t = f.items[0];
    jukeSet(w, f, null);
    discOut(w, s, x, y, z, t);
    jukeHeard(w, f);
  },
};

// ----- chiseled bookshelves -----
// Six slots of one book each. A comparator reads which slot was changed last, by hand or hopper, from 1.
const shelfSlot = i => `slot_${i}_occupied`;
function booksChanged(w, f, i) {
  f.last = i;
  let s = w.get(f.x, f.y, f.z);
  for (let k = 0; k < 6; k++) s = w.T.with(s, shelfSlot(k), !empty(f.items[k]));
  w.set(f.x, f.y, f.z, s, TELLS | SHOWS);
  w.sound("block_change", f.x, f.y, f.z, s);
}
const roomFor = (w, to, t) => [...Array(to.size).keys()].some(i => { const h = to.get(i); return empty(h) || h.id === t.id && h.n + t.n <= stackOf(w.T.F, h.id); });
const bookshelf = {
  slots: 6, entity: () => ({ last: -1 }),
  box: (w, f) => ({
    ...boxOf(w, f), max: 1,
    set(i, t) { if (empty(t)) this.remove(i); else if (w.T.F.is("bookshelf_books", bare(t.id))) { f.items[i] = t; booksChanged(w, f, i); } },
    remove(i) { const t = f.items[i]; f.items[i] = null; if (empty(t)) return null; booksChanged(w, f, i); return t; },
    canPut: (i, t) => w.T.F.is("bookshelf_books", bare(t.id)) && empty(f.items[i]),
    canGive: (to, i, t) => roomFor(w, to, t),
  }),
  reads(s, w, x, y, z) { const e = w.be.get(K(x, y, z)); return e ? e.last + 1 : 0; },
  more: e => "{" + e.items.map((t, i) => empty(t) ? "" : `${i}:${plain(t.id)}:${t.n}`).filter(Boolean).join(",") + "}" + (e.last >= 0 ? "last" + e.last : ""),
  gone: (w, s, x, y, z) => w.outputs(x, y, z, s.name),
  leaves: spill,
  use(w, s, x, y, z, how) {
    const [i, id] = String(how).split(":"), f = w.be.get(K(x, y, z));
    if (!(shelfSlot(i) in s.v)) throw new Error("no slot " + i);
    if (id) { stackOf(w.T.F, id); if (!s.v[shelfSlot(i)] && w.T.F.is("bookshelf_books", id)) f.c.set(+i, { id, n: 1 }); } else if (s.v[shelfSlot(i)]) f.c.remove(+i, 1);
  },
};
// what a block held is thrown out as it goes, big stacks in several parts (an empty slot takes its random numbers all the same)
function spill(w, x, y, z, f) {
  for (const t of f.items) {
    const at = [x + w.rand.nextDouble() * 0.75 + 0.125, y + w.rand.nextDouble() * 0.75, z + w.rand.nextDouble() * 0.75 + 0.125], by = 0.11485000171139836;
    for (let n = empty(t) ? 0 : t.n; n > 0;) { const k = Math.min(n, w.rand.nextInt(21) + 10); n -= k; newItem(w, t.id, k, ...at, [spread(w, 0, by), spread(w, 0.2, by), spread(w, 0, by)]); }
  }
}

// ----- shelves -----
// Three slots, read only from behind, each a bit of the signal. Powered, up to three side by side facing the same way join up, and a
// click changes all of them with the hotbar. `side_chain` says where in the row one is: left has only a neighbour on its right.
const TO_RIGHT = { unconnected: "left", right: "center", center: "center", left: "left" }, TO_LEFT = { unconnected: "right", right: "right", center: "center", left: "center" };
const OFF_RIGHT = { unconnected: "unconnected", right: "right", center: "right", left: "unconnected" }, OFF_LEFT = { unconnected: "unconnected", right: "unconnected", center: "left", left: "left" };
const isShelf = s => s.kind === shelf && s.v.powered;
// the shelf n places to the left (n < 0) or right of one facing `dir`, with its part as it is now; null when it can't join
function shelfAt(w, dir, x, y, z, n) {
  const d = n < 0 ? RIGHT[dir] : LEFT[dir], k = Math.abs(n), nx = x + DX[d] * k, nz = z + DZ[d] * k, s = w.get(nx, y, nz);
  return isShelf(s) && s.dir === dir ? { x: nx, y, z: nz, part: s.p.side_chain } : null;
}
// all the shelves joined to one, itself too, left to right
function shelfRow(w, x, y, z) {
  const s = w.get(x, y, z);
  if (!isShelf(s)) return [];
  const row = [{ x, y, z }];
  for (const [side, end] of [[-1, "left"], [1, "right"]]) for (let i = 1; i < 3; i++) {
    const n = shelfAt(w, s.dir, x, y, z, side * i);
    if (n && (n.part === "center" || n.part === end)) side < 0 ? row.unshift(n) : row.push(n);
    if (!n || n.part !== "center") break;
  }
  return row;
}
function shelfPart(w, x, y, z, part) { const s = w.get(x, y, z); if (s.p.side_chain !== part) w.set(x, y, z, w.T.with(s, "side_chain", part), TELLS | SHOWS); }
function shelfJoin(w, s, x, y, z, old) {
  if (s.p.side_chain !== "unconnected" || isShelf(old) && old.p.side_chain !== "unconnected") return;
  const l = shelfAt(w, s.dir, x, y, z, -1), r = shelfAt(w, s.dir, x, y, z, 1);
  const nl = l ? shelfRow(w, l.x, l.y, l.z).length : 0, nr = r ? shelfRow(w, r.x, r.y, r.z).length : 0;
  let part = "unconnected", n = 1;
  if (nl && n + nl <= 3) { part = TO_LEFT[part]; shelfPart(w, l.x, l.y, l.z, TO_RIGHT[l.part]); n += nl; }
  if (nr && n + nr <= 3) { part = TO_RIGHT[part]; shelfPart(w, r.x, r.y, r.z, TO_LEFT[r.part]); }
  shelfPart(w, x, y, z, part);
}
function shelfLeave(w, s, x, y, z) {
  const l = shelfAt(w, s.dir, x, y, z, -1); if (l) shelfPart(w, l.x, l.y, l.z, OFF_RIGHT[l.part]);
  const r = shelfAt(w, s.dir, x, y, z, 1); if (r) shelfPart(w, r.x, r.y, r.z, OFF_LEFT[r.part]);
}
const shelf = {
  slots: 3, leaves: spill,
  // (each change of what's in it is heard)
  box(w, f) {
    const c = boxOf(w, f), changed = () => { c.changed(); if (w.be.get(f.k) === f) w.sound("block_activate", f.x, f.y, f.z, w.get(f.x, f.y, f.z)); };
    return { ...c, told: c.changed, changed, set(i, t) { f.items[i] = t; changed(); }, remove(i, n) { const t = f.items[i]; if (empty(t)) return null; const k = Math.min(n, t.n); t.n -= k; changed(); return { id: t.id, n: k }; } };
  },
  reads(s, w, x, y, z, d) { const e = w.be.get(K(x, y, z)); return e && d === s.dir ? e.items.reduce((n, t, i) => n + (empty(t) ? 0 : 1 << i), 0) : 0; },
  heard(w, s, x, y, z) {
    const on = w.powered(x, y, z);
    if (on === s.v.powered) return;
    s = w.T.with(s, "powered", on);
    if (!on) s = w.T.with(s, "side_chain", "unconnected");
    w.set(x, y, z, s, TELLS | SHOWS);
    w.sound(on ? "block_activate" : "block_deactivate", x, y, z, s);
  },
  placed(w, s, x, y, z, old) { if (s.v.powered) shelfJoin(w, s, x, y, z, old); else shelfLeave(w, s, x, y, z); },
  gone(w, s, x, y, z) { w.outputs(x, y, z, s.name); shelfLeave(w, s, x, y, z); },
  // "1:stone" changes what's in slot 1 for a stone, "1" for nothing; powered, the row's things go to a hotbar holding only the
  // item, in its last place
  use(w, s, x, y, z, how) {
    const [i, id] = String(how).split(":"), t = id ? { id, n: 1 } : null, f = w.be.get(K(x, y, z));
    if (id) stackOf(w.T.F, id);
    if (!(i >= 0 && i < 3)) throw new Error("no slot " + i);
    const by = (e, what) => { e.c.told(); w.sound(what, e.x, e.y, e.z, w.get(e.x, e.y, e.z)); };
    if (!s.v.powered) { f.items[i] = t; by(f, "item_interact_finish"); return; }
    const row = shelfRow(w, x, y, z);
    row.forEach((p, k) => { const e = w.be.get(K(p.x, p.y, p.z)); e.items = [null, null, k === row.length - 1 ? t : null]; by(e, "entity_interact"); });
  },
};

// ----- decorated pots -----
// One slot, a hopper's to fill and empty; a click puts one more of the same in.
const pot = {
  slots: 1, leaves: spill,
  box(w, f) {
    const told = boxOf(w, f).changed;
    return { ...boxOf(w, f), set(i, t) { f.items[i] = t; }, remove(i, n) { const t = f.items[i]; if (empty(t)) return null; const k = Math.min(n, t.n); t.n -= k; return { id: t.id, n: k }; }, changed: told };
  },
  gone: (w, s, x, y, z) => w.outputs(x, y, z, s.name),
  use(w, s, x, y, z, how) {
    const f = w.be.get(K(x, y, z)), t = f.items[0];
    if (how === undefined) return;
    const max = stackOf(w.T.F, how);
    if (empty(t)) f.items[0] = { id: how, n: 1 }; else if (plain(t.id) === how && t.n < max) t.n++; else return;
    f.c.changed(); w.sound("block_change", x, y, z);
  },
};

// ----- crafters -----
// Nine slots, and a comparator counts those that hold something or are shut. A signal asks for one crafting four ticks later: what's
// made, and then what's left of what it was made from, goes into the container in front, else it's thrown out as a dispenser does.
// Recipes that go by what's written on an item (banners, firework stars, worn tools...) aren't run: `w.unmade` keeps where.
const wordy = ids => {
  const has = re => ids.some(i => re.test(i)), n = ids.length, same = ids.every(i => i === ids[0]);
  return n === 2 && same && has(/_banner$/) || has(/^written_book$/) && has(/^writable_book$/) || has(/^firework_star$/) && has(/^paper$|_dye$/) || has(/^gunpowder$/) && has(/_dye$/) ||
    has(/_dye$/) && has(/^leather_/) || has(/^wolf_armor$/) && has(/_dye$/) || n === 9 && has(/^filled_map$/) && has(/^paper$/) || n === 2 && has(/^shield$/) && has(/_banner$/) ||
    n === 9 && has(/^lingering_potion$/) && has(/^arrow$/) || n === 4 && ids.every(i => /^brick$|_pottery_sherd$/.test(i));
};
function makes(w, f) {
  const F = w.T.F, held = f.items.filter(t => !empty(t)).map(t => bare(t.id)), r = F.crafted(f.items.map(t => empty(t) ? null : bare(t.id)));
  if (r) { if (r.keeps === undefined) return { id: r.id, n: r.n }; const of = plain(f.items[r.keeps].id), kind = bare(of); return { id: (r.id || kind) + of.slice(kind.length), n: r.n }; }
  const powder = held.filter(i => i === "gunpowder").length;
  if (powder && powder < 4 && held.length === powder + 1 && held.includes("paper")) return { id: "firework_rocket" + (powder > 1 ? "#flies" + powder : ""), n: 3 };
  // two of a tool make one that's less worn; new ones, which is all that's known without a mark, one new one
  if (held.length === 2 && held[0] === held[1] && F.is("damageable", held[0]) && !f.items.some(t => !empty(t) && t.id.includes("#"))) return { id: held[0], n: 1 };
  if (wordy(held) || held.length === 2 && held[0] === held[1] && F.is("damageable", held[0])) w.unmade.add(f.k);
  return null;
}
function handsOut(w, f, d, id, n) {
  const F = w.T.F, to = w.containerAt(f.x + DX[d], f.y + DY[d], f.z + DZ[d]);
  if (to && (to.crafts || n > stackOf(F, id))) while (n > 0 && !addItem(F, f.c, to, { id, n: 1 }, OPP[d])) n--;
  else while (to && n > 0) { const left = addItem(F, f.c, to, { id, n }, OPP[d]), was = n; n = left ? left.n : 0; if (n === was) break; }
  if (n > 0) thrown(w, f.x, f.y, f.z, d, id, n);
}
const crafter = {
  slots: 9, leaves: spill, entity: () => ({ off: new Array(9).fill(false), busy: 0 }),
  // it shows for six ticks that it made something
  turn(w, f, s) { if (f.busy > 0 && --f.busy === 0) w.set(f.x, f.y, f.z, w.T.with(s, "crafting", false), TELLS | SHOWS); },
  box(w, f) {
    const c = boxOf(w, f);
    return {
      ...c, crafts: true,
      set(i, t) { if (f.off[i] && empty(f.items[i])) { f.off[i] = false; c.changed(); } c.set(i, t); },
      // spread evenly: not where a later slot has fewer, or nothing
      canPut(i) {
        const h = f.items[i];
        if (f.off[i] || !empty(h) && h.n >= stackOf(w.T.F, h.id)) return false;
        return empty(h) || !f.items.some((o, k) => k > i && !f.off[k] && (empty(o) || o.n < h.n && o.id === h.id));
      },
    };
  },
  // [3, "shut", 1] among its items: slot 3 is shut
  fill(w, e, items) {
    e.items.fill(null); e.off.fill(false);
    for (const [i, id, n] of items) { if (!(i >= 0 && i < 9)) throw new Error("no slot " + i); if (id === "shut") e.off[i] = true; else { stackOf(w.T.F, id); e.items[i] = { id: plain(id), n: +n }; } }
  },
  more: e => "{" + e.items.map((t, i) => empty(t) ? "" : `${i}:${plain(t.id)}:${t.n}`).filter(Boolean).join(",") + "}" + (e.off.some(Boolean) ? "shut" + e.off.map((o, i) => o ? i : "").join("") : ""),
  reads(s, w, x, y, z) { const e = w.be.get(K(x, y, z)); return e ? e.items.filter((t, i) => !empty(t) || e.off[i]).length : 0; },
  heard(w, s, x, y, z) {
    const on = w.powered(x, y, z);
    if (on === s.v.triggered) return;
    if (on) w.later(x, y, z, s.name, 4);
    s = w.T.with(s, "triggered", on);
    w.set(x, y, z, on ? s : w.T.with(s, "crafting", false), SHOWS);
  },
  tick(w, s, x, y, z) {
    const e = w.be.get(K(x, y, z)), made = e && !e.c.isEmpty() ? makes(w, e) : null, d = DIR[s.p.orientation.split("_")[0]];
    if (!made) return;
    e.busy = 6; w.set(x, y, z, w.T.with(s, "crafting", true), SHOWS);
    const left = e.items.map(t => empty(t) ? null : w.T.F.leftOf(bare(t.id))).filter(Boolean);
    handsOut(w, e, d, made.id, made.n);
    for (const id of left) handsOut(w, e, d, id, 1);
    for (const t of e.items) if (!empty(t)) t.n--;
    e.c.changed();
  },
  gone: (w, s, x, y, z) => w.outputs(x, y, z, s.name),
  // "3" shuts slot 3 or opens it again, when it's empty
  use(w, s, x, y, z, how) {
    const e = w.be.get(K(x, y, z));
    if (!(how >= 0 && how < 9)) throw new Error("no slot " + how);
    if (!empty(e.items[how])) return;
    e.off[how] = !e.off[how]; e.c.changed();
  },
};

// ----- furnaces, blast furnaces, smokers -----
// What cooks in the first slot, fuel in the second, what's made in the third. A piece of fuel is used up as cooking starts and burns
// for its time whether or not there's still something to cook; without fire what was begun goes back two ticks at a time. What
// each kind makes of an item, how long that takes, how long each fuel burns in it and how much faster it cooks: facts.json.
// What goes in is told to comparators when it's a different thing in the first slot, or when a hopper is done with it; it's then
// that cooking starts afresh.
const cookTime = (w, f) => { const t = f.items[0], r = empty(t) ? null : w.T.F.cooks(f.name, bare(t.id)); return !r ? 200 : f.speed > 0 ? Math.ceil(Math.fround(r.time / f.speed)) : r.time; };
const furnace = {
  slots: 3,
  // burns: ticks the fire has left; done of total: how far the cooking is; used: what it has cooked, for the experience in it
  entity: () => ({ burns: 0, done: 0, total: 0, speed: 1, used: new Map() }),
  // filled as if by hand
  filled(w, f) { f.total = cookTime(w, f); f.done = 0; },
  box(w, f) {
    const c = boxOf(w, f), is = (what, t) => w.T.F.is(what, bare(t.id));
    return {
      ...c,
      set(i, t) { const h = f.items[i], same = !empty(t) && !empty(h) && h.id === t.id; f.items[i] = t; if (i === 0 && !same) { f.total = cookTime(w, f); f.done = 0; c.changed(); } },
      slotsFor: d => d === D ? [2, 1] : d === U ? [0] : [1],
      canPut: (i, t) => i === 0 || i === 1 && (is("cooking_fuel", t) || bare(t.id) === "bucket" && (empty(f.items[1]) || bare(f.items[1].id) !== "bucket")),
      canGive: (to, i, t, face) => face !== D || i !== 1 || is("furnace_fuel_bottom_takeable", t),
    };
  },
  gone: (w, s, x, y, z) => w.outputs(x, y, z, s.name),
  // Its experience falls out with what it holds. The orbs aren't run, but they take the level's random numbers: one for the part
  // of a point left over, one for each orb.
  leaves(w, x, y, z, f) {
    spill(w, x, y, z, f);
    for (const [n, xp] of f.used.values()) {
      const all = Math.fround(n * Math.fround(xp)), part = Math.fround(all - Math.floor(all));
      let left = Math.floor(all);
      if (part !== 0 && w.rand.nextFloat() < part) left++;
      while (left > 0) {
        left -= ORBS.find(v => left >= v); w.rand.nextInt(40); w.made++; w.unrun.add(f.k);
        if (w.shared) { for (let k = 0; k < 4; k++) w.shared.next(32); w.shared.nextFloat(); for (let k = 0; k < 3; k++) w.shared.nextDouble(); }   // (its name, its way and speed)
      }
    }
  },
  turn(w, f, s) {
    const F = w.T.F, it = f.items, [a, b] = it, was = f.burns > 0;
    let lit = was && --f.burns > 0, told = false;
    if (!empty(a) && (lit || !empty(b))) {
      const r = F.cooks(s.name, bare(a.id)), h = it[2];
      if (r && (empty(h) || plain(h.id) === r.id && h.n + r.n <= stackOf(F, r.id))) {
        if (!lit) {
          const fuel = F.burns(s.name, bare(b.id));
          f.burns = fuel ? fuel.ticks : 0; f.speed = fuel ? fuel.speed : 1;
          if (f.total > 0 && f.done < f.total) { const part = Math.fround(f.done / f.total); f.total = cookTime(w, f); f.done = Math.ceil(Math.fround(part * f.total)); }
          if (f.burns > 0) { b.n--; if (fuel.left && empty(b)) it[1] = { id: fuel.left, n: 1 }; lit = told = true; }
        }
        if (!lit) f.done = 0;
        else if (++f.done >= f.total) {
          f.done = 0; f.total = cookTime(w, f); told = true;
          if (empty(h)) it[2] = { id: r.id, n: r.n }; else h.n += r.n;
          if (bare(a.id) === "wet_sponge" && !empty(it[1]) && bare(it[1].id) === "bucket") it[1] = { id: "water_bucket", n: 1 };
          const u = f.used.get(bare(a.id)); if (u) u[0]++; else f.used.set(bare(a.id), [1, r.xp]);
          a.n--;
        }
      } else if (r) f.done = 0;
    } else if (lit) f.done = 0;
    else if (f.done > 0) f.done = Math.min(Math.max(f.done - 2, 0), Math.max(f.total, 0));
    if (was !== lit) { told = true; w.set(f.x, f.y, f.z, w.T.with(s, "lit", lit), TELLS | SHOWS); }
    if (told) f.c.changed();
  },
};
const ORBS = [2477, 1237, 617, 307, 149, 73, 37, 17, 7, 3, 1];

// ----- brewing stands -----
// Bottles in the first three slots (its state shows which), what's brewed in the fourth, blaze powder in the fifth: one is burnt for
// twenty brews as soon as there's none left. Brewing isn't run (`w.unmade` keeps where it may start).
const brewer = {
  slots: 5, leaves: spill, entity: () => ({ fuel: 0, bottles: null }),
  box(w, f) {
    const c = boxOf(w, f), is = (what, t) => w.T.F.is(what, bare(t.id));
    return {
      ...c,
      slotsFor: d => d === U ? [3] : d === D ? [0, 1, 2, 3] : [0, 1, 2, 4],
      canPut: (i, t) => i === 4 ? is("brewing_fuel", t) : i === 3 ? is("brewing_reagents", t) : is("potion_inputs", t) && empty(f.items[i]),
      canGive: (to, i, t) => i !== 3 || bare(t.id) === "glass_bottle",
    };
  },
  gone: (w, s, x, y, z) => w.outputs(x, y, z, s.name),
  turn(w, f, s) {
    const t = f.items[4];
    if (f.fuel <= 0 && !empty(t) && w.T.F.is("brewing_fuel", bare(t.id))) { f.fuel = 20; t.n--; f.c.changed(); }
    const bits = [0, 1, 2].map(i => !empty(f.items[i])), what = f.items[3];
    if (f.fuel > 0 && !empty(what) && bits.some(Boolean) && w.T.F.is("brewing_reagents", bare(what.id))) w.unmade.add(f.k);
    if (f.bottles && f.bottles.every((b, i) => b === bits[i])) return;
    f.bottles = bits;
    bits.forEach((b, i) => { s = w.T.with(s, "has_bottle_" + i, b); });
    w.set(f.x, f.y, f.z, s, SHOWS);
  },
};

// ----- item frames -----
// Not blocks: they hang in a place that may hold a block too, and `w.frames` keeps them. A comparator reads one through the
// block it hangs on, 1 to 8 by how far its item is turned; only when it's the only one there facing that way. Nothing tells a
// frame that its block has gone: each looks for itself at every 101st tick of its life, and falls when it can't stay. What a
// piston moves knocks down at once any frame in its way.
const isFrame = s => /^(minecraft:)?(glow_)?item_frame\b/.test(s);
const frameAt = (w, x, y, z, d) => w.frames.filter(f => !f.dead && f.x === x && f.y === y && f.z === z && f.dir === d);
function frameRead(w, x, y, z, d) {
  if (!w.frames.length) return null;
  const f = frameAt(w, x, y, z, d);
  return f.length !== 1 ? null : f[0].item ? f[0].turn + 1 : 0;
}
function frameUse(w, x, y, z, side, item) {
  const f = frameAt(w, x, y, z, DIR[side]).pop();
  if (!f) throw new Error(`can't use: no frame facing ${side} at ${x} ${y} ${z}`);
  if (f.item) f.turn = (f.turn + 1) % 8; else if (item) { stackOf(w.T.F, item); f.item = item; } else return;
  w.outputs(x, y, z, "air");
  w.soundAt("block_change", ...frameMiddle(f));
}
const frameMiddle = f => { const b = frameBox(f); return [0, 1, 2].map(i => (b[i] + b[i + 3]) / 2); };
function frameFalls(w, f, hit) {
  f.dead = true;
  const b = frameBox(f), out = Math.fround(0.15), at = [(b[0] + b[3]) / 2 + DX[f.dir] * out, (b[1] + b[4]) / 2 - (f.dir === D ? 0.25 : 0), (b[2] + b[5]) / 2 + DZ[f.dir] * out];
  if (hit) w.soundAt("entity_die", ...frameMiddle(f));
  newItem(w, f.name, 1, ...at);
  if (w.shared && f.item) w.shared.nextFloat();   // (whether what it holds drops, by the frame's own dice: on Paper those all share)
  if (f.item) newItem(w, f.item, 1, ...at);
  w.outputs(f.x, f.y, f.z, "air");
  w.soundAt("block_change", ...frameMiddle(f));
}
// the space it takes: a sixteenth deep on the block it hangs on, twelve sixteenths across
function frameBox(f) {
  const o = [f.x, f.y, f.z], n = [DX[f.dir], DY[f.dir], DZ[f.dir]], b = [];
  for (let i = 0; i < 3; i++) { const c = o[i] + 0.5 - 0.46875 * n[i], h = n[i] ? 0.03125 : 0.375; b[i] = c - h; b[i + 3] = c + h; }
  return b;
}
const meet = (a, b) => a[0] < b[3] && a[3] > b[0] && a[1] < b[4] && a[4] > b[1] && a[2] < b[5] && a[5] > b[2];
const shifted = (b, x, y, z) => [b[0] + x, b[1] + y, b[2] + z, b[3] + x, b[4] + y, b[5] + z];
function frameTick(w, f) {
  if (f.since++ < (w.srv ? w.srv.hangingCheck : 100)) return;
  f.since = 0;
  if (!frameStays(w, f)) frameFalls(w, f);
}
function frameStays(w, f) {
  const box = frameBox(f), lo = box.slice(0, 3).map(v => Math.floor(v - 1e-7) - 1), hi = box.slice(3).map(v => Math.floor(v + 1e-7) + 1);
  for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
    // blocks further off count when they reach out of their own place: a fence is one and a half high
    const s = w.raw(x, y, z), out = (x === lo[0] || x === hi[0]) + (y === lo[1] || y === hi[1]) + (z === lo[2] || z === hi[2]);
    if (s.air || out > 2 || out === 2 && !s.moving) continue;
    if ((s.moving ? moverBoxes(w, x, y, z) : s.boxes).some(b => meet(shifted(b, x, y, z), box))) return false;
  }
  const s = w.raw(f.x - DX[f.dir], f.y - DY[f.dir], f.z - DZ[f.dir]);
  if (!s.firm && !(f.dir > 1 && s.diode)) return false;
  return !w.frames.some(o => o !== f && !o.dead && o.dir === f.dir && meet(frameBox(o), box));
}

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
const swings = (w, on, x, y, z) => { w.rand.nextFloat(); w.sound(on ? "block_open" : "block_close", x, y, z); };   // its sound takes a number for its pitch
const byHand = name => !/^iron_/.test(name);
const door = {
  settles: true,
  // a door doesn't listen to its own kind: its other half changing, or the same door beside it
  heard(w, s, x, y, z, by) {
    const on = w.powered(x, y, z) || w.powered(x, s.p.half === "lower" ? y + 1 : y - 1, z);
    if (by === s.name || on === s.v.powered) return;
    if (on !== s.v.open) swings(w, on, x, y, z);
    w.set(x, y, z, w.T.with(w.T.with(s, "powered", on), "open", on), SHOWS);
  },
  // each half copies the other, and goes when the other does
  shape(w, s, x, y, z, d, nx, ny, nz, ns) {
    const lower = s.p.half === "lower";
    if (d < 2 && lower === (d === U)) return ns.door && ns.p.half !== s.p.half ? w.T.with(ns, "half", s.p.half) : w.AIR;
    return lower && d === D && !(ns.sturdy & bit(U)) ? w.AIR : s;
  },
  use(w, s, x, y, z) { if (!byHand(s.name)) throw new Error("can't use " + s.key); w.set(x, y, z, w.T.with(s, "open", !s.v.open), SHOWS | 8); swings(w, !s.v.open, x, y, z); },
};
const trapdoor = {
  settles: true,
  heard(w, s, x, y, z) {
    const on = w.powered(x, y, z);
    if (on === s.v.powered) return;
    if (on !== s.v.open) swings(w, on, x, y, z);
    w.set(x, y, z, w.T.with(w.T.with(s, "open", on), "powered", on), SHOWS);
  },
  use(w, s, x, y, z) { if (!byHand(s.name)) throw new Error("can't use " + s.key); w.set(x, y, z, w.T.with(s, "open", !s.v.open), SHOWS); swings(w, !s.v.open, x, y, z); },
};
const gate = {
  settles: true,
  heard(w, s, x, y, z) {
    const on = w.powered(x, y, z);
    if (on === s.v.powered) return;
    w.set(x, y, z, w.T.with(w.T.with(s, "powered", on), "open", on), SHOWS);
    if (on !== s.v.open) swings(w, on, x, y, z);
  },
  // lower between walls
  shape(w, s, x, y, z, d, nx, ny, nz, ns) {
    if ((d >> 1) !== (RIGHT[s.dir] >> 1)) return s;
    const o = OPP[d];
    return w.T.with(s, "in_wall", ns.wall || w.get(x + DX[o], y + DY[o], z + DZ[o]).wall);
  },
  // used from the side it faces, so it keeps its facing (the lab's player stands there)
  use(w, s, x, y, z) { w.set(x, y, z, w.T.with(s, "open", !s.v.open), SHOWS | 8); swings(w, !s.v.open, x, y, z); },
};

// ----- note blocks -----
const HEADS = new Set(["zombie", "skeleton", "creeper", "dragon", "wither_skeleton", "piglin", "custom_head"]);
// a note sounds as a block event, with a number of its own from the level's random ones: two steps of them
const playNote = (w, s, x, y, z) => { if (HEADS.has(s.p.instrument) || w.get(x, y + 1, z).air) { w.event(x, y, z, s.name, 0, 0); w.sound("note_block_play", x, y, z); } };
const noteBlock = {
  event(w, s) { if (s.p.instrument !== "custom_head") { w.rand.nextFloat(); w.rand.nextFloat(); } },
  heard(w, s, x, y, z) { const on = w.powered(x, y, z); if (on === s.v.powered) return; if (on) playNote(w, s, x, y, z); w.set(x, y, z, w.T.with(s, "powered", on), TELLS | SHOWS); },
  // its sound is the block under it, or the head on top
  shape(w, s, x, y, z, d) {
    if (d > 1) return s;
    const above = w.get(x, y + 1, z).instrument, below = w.get(x, y - 1, z).instrument;
    return w.T.with(s, "instrument", HEADS.has(above) ? above : HEADS.has(below) ? "harp" : below);
  },
  use(w, s, x, y, z) { s = w.T.with(s, "note", (s.v.note + 1) % 25); w.set(x, y, z, s, TELLS | SHOWS); playNote(w, s, x, y, z); },
};

// ----- pistons -----
// A piston doesn't move when it's powered: it asks for a block event, which runs after the tick's waiting blocks. The blocks
// it moves are moving pistons for two ticks, each carrying the block it will be, and are that block again at the third.
// It's powered by what powers the block above it too, but only looks when something tells it to.
const MAX_PUSH = 12, POPPED = 2;
const isBase = s => s.name === "piston" || s.name === "sticky_piston";
const sticks = s => s.name === "slime_block" || s.name === "honey_block";
const stickTogether = (a, b) => !(a.name === "honey_block" && b.name === "slime_block") && !(a.name === "slime_block" && b.name === "honey_block") && (sticks(a) || sticks(b));
// can a block be moved the way md by a piston facing `facing`; pop: one that breaks counts as movable
function pushable(s, md, pop, facing) {
  if (s.air) return true;
  if (isBase(s)) { if (s.v.extended) return false; }
  else {
    if (s.push & 8) return false;
    const r = s.push & 7;
    if (r === 3) return false;
    if (r === POPPED) return pop;
    if (r === 1 && md !== facing) return false;
  }
  return !(s.push & 16);
}
function pistonPowered(w, x, y, z, facing) {
  for (const d of ALL) if (d !== facing && w.power(x + DX[d], y + DY[d], z + DZ[d], d) > 0) return true;
  for (const d of ALL) if (d !== D && w.power(x + DX[d], y + 1 + DY[d], z + DZ[d], d) > 0) return true;
  return false;
}
// What a piston at p would move: { push: the blocks that move, in the game's order, pop: the ones that break, md: which way },
// or null when something is in the way. Slime and honey take their neighbours along, each a line of its own.
function pistonPlan(w, px, py, pz, facing, extending) {
  const md = extending ? facing : OPP[facing], n = extending ? 1 : 2, pk = K(px, py, pz);
  const push = [], pop = [], P = (x, y, z) => [x, y, z, K(x, y, z)], at = k => push.findIndex(p => p[3] === k);
  function line(ox, oy, oz, dir) {
    let s = w.get(ox, oy, oz);
    if (s.air || !pushable(s, md, false, dir)) return true;
    const ok = K(ox, oy, oz);
    if (ok === pk || at(ok) >= 0) return true;
    let i = 1;
    if (i + push.length > MAX_PUSH) return false;
    while (sticks(s)) {
      const x = ox - DX[md] * i, y = oy - DY[md] * i, z = oz - DZ[md] * i, before = s;
      s = w.get(x, y, z);
      if (s.air || !stickTogether(before, s) || !pushable(s, md, false, OPP[md]) || K(x, y, z) === pk) break;
      if (++i + push.length > MAX_PUSH) return false;
    }
    let j = 0;
    for (let k = i - 1; k >= 0; k--, j++) push.push(P(ox - DX[md] * k, oy - DY[md] * k, oz - DZ[md] * k));
    for (let k = 1; ; k++) {
      const x = ox + DX[md] * k, y = oy + DY[md] * k, z = oz + DZ[md] * k, l = at(K(x, y, z));
      if (l >= 0) {
        // it ran into blocks already listed: this line's go in before them
        push.splice(l, 0, ...push.splice(push.length - j, j));
        for (let m = 0; m <= l + j; m++) { const q = push[m]; if (sticks(w.get(q[0], q[1], q[2])) && !branch(q)) return false; }
        return true;
      }
      s = w.get(x, y, z);
      if (s.air) return true;
      if (!pushable(s, md, true, md) || K(x, y, z) === pk) return false;
      if ((s.push & 7) === POPPED) { pop.push(P(x, y, z)); return true; }
      if (push.length >= MAX_PUSH) return false;
      push.push(P(x, y, z)); j++;
    }
  }
  function branch(q) {
    const s = w.get(q[0], q[1], q[2]);
    for (const d of ALL) if (d >> 1 !== md >> 1) {
      const x = q[0] + DX[d], y = q[1] + DY[d], z = q[2] + DZ[d];
      if (stickTogether(w.get(x, y, z), s) && !line(x, y, z, d)) return false;
    }
    return true;
  }
  const sx = px + DX[facing] * n, sy = py + DY[facing] * n, sz = pz + DZ[facing] * n, first = w.get(sx, sy, sz);
  if (!pushable(first, md, false, facing)) {
    if (!extending || (first.push & 7) !== POPPED) return null;
    pop.push(P(sx, sy, sz));
    return { push, pop, md };
  }
  if (!line(sx, sy, sz, md)) return null;
  for (let i = 0; i < push.length; i++) { const q = push[i]; if (sticks(w.get(q[0], q[1], q[2])) && !branch(q)) return null; }
  return { push, pop, md };
}
// the game keeps the places left empty in a hash map, and walks that
const bucket = p => { const h = (Math.imul((Math.imul(p[2], 31) + p[1]) | 0, 31) + p[0]) | 0; return (h ^ (h >>> 16)) & 15; };
function pistonMove(w, sticky, x, y, z, facing, extending) {
  const hx = x + DX[facing], hy = y + DY[facing], hz = z + DZ[facing], side = SIDE[facing];
  if (!extending && w.get(hx, hy, hz).name === "piston_head") w.set(hx, hy, hz, w.AIR, KNOWN_SHAPE);
  const plan = pistonPlan(w, x, y, z, facing, extending);
  if (!plan) return false;
  const { push, pop, md } = plan, states = push.map(p => w.get(p[0], p[1], p[2])), was = [];
  const left = new Map(push.map((p, i) => [p[3], [p, states[i], i]]));
  const moving = w.T.of(`moving_piston[facing=${side}]`);
  // from the far end back: what breaks, then each block into the place ahead of it
  for (let j = pop.length - 1; j >= 0; j--) {
    const p = pop[j], s = w.get(p[0], p[1], p[2]);
    dropsOf(w, s, p[0], p[1], p[2]);
    w.set(p[0], p[1], p[2], w.AIR, SHOWS | KNOWN_SHAPE); was.push(s);
    w.sound("block_destroy", p[0], p[1], p[2], s);
  }
  // (On a server without piston duplication, Paper's default, what moves is what stands there now, not what stood there when it
  // began, and its place is emptied at once: a block taken away meanwhile, as duplicators do, goes nowhere)
  const noDupe = w.srv && !w.srv.dupe;
  for (let j = push.length - 1; j >= 0; j--) {
    const p = push[j], qx = p[0] + DX[md], qy = p[1] + DY[md], qz = p[2] + DZ[md];
    let s = w.get(p[0], p[1], p[2]);
    // what a duplicator does: the block changed or went while the piston was at it, and the game moves it as it was
    if (s.key !== states[j].key) w.copied.set(p[3], states[j].name);
    left.delete(K(qx, qy, qz));
    w.set(qx, qy, qz, moving, MOVED);
    if (noDupe) { s = w.get(p[0], p[1], p[2]); const e = left.get(p[3]); if (e) e[1] = s; }
    w.mover(qx, qy, qz, { moved: noDupe ? s : states[j], dir: facing, extending, source: false });
    if (noDupe) w.set(p[0], p[1], p[2], w.AIR, SHOWS | KNOWN_SHAPE | MOVED);
    was.push(s);
  }
  if (extending) {
    const type = sticky ? "sticky" : "normal";
    left.delete(K(hx, hy, hz));
    w.set(hx, hy, hz, w.T.of(`moving_piston[facing=${side},type=${type}]`), MOVED);
    w.mover(hx, hy, hz, { moved: w.T.of(`piston_head[facing=${side},type=${type}]`), dir: facing, extending: true, source: true });
  }
  const empty = [...left.values()].sort((a, b) => bucket(a[0]) - bucket(b[0]) || a[2] - b[2]);
  for (const [p] of empty) w.set(p[0], p[1], p[2], w.AIR, SHOWS | KNOWN_SHAPE | MOVED);
  for (const [p, s] of empty) {
    if (s.kind.farShapes) s.kind.farShapes(w, s, p[0], p[1], p[2], SHOWS, DEPTH);
    for (const d of SHAPES) w.fit(OPP[d], p[0] + DX[d], p[1] + DY[d], p[2] + DZ[d], p[0], p[1], p[2], w.AIR, SHOWS, DEPTH);
  }
  let i = 0;
  for (let j = pop.length - 1; j >= 0; j--) {
    const s = was[i++], p = pop[j];
    if (s.kind.gone) s.kind.gone(w, s, p[0], p[1], p[2], false);
    if (s.kind.farShapes) s.kind.farShapes(w, s, p[0], p[1], p[2], SHOWS, DEPTH);
    w.tellAround(p[0], p[1], p[2], s.name);
  }
  for (let j = push.length - 1; j >= 0; j--) { const p = push[j]; w.tellAround(p[0], p[1], p[2], was[i++].name); }
  if (extending) w.tellAround(hx, hy, hz, "piston_head");
  return true;
}
// What a moving piston can hold up depends on what it carries and how far that is: a piston drawing back still has its
// body's sides, a block half-way has only the side it came from, one that has arrived all of its own. The state seen at
// its place is the moving piston's with those sides.
// What a block set down by a piston offers in that moment is what one can walk into, not what it offers standing still:
// a honey block holds nothing up yet, soul sand and mud only from below.
const LOW_MUD = { sturdy: bit(D), center: bit(D) | bit(N) | bit(S) | bit(W) | bit(E), rigid: bit(D) };
const WALKED = { honey_block: { sturdy: 0, center: bit(D), rigid: 0 }, soul_sand: LOW_MUD, mud: LOW_MUD };
function moverSeen(w, s, k) {
  const f = w.be.get(k);
  if (!f || !f.mover) return s;
  const back = f.source && !f.extending && isBase(f.moved), done = f.progress >= 1;
  let a = null, bitOnly = 0;
  if (back) a = done ? f.moved : w.T.with(f.moved, "extended", true);
  else if (done) a = f.source ? w.T.of(`piston_head[facing=${SIDE[f.dir]}]`) : WALKED[f.moved.name] || f.moved;
  else if (f.progress > 0 && !f.source && f.moved.sturdy === 63) bitOnly = bit(f.extending ? OPP[f.dir] : f.dir);
  const st = a ? a.sturdy : bitOnly, ce = a ? a.center : bitOnly, ri = a ? a.rigid : bitOnly;
  if (!st && !ce && !ri) return s;
  const id = st + "," + ce + "," + ri, all = s.seen || (s.seen = new Map());
  let v = all.get(id);
  if (!v) all.set(id, v = Object.assign(Object.create(s), { sturdy: st, center: ce, rigid: ri, others: null }));
  return v;
}
// what a moving piston's block bumps into things with, where it has got to, within its own place
function moverBoxes(w, x, y, z, pushing = -1) {
  const f = w.be.get(K(x, y, z));
  if (!f || !f.mover) return [];
  const back = !f.extending && f.source && isBase(f.moved), short = f.extending !== (1 - f.progress < 0.25), at = f.extending ? f.progress - 1 : 1 - f.progress;
  const s = f.source ? w.T.of(`piston_head[facing=${SIDE[f.dir]},short=${short}]`) : f.moved;
  // (what it pushes doesn't bump into what's moving the same way)
  if (f.progress < 1 && pushing === (f.extending ? f.dir : OPP[f.dir])) return back ? w.T.with(f.moved, "extended", true).boxes : [];
  return (back ? w.T.with(f.moved, "extended", true).boxes : []).concat(s.boxes.map(b => shifted(b, DX[f.dir] * at, DY[f.dir] * at, DZ[f.dir] * at)));
}
// the half block it goes next, ahead of each of its boxes: a frame there falls
function moverKnocks(w, f) {
  const md = f.extending ? f.dir : OPP[f.dir], at = f.extending ? f.progress - 1 : 1 - f.progress, step = Math.min(1, f.progress + 0.5) - f.progress;
  const s = !f.extending && f.source && isBase(f.moved) ? w.T.of(`piston_head[facing=${f.moved.p.facing},short=${f.progress > 0.25}]`) : f.moved;
  const n = [DX[md], DY[md], DZ[md]];
  const ahead = s.boxes.map(b => {
    b = shifted(b, f.x + DX[f.dir] * at, f.y + DY[f.dir] * at, f.z + DZ[f.dir] * at);
    for (let i = 0; i < 3; i++) if (n[i] > 0) { b[i] = b[i + 3]; b[i + 3] += step; } else if (n[i] < 0) { b[i + 3] = b[i]; b[i] -= step; }
    return b;
  });
  const last = w.fell;   // what a frame drops now isn't pushed yet
  for (const o of [...w.frames]) if (!o.dead && ahead.some(b => meet(b, frameBox(o)))) frameFalls(w, o, true);
  if (w.bodies.length) moverPushes(w, f, md, step, s, ahead, at, last);
}
// a moving piston's turn among the block entities: half a block a tick, and at the third tick the block it carried
function moverTick(w, f) {
  f.lastTicked = w.time; f.progressO = f.progress;
  if (f.progressO < 1) { if (w.frames.length || w.bodies.length) moverKnocks(w, f); f.progress = Math.min(1, f.progress + 0.5); return; }
  const { x, y, z } = f;
  w.dropEntity(f);
  if (w.get(x, y, z).name !== "moving_piston") return;
  let to = w.fitAll(f.moved, x, y, z);
  if (to.air) { w.set(x, y, z, f.moved, KNOWN_SHAPE | MOVED); w.breakAt(x, y, z, DEPTH, true); return; }
  if (to.p.waterlogged === "true") to = w.T.with(to, "waterlogged", false);
  w.set(x, y, z, to, TELLS | SHOWS | MOVED);
  w.tell(x, y, z, to.name);
}
// stopped short: the block is there at once (a piston's own part just goes)
function moverEnd(w, f) {
  if (f.dead || f.progressO >= 1) return;
  f.progress = f.progressO = 1;
  const { x, y, z } = f;
  w.dropEntity(f);
  if (w.get(x, y, z).name !== "moving_piston") return;
  const to = f.source ? w.AIR : w.fitAll(f.moved, x, y, z);
  w.set(x, y, z, to, TELLS | SHOWS);
  if (to.v.waterlogged) w.flow(x, y, z, false);   // (it kept its water, which only a block carried all the way loses)
  w.tell(x, y, z, to.name);
}
function pistonCheck(w, s, x, y, z) {
  const d = s.dir, on = pistonPowered(w, x, y, z, d);
  if (on && !s.v.extended) { if (pistonPlan(w, x, y, z, d, true)) w.event(x, y, z, s.name, 0, d); }
  else if (!on && s.v.extended) {
    // let go while the block ahead is still on its way out: a sticky piston leaves it there (event 2)
    const ax = x + 2 * DX[d], ay = y + 2 * DY[d], az = z + 2 * DZ[d], a = w.get(ax, ay, az), f = w.be.get(K(ax, ay, az));
    const early = a.name === "moving_piston" && a.dir === d && f && f.mover && f.extending && (f.progressO < 0.5 || w.time === f.lastTicked || w.handling);
    w.event(x, y, z, s.name, early ? 2 : 1, d);
  }
}
const pistonKind = sticky => ({
  heard(w, s, x, y, z) { pistonCheck(w, s, x, y, z); },
  placed(w, s, x, y, z, old) { if (old.name !== s.name) pistonCheck(w, s, x, y, z); },
  event(w, s, x, y, z, type, param) {
    const d = s.dir, out = w.T.with(s, "extended", true), on = pistonPowered(w, x, y, z, d);
    if (on && type) { w.set(x, y, z, out, SHOWS); return; }
    if (!on && !type) return;
    if (!type) { if (pistonMove(w, sticky, x, y, z, d, true)) { w.set(x, y, z, out, TELLS | SHOWS | MOVED); w.rand.nextFloat(); w.sound("block_activate", x, y, z, out); } return; }   // its sound's pitch
    const hx = x + DX[d], hy = y + DY[d], hz = z + DZ[d], h = w.be.get(K(hx, hy, hz));
    if (h && h.mover) moverEnd(w, h);
    const moving = w.T.of(`moving_piston[facing=${SIDE[d]},type=${sticky ? "sticky" : "normal"}]`);
    w.set(x, y, z, moving, KNOWN_SHAPE);
    w.mover(x, y, z, { moved: w.T.of(`${s.name}[facing=${SIDE[param & 7]}]`), dir: d, extending: false, source: true });
    w.tellAround(x, y, z, "moving_piston");
    // its neighbours see it as it stands now, the piston's body still there
    for (const e of SHAPES) w.fit(OPP[e], x + DX[e], y + DY[e], z + DZ[e], x, y, z, w.get(x, y, z), SHOWS, DEPTH);
    pistonBack(w, sticky, type, x, y, z, d);
    w.rand.nextFloat();
    w.sound("block_deactivate", x, y, z, moving);
  },
});
// what a retracting piston does in front of it: a sticky one pulls, any takes its head away
function pistonBack(w, sticky, type, x, y, z, d) {
  if (sticky) {
    const ax = x + 2 * DX[d], ay = y + 2 * DY[d], az = z + 2 * DZ[d], a = w.get(ax, ay, az), f = w.be.get(K(ax, ay, az));
    if (a.name === "moving_piston" && f && f.mover && f.dir === d && f.extending) { moverEnd(w, f); return; }
    if (type === 1 && !a.air && pushable(a, OPP[d], false, d) && (!(a.push & 7) || isBase(a))) { pistonMove(w, sticky, x, y, z, d, false); return; }
  }
  w.set(x + DX[d], y + DY[d], z + DZ[d], w.AIR, TELLS | SHOWS);
}
// a piston's head goes with its piston, and the piston with its head; what the head hears, the piston hears
const headFits = (s, b) => b.name === (s.p.type === "sticky" ? "sticky_piston" : "piston") && b.v.extended && b.dir === s.dir;
const headBase = (w, s, x, y, z) => w.get(x - DX[s.dir], y - DY[s.dir], z - DZ[s.dir]);
const headStays = (w, s, x, y, z) => { const b = headBase(w, s, x, y, z); return headFits(s, b) || b.name === "moving_piston" && b.dir === s.dir; };
const pistonHead = {
  gone(w, s, x, y, z) { if (headFits(s, headBase(w, s, x, y, z))) w.breakAt(x - DX[s.dir], y - DY[s.dir], z - DZ[s.dir], DEPTH, true); },
  shape(w, s, x, y, z, d) { return d === OPP[s.dir] && !headStays(w, s, x, y, z) ? w.AIR : s; },
  heard(w, s, x, y, z, by) { if (headStays(w, s, x, y, z)) w.tell(x - DX[s.dir], y - DY[s.dir], z - DZ[s.dir], by); },
};

// ----- daylight detectors -----
// Every 20 ticks of the game's time each looks at the light of the sky where it stands, less what night and weather take, and at
// where the sun is: the lower, the less it gives. One turned over by a click gives what's missing to 15 instead.
const f32 = Math.fround, toward = (v, on) => Math.min(1, Math.max(0, f32(v + (on ? f32(0.01) : -f32(0.01)))));
// how bright the day is by its time: whole from 133 to 11867, down to 4 of 15 at 13670, up again from 22330
const NIGHT = f32(0.26666668);
function dayLight(t) {
  if (t >= 133 && t <= 11867) return 1;
  if (t >= 13670 && t <= 22330) return NIGHT;
  if (t < 133) t += 24000;
  const falls = t < 13670, a = f32(falls ? (t - 11867) / 1803 : (t - 22330) / 1803);
  return falls ? f32(1 + f32(a * f32(NIGHT - 1))) : f32(NIGHT + f32(a * f32(1 - NIGHT)));
}
// how many of the sky's 15 levels are gone
function skyDark(w) {
  let v = f32(15 * dayLight(w.day % 24000));
  const thunder = f32(w.thunder * w.rain), rain = f32(w.rain - thunder), mix = (by, a) => f32(v + f32(by * f32(f32(v + f32(a * f32(4 - v))) - v)));
  if (rain > 0) v = mix(rain, 0.3125);
  if (thunder > 0) v = mix(thunder, 0.52734375);
  return Math.trunc(f32(15 - v));
}
// the sun's way round in degrees, 0 at noon: a little slower when it's low, on a curve (0.362, 0.241, 0.638, 0.759)
// It's followed as near as the game does, four steps of Newton's to a hundred thousandth: a hair more or less turns a signal at some times.
const curve = (a, b) => { const p = f32(f32(f32(3 * f32(a)) - f32(3 * f32(b))) + 1), q = f32(f32(-6 * f32(a)) + f32(3 * f32(b))), r = f32(3 * f32(a));
  return { at: t => f32(f32(f32(f32(f32(p * t) + q) * t) + r) * t), slope: t => f32(f32(f32(f32(f32(3 * p) * t) + f32(2 * q)) * t) + r) }; };
const curveX = curve(0.362, 0.638), curveY = curve(0.241, 0.759);
function sunAt(t) {
  const x = f32(((t + 18000) % 24000) / 24000);
  let m = x;
  for (let i = 0; i < 4; i++) { const off = f32(curveX.at(m) - x); if (Math.abs(off) < 1e-5) break; m = f32(m - Math.min(0.25, Math.max(-0.25, f32(off / curveX.slope(m))))); }
  return f32(curveY.at(m) * 360);
}
// the game's cosine: a table of 65536 steps round
const cosine = v => f32(Math.sin((Math.trunc(v * 10430.378350470453 + 16384.5) & 65535) / 10430.378350470453));
// Light of the sky, 15 in every open column, falls by one a block to the sides and under a roof, and goes through no whole block and
// no side two blocks cover between them. This looks for the way back out: the nearest place in an open column.
const SHUT = (1n << 256n) - 1n;
const shuts = (a, b, d) => { const p = a.veil && a.veil[d], q = b.veil && b.veil[OPP[d]]; return !!(p || q) && ((p || 0n) | (q || 0n)) === SHUT; };
function openFrom(w, x, z, seen) {
  const k = K(x, 0, z); let y = seen.get(k);
  if (y !== undefined) return y;
  let over = w.AIR;
  for (y = w.top; y >= w.low; y--) { const s = w.raw(x, y, z); if (s.dims || shuts(over, s, D)) break; over = s; }
  y = y < w.low ? -Infinity : y + 1;
  seen.set(k, y);
  return y;
}
function skyAt(w, x, y, z, seen = new Map()) {
  if (y >= openFrom(w, x, z, seen)) return 15;
  let now = [[x, y, z]]; const been = new Set([K(x, y, z)]);
  let taken = Math.max(1, w.raw(x, y, z).dims);
  // each round is a block further, and so a level less: what takes more takes all of it
  for (; taken < 15; taken++) {
    const next = [];
    for (const [cx, cy, cz] of now) {
      const c = w.raw(cx, cy, cz);
      for (const d of ALL) {
        const nx = cx + DX[d], ny = cy + DY[d], nz = cz + DZ[d], k = K(nx, ny, nz);
        if (been.has(k) || w.isGround(ny)) continue;
        const n = w.raw(nx, ny, nz);
        if (n.dims > 1 || shuts(c, n, d)) continue;
        if (ny >= openFrom(w, nx, nz, seen)) return 15 - taken;
        been.add(k); next.push([nx, ny, nz]);
      }
    }
    if (!next.length) return 0;
    now = next;
  }
  return 0;
}
function lightFor(w, f) {
  if (f.at === w.lights) return;
  if (!w.columns || w.columns.at !== w.lights) { w.columns = new Map(); w.columns.at = w.lights; }
  f.at = w.lights; f.light = skyAt(w, f.x, f.y, f.z, w.columns);
}
function dayLook(w, s, x, y, z, light) {
  let v = Math.max(0, light - skyDark(w));
  if (s.v.inverted) v = 15 - v;
  else if (v > 0) { let a = f32(sunAt(w.day % 24000) * f32(0.017453292)); a = f32(a + f32(f32((a < f32(Math.PI) ? 0 : f32(2 * Math.PI)) - a) * f32(0.2))); v = Math.max(0, Math.round(f32(v * cosine(a)))); }
  if (v !== s.v.power) w.set(x, y, z, w.T.with(s, "power", v), TELLS | SHOWS);
}
const daylight = {
  entity: () => ({ at: -1, light: 0 }), more: () => undefined,
  power: (w, s) => s.v.power,
  turn(w, f, s) { if (w.time % 20) return; if (f.at < 0) lightFor(w, f); dayLook(w, s, f.x, f.y, f.z, f.light); },
  use(w, s, x, y, z) { const light = skyAt(w, x, y, z); s = w.T.with(s, "inverted", !s.v.inverted); w.set(x, y, z, s, SHOWS); w.sound("block_change", x, y, z, s); dayLook(w, s, x, y, z, light); },
};

// ----- sculk sensors -----
// One hears what happens within 8 blocks, 16 for a calibrated one, and takes the nearest of what it heard in a tick, of two as near
// the one with the higher number. The sound needs a tick for every whole block; then the sensor gives a signal, stronger the nearer
// it was, for 30 ticks (calibrated 10), and rests for 10. While a sound is on its way or it isn't at rest it hears nothing else.
// Wool is never heard, nor anything with wool in the way on every one of six lines a hair apart. A calibrated one with a signal at
// its back hears only that number. Amethyst beside a sensor going off sounds its number on. A comparator reads the number.
const NUMBER = {};
Object.entries({ 1: "step swim flap", 2: "projectile_land hit_ground splash bounce", 3: "item_interact_finish projectile_shoot instrument_play", 4: "entity_action elytra_glide unequip", 5: "entity_dismount equip", 6: "entity_interact shear entity_mount", 7: "entity_damage", 8: "drink eat",
  9: "container_close block_close block_deactivate block_detach", 10: "container_open block_open block_activate block_attach prime_fuse note_block_play", 11: "block_change", 12: "block_destroy fluid_pickup", 13: "block_place fluid_place",
  14: "entity_place lightning_strike teleport", 15: "entity_die explode" }).forEach(([n, all]) => all.split(" ").forEach(e => { NUMBER[e] = +n; }));
for (let i = 1; i <= 15; i++) NUMBER["resonate_" + i] = i;
const isWool = s => /_wool$/.test(s.name), muffled = s => /_wool(_slab|_stairs)?$|_carpet$/.test(s.name) && !/moss_carpet$/.test(s.name);
// (a sound carries who made it: what a wool or carpet item set off isn't heard either)
const hushed = by => !!by && !!by.item && muffled({ name: bare(by.item) });
const earRange = f => f.name === "sculk_sensor" ? 8 : 16;
function hearSound(w, f, what, x, y, z, s) {
  const sx = Math.floor(x), sy = Math.floor(y), sz = Math.floor(z), far = earRange(f);
  if (f.now || (sx - f.x) ** 2 + (sy - f.y) ** 2 + (sz - f.z) ** 2 > far * far || s && muffled(s)) return;
  const own = w.raw(f.x, f.y, f.z), n = NUMBER[what];
  if (own.name !== f.name || own.p.sculk_sensor_phase !== "inactive") return;
  if ((what === "block_destroy" || what === "block_place") && sx === f.x && sy === f.y && sz === f.z) return;
  if (far === 16) {
    const d = OPP[own.dir], only = w.power(f.x + DX[d], f.y + DY[d], f.z + DZ[d], d);
    if (only && only !== n) return;
  }
  if (woolBetween(w, [sx + 0.5, sy + 0.5, sz + 0.5], [f.x + 0.5, f.y + 0.5, f.z + 0.5])) return;
  heardFrom(w, f, n, x, y, z);
}
// a sound it will take: the nearest of this tick's, of two as near the higher number; one from an earlier tick waiting stays
function heardFrom(w, f, n, x, y, z, by) {
  const sx = Math.floor(x), sy = Math.floor(y), sz = Math.floor(z);
  const dist = Math.fround(Math.sqrt((x - f.x - 0.5) ** 2 + (y - f.y - 0.5) ** 2 + (z - f.z - 0.5) ** 2)), c = f.next;
  if (c && (c.at !== w.time || dist > c.dist || dist === c.dist && n <= c.n)) return;
  f.next = { n, dist, by: hushed(by) ? { item: by.item } : null, at: w.time, blocks: Math.fround(Math.sqrt((sx - f.x) ** 2 + (sy - f.y) ** 2 + (sz - f.z) ** 2)) };
}
function woolBetween(w, a, b) {
  for (const d of ALL) if (!woolOn(w, [a[0] + DX[d] * 9.999999747378752e-6, a[1] + DY[d] * 9.999999747378752e-6, a[2] + DZ[d] * 9.999999747378752e-6], b)) return false;
  return true;
}
// the blocks on a line, one after the other, from a hair before it to a hair past its end
function woolOn(w, a, b) {
  const lerp = (p, q) => p + -1e-7 * (q - p), from = a.map((v, i) => lerp(v, b[i])), to = b.map((v, i) => lerp(v, a[i]));
  const at = from.map(Math.floor), m = to.map((v, i) => v - from[i]), way = m.map(Math.sign), step = m.map((v, i) => way[i] ? way[i] / v : Number.MAX_VALUE);
  const next = from.map((v, i) => step[i] * (way[i] > 0 ? 1 - (v - at[i]) : v - at[i]));
  for (;;) {
    if (isWool(w.raw(...at))) return true;
    if (!(next[0] <= 1 || next[1] <= 1 || next[2] <= 1)) return false;
    const i = next[0] < next[1] ? next[0] < next[2] ? 0 : 2 : next[1] < next[2] ? 1 : 2;
    at[i] += way[i]; next[i] += step[i];
  }
}
// for the panel: the number a sensor went off for, and the only one a calibrated one hears now (0: all)
function earOf(w, x, y, z) {
  const f = w.be.get(K(x, y, z)), s = w.raw(x, y, z); if (!f || s.kind !== sensor) return null;
  const d = s.dir >= 0 ? OPP[s.dir] : -1;
  return { last: f.last, only: d < 0 ? 0 : w.power(x + DX[d], y + DY[d], z + DZ[d], d) };
}
function sensorTold(w, s, x, y, z) { w.tellAround(x, y, z, s.name); w.tellAround(x, y - 1, z, s.name); }
function sensorGoes(w, f, v) {
  const { x, y, z } = f, s = w.get(x, y, z);
  if (s.p.sculk_sensor_phase !== "inactive") return;
  f.last = v.n;
  const power = Math.max(1, 15 - Math.floor(15 / earRange(f) * v.blocks));
  w.set(x, y, z, w.T.with(w.T.with(s, "sculk_sensor_phase", "active"), "power", power), TELLS | SHOWS);
  w.later(x, y, z, s.name, f.name === "sculk_sensor" ? 30 : 10);
  sensorTold(w, s, x, y, z);
  for (const d of ALL) { const n = w.get(x + DX[d], y + DY[d], z + DZ[d]); if (n.name === "amethyst_block") w.sound("resonate_" + v.n, x + DX[d], y + DY[d], z + DZ[d], n, v.by); }
  if (!s.v.waterlogged) w.rand.nextFloat();   // its sound's pitch
}
const sensor = {
  // now: the sound on its way, wait: how many ticks it still needs; next: the best of what this tick has brought; last: the number it went off for
  entity: () => ({ now: null, wait: 0, next: null, last: 0 }), more: () => undefined,
  turn(w, f) {
    if (!f.now) {
      if (!f.next || f.next.at >= w.time) return;
      f.now = f.next; f.wait = Math.floor(f.now.dist);
      w.outputs(f.x, f.y, f.z, f.name); f.next = null;
    }
    if (--f.wait <= 0) { sensorGoes(w, f, f.now); f.now = null; }
    w.outputs(f.x, f.y, f.z, f.name);
  },
  power: (w, s, x, y, z, d) => s.dir >= 0 && d === s.dir ? 0 : s.v.power,
  strong: (w, s, x, y, z, d) => d === U ? s.v.power : 0,
  reads(s, w, x, y, z) { const f = w.be.get(K(x, y, z)); return f && s.p.sculk_sensor_phase === "active" ? f.last : 0; },
  tick(w, s, x, y, z) {
    if (s.p.sculk_sensor_phase === "active") {
      w.set(x, y, z, w.T.with(w.T.with(s, "sculk_sensor_phase", "cooldown"), "power", 0), TELLS | SHOWS);
      w.later(x, y, z, s.name, 10);
      sensorTold(w, s, x, y, z);
    } else if (s.p.sculk_sensor_phase === "cooldown") {
      w.set(x, y, z, w.T.with(s, "sculk_sensor_phase", "inactive"), TELLS | SHOWS);
      if (!s.v.waterlogged) w.rand.nextFloat();
    }
  },
  placed(w, s, x, y, z, old) { if (old.name !== s.name && s.v.power > 0 && !w.isWaiting(x, y, z, s.name)) w.set(x, y, z, w.T.with(s, "power", 0), SHOWS | KNOWN_SHAPE); },
  gone(w, s, x, y, z) { if (s.p.sculk_sensor_phase === "active") sensorTold(w, s, x, y, z); },
  // something on it: a step from where it is, however near or muffled, even while another sound is on its way
  stepOn(w, s, x, y, z, e) {
    const f = w.be.get(K(x, y, z)); if (!f || s.p.sculk_sensor_phase !== "inactive") return;
    if (earRange(f) === 16) { const d = OPP[s.dir], only = w.power(x + DX[d], y + DY[d], z + DZ[d], d); if (only && only !== NUMBER.step) return; }
    heardFrom(w, f, NUMBER.step, e.x, e.y, e.z, e);
  },
};

// ----- blocks a comparator reads by their state alone -----
// cake stands only on a solid block
const onSolid = (w, s, x, y, z, d, nx, ny, nz, ns) => d === D && !ns.firm ? w.AIR : s;
const cake = { reads: s => (7 - s.v.bites) * 2, shape: onSolid }, candleCake = { reads: () => 14, shape: onSolid };
const layered = { reads: s => s.v.level };
// a composter filled to 7 is ready a second later
const composter = {
  reads: s => s.v.level,
  placed(w, s, x, y, z) { if (s.v.level === 7) w.later(x, y, z, s.name, 20); },
  tick(w, s, x, y, z) { if (s.v.level === 7) w.set(x, y, z, w.T.with(s, "level", 8), TELLS | SHOWS); },
  // Hoppers and droppers put things in from above, one at a time, till it's full; bone meal comes out below when it's ready.
  // What they put in is gone whether it adds a layer or not, and the bone meal too when the hopper has no place for it.
  container(w, s, x, y, z) {
    const level = s.v.level, side = level === 8 ? D : U; let held = level === 8 ? { id: "bone_meal", n: 1 } : null, done = false;
    const to = n => { const t = w.T.with(s, "level", n); w.set(x, y, z, t, TELLS | SHOWS); w.sound("block_change", x, y, z, t); };
    const changed = () => {
      if (level === 8) { if (w.srv && w.srv.onPaper && !empty(held)) return; to(0); done = true; return; }
      const how = !empty(held) && w.T.F.compost(bare(held.id));
      if (!how) return;
      done = true; held = null;
      if (level > 0 && how !== "always_add_one" && w.rand.nextInt(100) >= ROTS[how]) return;
      to(level + 1);
      if (level === 6) w.later(x, y, z, s.name, 20);
    };
    return {
      size: level === 7 ? 0 : 1, max: 1, hopper: null, changed, isEmpty: () => empty(held), get: () => held,
      set(i, t) { held = t; changed(); },
      remove(i, n) { if (empty(held)) return null; const t = held; held = null; changed(); return { id: t.id, n: 1 }; },
      slotsFor: d => level !== 7 && d === side ? [0] : [],
      canPut: (i, t) => level < 7 && !done && !!w.T.F.compost(bare(t.id)),
      canGive: () => level === 8 && !done,
    };
  },
};
const ROTS = { low: 30, low_medium: 50, medium: 65, medium_high: 85 };
const hive = { reads: s => s.v.honey_level };
const STATUE_POSES = ["standing", "sitting", "running", "star"];
const statue = { reads: s => STATUE_POSES.indexOf(s.p.copper_golem_pose) + 1, gone: (w, s, x, y, z) => w.outputs(x, y, z, s.name) };
// a copper bulb flips when a signal comes, not when it goes
function bulbFlip(w, s, x, y, z) {
  const on = w.powered(x, y, z);
  if (on === s.v.powered) return;
  w.set(x, y, z, w.T.with(on ? w.T.with(s, "lit", !s.v.lit) : s, "powered", on), TELLS | SHOWS);
}
const bulb = { reads: s => s.v.lit ? 15 : 0, heard: bulbFlip, placed(w, s, x, y, z, old) { if (old.name !== s.name) bulbFlip(w, s, x, y, z); } };
const READS = {
  cake, water_cauldron: layered, powder_snow_cauldron: layered, lava_cauldron: { reads: () => 3 }, cauldron: { reads: () => 0 },
  end_portal_frame: { reads: s => s.v.eye ? 15 : 0 }, composter, beehive: hive, bee_nest: hive,
  respawn_anchor: { reads: s => Math.floor(s.v.charges / 4 * 15) },
};

// ----- rails -----
// Powered and activator rails take power from beside them or from a powered one up to 8 further along; rails turn to join
// others as they're put down (or set down by a piston), and one that finds itself between three listens for power to choose.
// Nothing rides them here: a detector rail is never pressed.
const isRail = s => s.rail;
// which two places a rail of each shape leads to
const RAILS = { north_south: [[N, 0], [S, 0]], east_west: [[W, 0], [E, 0]], ascending_east: [[W, 0], [E, 1]], ascending_west: [[W, 1], [E, 0]],
  ascending_north: [[N, 1], [S, 0]], ascending_south: [[N, 0], [S, 1]], south_east: [[E, 0], [S, 0]], south_west: [[W, 0], [S, 0]], north_west: [[W, 0], [N, 0]], north_east: [[E, 0], [N, 0]] };
const railEnds = (shape, x, y, z) => RAILS[shape].map(([d, up]) => [x + DX[d], y + up, z + DZ[d]]);
class Rail {
  constructor(w, x, y, z, s) { this.w = w; this.x = x; this.y = y; this.z = z; this.s = s; this.straight = s.name !== "rail"; this.ends = railEnds(s.p.shape, x, y, z); }
  static at(w, x, y, z) { for (const d of [0, 1, -1]) { const s = w.get(x, y + d, z); if (isRail(s)) return new Rail(w, x, y + d, z, s); } return null; }
  leadsTo(x, z) { return this.ends.some(e => e[0] === x && e[2] === z); }
  // ends that lead to a rail which doesn't lead back don't count
  tidy() {
    const out = [];
    for (const e of this.ends) { const r = Rail.at(this.w, ...e); if (r && r.leadsTo(this.x, this.z)) out.push([r.x, r.y, r.z]); }
    this.ends = out;
  }
  takes(r) { return this.leadsTo(r.x, r.z) || this.ends.length !== 2; }
  climbs(shape) {
    const { w, x, y, z } = this, up = d => isRail(w.get(x + DX[d], y + 1, z + DZ[d]));
    if (shape === "north_south") { if (up(N)) shape = "ascending_north"; if (up(S)) shape = "ascending_south"; }
    if (shape === "east_west") { if (up(E)) shape = "ascending_east"; if (up(W)) shape = "ascending_west"; }
    return shape;
  }
  put(shape) { this.s = this.w.T.with(this.s, "shape", shape); }
  join(r) {
    this.ends.push([r.x, r.y, r.z]);
    const [n, s, w, e] = [N, S, W, E].map(d => this.leadsTo(this.x + DX[d], this.z + DZ[d]));
    let to = w || e ? "east_west" : n || s ? "north_south" : null;
    if (!this.straight) {
      if (s && e && !n && !w) to = "south_east";
      if (s && w && !n && !e) to = "south_west";
      if (n && w && !s && !e) to = "north_west";
      if (n && e && !s && !w) to = "north_east";
    }
    this.put(this.climbs(to) || "north_south");
    this.w.set(this.x, this.y, this.z, this.s, TELLS | SHOWS);
  }
  place(powered, always, shape) {
    const { w: W0, x, y, z } = this;
    const [n, s, w, e] = [N, S, W, E].map(d => { const r = Rail.at(W0, x + DX[d], y, z + DZ[d]); if (!r) return false; r.tidy(); return r.takes(this); });
    const ns = n || s, we = w || e, se = s && e, sw = s && w, ne = n && e, nw = n && w;
    let to = ns && !we ? "north_south" : we && !ns ? "east_west" : null;
    if (!this.straight) {
      if (se && !n && !w) to = "south_east";
      if (sw && !n && !e) to = "south_west";
      if (nw && !s && !e) to = "north_west";
      if (ne && !s && !w) to = "north_east";
    }
    if (!to) {
      to = ns && we ? shape : ns ? "north_south" : we ? "east_west" : null;
      if (!this.straight) for (const [has, bend] of powered ? [[se, "south_east"], [sw, "south_west"], [ne, "north_east"], [nw, "north_west"]] : [[nw, "north_west"], [ne, "north_east"], [sw, "south_west"], [se, "south_east"]]) if (has) to = bend;
    }
    to = this.climbs(to) || shape;
    this.ends = railEnds(to, x, y, z);
    this.put(to);
    if (always || W0.get(x, y, z) !== this.s) {
      W0.set(x, y, z, this.s, TELLS | SHOWS);
      for (let i = 0; i < this.ends.length; i++) { const r = Rail.at(W0, ...this.ends[i]); if (!r) continue; r.tidy(); if (r.takes(this)) r.join(this); }
    }
    return this.s;
  }
}
const railWay = shape => /north|south/.test(shape) ? N : E;
function railPower(w, s, x, y, z, on, far) {
  if (far >= 8) return false;
  const [d, up] = RAILS[s.p.shape].find(([e]) => e === (railWay(s.p.shape) === N ? (on ? S : N) : (on ? W : E)));
  const nx = x + DX[d], ny = y + up, nz = z + DZ[d];
  return railGives(w, s, nx, ny, nz, on, far) || !up && railGives(w, s, nx, ny - 1, nz, on, far);
}
function railGives(w, s, x, y, z, on, far) {
  const r = w.get(x, y, z);
  return r.name === s.name && railWay(r.p.shape) === railWay(s.p.shape) && r.v.powered && (w.powered(x, y, z) || railPower(w, r, x, y, z, on, far + 1));
}
const railKind = told => ({
  heard(w, s, x, y, z, by) {
    if (w.get(x, y, z).name !== s.name) return;
    const holds = d => w.get(x + DX[d], y + (d === D ? -1 : 0), z + DZ[d]).rigid & bit(U), up = /^ascending_(.*)/.exec(s.p.shape);
    if (!holds(D) || up && !holds(DIR[up[1]])) { w.breakAt(x, y, z, DEPTH, true, true); return; }   // (without the sound of breaking)
    if (told) told(w, s, x, y, z, by);
  },
  placed(w, s, x, y, z, old) {
    if (old.name === s.name) return;
    s = new Rail(w, x, y, z, s).place(w.powered(x, y, z), true, s.p.shape);
    if (s.name !== "rail") w.tellAs(s, x, y, z, s.name);
    if (s.name === "detector_rail") w.outputs(x, y, z, s.name);
  },
  gone(w, s, x, y, z, moved) {
    if (moved) return;
    if (/^asc/.test(s.p.shape)) w.tellAround(x, y + 1, z, s.name);
    if (s.name !== "rail") { w.tellAround(x, y, z, s.name); w.tellAround(x, y - 1, z, s.name); }
  },
});
const rail = railKind((w, s, x, y, z, by) => {
  if (!w.T.of(by).source || FLAT.filter(d => Rail.at(w, x + DX[d], y, z + DZ[d])).length !== 3) return;
  new Rail(w, x, y, z, s).place(w.powered(x, y, z), false, s.p.shape);
});
const poweredRail = {
  ...railKind((w, s, x, y, z) => {
    const on = w.powered(x, y, z) || railPower(w, s, x, y, z, true, 0) || railPower(w, s, x, y, z, false, 0);
    if (on === s.v.powered) return;
    w.set(x, y, z, w.T.with(s, "powered", on), TELLS | SHOWS);
    w.tellAround(x, y - 1, z, s.name);
    if (/^asc/.test(s.p.shape)) w.tellAround(x, y + 1, z, s.name);
  }),
  settles: true,
};

// ----- plates and targets -----
// Nobody walks or shoots here, so `use` stands in for one: somebody stepping on a plate and off again, an arrow in the middle
// of a target. The lab has no such thing to compare with.
const plateGives = s => s.v.power === undefined ? (s.v.powered ? 15 : 0) : s.v.power;
function plateSet(w, s, x, y, z, on, by) {
  w.set(x, y, z, s.v.power === undefined ? w.T.with(s, "powered", !!on) : w.T.with(s, "power", +on), SHOWS);
  w.tellAround(x, y, z, s.name); w.tellAround(x, y - 1, z, s.name);
  if (!on || !plateGives(s)) w.sound(on ? "block_activate" : "block_deactivate", x, y, z, undefined, by);
}
// what lies on it: a wooden one takes a fallen block for a step, a weighted one counts them, one of stone only knows the living
const PLATE_AREA = [0.0625, 0, 0.0625, 0.9375, 0.25, 0.9375];
function plateLoad(w, s, x, y, z) {
  const feet = w.feet.has(K(x, y, z)) ? 1 : 0;
  if (/(stone|blackstone)_pressure_plate$/.test(s.name) || !w.bodies.length && !feet) return feet && 15;
  const n = feet + fallenIn(w, PLATE_AREA, x, y, z);
  return !n || s.v.power === undefined ? n && 15 : Math.ceil(Math.min(n, /^heavy/.test(s.name) ? 150 : 15) / (/^heavy/.test(s.name) ? 150 : 15) * 15);
}
function plateLook(w, s, x, y, z, by) {
  const n = plateLoad(w, s, x, y, z);
  if (n !== plateGives(s)) plateSet(w, s, x, y, z, n, by);
  if (n) w.later(x, y, z, s.name, s.v.power === undefined ? 20 : 10);
}
const plate = {
  power: (w, s) => plateGives(s),
  strong: (w, s, x, y, z, d) => d === U ? plateGives(s) : 0,
  use(w, s, x, y, z) { if (plateGives(s)) return; plateSet(w, s, x, y, z, true); w.later(x, y, z, s.name, s.v.power === undefined ? 20 : 10); },
  tick(w, s, x, y, z) { if (plateGives(s)) plateLook(w, s, x, y, z); },
  inside(w, s, x, y, z, e) { if (!plateGives(s)) plateLook(w, s, x, y, z, e); },
  gone(w, s, x, y, z, moved) { if (!moved && plateGives(s)) { w.tellAround(x, y, z, s.name); w.tellAround(x, y - 1, z, s.name); } },
  shape: (w, s, x, y, z, d, nx, ny, nz, ns) => d === D && !(ns.rigid & bit(U)) && !(ns.center & bit(U)) ? w.AIR : s,
};
const target = {
  power: (w, s) => s.v.power,
  use(w, s, x, y, z) {
    if (w.isWaiting(x, y, z, s.name)) return;
    const to = w.T.with(s, "power", 15);
    w.set(x, y, z, to, TELLS | SHOWS); w.later(x, y, z, s.name, 20); w.sound("projectile_land", x, y, z, to);
  },
  tick(w, s, x, y, z) { if (s.v.power) w.set(x, y, z, w.T.with(s, "power", 0), TELLS | SHOWS); },
  placed(w, s, x, y, z, old) { if (old.name !== s.name && s.v.power > 0 && !w.isWaiting(x, y, z, s.name)) w.set(x, y, z, w.T.with(s, "power", 0), SHOWS | KNOWN_SHAPE); },
};

// ----- string and tripwire hooks -----
// A string's hooks work out the whole line again whenever something changes on it: two hooks facing each other, nothing but string between
// them, 40 blocks at most. Nobody walks here, so `use` on a string is somebody passing through it: it's let go ten ticks later.
const REACH = 42;
function hookTell(w, name, x, y, z, d) { w.tellAround(x, y, z, name); w.tellAround(x + DX[OPP[d]], y + DY[OPP[d]], z + DZ[OPP[d]], name); }
// going: the hook is being taken away; src, strand: the string that changed, how far off it is and what it is now
function hookLook(w, s, x, y, z, going, tells, src = -1, strand = null) {
  const d = s.dir, hook = s.name, line = [], at = i => [x + DX[d] * i, y, z + DZ[d] * i], was = s.v;
  let on = !going, pulled = false, far = 0;
  for (let i = 1; i < REACH; i++) {
    let n = w.get(...at(i));
    if (n.name === hook) { if (n.dir === OPP[d]) far = i; break; }
    if (n.name !== "tripwire" && i !== src) { line[i] = null; on = false; continue; }
    if (i === src) n = strand || n;
    if (!n.v.disarmed && n.v.powered) pulled = true;
    line[i] = n;
    if (i === src) { w.later(x, y, z, hook, 10); on = on && !n.v.disarmed; }
  }
  on = on && far > 1; pulled = pulled && on;
  const to = w.T.with(w.T.with(w.T.of(hook), "attached", on), "powered", pulled);
  // the sound of a line coming loose takes a random number for its pitch
  const heard = p => {
    if (pulled !== was.powered) w.sound(pulled ? "block_activate" : "block_deactivate", ...p);
    else if (on && !was.attached) w.sound("block_attach", ...p);
    else if (!on && was.attached) { w.rand.nextFloat(); w.sound("block_detach", ...p); }
  };
  if (far > 0) {
    const q = at(far);
    w.set(...q, w.T.with(to, "facing", SIDE[OPP[d]]), TELLS | SHOWS);
    hookTell(w, hook, ...q, OPP[d]);
    if (w.get(x, y, z).name !== hook) { hookGone(w, to, x, y, z); return; }
    heard(q);
  }
  heard([x, y, z]);
  if (!going) { w.set(x, y, z, w.T.with(to, "facing", SIDE[d]), TELLS | SHOWS); if (tells) hookTell(w, hook, x, y, z, d); }
  if (was.attached !== on) for (let i = 1; i < far; i++) if (line[i]) { const n = w.get(...at(i)).name; if (n === "tripwire" || n === hook) w.set(...at(i), w.T.with(line[i], "attached", on), TELLS | SHOWS); }
}
function hookGone(w, s, x, y, z) {
  if (s.v.attached || s.v.powered) hookLook(w, s, x, y, z, true, false);
  if (s.v.powered) hookTell(w, s.name, x, y, z, s.dir);
}
const hook = {
  power: (w, s) => s.v.powered ? 15 : 0,
  strong: (w, s, x, y, z, d) => s.v.powered && s.dir === d ? 15 : 0,
  tick(w, s, x, y, z) { hookLook(w, s, x, y, z, false, true); },
  gone(w, s, x, y, z, moved) { if (!moved) hookGone(w, s, x, y, z); },
  shape: (w, s, x, y, z, d, nx, ny, nz, ns) => d === OPP[s.dir] && !(ns.sturdy & bit(s.dir)) ? w.AIR : s,
};
// the hooks at the ends of the lines through a string, looked for southward and westward, hear what it has become
function strandTold(w, s, x, y, z) {
  for (const d of [S, W]) for (let i = 1; i < REACH; i++) {
    const p = [x + DX[d] * i, y, z + DZ[d] * i], n = w.get(...p);
    if (n.name === "tripwire_hook") { if (n.dir === OPP[d]) hookLook(w, n, ...p, false, true, i, s); break; }
    if (n.name !== s.name) break;
  }
}
function strandSet(w, s, x, y, z, on) { const to = w.T.with(s, "powered", on); w.set(x, y, z, to, TELLS | SHOWS); strandTold(w, to, x, y, z); w.later(x, y, z, s.name, on ? 10 : 1); }
const strandArea = s => s.v.attached ? [0, 0.0625, 0, 1, 0.15625, 1] : [0, 0, 0, 1, 0.5, 1];
const strand = {
  insideOf: s => [strandArea(s)],
  inside(w, s, x, y, z) { strand.use(w, s, x, y, z); },
  use(w, s, x, y, z) { if (!s.v.powered && !w.isWaiting(x, y, z, s.name)) strandSet(w, s, x, y, z, true); },
  // an item frame hanging in it keeps it down once somebody has passed
  tick(w, s, x, y, z) {
    if (!s.v.powered) return;
    if (w.frames.some(f => !f.dead && f.x === x && f.y === y && f.z === z && (f.dir > 1 || f.dir === U && !s.v.attached))) w.later(x, y, z, s.name, 10);
    else if (fallenIn(w, strandArea(s), x, y, z)) w.later(x, y, z, s.name, 10);
    else strandSet(w, s, x, y, z, false);
  },
  placed(w, s, x, y, z, old) { if (old.name !== s.name) strandTold(w, s, x, y, z); },
  gone(w, s, x, y, z, moved) { if (!moved) strandTold(w, w.T.with(s, "powered", true), x, y, z); },
  shape: (w, s, x, y, z, d, nx, ny, nz, ns) => d < 2 ? s : w.T.with(s, SIDE[d], ns.name === "tripwire_hook" ? ns.dir === OPP[d] : ns.name === s.name),
};

// ----- what else changes when a neighbour does: fences and panes joining, leaves, scaffolding, sand -----
const LONER = /(^|_)leaves$|^barrier$|^(carved_)?pumpkin$|^jack_o_lantern$|^melon$|shulker_box$/;   // nothing joins these
const sideJoins = yes => ({ shape(w, s, x, y, z, d, nx, ny, nz, ns) { return d < 2 ? s : w.T.with(s, SIDE[d], !LONER.test(ns.name) && !!(ns.sturdy & bit(OPP[d])) || yes(s, ns, d)); } });
const isPane = n => /_pane$|(^|_)bars$/.test(n), isFence = n => /_fence$/.test(n);
const pane = sideJoins((s, ns) => isPane(ns.name) || ns.wall);
const fence = sideJoins((s, ns, d) => isFence(ns.name) && (ns.name === "nether_brick_fence") === (s.name === "nether_brick_fence") || /_fence_gate$/.test(ns.name) && (ns.dir < W) !== (d < W));
// A wall joins what a pane does, walls and gates across it. Each arm is tall where what stands on the wall covers it, and the post in the
// middle stands unless the wall runs straight on: by what's above, a wall's own post before all. So a change on top goes down a whole
// column of walls at once, which many a door sends its signal by.
const POST = [7, 7, 9, 9], ARMS = { [N]: [7, 0, 9, 9], [S]: [7, 7, 9, 16], [W]: [0, 7, 9, 9], [E]: [7, 7, 16, 9] }, WHOLE = [[0, 0, 0, 1, 1, 1]];
// do the boxes that reach down to the wall cover all of a patch [x0, z0, x1, z1], in sixteenths?
function covers(boxes, [x0, z0, x1, z1]) {
  const low = boxes.filter(b => b[1] <= 1e-7 && b[4] > 1e-7).map(b => [b[0] * 16, b[2] * 16, b[3] * 16, b[5] * 16]);
  const cuts = (a, b, i) => [...new Set([a, b, ...low.flatMap(q => [q[i], q[i + 2]]).filter(v => v > a && v < b)])].sort((p, q) => p - q), X = cuts(x0, x1, 0), Z = cuts(z0, z1, 1);
  for (let i = 0; i + 1 < X.length; i++) for (let j = 0; j + 1 < Z.length; j++) if (!low.some(q => q[0] <= X[i] && q[2] >= X[i + 1] && q[1] <= Z[j] && q[3] >= Z[j + 1])) return false;
  return true;
}
const wall = {
  shape(w, s, x, y, z, d, nx, ny, nz, ns) {
    if (d === D) return s;
    const up = d === U ? ns : w.get(x, y + 1, z), boxes = up.moving ? moverBoxes(w, x, y + 1, z) : w.T.F.is("wall_side_shape_override", up.name) ? WHOLE : up.boxes;
    let to = s;
    for (const e of FLAT) {
      const on = e !== d ? s.p[SIDE[e]] !== "none" : ns.wall || isPane(ns.name) || !LONER.test(ns.name) && !!(ns.sturdy & bit(OPP[e])) || /_fence_gate$/.test(ns.name) && (ns.dir < W) !== (e < W);
      to = w.T.with(to, SIDE[e], !on ? "none" : covers(boxes, ARMS[e]) ? "tall" : "low");
    }
    const { north: n, south: so, west: we, east: ea } = to.p;
    const post = up.wall && up.v.up || (n === "none") !== (so === "none") || (we === "none") !== (ea === "none") || [n, so, we, ea].every(v => v === "none")
      || !(n === "tall" && so === "tall" || we === "tall" && ea === "tall") && (w.T.F.is("wall_post_override", up.name) || covers(boxes, POST));
    return w.T.with(to, "up", post);
  },
};
const isLog = n => /_(log|wood|hyphae)$|^(stripped_)?(crimson|warped)_stem$/.test(n);
const leafFar = n => isLog(n.name) ? 0 : /leaves$/.test(n.name) ? n.v.distance : 7;
const leaves = {
  shape(w, s, x, y, z, d, nx, ny, nz, ns) { const i = leafFar(ns) + 1; if (i !== 1 || s.v.distance !== i) w.later(x, y, z, s.name, 1); return s; },
  tick(w, s, x, y, z) {
    let i = 7;
    for (const d of ALL) { i = Math.min(i, leafFar(w.get(x + DX[d], y + DY[d], z + DZ[d])) + 1); if (i === 1) break; }
    w.set(x, y, z, w.T.with(s, "distance", i), TELLS | SHOWS);
  },
};
function scaffoldFar(w, x, y, z) {
  const b = w.get(x, y - 1, z);
  if (w.isGround(y - 1) || b.name !== "scaffolding" && b.sturdy & bit(U)) return 0;
  let i = b.name === "scaffolding" ? b.v.distance : 7;
  for (const d of FLAT) { const n = w.get(x + DX[d], y, z + DZ[d]); if (n.name === "scaffolding") { i = Math.min(i, n.v.distance + 1); if (i === 1) break; } }
  return i;
}
const scaffolding = {
  placed(w, s, x, y, z) { w.later(x, y, z, s.name, 1); },
  shape(w, s, x, y, z) { w.later(x, y, z, s.name, 1); return s; },
  tick(w, s, x, y, z) {
    const b = w.get(x, y - 1, z), i = scaffoldFar(w, x, y, z);
    if (i === 7) { if (s.v.distance === 7) letFall(w, w.T.with(w.T.with(s, "distance", 7), "bottom", b.name !== s.name), x, y, z); else w.breakAt(x, y, z, DEPTH, true); return; }
    const to = w.T.with(w.T.with(s, "distance", i), "bottom", i > 0 && b.name !== s.name);
    if (to !== s) w.set(x, y, z, to, TELLS | SHOWS);
  },
};
// ----- blocks that fall -----
// Sand, gravel, concrete powder, anvils, a dragon egg and scaffolding too far from its foot. One that's told of a change looks under it a
// little later, and with nothing there it leaves its place as an entity: that falls, is pushed by pistons, thrown by slime and carried by
// bubble columns and geysers, and where it comes to rest it's a block again, or an item when something else stands
// there. Anvils never crack here: in the game that's left to chance.
const HALF_WIDE = Math.fround(0.98) / 2, HIGH = Math.fround(0.98), EDGE = 1e-7, DRAG = Math.fround(0.98), NEAR = Math.fround(1e-5);
// what fluid a block has in it: { lava, amount, falling, source }, null for none
const FLUIDS = new Map();
for (const lava of [false, true]) for (let i = 0; i < 16; i++) FLUIDS.set(lava + ":" + i, { lava, level: i, source: i === 0, falling: i > 7, amount: i === 0 || i > 7 ? 8 : 8 - i });
function fluidOf(s) {
  if (!s.fluid) return null;
  if (s.name === "lava" || s.name === "water") return FLUIDS.get((s.name === "lava") + ":" + Math.min(8, s.v.level));
  return FLUIDS.get("false:0");
}
const fluidBlock = (w, f) => f ? w.T.of(`${f.lava ? "lava" : "water"}[level=${f.level}]`) : w.AIR;
const isFire = s => s.name === "fire" || s.name === "soul_fire";
const isFree = (w, x, y, z) => { if (w.isGround(y)) return false; const s = w.get(x, y, z); return s.air || isFire(s) || s.name === "water" || s.name === "lava" || s.replace; };
// may a block that lands take this one's place?
const givesWay = s => s.replace && (s.name !== "snow" || s.v.layers === 1);
const box = (e, x = e.x, y = e.y, z = e.z) => [x - e.wide, y, z - e.wide, x + e.wide, y + e.high, z + e.wide];

function letFall(w, s, x, y, z) {
  const num = ++w.made;   // it's there before its block goes, and with that what lay on it
  if (w.shared) for (let k = 0; k < 4; k++) w.shared.next(32);   // (its long name, from the dice all share on Paper)
  w.set(x, y, z, fluidBlock(w, fluidOf(s)), TELLS | SHOWS);
  if (s.p.waterlogged === "true") s = w.T.with(s, "waterlogged", false);
  body(w, { s, wide: HALF_WIDE, high: HIGH, reach: Math.fround(0.500001) }, x + 0.5, y, z + 0.5, num);
}
// Everything loose is in w.bodies, in the order it was made. num: its number among the entities made in that tick; what looks for bodies in an area
// finds them by the 16-block cubes they're in, and in one in the order they came into it.
function body(w, e, x, y, z, num = ++w.made) {
  Object.assign(e, { id: ++w.fell, num, x, y, z, vx: 0, vy: 0, vz: 0, ox: x, oy: y, oz: z, time: 0, ground: false, under: null, stuck: null, drop: 0, moves: [], pushed: null, dead: false, cube: null });
  settled(w, e); w.bodies.push(e);
  return e;
}
function settled(w, e) {
  const c = [Math.floor(e.x) >> 4, (Math.floor(e.z) >> 4) & 0x3FFFFF, (Math.floor(e.y) >> 4) & 0xFFFFF];
  if (!e.cube || c.some((v, i) => v !== e.cube[i])) { e.cube = c; e.came = ++w.entered; }
}
const bodiesIn = (w, a, which) => w.bodies.filter(e => !e.dead && meet(box(e), a) && which(e)).sort((p, q) => p.cube[0] - q.cube[0] || p.cube[1] - q.cube[1] || p.cube[2] - q.cube[2] || p.came - q.came);

// what a block is to something that falls, within its own place; pushing: the way a piston is moving it just now
const FULL = [[0, 0, 0, 1, 1, 1]], SUNK = [[0, 0, 0, 1, Math.fround(0.9), 1]], TOP = [[0, 0.875, 0, 1, 1, 1]], FOOT = [[0, 0, 0, 1, 0.125, 1]];
function boxesFor(w, s, x, y, z, e, pushing) {
  if (s.moving) return moverBoxes(w, x, y, z, pushing);
  if (s.name === "scaffolding") return e.y > y + 1 - NEAR ? TOP : s.v.distance && s.v.bottom && e.y > y - NEAR ? FOOT : [];
  return s.name === "powder_snow" ? e.drop > 2.5 ? SUNK : e.item ? [] : FULL : s.boxes;
}
// every box of the blocks an area touches: [box, x, y, z]
function solids(w, a, e, pushing) {
  const lo = a.slice(0, 3).map(v => Math.floor(v - EDGE) - 1), hi = a.slice(3).map(v => Math.floor(v + EDGE) + 1), out = [];
  for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) {
    const s = w.raw(x, y, z), ground = w.isGround(y);
    if (s.air && !ground) continue;
    const far = (x === lo[0] || x === hi[0]) + (y === lo[1] || y === hi[1]) + (z === lo[2] || z === hi[2]);
    if (far > 2 || far === 2 && !s.moving) continue;
    for (const b of ground ? FULL : boxesFor(w, s, x, y, z, e, pushing)) { const c = shifted(b, x, y, z); if (meet(c, a)) out.push([c, x, y, z]); }
  }
  return out;
}
const stretched = (b, m) => b.map((v, i) => v + (i < 3 ? Math.min(0, m[i]) : Math.max(0, m[i - 3])));
const AXES_X = [1, 0, 2], AXES_Z = [1, 2, 0];
const axesOf = m => Math.abs(m[0]) < Math.abs(m[2]) ? AXES_Z : AXES_X;
// how far it gets: up or down first, then along the longer way
function bumps(m, b, list) {
  if (!list.length) return m;
  const got = [0, 0, 0];
  for (const a of axesOf(m)) {
    let by = m[a]; if (!by) continue;
    const at = b.map((v, i) => v + got[i % 3]), p = (a + 1) % 3, q = (a + 2) % 3;
    for (const [c] of list) {
      if (Math.abs(by) < EDGE) { by = 0; break; }
      if (at[p + 3] - EDGE <= c[p] || at[p] + EDGE >= c[p + 3] || at[q + 3] - EDGE <= c[q] || at[q] + EDGE >= c[q + 3]) continue;
      if (by > 0) { const d = c[a] - at[a + 3]; if (d >= -EDGE) by = Math.min(by, d); }
      else { const d = c[a + 3] - at[a]; if (d <= EDGE) by = Math.max(by, d); }
    }
    got[a] = by;
  }
  return got;
}
// the block it stands on: of those just under it, the nearest to its middle
function standsOn(w, e, moved) {
  const under = m => {
    const b = box(e, e.x + m[0], e.y, e.z + m[2]); b[4] = b[1]; b[1] -= 1e-6;
    let best = null, least = Infinity;
    for (const [, x, y, z] of solids(w, b, e, -1)) {
      const d = (x + 0.5 - e.x) ** 2 + (y + 0.5 - e.y) ** 2 + (z + 0.5 - e.z) ** 2;
      if (d < least || d === least && (y - best[1] || z - best[2] || x - best[0]) > 0) { least = d; best = [x, y, z]; }
    }
    return best;
  };
  return under([0, 0, 0]) || (moved && !e.hangs ? under([-moved[0], 0, -moved[2]]) : null);
}
function below(w, e, far) {
  if (!e.under) return [Math.floor(e.x), Math.floor(e.y - far), Math.floor(e.z)];
  const s = w.get(...e.under);
  if (far <= 0.5 && isFence(s.name) || s.wall || /_fence_gate$/.test(s.name)) return e.under;
  return [e.under[0], Math.floor(e.y - far), e.under[2]];
}
const BOUNCE = s => s.name === "slime_block" ? Math.fround(0.8) : /_bed$/.test(s.name) ? Math.fround(0.75 * Math.fround(0.8)) : 0, SLOW = s => s.name === "soul_sand" || s.name === "honey_block" ? Math.fround(0.4) : 1;
function goes(w, e, m, pushing = -1) {
  if (e.ghost) { e.x += m[0]; e.y += m[1]; e.z += m[2]; settled(w, e); return; }
  if (e.stuck) { if (pushing < 0) m = m.map((v, i) => v * e.stuck[i]); e.stuck = null; e.vx = e.vy = e.vz = 0; }
  const b = box(e), got = m[0] || m[1] || m[2] ? bumps(m, b, solids(w, stretched(b, m), e, pushing)) : m;
  const long = got[0] ** 2 + got[1] ** 2 + got[2] ** 2;
  if (long > EDGE || m[0] ** 2 + m[1] ** 2 + m[2] ** 2 - long < EDGE) {
    const from = [e.x, e.y, e.z];
    e.x += got[0]; e.y += got[1]; e.z += got[2]; settled(w, e);
    if (pushing < 0) e.moves.push([from, [e.x, e.y, e.z], m]);
  }
  const hitX = Math.abs(m[0] - got[0]) >= NEAR, hitZ = Math.abs(m[2] - got[2]) >= NEAR, hitY = m[1] !== got[1];
  e.ground = hitY && m[1] < 0;
  if (e.ground) { e.under = standsOn(w, e, got); e.hangs = !e.under; } else { e.hangs = false; e.under = null; }
  if (hitX) e.vx = 0;
  if (hitZ) e.vz = 0;
  if (hitY) {
    const s = w.get(...below(w, e, Math.fround(0.2))), v = e.vy;
    const up = !e.ground ? 0 : -v <= 0.04 || s.name === "honey_block" ? 0 : BOUNCE(s);
    if (up > 0) { const part = got[1] / v; e.vy = (part * 0.04 - v) * (1 + part * (DRAG - 1)) * up; w.soundAt("bounce", e.x, e.y, e.z, null, e); } else e.vy = 0;
  }
  const at = w.get(Math.floor(e.x), Math.floor(e.y), Math.floor(e.z)); let slow = SLOW(at);
  if (slow === 1 && at.name !== "water" && at.name !== "bubble_column") slow = SLOW(w.get(...below(w, e, e.reach)));
  e.vx *= slow; e.vz *= slow;
}
// what the blocks it's in or came through do to it, each of them once
function inWater(w, s, x, y, z, b) {
  const f = fluidOf(s), over = fluidOf(w.get(x, y + 1, z));
  return !!f && !f.lava && meet(b, [x, y, z, x + 1, y + (over && !over.lava ? 1 : Math.fround(f.amount / 9)), z + 1]);
}
function feels(w, e, moves) {
  if (e.ghost) return;
  const on = below(w, e, Math.fround(0.2)); let dunk = e.item && e.wet > 0;
  if (e.ground) { const s = w.get(...on), v = Math.abs(e.vy); if (s.name === "slime_block" && v < 0.1) { e.vx *= 0.4 + v * 0.2; e.vz *= 0.4 + v * 0.2; } if (s.kind.stepOn) s.kind.stepOn(w, s, ...on, e); }
  const seen = new Set(), snow = []; let out = false; e.heat = [];
  const look = (from, to) => {
    const m = to.map((v, i) => v - from[i]), end = box(e, ...to).map((v, i) => i < 3 ? v + NEAR : v - NEAR), far = Math.hypot(...m) > 0.9999900000002526, a = m[1] ? 1 : m[0] ? 0 : 2;
    const back = m.map(v => -v), all = stretched(end, back), skin = stretched(box(e, ...to).map((v, i) => i < 3 ? v + 1e-7 : v - 1e-7), back), lo = all.slice(0, 3).map(Math.floor), hi = all.slice(3).map(Math.floor), down = m[a] < 0;
    for (let i = 0; i <= hi[a] - lo[a]; i++) {
      const c = [0, 0, 0], p = (a + 1) % 3, q = (a + 2) % 3; c[a] = down ? hi[a] - i : lo[a] + i;
      for (c[q] = lo[q]; c[q] <= hi[q]; c[q]++) for (c[p] = lo[p]; c[p] <= hi[p]; c[p]++) {
        const k = K(...c), s = w.get(...c); if (!e.item && !e.soaked && s.fluid) e.soaked = inWater(w, s, ...c, all);
        if (seen.has(k) || !(s.kind.inside || e.item && s.fluid) || e.dead) continue;
        const into = s.kind.inside && (!s.kind.insideOf || s.kind.insideOf(s, e).some(b => meet(shifted(b, ...c), skin))), wet = e.item && s.fluid && meet([c[0], c[1], c[2], c[0] + 1, c[1] + deepAt(w, fluidOf(s), ...c), c[2] + 1], skin);
        if (!into && !wet) continue;
        seen.add(k);
        if (into && s.name === "powder_snow") snow.push(c.slice());
        if (into) s.kind.inside(w, s, ...c, e, far || meet(end, shifted(FULL[0], ...c)));
        if (wet && !fluidOf(s).lava) dunk = true;
        if (wet && !e.dead) if (fluidOf(s).lava) burns(w, e, 300, 4, true); else out = true;
      }
    }
    // whatever the order it's in them: set alight first, then powder snow it melts, then put out
    if (e.heat.length) for (const h of e.heat.splice(0).sort((a, b) => a[0] - b[0])) burnt(w, e, ...h);
    if (!e.dead && e.fire > 0) for (const c of snow) { w.breakAt(...c, DEPTH, false); out = true; }
    if (out) e.fire = 0;
    snow.length = 0; out = false;
  };
  for (const [from, to, by] of moves) {
    let at = from; const m = to.map((v, i) => v - from[i]);
    if (!m[0] && !m[1] && !m[2]) { look(from, to); continue; }
    for (const a of axesOf(by || m)) if (m[a]) { const next = at.slice(); next[a] += m[a]; look(at, next); at = next; }
  }
  // how far it has dropped since it last stood or was held up: after 2.5 blocks powder snow gives a little
  const dy = moves.reduce((n, [from, to]) => n + (to[1] - from[1]), 0);
  if (dy < 0) e.drop -= dy;
  if (e.soaked || dunk) e.drop = 0;   // (a block: once it has been in water its fall never counts again; an item: while in water)
  if (e.ground) { if (e.drop > 0) w.soundAt("hit_ground", e.x, e.y, e.z, w.get(...(e.under || on)), e); e.drop = 0; }
}
// pushed by a piston; no more than half a block one way within a tick; goesBy: the way the piston moves
function pushedBy(w, e, d, by, goesBy = d) {
  const a = d < 2 ? 1 : d < 4 ? 2 : 0, from = [e.x, e.y, e.z], m = [0, 0, 0];
  if (!e.pushed || e.pushed.time !== w.time) e.pushed = { time: w.time, by: [0, 0, 0] };
  by *= DX[d] + DY[d] + DZ[d];
  if (!e.ghost && by * by > EDGE) { const was = e.pushed.by[a], to = Math.max(-0.51, Math.min(0.51, was + by)); e.pushed.by[a] = to; by = to - was; if (Math.abs(by) <= NEAR) return feels(w, e, [[from, from]]); }
  m[a] = by;
  goes(w, e, m, goesBy);
  feels(w, e, [[from, [e.x, e.y, e.z]]]);
}
// a moving piston's half block: what's in its way goes along; slime throws it, honey carries what stands on it
const depthIn = (a, d, b) => { const i = d < 2 ? 1 : d < 4 ? 2 : 0; return DX[d] + DY[d] + DZ[d] > 0 ? a[i + 3] - b[i] : b[i + 3] - a[i]; };
function moverPushes(w, f, d, step, s, ahead, at, last) {
  const own = [f.x + DX[f.dir] * at, f.y + DY[f.dir] * at, f.z + DZ[f.dir] * at];
  if (s.boxes.length) {
    const round = s.boxes.map(b => shifted(b, ...own)).reduce((a, b) => a.map((v, i) => i < 3 ? Math.min(v, b[i]) : Math.max(v, b[i])));
    const whole = round.slice(), n = [DX[d], DY[d], DZ[d]]; for (let i = 0; i < 3; i++) if (n[i] > 0) whole[i + 3] += step; else if (n[i] < 0) whole[i] -= step;
    for (const e of bodiesIn(w, whole, e => e.id <= last)) {
      if (f.moved.name === "slime_block") { if (DX[d]) e.vx = DX[d]; else if (DY[d]) e.vy = DY[d]; else e.vz = DZ[d]; }
      let by = 0; const b = box(e);
      for (const a of ahead) if (meet(a, b)) { by = Math.max(by, depthIn(a, d, b)); if (by >= step) break; }
      if (by <= 0) continue;
      pushedBy(w, e, d, Math.min(by, step) + 0.01);
      if (!f.extending && f.source) {
        // drawn back into the piston's own place, it's put out again
        const o = OPP[d], cell = shifted(FULL[0], f.x, f.y, f.z), now = box(e);
        if (!meet(now, cell)) continue;
        const both = now.map((v, i) => i < 3 ? Math.max(v, cell[i]) : Math.min(v, cell[i])), out = depthIn(cell, o, now) + 0.01;
        if (Math.abs(out - depthIn(cell, o, both) - 0.01) < 0.01) pushedBy(w, e, o, Math.min(out, step) + 0.01, d);
      }
    }
  }
  if (f.moved.name === "honey_block" && d > 1) {
    const top = f.moved.boxes.reduce((a, b) => Math.max(a, b[4]), 0), a = shifted([0, top, 0, 1, 1.5000010000000001, 1], ...own);
    for (const e of bodiesIn(w, a, e => e.ground &&
      (e.under && K(...e.under) === f.k || e.x >= a[0] && e.x <= a[3] && e.z >= a[2] && e.z <= a[5]))) pushedBy(w, e, d, step);
  }
}

// how many falling blocks and items reach into an area of a block's place
const fallenIn = (w, a, x, y, z) => { let n = 0; if (w.bodies.length) { const b = shifted(a, x, y, z); for (const e of w.bodies) if (!e.dead && meet(box(e), b)) n++; } return n; };

// ----- items -----
// What's thrown, dropped or spilled lies about as an entity: it falls and slides, drifts with water, is pushed out of blocks it's stuck in, joins others
// of its kind, burns, and goes after five minutes. Every fourth tick is enough for one lying still. What it throws its dice with is its own.
function newItem(w, id, n, x, y, z, v) {
  if (!(n > 0)) return null;
  const rand = w.shared || new JavaRandom(w.wild ? w.dice.next(31) : BigInt(w.beat) * 2654435761n + 7919n * BigInt(w.made)), e = body(w, { item: plain(id), n, wide: 0.125, high: 0.25, reach: Math.fround(0.999999), rand, age: 0, health: 5, fire: 0, ghost: false, wet: 0, hot: 0, last: null }, x, y, z);
  for (let k = 0; k < 4; k++) rand.next(32);   // (its long name)
  rand.nextFloat(); rand.nextFloat();
  // it starts its own way, whatever way it's then thrown
  if (!v || !v.given) [e.vx, e.vy, e.vz] = [rand.nextDouble() * 0.2 - 0.1, 0.2, rand.nextDouble() * 0.2 - 0.1];
  if (v) [e.vx, e.vy, e.vz] = v;
  return e;
}
// what a block drops when a change breaks it; `unrun` keeps where that's left to chance
function dropsOf(w, s, x, y, z) {
  const list = w.T.F.loot(s.name, s.drops), f = w.be.get(K(x, y, z));
  if (!list) { w.unrun.add(K(x, y, z)); return; }
  for (let [id, n] of list) {
    if (s.kind === shulker && f && id === s.name && !f.c.isEmpty()) id += "(" + f.items.map((t, i) => empty(t) ? "" : `${i}.${plain(t.id)}.${t.n}`).filter(Boolean).join("+") + ")";
    const at = v => v + 0.5 + (w.rand.nextDouble() * 0.5 - 0.25), px = at(x), py = at(y) - 0.125, pz = at(z);
    newItem(w, id, n, px, py, pz);
  }
}
const most = (w, e) => stackOf(w.T.F, e.item);
function hurt(w, e, by) {
  e.health = Math.trunc(e.health - by); if (e.health > 0) return;
  e.dead = true;
  // a box that's destroyed leaves what was in it
  const held = /\((.*)\)$/.exec(e.item);
  if (held) for (const h of held[1].split("+")) { const [, id, n] = h.split("."); newItem(w, id, +n, e.x, e.y, e.z); }
}
// (in lava it hisses when that ends it, and every 10th tick, its pitch by the item's own dice: on Paper all items share those)
// (fire and lava hurt only once it has touched all it's in, fire before lava)
function burns(w, e, ticks, by, hiss) { e.heat.push([ticks, by, hiss]); }
function burnt(w, e, ticks, by, hiss) { if (e.dead || !e.item || w.T.F.is("fireproof", bare(e.item))) return; e.fire = Math.max(e.fire, ticks); hurt(w, e, by); if (hiss && (e.dead || e.time % 10 === 0)) e.rand.nextFloat(); }
const unit = v => { const l = Math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2); return l < Math.fround(1e-5) ? [0, 0, 0] : v.map(c => c / l); };
const NINTH = n => Math.fround(n / 9), deepAt = (w, f, x, y, z) => sameFluid(fluidIn(w.get(x, y + 1, z)), f.lava) ? 1 : NINTH(f.amount);
// which way a fluid runs at a place, one long
function runs(w, f, x, y, z) {
  const v = [0, 0, 0], own = NINTH(f.amount), goesOn = g => !g.amount || g.lava === f.lava;
  for (const d of FLAT) {
    const nx = x + DX[d], nz = z + DZ[d], n = w.get(nx, y, nz), g = fluidIn(n); if (!goesOn(g)) continue;
    let h = NINTH(g.amount), by = 0;
    if (h > 0) by = Math.fround(own - h);
    else if (!w.T.F.flowsBy(n.name, n.firm)) continue;
    else { const b = fluidIn(w.get(nx, y - 1, nz)); if (goesOn(b) && (h = NINTH(b.amount)) > 0) by = Math.fround(own - Math.fround(h - Math.fround(0.8888889))); }
    v[0] += Math.fround(DX[d] * by); v[2] += Math.fround(DZ[d] * by);
  }
  if (f.falling) for (const d of FLAT) {
    const stops = up => { const s = w.get(x + DX[d], y + up, z + DZ[d]); return !sameFluid(fluidIn(s), f.lava) && !/^(ice|frosted_ice|brittle_ice)$/.test(s.name) && !!(s.sturdy & bit(d)); };
    if (stops(0) || stops(1)) { const u = unit(v); return unit([u[0], u[1] - 6, u[2]]); }
  }
  return unit(v);
}
// how deep it's in water and lava, and where their currents take it
function wades(w, e, first) {
  const b = box(e), lo = b.slice(0, 3).map(v => Math.floor(v + 0.001)), hi = b.slice(3).map(v => Math.ceil(v - 0.001) - 1), in_ = [[0, 0, [0, 0, 0]], [0, 0, [0, 0, 0]]];
  for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
    const s = w.get(x, y, z); if (!s.fluid) continue;
    const f = fluidOf(s), top = y + deepAt(w, f, x, y, z), t = in_[+f.lava]; if (top < b[1] + 0.001) continue;
    t[0] = Math.max(top - b[1], t[0]);
    const v = runs(w, f, x, y, z), k = t[0] < 0.4 ? t[0] : 1;
    for (let i = 0; i < 3; i++) t[2][i] += v[i] * k;
    t[1]++;
  }
  const was = e.wet;
  e.wet = in_[0][0]; e.hot = in_[1][0];
  if (e.wet > 0) { if (!was && !first) { for (let k = 0; k < 32; k++) k < 2 ? e.rand.nextFloat() : e.rand.nextDouble(); w.soundAt("splash", e.x, e.y, e.z, null, e); } e.drop = 0; }
  in_.forEach(([, n, v], i) => {
    if (!n || v[0] ** 2 + v[1] ** 2 + v[2] ** 2 < Math.fround(1e-5)) return;
    v = unit(v).map(c => c * (i ? 0.0023333333333333335 : 0.014));
    const l = Math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2);
    if ((e.vx + v[0]) ** 2 + (e.vz + v[2]) ** 2 < 9e-6 && l > Math.fround(1e-5) && l < 0.0045000000000000005) v = unit(v).map(c => c * 0.0045000000000000005);
    e.vx += v[0]; e.vy += v[1]; e.vz += v[2];
  });
}
function itemTick(w, e) {
  e.time++; e.ox = e.x; e.oy = e.y; e.oz = e.z;
  wades(w, e, e.time === 1);
  if (e.fire > 0) { if (e.fire % 20 === 0 && !e.hot) hurt(w, e, 1); e.fire--; }
  if (e.dead) return;
  if (e.y < Math.min(-128, w.low - 200)) { e.dead = true; return; }
  const deep = Math.fround(0.1);
  if (e.wet > deep || e.hot > deep) {
    const k = e.wet > deep ? Math.fround(0.99) : Math.fround(0.95);
    e.vx *= k; e.vz *= k; if (e.vy < Math.fround(0.06)) e.vy += Math.fround(5e-4);
  } else e.vy -= 0.04;
  const b = box(e).map((v, i) => i < 3 ? v + EDGE : v - EDGE);
  e.ghost = solids(w, b, e, -1).length > 0;
  if (e.ghost) comesOut(w, e);
  if (!e.ground || e.vx ** 2 + e.vz ** 2 > Math.fround(1e-5) || (e.time + e.num) % 4 === 0) {
    e.moves = [];
    goes(w, e, [e.vx, e.vy, e.vz]);
    const at = [e.x, e.y, e.z], n = e.moves.length, end = n ? e.moves[n - 1][1] : null;
    if (!n) e.moves.push([[e.ox, e.oy, e.oz], at]); else if ((end[0] - at[0]) ** 2 + (end[1] - at[1]) ** 2 + (end[2] - at[2]) ** 2 > 1e-20) e.moves.push([end, at]);
    if (!e.ghost) e.last = e.moves;
    feels(w, e, e.moves);
    const k = e.ground ? Math.fround(w.T.F.slip(w.isGround(Math.floor(e.y - e.reach)) ? "stone" : w.get(...below(w, e, e.reach)).name) * Math.fround(0.98)) : DRAG;
    e.vx *= k; e.vy *= DRAG; e.vz *= k;
    if (e.ground && e.vy < 0) e.vy *= -0.5;
  } else if (e.last) feels(w, e, e.last);
  const still = Math.floor(e.ox) === Math.floor(e.x) && Math.floor(e.oy) === Math.floor(e.y) && Math.floor(e.oz) === Math.floor(e.z);
  if (e.time % (still ? 40 : 2) === 0 && !e.dead) mixes(w, e);
  // (one gone this tick, into another stack or a hopper, still splashes)
  e.age++;
  wades(w, e);
  if (e.age >= 6000) e.dead = true;
}
// stuck in a block it goes for the nearest side that's open, through what's there
function comesOut(w, e) {
  const y = e.y + e.high / 2, c = [Math.floor(e.x), Math.floor(y), Math.floor(e.z)], at = [e.x - c[0], y - c[1], e.z - c[2]];
  let to = U, least = Infinity;
  for (const d of [N, S, W, E, U]) {
    const i = d < 2 ? 1 : d < 4 ? 2 : 0, far = DX[d] + DY[d] + DZ[d] > 0 ? 1 - at[i] : at[i], p = [c[0] + DX[d], c[1] + DY[d], c[2] + DZ[d]];
    if (far < least && !w.isGround(p[1]) && !isWhole(boxesAt(w, w.raw(...p), ...p))) { least = far; to = d; }
  }
  const v = Math.fround(Math.fround(e.rand.nextFloat() * Math.fround(0.2)) + Math.fround(0.1));
  e.vx *= 0.75; e.vy *= 0.75; e.vz *= 0.75;
  if (DX[to]) e.vx = DX[to] * v; else if (DY[to]) e.vy = DY[to] * v; else e.vz = DZ[to] * v;
}
// stacks of the same thing beside each other become one, if it all fits: the smaller goes to the bigger, or to the other one
function mixes(w, e) {
  const max = most(w, e); if (e.n >= max) return;
  const a = box(e); a[0] -= 0.5; a[2] -= 0.5; a[3] += 0.5; a[5] += 0.5;
  for (const o of bodiesIn(w, a, o => o !== e && o.item === e.item)) {
    if (o.dead || o.n + e.n > max || o.n >= max) continue;
    const [to, from] = o.n < e.n ? [e, o] : [o, e];
    to.n += from.n; to.age = Math.min(to.age, from.age); from.dead = true;
    if (e.dead) return;
  }
}
const flames = by => ({ inside: (w, s, x, y, z, e) => burns(w, e, 160, by) });
const cactus = { inside(w, s, x, y, z, e) { if (e.item && !w.T.F.is("cactusproof", bare(e.item))) hurt(w, e, 1); } };
const lavaPot = { ...READS.lava_cauldron, insideOf: s => s.boxes.concat([[0.125, 0.25, 0.125, 0.875, 0.9375, 0.875]]), inside: (w, s, x, y, z, e) => burns(w, e, 300, 4) };

const isPowder = s => /_concrete_powder$/.test(s.name), wetHere = (w, x, y, z) => { const f = fluidOf(w.get(x, y, z)); return !!f && !f.lava; };
// powder sets when water touches it anywhere but underneath, where only water it's in itself counts
function powderSets(w, x, y, z) {
  if (wetHere(w, x, y, z)) return true;
  return ALL.some(d => d !== D && wetHere(w, x + DX[d], y + DY[d], z + DZ[d]) && !(w.get(x + DX[d], y + DY[d], z + DZ[d]).sturdy & bit(OPP[d])));
}
const concreteOf = (w, s) => w.T.of(s.name.replace("_powder", ""));
function fallTick(w, e) {
  e.time++; e.ox = e.x; e.oy = e.y; e.oz = e.z;
  e.vy -= 0.04; e.moves = [];
  goes(w, e, [e.vx, e.vy, e.vz]);
  feels(w, e, e.moves.length ? e.moves : [[[e.ox, e.oy, e.oz], [e.x, e.y, e.z]]]);
  let x = Math.floor(e.x), y = Math.floor(e.y), z = Math.floor(e.z);
  const powder = isPowder(e.s); let wet = powder && wetHere(w, x, y, z);
  if (powder && e.vx ** 2 + e.vy ** 2 + e.vz ** 2 > 1) {
    // fast enough to go past water within a tick: the first water source on its way stops it
    for (let i = Math.floor(e.oy), up = e.y > e.oy ? 1 : -1; up > 0 ? i <= y : i >= y; i += up) {
      const s = w.get(x, i, z), f = fluidOf(s);
      if (f && f.source && !f.lava) { y = i; wet = true; break; }
      if (s.boxes.some(b => b[0] < e.x - x && b[3] > e.x - x && b[2] < e.z - z && b[5] > e.z - z)) break;
    }
  }
  if (e.ground || wet) {
    const s = w.get(x, y, z);
    e.vx *= 0.7; e.vy *= -0.5; e.vz *= 0.7;
    if (!s.moving) {
      e.dead = true;
      const free = isFree(w, x, y - 1, z) && !wet, stays = !free && (e.s.name !== "scaffolding" || scaffoldFar(w, x, y, z) < 7);
      if (/^suspicious_/.test(e.s.name)) return;
      if (givesWay(s) && stays) {
        const f = fluidOf(s);
        if ("waterlogged" in e.s.p && f && f.source && !f.lava) e.s = w.T.with(e.s, "waterlogged", true);
        w.set(x, y, z, e.s, TELLS | SHOWS);
        if (powder && (f && !f.lava || powderSets(w, x, y, z))) w.set(x, y, z, concreteOf(w, e.s), TELLS | SHOWS);
      } else newItem(w, e.s.name, 1, e.x, e.y, e.z);
      return;
    }
  } else if (e.time > 600 || e.time > 100 && y < -2000) { e.dead = true; newItem(w, e.s.name, 1, e.x, e.y, e.z); return; }
  e.vx *= DRAG; e.vy *= DRAG; e.vz *= DRAG;
}
const waits = s => s.name === "dragon_egg" ? 5 : 2;
const falls = {
  placed(w, s, x, y, z) { w.later(x, y, z, s.name, waits(s)); },
  shape(w, s, x, y, z) { if (isPowder(s) && powderSets(w, x, y, z)) return concreteOf(w, s); w.later(x, y, z, s.name, waits(s)); return s; },
  tick(w, s, x, y, z) { if (isFree(w, x, y - 1, z)) letFall(w, s, x, y, z); },
};
// a path or farmland with something solid put over it is dirt a tick later; a block a piston is moving covers a path only
const covered = (w, s, x, y, z) => { const a = w.get(x, y + 1, z); return a.firm && !/_fence_gate$/.test(a.name) && !(a.moving && s.name === "farmland"); };
const tilled = {
  shape(w, s, x, y, z, d) { if (d === U && covered(w, s, x, y, z)) w.later(x, y, z, s.name, 1); return s; },
  tick(w, s, x, y, z) {
    if (s.name === "farmland" && !covered(w, s, x, y, z)) return;
    for (const e of w.bodies) if (!e.dead && meet(box(e), [x, y + 0.9375, z, x + 1, y + 1, z + 1])) e.y = y + 1;
    const to = w.T.of("dirt"); w.set(x, y, z, to, TELLS | SHOWS); w.sound("block_change", x, y, z, to);
  },
};
// what lies or grows on something and goes with it: carpets need any block, snow a full top, plants earth, torches a middle to stand on
const EARTH = /^((coarse_|rooted_)?dirt|mud|muddy_mangrove_roots|(pale_)?moss_block|grass_block|podzol|mycelium|farmland)$/;
const lies = holds => ({ shape(w, s, x, y, z) { return holds(w.get(x, y - 1, z)) ? s : w.AIR; } });
const carpet = lies(b => !b.air), plant = lies(b => EARTH.test(b.name)), standing = lies(b => !!(b.center & bit(U)));
const fullTop = boxes => covers(boxes.filter(a => a[1] < 0.9999999 && a[4] > 0.9999999).map(a => [a[0], 0, a[2], a[3], 1, a[5]]), [0, 0, 16, 16]);
// (on a moving block too, where its top is up there: a piston drawing in from below keeps the snow on its back)
const snowLayer = { shape(w, s, x, y, z) {
  const b = w.get(x, y - 1, z);
  return !/^(ice|barrier)$/.test(b.name) && (/^(honey_block|soul_sand|mud|scaffolding)$/.test(b.name) || fullTop(b.moving ? moverBoxes(w, x, y - 1, z) : b.boxes) || b.name === "snow" && b.v.layers === 8) ? s : w.AIR;
} };
const PLANTS = /^(short_grass|fern|dandelion|golden_dandelion|torchflower|poppy|blue_orchid|allium|azure_bluet|(red|orange|white|pink)_tulip|oxeye_daisy|cornflower|lily_of_the_valley)$/;
// what hangs or stands on another block and goes with it: `side` says which way that block is, `holds` whether it's enough
const leans = (side, holds) => ({
  shape(w, s, x, y, z, d) { const b = side(s); return d === b && !holds(w.get(x + DX[b], y + DY[b], z + DZ[b]), OPP[b]) ? w.AIR : s; },
});
const behind = s => OPP[s.dir], beneath = () => D;
const faced = (b, d) => !!(b.sturdy & bit(d)), middle = (b, d) => !!(b.center & bit(d)), firm = b => b.firm;
const ladder = leans(behind, faced), wallSign = leans(behind, firm), sign = leans(beneath, firm), hangingSign = leans(() => U, middle);
const lantern = leans(s => s.v.hanging ? U : D, middle);
// a sign on a bracket stays whatever goes
// ----- blocks that look different beside others -----
// Stairs turn a corner with the stairs before or behind them, a mushroom block has no skin where it touches its own kind, earth is white under
// snow, a campfire smokes higher over hay. None of it is a signal, but an observer sees it.
const isStairs = (b, s) => /_stairs$/.test(b.name) && b.p.half === s.p.half;
const stairs = {
  shape(w, s, x, y, z, d) {
    if (d < N) return s;
    const at = e => w.get(x + DX[e], y, z + DZ[e]), across = b => isStairs(b, s) && b.dir < W !== s.dir < W;
    const open = e => { const b = at(e); return !(isStairs(b, s) && b.dir === s.dir); };
    const ahead = at(s.dir), back = at(OPP[s.dir]);
    return w.T.with(s, "shape", across(ahead) && open(OPP[ahead.dir]) ? ahead.dir === LEFT[s.dir] ? "outer_left" : "outer_right"
      : across(back) && open(back.dir) ? back.dir === LEFT[s.dir] ? "inner_left" : "inner_right" : "straight");
  },
};
const mushroom = { shape(w, s, x, y, z, d, nx, ny, nz, ns) { return ns.name === s.name ? w.T.with(s, SIDE[d], false) : s; } };
const snowy = { shape(w, s, x, y, z, d, nx, ny, nz, ns) { return d === U ? w.T.with(s, "snowy", /^(snow|snow_block|powder_snow)$/.test(ns.name)) : s; } };
const campfire = { shape(w, s, x, y, z, d, nx, ny, nz, ns) { return d === D ? w.T.with(s, "signal_fire", ns.name === "hay_block") : s; } };
// what else does something to what falls through it
const cobweb = { inside(w, s, x, y, z, e) { e.stuck = [0.25, Math.fround(0.05), 0.25]; e.drop = 0; } };
const honey = {
  inside(w, s, x, y, z, e) {
    const v = e.vy / DRAG + 0.08, wide = 0.4375 + e.wide;
    if (e.ground || e.y > y + 0.9375 - EDGE || v >= -0.08 || !(Math.abs(x + 0.5 - e.x) + EDGE > wide || Math.abs(z + 0.5 - e.z) + EDGE > wide)) return;
    if (v < -0.13) { e.vx *= -0.05 / v; e.vz *= -0.05 / v; }
    e.vy = (-0.05 - 0.08) * DRAG; e.drop = 0;
  },
};
const snowdrift = {
  insideOf: (s, e) => e.drop > 2.5 ? SUNK : FULL,
  inside(w, s, x, y, z, e) {
    e.stuck = [Math.fround(0.9), 1.5, Math.fround(0.9)]; e.drop = 0;
    if ((e.vx || e.vz) && w.rand.nextInt(2)) { w.rand.nextFloat(); w.rand.nextFloat(); } // the flakes it stirs up
  },
};
// ----- water and lava -----
// A flow looks again some ticks after something near it changed: what isn't a source takes its height from beside and above it, runs dry
// with nothing to feed it, then spreads, down first, else to the sides that reach a drop soonest. It washes small things away and
// fills what can be waterlogged. Bubble columns stand over soul sand and magma, geysers push what's over potent sulfur.
const WASHED = new RegExp("^((soul_)?fire|.*_sapling|mangrove_propagule|.*azalea|(dead_)?(tube|brain|bubble|fire|horn)_coral(_wall)?(_fan)?|flower_pot|potted_.*|.*_button|(white|orange|magenta|light_blue|yellow|lime|pink|gray|light_gray|cyan|purple|blue|brown|green|red|black)_carpet|.*candle|.*rail|.*_skull|(zombie|player|creeper|dragon|piglin)_(wall_)?head|.*copper_golem_statue|water|lava|tall_seagrass|(redstone_|soul_|copper_)?(wall_)?torch|" +
  "(attached_)?(pumpkin|melon)_stem|kelp(_plant)?|(weeping|twisting|cave)_vines(_plant)?|big_dripleaf(_stem)?|bamboo_sapling|cobweb|snow|end_rod|chorus_plant|chorus_flower|scaffolding|powder_snow|short_grass|fern|dead_bush|bush|short_dry_grass|tall_dry_grass|seagrass|(golden_)?dandelion|torchflower(_crop)?|poppy|blue_orchid|allium|azure_bluet|(red|orange|white|pink)_tulip|oxeye_daisy|cornflower|wither_rose|" +
  "lily_of_the_valley|(brown|red)_mushroom|redstone_wire|wheat|lever|cactus_flower|vine|glow_lichen|resin_clump|nether_wart|tripwire(_hook)?|carrots|potatoes|light|sunflower|lilac|rose_bush|peony|tall_grass|large_fern|pitcher_crop|pitcher_plant|beetroots|sweet_berry_bush|(warped|crimson)_(fungus|roots)|nether_sprouts|spore_blossom|pink_petals|wildflowers|leaf_litter|small_dripleaf|hanging_roots|frogspawn|" +
  "pale_hanging_moss|(open|closed)_eyeblossom|firefly_bush|repeater|comparator|lily_pad|cocoa|sea_pickle|(pale_)?moss_carpet|heavy_core|red_shrub|shelf_mushroom|straw_bed)$");
const washes = new Map(), washed = s => { let r = washes.get(s.name); if (r === undefined) washes.set(s.name, r = s.air || WASHED.test(s.name)); return r; };
const NO_FLUID = { lava: false, level: -1, source: false, falling: false, amount: 0 };
const fluidIn = s => fluidOf(s) || NO_FLUID;
const holdsWater = s => "waterlogged" in s.p || /^(tall_)?seagrass$|^kelp(_plant)?$/.test(s.name);
const canHold = s => holdsWater(s) || washed(s);
const canTake = (s, f) => !holdsWater(s) || "waterlogged" in s.p && !(s.p.type === "double") && f.source && !f.lava;
const sameFluid = (f, lava) => f.amount > 0 && f.lava === lava;
// is it exactly the whole place? (a piston drawn in and its head are, together)
function isWhole(l) {
  if (l.length < 2) return l.length === 1 && FULL[0].every((v, i) => l[0][i] === v);
  if (l.some(b => b.some((v, i) => i < 3 ? v < 0 : v > 1))) return false;
  const cuts = [0, 1, 2].map(a => [...new Set([0, 1, ...l.flatMap(b => [b[a], b[a + 3]])])].sort((p, q) => p - q));
  for (let i = 1; i < cuts[0].length; i++) for (let j = 1; j < cuts[1].length; j++) for (let k = 1; k < cuts[2].length; k++)
    if (!l.some(b => b[0] < cuts[0][i] && b[3] >= cuts[0][i] && b[1] < cuts[1][j] && b[4] >= cuts[1][j] && b[2] < cuts[2][k] && b[5] >= cuts[2][k])) return false;
  return true;
}
const boxesAt = (w, s, x, y, z) => s.moving ? moverBoxes(w, x, y, z) : s.boxes;
// do the faces two blocks turn to each other leave a gap between them?
const gaps = new Map();
function letsBy(w, d, a, ax, ay, az, b, bx, by, bz) {
  const A = boxesAt(w, a, ax, ay, az), B = boxesAt(w, b, bx, by, bz);
  if (isWhole(A) || isWhole(B)) return false;
  if (!A.length && !B.length) return true;
  const id = a.moving || b.moving ? "" : a.key + d + b.key;
  let r = id ? gaps.get(id) : undefined; if (r !== undefined) return r;
  const i = d < 2 ? 1 : d < 4 ? 2 : 0, p = (i + 1) % 3, q = (i + 2) % 3, up = DX[d] + DY[d] + DZ[d] > 0;
  const face = (up ? A : B).filter(c => Math.abs(c[i + 3] - 1) < EDGE).concat((up ? B : A).filter(c => Math.abs(c[i]) < EDGE));
  const cuts = k => [...new Set([0, 1, ...face.flatMap(c => [c[k], c[k + 3]])])].filter(v => v >= 0 && v <= 1).sort((m, n) => m - n), ps = cuts(p), qs = cuts(q);
  r = false;
  for (let m = 1; m < ps.length && !r; m++) for (let n = 1; n < qs.length && !r; n++) {
    const pm = (ps[m] + ps[m - 1]) / 2, qm = (qs[n] + qs[n - 1]) / 2;
    r = !face.some(c => c[p] < pm && c[p + 3] > pm && c[q] < qm && c[q + 3] > qm);
  }
  if (id) gaps.set(id, r);
  return r;
}
const dropOff = lava => lava ? 2 : 1, slopes = lava => lava ? 2 : 4, flowWait = lava => lava ? 30 : 5;
const still = lava => FLUIDS.get(lava + ":0"), running = (lava, n) => FLUIDS.get(lava + ":" + (8 - n)), pouring = lava => FLUIDS.get(lava + ":8");
// how a flow of this kind would stand at a place, by what's beside and above it
function flowAt(w, lava, x, y, z, s) {
  let most = 0, sources = 0;
  for (const d of FLAT) {
    const nx = x + DX[d], nz = z + DZ[d], n = w.get(nx, y, nz), f = fluidIn(n);
    if (!sameFluid(f, lava) || !letsBy(w, d, s, x, y, z, n, nx, y, nz)) continue;
    if (f.source) sources++;
    most = Math.max(most, f.amount);
  }
  if (sources >= 2 && !lava) { const b = w.get(x, y - 1, z), f = fluidIn(b); if (b.firm || w.isGround(y - 1) || sameFluid(f, lava) && f.source) return still(lava); }
  const a = w.get(x, y + 1, z);
  if (sameFluid(fluidIn(a), lava) && letsBy(w, U, s, x, y, z, a, x, y + 1, z)) return pouring(lava);
  const n = most - dropOff(lava);
  return n > 0 ? running(lava, n) : NO_FLUID;
}
const groundOr = (w, x, y, z) => w.isGround(y) ? w.T.of("stone") : w.get(x, y, z);
const mayPass = (w, lava, d, s, x, y, z, n, nx, ny, nz) => { const f = fluidIn(n); return !(sameFluid(f, lava) && f.source) && canHold(n) && letsBy(w, d, s, x, y, z, n, nx, ny, nz); };
function isHole(w, lava, x, y, z) {
  const s = w.get(x, y, z), b = groundOr(w, x, y - 1, z);
  return letsBy(w, D, s, x, y, z, b, x, y - 1, z) && (sameFluid(fluidIn(b), lava) || canHold(b) && canTake(b, pouring(lava)));
}
// how many blocks further on the nearest drop is
function slope(w, lava, x, y, z, far, from, s) {
  let best = 1000;
  for (const d of FLAT) {
    if (d === from) continue;
    const nx = x + DX[d], nz = z + DZ[d], n = w.get(nx, y, nz);
    if (!mayPass(w, lava, d, s, x, y, z, n, nx, y, nz) || !canTake(n, pouring(lava))) continue;
    if (isHole(w, lava, nx, y, nz)) return far;
    if (far < slopes(lava)) best = Math.min(best, slope(w, lava, nx, y, nz, far + 1, OPP[d], n));
  }
  return best;
}
// may the fluid there make way for another?
const yields = (w, f, to, d, x, y, z) => !f.amount || (f.lava ? !!to.amount && !to.lava && (sameFluid(fluidIn(w.get(x, y + 1, z)), true) || f.amount >= 4) : d === D && to.lava);
function pour(w, lava, s, d, f, x, y, z) {
  if (lava && d === D && sameFluid(fluidIn(s), false)) { if (s.name === "water") w.set(x, y, z, w.T.of("stone"), TELLS | SHOWS); return; }
  if (holdsWater(s)) { fillWith(w, s, f, x, y, z); return; }
  if (!s.air) w.breakAt(x, y, z, DEPTH, true);
  w.set(x, y, z, fluidBlock(w, f), TELLS | SHOWS);
}
function fillWith(w, s, f, x, y, z) {
  if (s.v.waterlogged !== false || !canTake(s, f)) return;
  let to = w.T.with(s, "waterlogged", true);
  if (/campfire$|candle$/.test(s.name)) to = w.T.with(to, "lit", false);
  w.set(x, y, z, to, TELLS | SHOWS); w.flow(x, y, z, false);
}
function toSides(w, s, f, x, y, z) {
  if ((f.falling ? 7 : f.amount - dropOff(f.lava)) <= 0) return;
  let best = 1000, to = [];
  for (const d of FLAT) {
    const nx = x + DX[d], nz = z + DZ[d], n = w.get(nx, y, nz);
    if (!mayPass(w, f.lava, d, s, x, y, z, n, nx, y, nz)) continue;
    const g = flowAt(w, f.lava, nx, y, nz, n);
    if (!canTake(n, g)) continue;
    const far = isHole(w, f.lava, nx, y, nz) ? 0 : slope(w, f.lava, nx, y, nz, 1, OPP[d], n);
    if (far < best) to = [];
    if (far <= best) { if (yields(w, fluidIn(n), g, d, nx, y, nz)) to.push([d, g]); best = far; }
  }
  for (const [d, g] of to.sort((a, b) => a[0] - b[0])) pour(w, f.lava, w.get(x + DX[d], y, z + DZ[d]), d, g, x + DX[d], y, z + DZ[d]);
}
function flowTick(w, s, x, y, z, lava) {
  let f = fluidIn(s); if (!sameFluid(f, lava)) return;
  if (!f.source) {
    const to = flowAt(w, lava, x, y, z, s); let wait = flowWait(lava);
    const high = g => sameFluid(fluidIn(w.get(x, y + 1, z)), lava) ? 9 : g.amount;
    if (lava && to.amount && !f.falling && !to.falling && high(to) > high(f) && w.rand.nextInt(4) !== 0) wait *= 4;
    if (!to.amount) { f = to; s = w.AIR; w.set(x, y, z, s, TELLS | SHOWS); }
    else if (to !== f) { f = to; s = fluidBlock(w, f); w.set(x, y, z, s, TELLS | SHOWS); w.flow(x, y, z, lava, wait); }
  }
  if (!f.amount) return;
  const b = groundOr(w, x, y - 1, z), g = fluidIn(b);
  if (mayPass(w, lava, D, s, x, y, z, b, x, y - 1, z)) {
    const to = flowAt(w, lava, x, y - 1, z, b);
    if (yields(w, g, to, D, x, y - 1, z) && canTake(b, to)) {
      pour(w, lava, b, D, to, x, y - 1, z);
      if (FLAT.filter(d => { const n = fluidIn(w.get(x + DX[d], y, z + DZ[d])); return sameFluid(n, lava) && n.source; }).length >= 3) toSides(w, s, f, x, y, z);
      return;
    }
  }
  if (f.source || !(letsBy(w, D, s, x, y, z, b, x, y - 1, z) && (sameFluid(g, lava) || canHold(b) && canTake(b, pouring(lava))))) toSides(w, s, f, x, y, z);
}
// lava that water touches from above or beside turns to stone, water beside blue ice freezes: false when it has
function staysFluid(w, s, x, y, z) {
  if (s.name === "lava") {
    const soul = w.get(x, y - 1, z).name === "soul_soil";
    for (const d of [U, N, S, W, E]) {
      const n = w.get(x + DX[d], y + DY[d], z + DZ[d]);
      const to = sameFluid(fluidIn(n), false) ? fluidIn(s).source ? "obsidian" : "cobblestone" : soul && n.name === "blue_ice" ? "basalt" : null;
      if (to) { w.set(x, y, z, w.T.of(to), TELLS | SHOWS); return false; }
    }
  } else for (const d of FLAT) if (w.get(x + DX[d], y, z + DZ[d]).name === "blue_ice") { w.set(x, y, z, w.T.of("brittle_ice"), TELLS | SHOWS); return false; }
  return true;
}
const LIFTS = b => b.name === "soul_sand" || b.name === "magma_block";
const mayBubble = s => s.name === "bubble_column" || s.name === "water" && fluidIn(s).source;
const fluidKind = {
  placed(w, s, x, y, z) { fluidKind.heard(w, s, x, y, z); },
  heard(w, s, x, y, z) {
    if (staysFluid(w, s, x, y, z)) w.flow(x, y, z, s.name === "lava");
    if (s.name === "water" && fluidIn(s).source && LIFTS(w.get(x, y - 1, z))) w.later(x, y, z, s.name, 20);
  },
  shape(w, s, x, y, z, d, nx, ny, nz, ns) {
    if (fluidIn(s).source || fluidIn(ns).source) w.flow(x, y, z, s.name === "lava");
    if (d === D && s.name === "water" && fluidIn(s).source && LIFTS(ns)) w.later(x, y, z, s.name, 20);
    return s;
  },
  tick(w, s, x, y, z) { if (mayBubble(s)) columnUp(w, x, y, z); },
};
// a bubble column takes the water over it, or gives it back, as far up as there are water sources
function columnUp(w, x, y, z) {
  const s = w.get(x, y, z), b = w.get(x, y - 1, z); if (!mayBubble(s)) return;
  const to = b.name === "bubble_column" ? b : LIFTS(b) ? w.T.of(`bubble_column[drag=${b.name === "magma_block"}]`) : s.name === "bubble_column" ? w.T.of("water") : s;
  w.set(x, y, z, to, SHOWS);
  for (let i = y + 1; mayBubble(w.get(x, i, z)); i++) if (!w.set(x, i, z, to, SHOWS)) return;
}
const bubbles = {
  tick(w, s, x, y, z) { columnUp(w, x, y, z); },
  shape(w, s, x, y, z, d, nx, ny, nz, ns) {
    w.flow(x, y, z, false);
    const b = w.get(x, y - 1, z);
    if (!(b.name === "bubble_column" || LIFTS(b)) || d === D || d === U && ns.name !== "bubble_column" && mayBubble(ns)) w.later(x, y, z, s.name, 5);
    return s;
  },
  inside(w, s, x, y, z, e, now) {
    if (!now) return;
    const up = w.get(x, y + 1, z), top = !up.boxes.length && !up.moving && !up.fluid;
    e.vy = s.v.drag ? Math.max(top ? -0.9 : -0.3, e.vy - 0.03) : Math.min(top ? 1.8 : 0.7, e.vy + (top ? 0.1 : 0.06));
    if (!top) e.drop = 0;
  },
};
// potent sulfur under water: over lava its geyser never stops, over magma it comes and goes by the world's seed, which isn't run
const letsGas = (w, s, x, y, z, under) => s.air || s.name === "water" || (s.name === "scaffolding" ? !(under > y + 1 - NEAR) && !(s.v.distance && s.v.bottom && under > y - NEAR) : !boxesAt(w, s, x, y, z).length);
const geyser = {
  placed(w, s, x, y, z, old) { if (s.v.potent_sulfur_state === "continuous" && old !== s) w.sound("block_activate", x, y, z, s); },
  shape(w, s, x, y, z) {
    const f = fluidIn(w.get(x, y + 1, z)), b = w.get(x, y - 1, z), g = fluidIn(b);
    if (!f.source || f.lava) return w.T.with(s, "potent_sulfur_state", "dry");
    if (b.name === "lava" && g.source) return w.T.with(s, "potent_sulfur_state", "continuous");
    if (b.name === "magma_block") { w.unrun.add(K(x, y, z)); return s.v.potent_sulfur_state === "erupting" ? s : w.T.with(s, "potent_sulfur_state", "dormant"); }
    return w.T.with(s, "potent_sulfur_state", "wet");
  },
  entity: () => ({}), more: () => undefined,
  turns: s => /^(erupting|continuous)$/.test(s.v.potent_sulfur_state),
  turn(w, f) {
    const { x, y, z } = f; let gas = y + 1, tall = 0;
    if (!w.bodies.length) return;
    for (;; gas++) {
      if (gas > y + 5) return;
      const s = w.get(x, gas, z), g = fluidIn(s), open = letsGas(w, s, x, gas, z, y);
      if (g.source && !g.lava ? !(s.name === "water" || open) : true) { if (s.air || open) break; return; }
    }
    const deep = gas - y - 1;
    while (tall < 6 * deep && letsGas(w, w.get(x, y + 1 + tall, z), x, y + 1 + tall, z, y)) tall++;
    const a = [x, y + 1, z, x + 1, y + 1 + Math.max(1, tall), z + 1];
    for (const e of w.bodies) if (!e.dead && meet(box(e), a) && e.vy < Math.fround(0.3) + deep * 0.1) e.vy += Math.fround(0.2);
  },
};


const KINDS = {
  fire: flames(1), soul_fire: flames(2), cactus,
  snow: snowLayer, torch: standing, soul_torch: standing, copper_torch: standing, moss_carpet: carpet, cobweb, honey_block: honey, powder_snow: snowdrift, bubble_column: bubbles, water: fluidKind, lava: fluidKind, potent_sulfur: geyser,
  ladder, campfire, soul_campfire: campfire, dirt_path: tilled, farmland: tilled, grass_block: snowy, podzol: snowy, mycelium: snowy, mushroom_stem: mushroom, red_mushroom_block: mushroom, brown_mushroom_block: mushroom,
  target, daylight_detector: daylight, sculk_sensor: sensor, calibrated_sculk_sensor: sensor, scaffolding, tripwire: strand, tripwire_hook: hook,
  rail, detector_rail: railKind(), powered_rail: poweredRail, activator_rail: poweredRail,
  ...READS, lava_cauldron: lavaPot,
  redstone_block: redstoneBlock, lever, redstone_lamp: lamp, redstone_torch: torch, redstone_wall_torch: wallTorch,
  repeater, redstone_wire: dust, comparator, observer, note_block: noteBlock,
  piston: pistonKind(false), sticky_piston: pistonKind(true), piston_head: pistonHead,
  lectern, jukebox, chiseled_bookshelf: bookshelf, decorated_pot: pot, crafter, furnace, blast_furnace: furnace, smoker: furnace, brewing_stand: brewer,
  hopper, dropper: dispenserKind(true), dispenser: dispenserKind(false), chest, trapped_chest: chest, barrel: store(27),
};
const shulker = store(27, { leaves: null });
function kindOf(name) {
  return KINDS[name] || (/_button$/.test(name) ? button : /_trapdoor$/.test(name) ? trapdoor : /_door$/.test(name) ? door :
    /_fence_gate$/.test(name) ? gate : /candle_cake$/.test(name) ? candleCake : /copper_golem_statue$/.test(name) ? statue : /copper_bulb$/.test(name) ? bulb : /shulker_box$/.test(name) ? shulker : /copper_chest$/.test(name) ? copperChest : /_shelf$/.test(name) ? shelf :
    /_pressure_plate$/.test(name) ? plate : isPane(name) ? pane : isFence(name) ? fence : /_wall$/.test(name) ? wall : /leaves$/.test(name) ? leaves : /_stairs$/.test(name) ? stairs :
    /_wall_hanging_sign$/.test(name) ? PLAIN : /_hanging_sign$/.test(name) ? hangingSign : /_wall_(sign|banner)$/.test(name) ? wallSign : /_(sign|banner)$/.test(name) ? sign :
    /(^|_)lantern$/.test(name) && name !== "sea_lantern" && name !== "jack_o_lantern" ? lantern : /wall_torch$|amethyst_cluster$|amethyst_bud$|^ice_crystal$/.test(name) ? ladder :
    /^(suspicious_)?(red_)?sand$|gravel$|_concrete_powder$|anvil$|^dragon_egg$/.test(name) ? falls : /_carpet$/.test(name) && name !== "pale_moss_carpet" ? carpet : PLANTS.test(name) ? plant : PLAIN);
}

// facts: what facts.js gives (parse, str, facts); left out, the table beside this file
function open(opts = {}) {
  const w = new World(opts.facts || require("./facts")); w.seed = opts.seed || 1; w.wild = !!opts.wild;
  w.srv = require("./servers").server(opts.server || "vanilla"); w.clear();
  return w;
}
module.exports = { open, World, hashOrder, skyDark, sunAt, dayLook };
