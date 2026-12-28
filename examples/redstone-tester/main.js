// The Redstone tester, put together by scripts/redstone/build.js: change the files in scripts/redstone, not this one.
// First the plugin itself, then the simulator it runs (core.js), then what the game says about every block (facts.js and a table).
// Runs the redstone in the build: reads the blocks, lets them go in the simulator below, and shows what changes with view.look.
// The build itself is never touched.
//   CORE   the simulator, scripts/redstone/core.js: the game's rules, blocks and clicks in, changed blocks out after every tick
//   FACTS  scripts/redstone/facts.js: what the game says about each block
// This part is written by hand in scripts/redstone/plugin.js. main.js is made from the three by scripts/redstone/build.js.
function tester(CORE, FACTS) {
  "use strict";
  const DIRS = { down: [0, -1, 0], up: [0, 1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] };
  const SIX = Object.values(DIRS), BACK = { down: "up", up: "down", north: "south", south: "north", west: "east", east: "west" };
  const SPEEDS = [["5", "Five times as fast"], ["1", "As in the game"], ["0.5", "Half as fast"], ["0.2", "Slow, 4 ticks a second"], ["0.05", "Very slow, 1 tick a second"]];
  const TICK = 50, FAR = 200;   // a game tick in milliseconds; how far from the build something may fly before it stops
  const keyOf = (x, y, z) => ((x + 262144) * 8192 + y + 4096) * 524288 + z + 262144;
  const cellOf = k => { const xy = Math.floor(k / 524288); return [Math.floor(xy / 8192) - 262144, xy % 8192 - 4096, k % 524288 - 262144]; };
  const NAMED = { redstone_wire: "Redstone dust", redstone_wall_torch: "Redstone torch" };
  const words = name => { if (NAMED[name]) return NAMED[name]; const t = name.replace(/_/g, " "); return t[0].toUpperCase() + t.slice(1); };

  let lit = false, hears = false, ears0 = false;   // is there a daylight detector in it, a sculk sensor?
  let sim = null, base = new Map(), held = new Set(), outside = new Set(), box = null;   // the build as read, what holds it up unseen, blocks not picked
  let moving = new Map(), dirty = new Set(), shown = new Map(), ticks = 0;               // what pistons carry, what to look at again, what's sent
  let falling = new Map();                                                               // the blocks in the air, by the place each is drawn from
  let playing = true, speed = 1, next = 0, slow = false, tooFar = false, spot = null, values = {}, words0 = "", rows0 = "", sky0 = "", missing = new Map(), marks0 = "";

  // The time of day and the weather, asked for only while the build has a daylight detector. `day` and `weather` are what the player
  // picked last, so Start over goes back to them; the clock goes on from there with the ticks.
  let day = 6000, weather = "clear", handsOff = 0;   // (handsOff: the slider was moved just now, so the clock leaves it alone for a moment)
  const hasSky = () => { for (const s of base.values()) if (s.startsWith("daylight_detector")) return true; return false; };
  const hasEars = () => { for (const s of base.values()) if (/^(calibrated_)?sculk_sensor/.test(s)) return true; return false; };
  const hours = d => Math.floor((d / 1000 + 6) % 24 * 10) / 10, ofHours = h => Math.round((h + 18) % 24 * 1000) % 24000;
  const clock = d => { const m = Math.floor((d / 1000 + 6) % 24 * 60); return Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0"); };

  // ---------- reading the build ----------
  // a block as Blockbrush names it, as the simulator does; null for what it hasn't got
  function known(text) {
    const m = /^(?:minecraft:)?([a-z0-9_]+)(?:\[(.*)\])?$/.exec(text);
    if (!m || !FACTS.has(m[1])) return null;
    const p = FACTS.props(m[1]), own = {};
    for (const kv of (m[2] || "").split(",")) { const i = kv.indexOf("="), k = kv.slice(0, i), v = kv.slice(i + 1); if (p[k] && p[k].includes(v)) own[k] = v; }
    const s = FACTS.str(m[1], own);
    return FACTS.facts(m[1], own).air ? null : s;
  }
  // what a container holds, as the simulator writes it: "stick#2" is a stick with more to it, which stacks only with its like
  function inside(name, c) {
    const has = c.items.filter(([, id]) => FACTS.isItem(id.replace("minecraft:", ""))).map(([slot, id, n, more]) => [slot, id.replace("minecraft:", "") + (more ? "#" + more : ""), n]);
    if (name === "lectern") return has.length ? [[c.page || 0, has[0][1], c.pages || 0]] : [];
    if (name === "crafter") for (const i of c.shut || []) has.push([i, "shut", 1]);
    return has;
  }
  function toMap({ blocks: b, contents }, keep) {
    const names = b.palette.map(known), out = new Map(), items = out.items = new Map();   // (items: what each container holds)
    for (let i = 0; i < b.ids.length; i++) {
      const s = names[b.ids[i]]; if (!s) continue;
      const k = keyOf(b.xyz[i * 3], b.xyz[i * 3 + 1], b.xyz[i * 3 + 2]);
      if (keep(k)) out.set(k, s);
    }
    for (const c of contents || []) { const k = keyOf(...c.at), s = out.get(k); if (s) items.set(k, inside(s.split("[")[0], c)); }
    return out;
  }
  async function read(first) {
    if (first) {
      outside = new Set(); box = null;
      if (values.what === "picked") {
        const got = await blockbrush.selection.read({ allStates: true, contents: true });
        if (!got.count) return null;
        const mine = toMap(got, () => true);
        box = got.bounds;
        const all = await blockbrush.build.read({ box, allLevels: true, allStates: true, contents: true });
        for (const k of toMap(all, k => !mine.has(k)).keys()) outside.add(k);
        return mine;
      }
    }
    const all = await blockbrush.build.read({ ...(box ? { box } : null), allLevels: true, allStates: true, contents: true });
    return toMap(all, k => !outside.has(k));
  }
  // Dust on the open ground, or a lever whose wall wasn't picked, has nothing to hold on to: ice nobody sees goes there. Brittle
  // ice is the one block that holds things, carries no power and gives way to a piston.
  // blocks that do something with redstone in the game, or give a signal, and stand still here
  const STILL = /^(tnt|big_dripleaf|(chain_|repeating_)?command_block|test_block)(\[|$)/;
  const HOLD = FACTS.canon("brittle_ice");
  function holds(s) {
    const at = /facing=(\w+)/.exec(s), face = /face=(\w+)/.exec(s);
    if (/^(lever|\w+_button)\b/.test(s)) return face[1] === "floor" ? DIRS.down : face[1] === "ceiling" ? DIRS.up : DIRS[BACK[at[1]]];
    if (/wall_torch\b|^tripwire_hook\b/.test(s)) return DIRS[BACK[at[1]]];
    return /^(redstone_wire|repeater|comparator|redstone_torch|(\w+_)?rail|\w+_pressure_plate|\w+_door\[.*half=lower.*)(\[|$)/.test(s) ? DIRS.down : null;
  }

  // ---------- running ----------
  async function begin() {
    const got = await read(true);
    stopWatch();
    sim = null; moving = new Map(); dirty = new Set(); shown = new Map(); missing = new Map(); held = new Set(); ticks = 0; spot = null; tooFar = false; slow = false;
    if (!got) { lit = hears = false; base = new Map(); base.items = new Map(); await clear(); return say("Pick an object, or some blocks with the Select tool, then press Start over."); }
    base = got;
    const blocks = [];
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const [k, s] of base) {
      const c = cellOf(k), d = holds(s);
      for (let i = 0; i < 3; i++) { if (c[i] < lo[i]) lo[i] = c[i]; if (c[i] > hi[i]) hi[i] = c[i]; }
      blocks.push(base.items.has(k) ? [...c, s, base.items.get(k)] : [...c, s]);
      if (d) { const h = keyOf(c[0] + d[0], c[1] + d[1], c[2] + d[2]); if (!base.has(h)) held.add(h); }
    }
    for (const [k, s] of base) if (STILL.test(s)) { const name = s.split("[")[0]; missed("still " + name, name, words(name) + " does nothing here", k); }
    for (const k of held) blocks.push([...cellOf(k), HOLD]);
    begin.lo = lo; begin.hi = hi;
    sim = CORE.open({ facts: FACTS }); falling = new Map();
    sim.ground = lo[1];   // what falls stops on the ground the build stands on
    absorb(sim.load(blocks, "raw").filter(c => c.length > 4 && c[4][0] === "~"));
    sim.sky(day, weather);
    lit = hasSky(); hears = hasEars();
    sim.settle();
    absorb(sim.changed());
    await clear();
    if (!base.size) return say("There's nothing to run yet. Build a circuit, then press Start over.");
    next = performance.now();
    await flush(); await tell(true);
    wind();
  }
  const clear = async () => { await blockbrush.view.look({ fresh: true }).catch(looksOff); marks0 = ""; await blockbrush.view.mark({}); };
  // what the simulator says has changed
  function absorb(list) {
    for (const [x, y, z, text, more] of list) {
      if (/^(glow_)?item_frame\b/.test(text)) continue;
      const k = keyOf(x, y, z), was = moving.get(k);
      dirty.add(k);
      let now = null;
      if (more && more[0] === "~") {
        const [, carries, how] = more.split("~"), d = DIRS[/facing=(\w+)/.exec(text)[1]];
        now = { carries, d, out: how[0] === "e", own: how[1] === "s", n: +how[2] };
        moving.set(k, now);
      } else if (was) moving.delete(k);
      // a piston coming in draws its head in the places ahead of it
      for (const f of [was, now]) if (f && f.own && !f.out) for (const n of [1, 2]) dirty.add(keyOf(x + n * f.d[0], y + n * f.d[1], z + n * f.d[2]));
      for (let i = 0, c = [x, y, z]; i < 3; i++) if (c[i] < begin.lo[i] - FAR || c[i] > begin.hi[i] + FAR) tooFar = true;
      if (sim && text === "air" && !base.has(k)) continue;
    }
  }
  function step() {
    const now = sim.tick(1)[0];
    absorb(now.changed); drop(now.falling);
    ticks++;
    notRun();
  }
  // A block in the air is drawn from the place it's in, or from one near it when something stands there already
  function drop(list) {
    if (!list.length && !falling.size) return;
    for (const k of falling.keys()) dirty.add(k);
    falling = new Map();
    for (const [x, y, z, text] of list) {
      const at = [Math.floor(x), Math.floor(y + 0.001), Math.floor(z)];
      for (let i = 0, c = at; i < 3; i++) if (c[i] < begin.lo[i] - FAR || c[i] > begin.hi[i] + FAR) tooFar = true;
      let to = null;
      for (const over of [/^$/, /^(water|lava|bubble_column)$/]) for (const up of [0, 1, -1]) {
        const s = to ? null : sim.raw(at[0], at[1] + up, at[2]), k = keyOf(at[0], at[1] + up, at[2]);
        if (s && !moving.has(k) && !falling.has(k) && (s.air || over.test(s.name))) to = [k, up];
      }
      if (!to) continue;
      const near = v => Math.round(v * 16) / 16;
      falling.set(to[0], { name: "minecraft:" + text, shift: [near(x - 0.5 - at[0]), near(y - at[1] - to[1]), near(z - 0.5 - at[2])] });
      dirty.add(to[0]);
    }
  }
  // what the game would do from here and this doesn't: once for each place
  const seenLost = () => (notRun.seen || (notRun.seen = new Set()));
  function missed(why, block, text, k) {
    let m = missing.get(why);
    if (!m) missing.set(why, m = { block, text, at: new Set() });
    m.at.add(k);
  }
  function notRun() {
    if (sim.unmade.size + sim.unrun.size === seenLost().size) return;
    for (const [set, made] of [[sim.lost(), false], [sim.unmadeAt(), true]]) for (const [x, y, z] of set) {
      const k = keyOf(x, y, z), id = (made ? "m" : "l") + k;
      if (seenLost().has(id)) continue;
      seenLost().add(id);
      if (held.has(k)) continue;
      const name = sim.raw(x, y, z).name;
      if (made) { if (name === "crafter") missed("craft", name, "Crafting isn't run", k); else missed("brew", name, "Brewing isn't run", k); }
      else if (/^(dispenser|dropper|crafter)$/.test(name)) missed("throw", name, "What it throws out isn't followed", k);
      else if (name === "potent_sulfur") missed("geyser", name, "A geyser over magma comes and goes by chance, so it isn't run", k);
      else missed("drop", "air", "Items from broken blocks aren't followed", k);
    }
  }
  // Ticks by the clock. A circuit too big for that runs as fast as it can, and the picture still comes along.
  let timer = 0;
  const stopWatch = () => { clearTimeout(timer); timer = 0; };
  function wind() {
    stopWatch();
    if (playing && sim && !tooFar) timer = setTimeout(turn, Math.max(4, Math.min(60, next - performance.now())));
  }
  function turn() {
    const t0 = performance.now(), every = TICK / speed;
    if (t0 - next > 1000) next = t0;        // the tab was away
    while (next <= t0 && !tooFar) {
      step(); next += every;
      if (performance.now() - t0 > 40) { slow = next < t0 - every; next = Math.max(next, t0); break; }
    }
    if (tooFar) playing = false;
    flush(); tell();
    if (tooFar) buttons();
    wind();
  }

  // ---------- showing it ----------
  // what stands at a place now, as view.look takes it; null for the build's own block
  const moved = (name, d, by) => by ? { name: "minecraft:" + name, shift: d.map(v => v * by) } : "minecraft:" + name;
  function seen(k) {
    const [x, y, z] = cellOf(k), f = moving.get(k), s = sim.raw(x, y, z);
    if (f && f.own && !f.out) return moved(f.n < 2 ? f.carries.replace("extended=false", "extended=true") : f.carries, f.d, 0);
    if (falling.has(k)) return falling.get(k);
    if (f) return moved(f.carries, f.d, f.out ? f.n / 2 - 1 : 1 - f.n / 2);
    if (s.air) {
      const h = head(x, y, z);
      if (h) return h;
      return base.has(k) ? "air" : null;
    }
    return s.key === base.get(k) || held.has(k) && s.key === HOLD ? null : "minecraft:" + s.key;
  }
  // The head of a piston coming in: in the place ahead of it, or, when the block it pulls is on its way there, drawn from one further on
  function head(x, y, z) {
    for (const n of [1, 2]) for (const d of SIX) {
      const f = moving.get(keyOf(x - n * d[0], y - n * d[1], z - n * d[2]));
      if (!f || !f.own || f.out || f.n > 1 || f.d[0] !== d[0] || f.d[1] !== d[1] || f.d[2] !== d[2]) continue;
      if (n === 2 && sim.raw(x - d[0], y - d[1], z - d[2]).air) continue;
      const facing = /facing=(\w+)/.exec(f.carries)[1];
      return moved(`piston_head[facing=${facing},short=false,type=${f.carries.startsWith("sticky") ? "sticky" : "normal"}]`, d, 1 - n - f.n / 2);
    }
    return null;
  }
  // only what differs from what's on screen is sent, one message at a time
  let sending = null, broken = "";
  function flush() {
    if (sending || !sim || !dirty.size) return sending || Promise.resolve();
    const at = new Map(), palette = [], xyz = [], ids = [], was = [];
    for (const k of dirty) {
      const v = seen(k), id = v && typeof v === "object" ? v.name + "|" + v.shift : v || "";
      if ((shown.get(k) || "") === id) continue;
      was.push([k, shown.get(k)]);
      if (id) shown.set(k, id); else shown.delete(k);
      let i = at.get(id); if (i === undefined) { at.set(id, i = palette.length); palette.push(v); }
      xyz.push(...cellOf(k)); ids.push(i);
    }
    dirty = new Set();
    if (!ids.length) return Promise.resolve();
    const mine = sim;
    return sending = blockbrush.view.look({ blocks: { palette, xyz: Int32Array.from(xyz), ids: Uint16Array.from(ids) } }).then(() => { sending = null; if (dirty.size && !playing) return flush(); }, e => {
      sending = null;
      if (mine === sim) for (const [k, id] of was) { dirty.add(k); if (id) shown.set(k, id); else shown.delete(k); }
      if (e.code === "rate-limited" || e.code === "busy") { if (!playing) setTimeout(flush, 50); } else looksOff(e);
    });
  }
  function looksOff(e) {
    if (e.code === "stopped") return;
    playing = false; stopWatch(); buttons();
    broken = e.code === "taken" ? "Another plugin is showing blocks in the view. Stop it, then press Start over." : e.code === "too-big" ? "That's more changing blocks than can be shown at once." : "It can't be shown: " + e.message;
    tell(true);
  }

  // ---------- the panel ----------
  const isUsed = s => /^(lever|target|note_block|tripwire|daylight_detector)$|_button$|_pressure_plate$|_fence_gate$/.test(s) || /_(trap)?door$/.test(s) && !/^iron_/.test(s);
  async function click(at) {
    if (!sim) return;
    const [x, y, z] = at, s = sim.raw(x, y, z);
    if (isUsed(s.name)) { sim.use(x, y, z); spot = null; }
    else if (s.name === "observer") { const d = DIRS[s.p.facing], n = [x + d[0], y + d[1], z + d[2]]; sim.fit(Object.keys(DIRS).indexOf(s.p.facing), x, y, z, ...n, sim.get(...n), 2, 512); spot = at; }
    else spot = at;
    absorb(sim.changed());
    if (isUsed(s.name)) spot = at;
    await flush(); await tell(true);
  }
  // the block clicked, in a few words
  function about([x, y, z]) {
    const k = keyOf(x, y, z), f = moving.get(k), s = sim.raw(x, y, z), name = f ? f.carries.split("[")[0] : s.name, rows = [];
    const say = (value, more) => rows.unshift({ ...(FACTS.has(name) && !s.air ? { block: "minecraft:" + name } : null), text: words(name), value }, ...(more || []));
    if (f) say("on its way");
    else if (s.air) return [{ text: "Nothing here now" }];
    else if (s.wire) say("signal " + s.p.power);
    else if (name === "comparator") say("gives " + (+(sim.moreAt(x, y, z) || "=0").slice(1)));
    else if (name === "repeater") say(s.v.locked ? "locked, " + (s.v.powered ? "on" : "off") : s.v.powered ? "on" : "off", [{ text: "Delay in game ticks", value: s.v.delay * 2 }]);
    else if (name === "daylight_detector") say((s.v.inverted ? "inverted, " : "") + "gives " + s.p.power);
    else if (/sculk_sensor$/.test(name)) {
      const e = sim.ear(x, y, z), on = s.p.sculk_sensor_phase;
      say(on === "active" ? "gives " + s.p.power : on === "cooldown" ? "resting" : "listening",
        [...(on === "active" && e && e.last ? [{ text: "Frequency it heard", value: e.last }] : []), ...(e && e.only ? [{ text: "Hears only frequency", value: e.only }] : [])]);
    }
    else if (name === "tripwire") say(s.v.powered ? "somebody in it" : "nobody in it");
    else if (name === "note_block") say("note " + s.v.note + (s.v.powered ? ", gets a signal" : ""));
    else if (/torch$/.test(name)) say(s.v.lit ? "on" : "off");
    else if (s.v.powered !== undefined && s.source) say(s.v.powered ? "on" : "off");
    else {
      const p = sim.bestPower(x, y, z), what = sim.moreAt(x, y, z);
      say(p ? "gets signal " + p : "gets no signal");
      if (what && what[0] === "{") {
        const items = what.slice(1, -1).split(",").filter(Boolean).map(t => t.split(":"));
        for (const [, it, n] of items) { const [id, more] = it.split("#"); rows.push({ ...(FACTS.has(id) ? { block: "minecraft:" + id } : null), text: words(id) + (more ? ", named or changed" : ""), value: +n }); }
        if (!items.length) rows.push({ text: "Nothing in it" });
      }
    }
    return rows;
  }
  function say(text) { broken = text; return tell(true); }
  function status() {
    if (broken) return broken;
    if (tooFar) return "Something flew too far from the build. Press Start over to bring it back.";
    const t = `Tick ${ticks}, ${(ticks / 20).toFixed(1)} seconds in the game.` + (lit && sim ? ` It's ${clock(sim.day)}.` : "");
    return slow && playing ? t + " It's a lot of redstone, so it runs slower than it should." : t;
  }
  // the panel's words, a few times a second at most, and only when they say something new
  let told = 0, telling = false, again = false;
  async function tell(now) {
    const t = performance.now();
    if (telling) { again = again || !!now; return; }
    if (!now && t - told < 250) return;
    told = t; telling = true;
    try {
      const text = status(), here = spot && sim ? about(spot) : [], off = [...missing.values()].map(m => ({ ...(m.block !== "air" ? { block: "minecraft:" + m.block } : null), text: m.text, value: m.at.size }));
      const rows = JSON.stringify([here, off]), fields = [];
      if (text !== words0) { words0 = text; fields.push({ id: "status", kind: "note", text }); }
      if (rows !== rows0) { rows0 = rows; fields.push({ id: "here", kind: "list", rows: here, hidden: !here.length }, { id: "off", kind: "list", rows: off, hidden: !off.length }); }
      if (hears !== ears0) { ears0 = hears; fields.push({ id: "ears", hidden: !hears }); }
      const sky = !lit || !sim ? "" : t < handsOff ? sky0 : hours(sim.day) + weather;
      if (sky !== sky0) { sky0 = sky; fields.push({ id: "time", hidden: !sky, ...(sky ? { value: hours(sim.day) } : null) }, { id: "weather", hidden: !sky }, { id: "sky", hidden: !sky }); }
      if (fields.length) await blockbrush.panel.update({ fields });
      await mark();
    } catch (e) { if (e.code !== "stopped" && e.code !== "rate-limited") throw e; words0 = rows0 = ""; sky0 = "?"; }
    finally { telling = false; }
    if (again) { again = false; return tell(true); }
  }
  // a frame round the block clicked, amber ones where something isn't run
  async function mark() {
    const at = [], ids = [];
    if (spot && sim) { at.push(...spot); ids.push(0); }
    for (const [why, m] of missing) if (why !== "empty" && !/^still /.test(why)) for (const k of m.at) if (ids.length < 5000) { at.push(...cellOf(k)); ids.push(1); }
    const id = at.join() + "/" + ids.length;
    if (id === marks0) return;
    marks0 = id;
    await blockbrush.view.mark(ids.length ? { marks: { palette: [{ color: "#4aa8ff", shape: "box" }, { color: "#f0a020", shape: "box" }], xyz: Int32Array.from(at), ids: Uint16Array.from(ids) }, through: true } : {});
  }
  const three = () => [{ id: "play", label: playing ? "Pause" : "Play", primary: true }, { id: "one", label: "One tick" }, { id: "over", label: "Start over" }];
  const buttons = () => blockbrush.panel.update({ buttons: three() }).catch(() => {});

  // ---------- what the player does ----------
  // one thing at a time, in the order it came
  let line = Promise.resolve();
  const then = fn => (line = line.then(fn).catch(e => { if (e.code !== "stopped") { playing = false; stopWatch(); buttons(); return say("Something went wrong: " + e.message); } }));
  const over = () => { broken = ""; seenLost().clear(); return begin(); };
  // The player changed the build: the same places change in the circuit, as if the block was put there by hand
  async function follow() {
    if (!sim) return;
    const got = await read(false), change = [];
    for (const [k, s] of got) if (base.get(k) !== s) change.push([k, s]);
    for (const k of base.keys()) if (!got.has(k)) change.push([k, "air"]);
    // what was put into a container or taken out by hand
    const text = (m, k) => JSON.stringify(m.items.get(k) || []);
    const filled = [...new Set([...got.items.keys(), ...base.items.keys()])].filter(k => got.has(k) && (got.items.has(k) || base.get(k) === got.get(k)) && ((base.get(k) || "").split("[")[0] !== got.get(k).split("[")[0] || text(base, k) !== text(got, k)));
    if (!change.length && !filled.length) return;
    if (change.length > 2000) return over();
    base = got; lit = hasSky(); hears = hasEars();
    for (const [k, s] of change) {
      const c = cellOf(k), d = s !== "air" && holds(s), h = d && keyOf(c[0] + d[0], c[1] + d[1], c[2] + d[2]);
      held.delete(k);
      if (d && sim.raw(...cellOf(h)).air && !base.has(h)) { held.add(h); sim.put(...cellOf(h), HOLD); }
      sim.put(...c, s);
      shown.delete(k); dirty.add(k);
    }
    for (const k of filled) { const c = cellOf(k); if (sim.raw(...c).name === base.get(k).split("[")[0]) sim.refill(...c, base.items.get(k) || []); }
    absorb(sim.changed());
    await flush(); await tell(true);
  }
  blockbrush.on("pick.clicked", h => then(() => click(h.at)));
  blockbrush.on("build.changed", () => then(follow));
  blockbrush.on("panel.changed", e => then(() => {
    values = e.values;
    if (e.id === "what") return over();
    if (e.id === "time" || e.id === "weather") {
      if (e.id === "time") { day = ofHours(values.time); handsOff = performance.now() + 1500; } else weather = values.weather;
      // rain comes and goes slowly, as in the game
      if (sim) sim.sky(e.id === "time" ? day : sim.day, weather, true);
      return tell(true);
    }
    speed = +values.speed; next = performance.now(); wind();
  }));
  blockbrush.on("panel.pressed", e => then(async () => {
    if (e.id === "over") { playing = true; await over(); return buttons(); }
    if (!sim || tooFar) return;
    playing = e.id === "play" && !playing;
    if (e.id === "one") { step(); await flush(); await tell(true); } else { next = performance.now(); tell(true); }
    wind();
    return buttons();
  }));
  then(async () => {
    values = (await blockbrush.panel.show({
      title: "Redstone tester",
      fields: [
        { id: "how", kind: "note", text: "Click a lever, button, door, pressure plate, target or note block to use it, a string to walk through it, or an observer to set it off. Any other block tells you its signal." },
        { id: "what", kind: "choice", label: "Run", value: "all", options: [{ value: "all", label: "The whole build" }, { value: "picked", label: "What's selected" }] },
        { id: "speed", kind: "choice", label: "Speed", value: "1", options: SPEEDS.map(([value, label]) => ({ value, label })) },
        { id: "status", kind: "note", text: "Reading the build." },
        { id: "here", kind: "list", label: "The block you clicked", rows: [], hidden: true },
        { id: "time", kind: "slider", label: "Time of day in hours", min: 0, max: 23.9, step: 0.1, value: 12, live: true, hidden: true },
        { id: "weather", kind: "choice", label: "Weather", value: "clear", options: [{ value: "clear", label: "Clear" }, { value: "rain", label: "Rain" }, { value: "thunder", label: "Thunder" }], hidden: true },
        { id: "sky", kind: "note", text: "A daylight detector looks at the sky once a second. Click one to invert it.", hidden: true },
        { id: "ears", kind: "note", text: "A sculk sensor hears levers, doors, pistons, breaking blocks and more. Wool in the way keeps the sound out. Footsteps aren't run.", hidden: true },
        { id: "off", kind: "list", label: "Not run here", rows: [], hidden: true }
      ],
      buttons: three()
    })).values;
    day = ofHours(values.time); weather = values.weather;
    await begin();
    await blockbrush.pick.start({ hint: "click a lever, button or door" });
  });
}

// ==================== facts.js ====================
const FACTS = (() => { const module = { exports: {} }, require = () => null;
// What the real game says about every block state: written by make-facts.js from the running server, read here.
//
// facts.json:
//   { version: "26.4.1",
//     keys: ["conductor", "sturdy", "center", "rigid", "source", "air", "solid", "fluid", "analog", "instrument", "firm", "replace", "drops", "push", "shape", "light"],
//     kinds: [[1, 63, 63, 63, 0, 0, 1, 0], ...],   every different set of facts once, in the order of keys
//     blocks: { name: { p, d, by, f } },           name without "minecraft:"
//     stacks: { item: n } }                        every item, with how many of it one slot holds
//     items: { songs: { disc: [signal, ticks] }, compost: { item: which chance }, makes: { furnace: { item: [made, how many, ticks, experience] }, ... },
//              burns: { furnace: [[ticks, times faster, what's left of it or null, [items...]]...], ... }, lectern_books: [items...], jukebox_containers: [blocks...]... }
//     shapes: [[[x0, y0, z0, x1, y1, z1]...]...] }  every different set of boxes, in sixteenths of a block
//     veils: [null, [[[a0, b0, a1, b1]...] x 6]...] }  what a block that isn't whole covers of its six sides, for light: x z on the lower
//              and upper side, x y on the north and south, z y on the west and east, in sixteenths
//   p   { prop: [values...] }: the block's properties, names alphabetical, values in the game's order; left out when it has none
//   d   [values...]: the default state's value of each property, in p's order
//   f   a number: every state has kinds[f]; or, with by, a flat table of kind numbers
//   by  the properties the facts depend on; f[i] for the state whose values are v, i counted in mixed radix over by in its
//       order (the first property slowest, each value's place in its list in p as its digit)
// The facts, as the game answers them for the state alone (an empty world, at 0 0 0):
//   conductor  isRedstoneConductor, 0/1
//   sturdy     isFaceSturdy with SupportType.FULL, a mask over the six sides: down 1, up 2, north 4, south 8, west 16, east 32
//   center     the same for SupportType.CENTER
//   rigid      the same for SupportType.RIGID
//   source     isSignalSource, 0/1
//   air        isAir, 0/1;  solid  isSolidRender, 0/1;  fluid  1 when its fluid state isn't empty
//   analog     hasAnalogOutputSignal, 0/1: a comparator reads it
//   instrument the note block instrument it gives, by the game's name ("harp", "basedrum", "zombie"...)
//   firm       isSolid, 0/1: the game's older idea of solid (glass and slabs count); a cake stands only on one
//   replace    canBeReplaced, 0/1: a block put there takes its place (air, short grass...)
//   drops      how many stacks it drops when a change breaks it, -1 when that's left to chance or needs its block entity
//   push       what a piston does with it: 0 moves it, 1 only pushes it, 2 breaks it, 3 can't move it, 4 as 0;
//              plus 8 when nothing can break it, plus 16 when it has a block entity (neither moves)
//   shape      what things bump into, as its place in shapes
//   light      how many levels of light it takes (0, 1 or 15), plus 16 times its place in veils
//
// require("./facts") reads facts.json itself; elsewhere (a web worker) call use(json) first with the parsed file.
let D = null;
function use(json) { D = json; }
function data() { if (!D) use(require("./facts.json")); return D; }
function block(name) {
  const b = data().blocks[name];
  if (!b) throw new Error(`unknown block "${name}"`);
  return b;
}
function props(name) { const p = block(name).p || {}; return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.slice()])); }
function defaults(name) { const b = block(name), p = b.p || {}; return Object.fromEntries(Object.keys(p).map((k, i) => [k, b.d[i]])); }
// "minecraft:repeater[facing=west]" → { name: "repeater", props: { delay: "1", facing: "west", ... } }
function parse(s) {
  const m = /^\s*(?:minecraft:)?([a-z0-9_./-]+)\s*(?:\[([^\]]*)\])?\s*$/.exec(String(s));
  if (!m) throw new Error(`can't read the block state "${s}"`);
  const name = m[1], b = block(name), p = b.p || {}, out = defaults(name);
  if (m[2] && m[2].trim()) for (const part of m[2].split(",")) {
    const kv = /^\s*([a-z0-9_]+)\s*=\s*([a-z0-9_]+)\s*$/.exec(part);
    if (!kv) throw new Error(`can't read "${part}" in "${s}"`);
    if (!p[kv[1]]) throw new Error(`${name} has no property "${kv[1]}" (in "${s}")`);
    if (!p[kv[1]].includes(kv[2])) throw new Error(`${name}'s ${kv[1]} can't be "${kv[2]}" (it can be ${p[kv[1]].join(", ")})`);
    out[kv[1]] = kv[2];
  }
  return { name, props: out };
}
// the canonical string, as the lab's all() gives it
function str(name, p = {}) {
  if (typeof name === "object") ({ name, props: p } = name);
  const full = { ...defaults(name), ...p }, keys = Object.keys(block(name).p || {});
  return keys.length ? `${name}[${keys.map(k => k + "=" + full[k]).join(",")}]` : name;
}
function canon(s) { return str(parse(s)); }
function facts(name, p = {}) {
  if (typeof name === "object") ({ name, props: p } = name);
  const d = data(), b = block(name);
  let k = b.f;
  if (b.by) {
    const full = { ...defaults(name), ...p }; let i = 0;
    for (const q of b.by) { const vs = b.p[q], at = vs.indexOf(full[q]); if (at < 0) throw new Error(`${name}'s ${q} can't be "${full[q]}"`); i = i * vs.length + at; }
    k = b.f[i];
  }
  return Object.fromEntries(d.keys.map((key, i) => [key, d.kinds[k][i]]));
}
// what a dispenser does with an item: the game's list of behaviours for it, tried in turn
function dispense(item) { const d = data(); return d.lists[d.dispense[item] || ""] || []; }
function names() { return Object.keys(data().blocks); }
// how many of an item one slot holds; throws for an item the game hasn't got
function stack(item) {
  const n = String(item).replace(/^minecraft:/, ""), s = data().stacks || {};
  if (!Object.prototype.hasOwnProperty.call(s, n)) throw new Error(`unknown item "${item}"`);
  return s[n];
}
const isItem = n => Object.prototype.hasOwnProperty.call(data().stacks, n);
// is an item or block one of a kind ("bookshelf_books", "cooking_fuel"...); a disc's song, [signal, ticks]; an item's composting chance
let sets = null;
function is(what, name) { const d = data(); if (!sets || sets.d !== d) sets = { d, by: {} }; return (sets.by[what] || (sets.by[what] = new Set(d.items[what] || []))).has(name); }
const song = item => data().items.songs[item] || null, compost = item => data().items.compost[item] || null;
// what a furnace, blast furnace or smoker makes of an item: { id, n, time, xp }, null for nothing
const cooks = (kind, item) => { const m = data().items.makes[kind]; if (!Object.prototype.hasOwnProperty.call(m, item)) return null; const [id, n, time, xp] = m[item]; return { id, n, time, xp }; };
// how an item burns in it: { ticks, speed, left } (left: what stays behind of it, or null), null when it doesn't
let fuels = null;
function burns(kind, item) {
  const d = data();
  if (!fuels || fuels.d !== d) {
    fuels = { d, by: {} };
    for (const k in d.items.burns) { const m = fuels.by[k] = new Map(); for (const [ticks, speed, left, items] of d.items.burns[k]) for (const i of items) m.set(i, { ticks, speed, left }); }
  }
  return fuels.by[kind].get(item) || null;
}
// the boxes of a shape by its number, in blocks
let boxes = null;
function shape(i) { const d = data(); if (!boxes || boxes.d !== d) { boxes = d.shapes.map(l => l.map(b => b.map(v => v / 16))); boxes.d = d; } return boxes[i]; }
// what a block's sides keep the light from passing, by the number of its veil: six masks of 256 bits, null for none
let masks = null;
function veil(i) {
  const d = data();
  if (!masks || masks.d !== d) { masks = d.veils.map(v => v && v.map(rects => { let m = 0n; for (const [a0, b0, a1, b1] of rects) for (let a = a0; a < a1; a++) for (let b = b0; b < b1; b++) m |= 1n << BigInt(a * 16 + b); return m; })); masks.d = d; }
  return masks[i];
}
module.exports = { use, shape, veil, is, song, compost, cooks, burns, parse, str, canon, facts, props, defaults, names, isItem, stack, dispense, has: n => !!data().blocks[n] };
return module.exports; })();

// ==================== core.js ====================
const CORE = (() => { const module = { exports: {} }, require = () => FACTS;
// Redstone as Minecraft Java 26.4 runs it, as plain JavaScript: no page, no game. A circuit goes in as blocks, clicks and
// ticks go in, and every block comes out as the game would have it after every tick, in the game's own order of updates.
//   const sim = require("./core").open();
//   sim.load([[x, y, z, "lever[face=floor]"], ...], "raw" | "wake");  sim.use(x, y, z);  sim.put(x, y, z, state);
//   sim.tick(n) → [{ waiting, changed: [[x, y, z, state]...] }...], one per tick;  sim.all() → every block that isn't air
//   sim.fill(x, y, z, [[slot, item, count]...]) puts what a container holds, as it is: nothing hears of it ("stick#1" is a stick
// that only stacks with others of the same number, named or enchanted say; [3, "shut", 1] a crafter's shut slot)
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
// (`sim.sky(time, "clear" | "rain" | "thunder", slow)`: noon and clear unless told; time goes on with the ticks). Sculk sensors, calibrated ones too, hear what the game sends round, wool keeping them from it
// (see "sculk sensors"; `w.noise()` gives all there was to hear), but nobody's steps, as nobody walks here. Not run there: chance (anvils cracking, geysers over magma, lava setting fire).
// Dispensers fire what's run without entities (see "droppers and dispensers"); thrown items aren't followed, nor what a
// piston breaks (`w.unrun` keeps where it lay). Item frames, which share a place with what stands there: read through their
// block, turned, falling when they can't stay (see "item frames"). Lecterns, jukeboxes (songs ending, a chest's discs), chiseled
// bookshelves, shelves (joined rows too), decorated pots, copper chests, crafters, furnaces, brewing stands and composters as
// containers: filled, emptied, read; furnaces, blast furnaces and smokers cook. Not run: crafting and brewing themselves (`w.unmade`
// keeps where one would have started: from there on the game goes another way), other entities a piston would push, dispensers making entities or
// fire (`w.unrun` keeps where). A comparator reads 0 from what the core has nothing for: a detector rail (its carts aren't run),
// command blocks, creaking hearts. Anything else stands there and does nothing.
// Droppers pick a slot by chance, from the game's own random numbers: they start again from `seed` + the tick's number at
// every tick (the lab does the same to the game), and doors, trapdoors and fence gates draw one when they open or shut.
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
    this.time = 0; this.turn = 0; this.waiting = []; this.booked = new Set(); this.dueNow = new Set();
    this.toggles = []; this.out = new Map();
    this.stack = []; this.added = []; this.count = 0;
    this.wireOn = true;
    this.be = new Map(); this.tickers = []; this.pending = []; this.extras = new Set(); this.seenMore = new Map();
    this.rand = new JavaRandom(0); this.unrun = new Set(); this.unmade = new Set();
    this.events = []; this.asked = new Set(); this.handling = false;
    this.frames = []; this.seenFrames = new Map(); this.turning = false;
    this.falling = []; this.fell = 0; this.flows = [];
    this.ears = []; this.told = null;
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
  put(x, y, z, s, items) { if (isFrame(s)) this.hang(x, y, z, s, items); else this.set(x, y, z, this.T.of(s), TELLS | SHOWS); }
  // how: only for what has more than one use, as text (see each block's `use`); "north" or "north:stone" is the frame facing north
  use(x, y, z, how) {
    if (how !== undefined && String(how).split(":")[0] in DIR) { frameUse(this, x, y, z, ...String(how).split(":")); return; }
    const s = this.get(x, y, z);
    if (!s.kind.use) throw new Error("can't use " + s.key);
    s.kind.use(this, s, x, y, z, how);
  }
  // the time of day, 0 to 23999, and "clear", "rain" or "thunder"; slow: rain and thunder take five seconds to come and go, as in the game
  sky(time, weather = "clear", slow = false) {
    this.day = time; this.raining = weather !== "clear"; this.thundering = weather === "thunder";
    if (!slow) { this.rain = +this.raining; this.thunder = +this.thundering; }
  }
  tick(n = 1) {
    const out = [];
    for (let i = 0; i < n; i++) { this.step(); out.push({ waiting: this.waiting.length, changed: this.changed(), falling: this.flying(), noise: this.told ? this.noise() : [] }); }
    return out;
  }
  // the blocks in the air right now, [x, y, z, state, speed x, y, z, number]: x and z of its middle, y of its underside; the number stays its own
  flying() { return this.falling.map(e => [e.x, e.y, e.z, e.s.key, e.vx, e.vy, e.vz, e.id]); }
  // where something wasn't run: items thrown or dropped, dispensers doing what makes an entity...
  // (`w.unmade`: where crafting or brewing would have started, which isn't run either)
  lost() { return [...this.unrun].map(unK); }
  unmadeAt() { return [...this.unmade].map(unK); }
  moreAt(x, y, z) { return this.more(K(x, y, z)); }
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
    this.frames.push({ x, y, z, name: m[1], dir: DIR[facing], turn: +(p.rotation || 0) % 8, item: t, since: 0, dead: false });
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
      const f = { x, y, z, k, name: s.name, kind: s.kind, items: new Array(s.kind.slots || 0).fill(null), dead: false, ...(s.kind.entity ? s.kind.entity() : null) };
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
    if (other && had && old.kind.leaves) old.kind.leaves(this, x, y, z, had);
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
  // A block broken by a shape change drops what it holds first, unless told not to: each stack thrown takes three of the
  // level's random numbers. The item itself isn't run (a hopper under it could take it), so `unrun` notes where.
  breakAt(x, y, z, depth, drop, quiet) {
    const s = this.get(x, y, z); if (s.air) return false;
    if (drop && s.drops) { this.unrun.add(K(x, y, z)); for (let k = 0; k < 3 * Math.max(0, s.drops); k++) this.rand.nextDouble(); }
    const went = this.set(x, y, z, fluidBlock(this, fluidOf(s)), TELLS | SHOWS, depth);
    if (went && !quiet) this.sound("block_destroy", x, y, z, s);
    return went;
  }

  // ----- what sculk sensors hear -----
  // Something that can be heard, at a block (s: the state it's about, when the game says) or at a point of its own.
  sound(what, x, y, z, s) { if (this.told || this.ears.length) this.soundAt(what, x + 0.5, y + 0.5, z + 0.5, s); }
  soundAt(what, x, y, z, s) {
    if (this.told) this.told.push([what, x, y, z, s ? s.key : "-"]);
    if (!this.ears.length) return;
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
    const s = this.get(u.x, u.y, u.z);
    if (u.flags & NOT_WIRES && s.wire) return false;
    if (s.p.waterlogged === "true") this.flow(u.x, u.y, u.z, false);
    const to = s.kind.shape ? s.kind.shape(this, s, u.x, u.y, u.z, u.dir, u.nx, u.ny, u.nz, u.ns) : s;
    if (to !== s) { if (to.air) this.breakAt(u.x, u.y, u.z, u.depth, !(u.flags & NO_DROPS)); else this.set(u.x, u.y, u.z, to, u.flags & ~NO_DROPS, u.depth); }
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
    this.time++; this.handling = true;
    this.rand.setSeed(this.seed + this.time - 1);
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
    // then the block events, those asked for while they run too
    for (let n = 0; this.events.length && n < CHAIN_MAX; n++) {
      const e = this.events.shift(); this.asked.delete(e.id);
      const s = this.get(e.x, e.y, e.z);
      if (s.name === e.block && s.kind.event) s.kind.event(this, s, e.x, e.y, e.z, e.a, e.b);
    }
    this.handling = false;
    // then the entities: item frames and falling blocks are run
    if (this.frames.length) { for (const f of [...this.frames]) if (!f.dead) frameTick(this, f); this.frames = this.frames.filter(f => !f.dead); }
    if (this.falling.length) { for (const e of [...this.falling]) if (!e.dead) fallTick(this, e); this.falling = this.falling.filter(e => !e.dead); }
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
// equal ones stack. bare: the kind alone; plain: with the #.
const bare = id => String(id).replace(/^minecraft:|#.*$/g, ""), plain = id => String(id).replace(/^minecraft:/, "");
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
  if (empty(here)) { to.set(i, t); t = null; moved = true; }
  else if (here.n <= stackOf(F, here.id) && here.id === t.id) {
    const k = Math.min(t.n, stackOf(F, t.id) - here.n);
    t.n -= k; here.n += k; moved = k > 0;
  }
  if (moved) {
    const h = to.hopper;
    // a hopper that was empty waits before passing it on: one tick less when the hopper it came from has already had its turn
    if (wasEmpty && h && !(h.cooldown > 8)) h.cooldown = 8 - (from.hopper && h.ticked >= from.hopper.ticked ? 1 : 0);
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
  if (!s.v.enabled) return;
  let moved = false;
  if (!f.c.isEmpty()) moved = hopperPush(w, f, s);
  if (!f.items.every(t => !empty(t) && t.n === stackOf(F, t.id))) moved = hopperPull(w, f) || moved;
  if (moved) { f.cooldown = 8; f.c.changed(); }
}
function hopperPush(w, f, s) {
  const F = w.T.F, d = DIR[s.p.facing], to = w.containerAt(f.x + DX[d], f.y + DY[d], f.z + DZ[d]);
  if (!to || full(F, to, slotsOf(to, OPP[d]))) return false;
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
  if (!from) return false;
  for (const i of slotsOf(from, D)) {
    const t = from.get(i);
    if (empty(t) || from.canGive && !from.canGive(f.c, i, t, D)) continue;
    const had = t.n, left = addItem(F, from, f.c, from.remove(i, 1), -1);
    if (!left) { from.changed(); return true; }
    t.n = had;
    if (had === 1) from.set(i, t);
  }
  return false;
}
const hopper = {
  settles: true,
  slots: 5, turn: hopperTick, entity: () => ({ hopper: true, cooldown: -1, ticked: -1 }),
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
// happens. Run: throwing it into the open (the item is gone, not followed), charging a respawn anchor, a bottle filled at a full
// beehive, placing a shulker box, honeycomb waxing copper, lighting a candle or candle cake. Anything that would meet an entity
// finds none. What makes an entity, a fluid or fire, or uses shears, isn't run: `unrun` notes where, and nothing changes.
function randomSlot(w, f) {
  let at = -1, n = 1;
  for (let i = 0; i < f.items.length; i++) if (!empty(f.items[i]) && w.rand.nextInt(n++) === 0) at = i;
  return at;
}
// a throw: its item leaves and isn't followed, but takes seven doubles from the level's random numbers
const thrown = (w, x, y, z) => { w.unrun.add(K(x, y, z)); for (let k = 0; k < 7; k++) w.rand.nextDouble(); };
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
  if (t.n > 0) thrown(w, x, y, z);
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
  drop_item(w, f, d, x, y, z, t) { t.n--; thrown(w, x, y, z); return OK(t); },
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
    if (w.falling.some(e => !e.dead && meet(box(e.x, e.y, e.z), [ax, ay, az, ax + 1, ay + 1, az + 1]))) return FAIL;   // something falling is in the way
    const s = w.T.of(bare(t.id)), face = w.get(ax, ay - 1, az).air ? d : U;
    w.set(ax, ay, az, s.p.facing ? w.T.with(s, "facing", SIDE[face]) : s, TELLS | SHOWS | 8);
    w.sound("block_place", ax, ay, az, w.get(ax, ay, az));
    if (/#/.test(t.id)) w.unrun.add(K(x, y, z));   // (what's in a box isn't known, only that there's more to it)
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
  slots: 9,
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
      if (!to) { f.c.set(i, { id: t.id, n: t.n - 1 }); thrown(w, x, y, z); return; }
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
const store = (slots, more) => ({ slots, gone: (w, s, x, y, z) => w.outputs(x, y, z, s.name), ...more });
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
    const played = f.song; f.items[0] = null; f.song = null;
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
    jukeSet(w, f, null);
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
    ...boxOf(w, f),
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
// what a block held is thrown out as it goes: where it falls isn't run, but it takes the level's random numbers
function spill(w, x, y, z, f) {
  for (const t of f.items) {
    if (empty(t)) continue;
    w.unrun.add(f.k);
    for (let k = 0; k < 3; k++) w.rand.nextDouble();
    for (let n = t.n; n > 0;) { n -= w.rand.nextInt(21) + 10; for (let k = 0; k < 6; k++) w.rand.nextDouble(); }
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
// Nine slots, and a comparator counts those that hold something or are shut. A signal asks for one crafting four ticks later.
// Crafting itself isn't run (`w.unmade` keeps where one with things in it was asked to): with a recipe in it, the game goes on
// differently from there.
const crafter = {
  slots: 9, leaves: spill, entity: () => ({ off: new Array(9).fill(false) }),
  box(w, f) {
    const c = boxOf(w, f);
    return {
      ...c,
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
  tick(w, s, x, y, z) { const e = w.be.get(K(x, y, z)); if (e && !e.c.isEmpty()) w.unmade.add(e.k); },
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
      while (left > 0) { left -= ORBS.find(v => left >= v); w.rand.nextInt(40); }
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
// piston moves knocks down at once any frame in its way. What falls isn't followed.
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
  w.unrun.add(K(f.x, f.y, f.z));
  if (hit) w.soundAt("entity_die", ...frameMiddle(f));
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
  if (f.since++ < 100) return;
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
    if (s.drops) w.unrun.add(p[3]);
    w.set(p[0], p[1], p[2], w.AIR, SHOWS | KNOWN_SHAPE); was.push(s);
    w.sound("block_destroy", p[0], p[1], p[2], s);
  }
  for (let j = push.length - 1; j >= 0; j--) {
    const p = push[j], s = w.get(p[0], p[1], p[2]), qx = p[0] + DX[md], qy = p[1] + DY[md], qz = p[2] + DZ[md];
    left.delete(K(qx, qy, qz));
    w.set(qx, qy, qz, moving, MOVED);
    w.mover(qx, qy, qz, { moved: states[j], dir: facing, extending, source: false });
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
  for (const o of [...w.frames]) if (!o.dead && ahead.some(b => meet(b, frameBox(o)))) frameFalls(w, o, true);
  if (w.falling.length) moverPushes(w, f, md, step, s, ahead, at);
}
// a moving piston's turn among the block entities: half a block a tick, and at the third tick the block it carried
function moverTick(w, f) {
  f.lastTicked = w.time; f.progressO = f.progress;
  if (f.progressO < 1) { if (w.frames.length || w.falling.length) moverKnocks(w, f); f.progress = Math.min(1, f.progress + 0.5); return; }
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
  const dist = Math.fround(Math.sqrt((x - f.x - 0.5) ** 2 + (y - f.y - 0.5) ** 2 + (z - f.z - 0.5) ** 2)), c = f.next;
  if (c && (c.at !== w.time || dist > c.dist || dist === c.dist && n <= c.n)) return;
  f.next = { n, dist, at: w.time, blocks: Math.fround(Math.sqrt((sx - f.x) ** 2 + (sy - f.y) ** 2 + (sz - f.z) ** 2)) };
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
  for (const d of ALL) { const n = w.get(x + DX[d], y + DY[d], z + DZ[d]); if (n.name === "amethyst_block") w.sound("resonate_" + v.n, x + DX[d], y + DY[d], z + DZ[d], n); }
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
      if (level === 8) { to(0); done = true; return; }
      const how = !empty(held) && w.T.F.compost(bare(held.id));
      if (!how) return;
      done = true; held = null;
      if (level > 0 && how !== "always_add_one" && w.rand.nextInt(100) >= ROTS[how]) return;
      to(level + 1);
      if (level === 6) w.later(x, y, z, s.name, 20);
    };
    return {
      size: level === 7 ? 0 : 1, hopper: null, changed, isEmpty: () => empty(held), get: () => held,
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
function plateSet(w, s, x, y, z, on) {
  w.set(x, y, z, s.v.power === undefined ? w.T.with(s, "powered", !!on) : w.T.with(s, "power", +on), SHOWS);
  w.tellAround(x, y, z, s.name); w.tellAround(x, y - 1, z, s.name);
  if (!on || !plateGives(s)) w.sound(on ? "block_activate" : "block_deactivate", x, y, z);
}
// what lies on it: a wooden one takes a fallen block for a step, a weighted one counts them, one of stone only knows the living
const PLATE_AREA = [0.0625, 0, 0.0625, 0.9375, 0.25, 0.9375];
function plateLoad(w, s, x, y, z) {
  if (/(stone|blackstone)_pressure_plate$/.test(s.name) || !w.falling.length) return 0;
  const n = fallenIn(w, PLATE_AREA, x, y, z);
  return !n || s.v.power === undefined ? n && 15 : Math.ceil(Math.min(n, /^heavy/.test(s.name) ? 150 : 15) / (/^heavy/.test(s.name) ? 150 : 15) * 15);
}
function plateLook(w, s, x, y, z) {
  const n = plateLoad(w, s, x, y, z);
  if (n !== plateGives(s)) plateSet(w, s, x, y, z, n);
  if (n) w.later(x, y, z, s.name, s.v.power === undefined ? 20 : 10);
}
const plate = {
  power: (w, s) => plateGives(s),
  strong: (w, s, x, y, z, d) => d === U ? plateGives(s) : 0,
  use(w, s, x, y, z) { if (plateGives(s)) return; plateSet(w, s, x, y, z, true); w.later(x, y, z, s.name, s.v.power === undefined ? 20 : 10); },
  tick(w, s, x, y, z) { if (plateGives(s)) plateLook(w, s, x, y, z); },
  inside(w, s, x, y, z) { if (!plateGives(s)) plateLook(w, s, x, y, z); },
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
// bubble columns and geysers, and where it comes to rest it's a block again, or an item when something else stands there (`unrun`
// keeps where, items aren't run). Anvils never crack here: in the game that's left to chance.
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
const box = (x, y, z) => [x - HALF_WIDE, y, z - HALF_WIDE, x + HALF_WIDE, y + HIGH, z + HALF_WIDE];

function letFall(w, s, x, y, z) {
  w.set(x, y, z, fluidBlock(w, fluidOf(s)), TELLS | SHOWS);
  if (s.p.waterlogged === "true") s = w.T.with(s, "waterlogged", false);
  w.falling.push({ id: ++w.fell, s, x: x + 0.5, y, z: z + 0.5, vx: 0, vy: 0, vz: 0, ox: x + 0.5, oy: y, oz: z + 0.5, time: 0, ground: false, under: null, stuck: null, drop: 0, moves: [], pushed: null, dead: false });
}

// what a block is to something that falls, within its own place; pushing: the way a piston is moving it just now
const FULL = [[0, 0, 0, 1, 1, 1]], SUNK = [[0, 0, 0, 1, Math.fround(0.9), 1]], TOP = [[0, 0.875, 0, 1, 1, 1]], FOOT = [[0, 0, 0, 1, 0.125, 1]];
function boxesFor(w, s, x, y, z, e, pushing) {
  if (s.moving) return moverBoxes(w, x, y, z, pushing);
  if (s.name === "scaffolding") return e.y > y + 1 - NEAR ? TOP : s.v.distance && s.v.bottom && e.y > y - NEAR ? FOOT : [];
  return s.name === "powder_snow" ? e.drop > 2.5 ? SUNK : FULL : s.boxes;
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
    const b = box(e.x + m[0], e.y, e.z + m[2]); b[4] = b[1]; b[1] -= 1e-6;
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
const BOUNCE = s => s.name === "slime_block" ? 1 : /_bed$/.test(s.name) ? 0.75 : 0, SLOW = s => s.name === "soul_sand" || s.name === "honey_block" ? Math.fround(0.4) : 1;
function goes(w, e, m, pushing = -1) {
  if (e.stuck) { if (pushing < 0) m = m.map((v, i) => v * e.stuck[i]); e.stuck = null; e.vx = e.vy = e.vz = 0; }
  const b = box(e.x, e.y, e.z), got = m[0] || m[1] || m[2] ? bumps(m, b, solids(w, stretched(b, m), e, pushing)) : m;
  const long = got[0] ** 2 + got[1] ** 2 + got[2] ** 2;
  if (long > EDGE || m[0] ** 2 + m[1] ** 2 + m[2] ** 2 - long < EDGE) {
    const from = [e.x, e.y, e.z];
    e.x += got[0]; e.y += got[1]; e.z += got[2];
    if (pushing < 0) e.moves.push([from, [e.x, e.y, e.z]]);
  }
  const hitX = Math.abs(m[0] - got[0]) >= NEAR, hitZ = Math.abs(m[2] - got[2]) >= NEAR, hitY = m[1] !== got[1];
  e.ground = hitY && m[1] < 0;
  if (e.ground) { e.under = standsOn(w, e, got); e.hangs = !e.under; } else { e.hangs = false; e.under = null; }
  if (hitX) e.vx = 0;
  if (hitZ) e.vz = 0;
  if (hitY) {
    const s = w.get(...below(w, e, Math.fround(0.2))), v = e.vy;
    const up = !e.ground ? 0 : -v <= 0.04 || s.name === "honey_block" ? 0 : BOUNCE(s);
    if (up > 0) { const part = got[1] / v; e.vy = (part * 0.04 - v) * (1 + part * (DRAG - 1)) * up; w.soundAt("bounce", e.x, e.y, e.z); } else e.vy = 0;
  }
  const at = w.get(Math.floor(e.x), Math.floor(e.y), Math.floor(e.z)); let slow = SLOW(at);
  if (slow === 1 && at.name !== "water" && at.name !== "bubble_column") slow = SLOW(w.get(...below(w, e, Math.fround(0.500001))));
  e.vx *= slow; e.vz *= slow;
}
// what the blocks it's in or came through do to it, each of them once
function inWater(w, s, x, y, z, b) {
  const f = fluidOf(s), over = fluidOf(w.get(x, y + 1, z));
  return !!f && !f.lava && meet(b, [x, y, z, x + 1, y + (over && !over.lava ? 1 : Math.fround(f.amount / 9)), z + 1]);
}
function feels(w, e, moves) {
  const on = below(w, e, Math.fround(0.2));
  if (e.ground) { const s = w.get(...on), v = Math.abs(e.vy); if (s.name === "slime_block" && v < 0.1) { e.vx *= 0.4 + v * 0.2; e.vz *= 0.4 + v * 0.2; } }
  const seen = new Set();
  const look = (from, to) => {
    const m = to.map((v, i) => v - from[i]), end = box(...to).map((v, i) => i < 3 ? v + NEAR : v - NEAR), far = Math.hypot(...m) > 0.9999900000002526, a = m[1] ? 1 : m[0] ? 0 : 2;
    const all = stretched(end, m.map(v => -v)), lo = all.slice(0, 3).map(Math.floor), hi = all.slice(3).map(Math.floor), down = m[a] < 0;
    for (let i = 0; i <= hi[a] - lo[a]; i++) {
      const c = [0, 0, 0], p = (a + 1) % 3, q = (a + 2) % 3; c[a] = down ? hi[a] - i : lo[a] + i;
      for (c[q] = lo[q]; c[q] <= hi[q]; c[q]++) for (c[p] = lo[p]; c[p] <= hi[p]; c[p]++) {
        const k = K(...c), s = w.get(...c); if (!e.wet && s.fluid) e.wet = inWater(w, s, ...c, all);
        if (seen.has(k) || !s.kind.inside || e.dead) continue;
        if (s.kind.insideOf && !s.kind.insideOf(s).some(b => meet(shifted(b, ...c), all))) continue;
        seen.add(k); s.kind.inside(w, s, ...c, e, far || meet(end, shifted(FULL[0], ...c)));
      }
    }
  };
  for (const [from, to] of moves) {
    let at = from; const m = to.map((v, i) => v - from[i]);
    if (!m[0] && !m[1] && !m[2]) { look(from, to); continue; }
    for (const a of axesOf(m)) if (m[a]) { const next = at.slice(); next[a] += m[a]; look(at, next); at = next; }
  }
  // how far it has dropped since it last stood or was held up: after 2.5 blocks powder snow gives a little
  const dy = moves.reduce((n, [from, to]) => n + (to[1] - from[1]), 0);
  if (dy < 0) e.drop -= dy;
  if (e.wet) e.drop = 0;   // (once it has been in water its fall never counts again)
  if (e.ground) { if (e.drop > 0) w.soundAt("hit_ground", e.x, e.y, e.z, w.get(...(e.under || on))); e.drop = 0; }
}
// pushed by a piston; no more than half a block one way within a tick
function pushedBy(w, e, d, by) {
  const a = d < 2 ? 1 : d < 4 ? 2 : 0, from = [e.x, e.y, e.z], m = [0, 0, 0];
  if (!e.pushed || e.pushed.time !== w.time) e.pushed = { time: w.time, by: [0, 0, 0] };
  by *= DX[d] + DY[d] + DZ[d];
  if (by * by > EDGE) { const was = e.pushed.by[a], to = Math.max(-0.51, Math.min(0.51, was + by)); e.pushed.by[a] = to; by = to - was; if (Math.abs(by) <= NEAR) return feels(w, e, [[from, from]]); }
  m[a] = by;
  goes(w, e, m, d);
  feels(w, e, [[from, [e.x, e.y, e.z]]]);
}
// a moving piston's half block: what's in its way goes along; slime throws it, honey carries what stands on it
const depthIn = (a, d, b) => { const i = d < 2 ? 1 : d < 4 ? 2 : 0; return DX[d] + DY[d] + DZ[d] > 0 ? a[i + 3] - b[i] : b[i + 3] - a[i]; };
function moverPushes(w, f, d, step, s, ahead, at) {
  const own = [f.x + DX[f.dir] * at, f.y + DY[f.dir] * at, f.z + DZ[f.dir] * at];
  if (s.boxes.length) {
    const round = s.boxes.map(b => shifted(b, ...own)).reduce((a, b) => a.map((v, i) => i < 3 ? Math.min(v, b[i]) : Math.max(v, b[i])));
    const whole = round.slice(), n = [DX[d], DY[d], DZ[d]]; for (let i = 0; i < 3; i++) if (n[i] > 0) whole[i + 3] += step; else if (n[i] < 0) whole[i] -= step;
    for (const e of w.falling.filter(e => !e.dead && meet(box(e.x, e.y, e.z), whole))) {
      if (f.moved.name === "slime_block") { if (DX[d]) e.vx = DX[d]; else if (DY[d]) e.vy = DY[d]; else e.vz = DZ[d]; }
      let by = 0; const b = box(e.x, e.y, e.z);
      for (const a of ahead) if (meet(a, b)) { by = Math.max(by, depthIn(a, d, b)); if (by >= step) break; }
      if (by <= 0) continue;
      pushedBy(w, e, d, Math.min(by, step) + 0.01);
      if (!f.extending && f.source) {
        // drawn back into the piston's own place, it's put out again
        const o = OPP[d], cell = shifted(FULL[0], f.x, f.y, f.z), now = box(e.x, e.y, e.z);
        if (!meet(now, cell)) continue;
        const both = now.map((v, i) => i < 3 ? Math.max(v, cell[i]) : Math.min(v, cell[i])), out = depthIn(cell, o, now) + 0.01;
        if (Math.abs(out - depthIn(cell, o, both) - 0.01) < 0.01) pushedBy(w, e, o, Math.min(out, step) + 0.01);
      }
    }
  }
  if (f.moved.name === "honey_block" && d > 1) {
    const top = f.moved.boxes.reduce((a, b) => Math.max(a, b[4]), 0), a = shifted([0, top, 0, 1, 1.5000010000000001, 1], ...own);
    for (const e of w.falling.filter(e => !e.dead && meet(box(e.x, e.y, e.z), a) && e.ground &&
      (e.under && K(...e.under) === f.k || e.x >= a[0] && e.x <= a[3] && e.z >= a[2] && e.z <= a[5]))) pushedBy(w, e, d, step);
  }
}

// how many falling blocks reach into an area of a block's place
const fallenIn = (w, a, x, y, z) => { let n = 0; if (w.falling.length) { const b = shifted(a, x, y, z); for (const e of w.falling) if (!e.dead && meet(box(e.x, e.y, e.z), b)) n++; } return n; };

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
      } else w.unrun.add(K(x, y, z));
      return;
    }
  } else if (e.time > 600 || e.time > 100 && y < -2000) { e.dead = true; w.unrun.add(K(x, y, z)); return; }
  e.vx *= DRAG; e.vy *= DRAG; e.vz *= DRAG;
}
const waits = s => s.name === "dragon_egg" ? 5 : 2;
const falls = {
  placed(w, s, x, y, z) { w.later(x, y, z, s.name, waits(s)); },
  shape(w, s, x, y, z) { if (isPowder(s) && powderSets(w, x, y, z)) return concreteOf(w, s); w.later(x, y, z, s.name, waits(s)); return s; },
  tick(w, s, x, y, z) { if (isFree(w, x, y - 1, z)) letFall(w, s, x, y, z); },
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
  insideOf: s => s.boxes,
  inside(w, s, x, y, z, e) {
    const v = e.vy / DRAG + 0.08, wide = 0.4375 + HALF_WIDE;
    if (e.ground || e.y > y + 0.9375 - EDGE || v >= -0.08 || !(Math.abs(x + 0.5 - e.x) + EDGE > wide || Math.abs(z + 0.5 - e.z) + EDGE > wide)) return;
    if (v < -0.13) { e.vx *= -0.05 / v; e.vz *= -0.05 / v; }
    e.vy = (-0.05 - 0.08) * DRAG; e.drop = 0;
  },
};
const snowdrift = { inside(w, s, x, y, z, e) { e.stuck = [Math.fround(0.9), 1.5, Math.fround(0.9)]; e.drop = 0; } };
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
const isWhole = l => l.length === 1 && FULL[0].every((v, i) => l[0][i] === v);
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
    if (!w.falling.length) return;
    for (;; gas++) {
      if (gas > y + 5) return;
      const s = w.get(x, gas, z), g = fluidIn(s), open = letsGas(w, s, x, gas, z, y);
      if (g.source && !g.lava ? !(s.name === "water" || open) : true) { if (s.air || open) break; return; }
    }
    const deep = gas - y - 1;
    while (tall < 6 * deep && letsGas(w, w.get(x, y + 1 + tall, z), x, y + 1 + tall, z, y)) tall++;
    const a = [x, y + 1, z, x + 1, y + 1 + Math.max(1, tall), z + 1];
    for (const e of w.falling) if (!e.dead && meet(box(e.x, e.y, e.z), a) && e.vy < Math.fround(0.3) + deep * 0.1) e.vy += Math.fround(0.2);
  },
};


const KINDS = {
  snow: snowLayer, torch: standing, soul_torch: standing, copper_torch: standing, moss_carpet: carpet, cobweb, honey_block: honey, powder_snow: snowdrift, bubble_column: bubbles, water: fluidKind, lava: fluidKind, potent_sulfur: geyser,
  ladder, campfire, soul_campfire: campfire, grass_block: snowy, podzol: snowy, mycelium: snowy, mushroom_stem: mushroom, red_mushroom_block: mushroom, brown_mushroom_block: mushroom,
  target, daylight_detector: daylight, sculk_sensor: sensor, calibrated_sculk_sensor: sensor, scaffolding, tripwire: strand, tripwire_hook: hook,
  rail, detector_rail: railKind(), powered_rail: poweredRail, activator_rail: poweredRail,
  ...READS,
  redstone_block: redstoneBlock, lever, redstone_lamp: lamp, redstone_torch: torch, redstone_wall_torch: wallTorch,
  repeater, redstone_wire: dust, comparator, observer, note_block: noteBlock,
  piston: pistonKind(false), sticky_piston: pistonKind(true), piston_head: pistonHead,
  lectern, jukebox, chiseled_bookshelf: bookshelf, decorated_pot: pot, crafter, furnace, blast_furnace: furnace, smoker: furnace, brewing_stand: brewer,
  hopper, dropper: dispenserKind(true), dispenser: dispenserKind(false), chest, trapped_chest: chest, barrel: store(27),
};
const shulker = store(27);
function kindOf(name) {
  return KINDS[name] || (/_button$/.test(name) ? button : /_trapdoor$/.test(name) ? trapdoor : /_door$/.test(name) ? door :
    /_fence_gate$/.test(name) ? gate : /candle_cake$/.test(name) ? candleCake : /copper_golem_statue$/.test(name) ? statue : /copper_bulb$/.test(name) ? bulb : /shulker_box$/.test(name) ? shulker : /copper_chest$/.test(name) ? copperChest : /_shelf$/.test(name) ? shelf :
    /_pressure_plate$/.test(name) ? plate : isPane(name) ? pane : isFence(name) ? fence : /_wall$/.test(name) ? wall : /leaves$/.test(name) ? leaves : /_stairs$/.test(name) ? stairs :
    /_wall_hanging_sign$/.test(name) ? PLAIN : /_hanging_sign$/.test(name) ? hangingSign : /_wall_(sign|banner)$/.test(name) ? wallSign : /_(sign|banner)$/.test(name) ? sign :
    /(^|_)lantern$/.test(name) && name !== "sea_lantern" && name !== "jack_o_lantern" ? lantern : /wall_torch$|amethyst_cluster$|amethyst_bud$|^ice_crystal$/.test(name) ? ladder :
    /^(suspicious_)?(red_)?sand$|gravel$|_concrete_powder$|anvil$|^dragon_egg$/.test(name) ? falls : /_carpet$/.test(name) && name !== "pale_moss_carpet" ? carpet : PLANTS.test(name) ? plant : PLAIN);
}

// facts: what facts.js gives (parse, str, facts); left out, the table beside this file
function open(opts = {}) { const w = new World(opts.facts || require("./facts")); w.seed = opts.seed || 1; return w; }
module.exports = { open, World, hashOrder, skyDark, sunAt, dayLook };
return module.exports; })();

// ==================== facts.json, packed ====================
function unpack({ full, blocksNoItem, noDispense, ...P }) {
  const blocks = {}, stacks = {}, dispense = {}, list = s => s ? s.split(" ") : [];
  for (const [names, b] of P.blocks) for (const n of list(names)) { blocks[n] = b; stacks[n] = 64; }
  for (const n of list(blocksNoItem)) delete stacks[n];
  for (const i of list(full)) stacks[i] = 64;
  for (const n in P.stacks) for (const i of list(P.stacks[n])) stacks[i] = +n;
  for (const i in stacks) dispense[i] = "default";
  for (const i of list(noDispense)) delete dispense[i];
  for (const d in P.dispense) for (const i of list(P.dispense[d])) dispense[i] = d;
  return { ...P, blocks, stacks, dispense };
}
FACTS.use(unpack({"version":"26.4.1","keys":["conductor","sturdy","center","rigid","source","air","solid","fluid","analog","instrument","firm","replace","drops","push","shape","light"],"kinds":[[0,0,0,0,0,1,0,0,0,"harp",0,1,0,0,0,0],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,1,0,1,15],[1,63,63,63,0,0,1,0,0,"harp",1,0,1,0,1,15],[1,63,63,63,0,0,1,0,0,"bass",1,0,1,0,1,15],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,0,0],[0,0,0,0,0,0,0,1,0,"harp",0,0,0,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,0,2,0,0],[0,0,0,0,0,0,0,1,0,"harp",0,0,1,2,0,1],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,0,8,1,15],[0,0,0,0,0,0,0,1,0,"harp",0,1,0,2,0,1],[1,63,63,63,0,0,1,0,0,"snare",1,0,1,0,1,15],[1,63,63,63,0,0,1,0,0,"snare",1,0,0,18,1,15],[1,63,63,63,0,0,0,1,0,"bass",1,0,1,0,1,1],[1,63,63,63,0,0,0,0,0,"bass",1,0,1,0,1,1],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,1,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,1,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,-1,2,1,1],[0,0,0,0,0,0,0,1,0,"harp",1,0,-1,2,1,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,1,1],[0,63,63,63,0,0,0,0,0,"hat",1,0,0,0,1,0],[1,63,63,63,0,0,1,0,1,"basedrum",1,0,1,16,1,15],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,2,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,3,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,3,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,2,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,4,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,5,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,5,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,4,0],[0,1,1,1,0,0,0,0,0,"harp",1,0,1,2,6,0],[0,1,1,1,0,0,0,0,0,"harp",1,0,0,2,7,0],[0,1,1,1,0,0,0,0,0,"harp",1,0,1,2,8,0],[0,1,1,1,0,0,0,0,0,"harp",1,0,1,2,9,0],[0,1,1,1,0,0,0,0,0,"harp",1,0,1,2,10,0],[0,0,0,0,0,0,0,1,0,"harp",0,0,1,0,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,0,0,0],[0,0,0,0,1,0,0,1,1,"harp",0,0,1,0,0,1],[0,0,0,0,1,0,0,0,1,"harp",0,0,1,0,0,0],[0,8,59,8,0,0,0,0,0,"harp",1,0,1,3,11,16],[0,16,31,16,0,0,0,0,0,"harp",1,0,1,3,12,32],[0,4,55,4,0,0,0,0,0,"harp",1,0,1,3,13,48],[0,32,47,32,0,0,0,0,0,"harp",1,0,1,3,14,64],[0,1,61,1,0,0,0,0,0,"harp",1,0,1,3,15,80],[0,2,2,2,0,0,0,0,0,"harp",1,0,1,3,16,96],[0,63,63,63,0,0,1,0,0,"harp",1,0,1,3,1,15],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,1,0,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",0,1,-1,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",0,1,1,2,0,0],[0,4,4,4,0,0,0,0,0,"harp",1,0,0,3,17,112],[0,4,4,4,0,0,0,0,0,"harp",1,0,0,3,18,112],[0,32,32,32,0,0,0,0,0,"harp",1,0,0,3,19,128],[0,32,32,32,0,0,0,0,0,"harp",1,0,0,3,20,128],[0,8,8,8,0,0,0,0,0,"harp",1,0,0,3,21,144],[0,8,8,8,0,0,0,0,0,"harp",1,0,0,3,22,144],[0,16,16,16,0,0,0,0,0,"harp",1,0,0,3,23,160],[0,16,16,16,0,0,0,0,0,"harp",1,0,0,3,24,160],[0,2,3,2,0,0,0,0,0,"harp",1,0,0,3,25,176],[0,2,3,2,0,0,0,0,0,"harp",1,0,0,3,26,176],[0,1,3,1,0,0,0,0,0,"harp",1,0,0,3,27,192],[0,1,3,1,0,0,0,0,0,"harp",1,0,0,3,28,192],[1,63,63,63,0,0,1,0,0,"guitar",1,0,1,0,1,15],[0,6,6,6,0,0,0,1,0,"guitar",1,0,1,0,29,209],[0,6,6,6,0,0,0,0,0,"guitar",1,0,1,0,29,208],[0,22,22,22,0,0,0,1,0,"guitar",1,0,1,0,30,225],[0,22,22,22,0,0,0,0,0,"guitar",1,0,1,0,30,224],[0,38,38,38,0,0,0,1,0,"guitar",1,0,1,0,31,241],[0,38,38,38,0,0,0,0,0,"guitar",1,0,1,0,31,240],[0,2,2,2,0,0,0,1,0,"guitar",1,0,1,0,32,257],[0,2,2,2,0,0,0,0,0,"guitar",1,0,1,0,32,256],[0,2,2,2,0,0,0,1,0,"guitar",1,0,1,0,33,273],[0,2,2,2,0,0,0,0,0,"guitar",1,0,1,0,33,272],[0,5,5,5,0,0,0,1,0,"guitar",1,0,1,0,34,289],[0,5,5,5,0,0,0,0,0,"guitar",1,0,1,0,34,288],[0,21,21,21,0,0,0,1,0,"guitar",1,0,1,0,35,305],[0,21,21,21,0,0,0,0,0,"guitar",1,0,1,0,35,304],[0,37,37,37,0,0,0,1,0,"guitar",1,0,1,0,36,321],[0,37,37,37,0,0,0,0,0,"guitar",1,0,1,0,36,320],[0,1,1,1,0,0,0,1,0,"guitar",1,0,1,0,37,337],[0,1,1,1,0,0,0,0,0,"guitar",1,0,1,0,37,336],[0,1,1,1,0,0,0,1,0,"guitar",1,0,1,0,38,353],[0,1,1,1,0,0,0,0,0,"guitar",1,0,1,0,38,352],[0,10,10,10,0,0,0,1,0,"guitar",1,0,1,0,39,369],[0,10,10,10,0,0,0,0,0,"guitar",1,0,1,0,39,368],[0,42,42,42,0,0,0,1,0,"guitar",1,0,1,0,40,385],[0,42,42,42,0,0,0,0,0,"guitar",1,0,1,0,40,384],[0,26,26,26,0,0,0,1,0,"guitar",1,0,1,0,41,401],[0,26,26,26,0,0,0,0,0,"guitar",1,0,1,0,41,400],[0,2,2,2,0,0,0,1,0,"guitar",1,0,1,0,42,417],[0,2,2,2,0,0,0,0,0,"guitar",1,0,1,0,42,416],[0,2,2,2,0,0,0,1,0,"guitar",1,0,1,0,43,433],[0,2,2,2,0,0,0,0,0,"guitar",1,0,1,0,43,432],[0,9,9,9,0,0,0,1,0,"guitar",1,0,1,0,44,449],[0,9,9,9,0,0,0,0,0,"guitar",1,0,1,0,44,448],[0,41,41,41,0,0,0,1,0,"guitar",1,0,1,0,45,465],[0,41,41,41,0,0,0,0,0,"guitar",1,0,1,0,45,464],[0,25,25,25,0,0,0,1,0,"guitar",1,0,1,0,46,481],[0,25,25,25,0,0,0,0,0,"guitar",1,0,1,0,46,480],[0,1,1,1,0,0,0,1,0,"guitar",1,0,1,0,47,497],[0,1,1,1,0,0,0,0,0,"guitar",1,0,1,0,47,496],[0,1,1,1,0,0,0,1,0,"guitar",1,0,1,0,48,513],[0,1,1,1,0,0,0,0,0,"guitar",1,0,1,0,48,512],[0,18,18,18,0,0,0,1,0,"guitar",1,0,1,0,49,529],[0,18,18,18,0,0,0,0,0,"guitar",1,0,1,0,49,528],[0,17,17,17,0,0,0,1,0,"guitar",1,0,1,0,50,545],[0,17,17,17,0,0,0,0,0,"guitar",1,0,1,0,50,544],[0,34,34,34,0,0,0,1,0,"guitar",1,0,1,0,51,561],[0,34,34,34,0,0,0,0,0,"guitar",1,0,1,0,51,560],[0,33,33,33,0,0,0,1,0,"guitar",1,0,1,0,52,577],[0,33,33,33,0,0,0,0,0,"guitar",1,0,1,0,52,576],[0,2,2,2,0,0,0,1,0,"guitar",1,0,1,0,53,593],[0,2,2,2,0,0,0,0,0,"guitar",1,0,1,0,53,592],[0,1,1,1,0,0,0,1,0,"guitar",1,0,1,0,54,609],[0,1,1,1,0,0,0,0,0,"guitar",1,0,1,0,54,608],[1,63,63,63,0,0,1,1,0,"guitar",1,0,1,0,1,15],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,27,0,0],[1,63,63,63,0,0,1,0,0,"bell",1,0,1,0,1,15],[1,63,63,63,0,0,1,0,0,"iron_xylophone",1,0,1,0,1,15],[0,63,63,63,0,0,1,0,0,"harp",1,0,0,0,1,15],[0,63,63,63,0,0,1,0,0,"harp",1,0,1,0,1,15],[1,63,63,63,0,0,1,0,1,"bass",1,0,0,16,1,15],[0,8,8,8,0,0,0,1,1,"bass",1,0,1,16,55,625],[0,8,8,8,0,0,0,0,1,"bass",1,0,1,16,55,624],[0,4,4,4,0,0,0,1,1,"bass",1,0,1,16,56,641],[0,4,4,4,0,0,0,0,1,"bass",1,0,1,16,56,640],[0,32,32,32,0,0,0,1,1,"bass",1,0,1,16,57,657],[0,32,32,32,0,0,0,0,1,"bass",1,0,1,16,57,656],[0,16,16,16,0,0,0,1,1,"bass",1,0,1,16,58,673],[0,16,16,16,0,0,0,0,1,"bass",1,0,1,16,58,672],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,1,3,1,15],[1,63,63,63,0,0,0,0,0,"basedrum",1,0,0,16,1,1],[0,6,6,6,0,0,0,1,0,"bass",1,0,1,0,29,209],[0,6,6,6,0,0,0,0,0,"bass",1,0,1,0,29,208],[0,22,22,22,0,0,0,1,0,"bass",1,0,1,0,30,225],[0,22,22,22,0,0,0,0,0,"bass",1,0,1,0,30,224],[0,38,38,38,0,0,0,1,0,"bass",1,0,1,0,31,241],[0,38,38,38,0,0,0,0,0,"bass",1,0,1,0,31,240],[0,2,2,2,0,0,0,1,0,"bass",1,0,1,0,32,257],[0,2,2,2,0,0,0,0,0,"bass",1,0,1,0,32,256],[0,2,2,2,0,0,0,1,0,"bass",1,0,1,0,33,273],[0,2,2,2,0,0,0,0,0,"bass",1,0,1,0,33,272],[0,5,5,5,0,0,0,1,0,"bass",1,0,1,0,34,289],[0,5,5,5,0,0,0,0,0,"bass",1,0,1,0,34,288],[0,21,21,21,0,0,0,1,0,"bass",1,0,1,0,35,305],[0,21,21,21,0,0,0,0,0,"bass",1,0,1,0,35,304],[0,37,37,37,0,0,0,1,0,"bass",1,0,1,0,36,321],[0,37,37,37,0,0,0,0,0,"bass",1,0,1,0,36,320],[0,1,1,1,0,0,0,1,0,"bass",1,0,1,0,37,337],[0,1,1,1,0,0,0,0,0,"bass",1,0,1,0,37,336],[0,1,1,1,0,0,0,1,0,"bass",1,0,1,0,38,353],[0,1,1,1,0,0,0,0,0,"bass",1,0,1,0,38,352],[0,10,10,10,0,0,0,1,0,"bass",1,0,1,0,39,369],[0,10,10,10,0,0,0,0,0,"bass",1,0,1,0,39,368],[0,42,42,42,0,0,0,1,0,"bass",1,0,1,0,40,385],[0,42,42,42,0,0,0,0,0,"bass",1,0,1,0,40,384],[0,26,26,26,0,0,0,1,0,"bass",1,0,1,0,41,401],[0,26,26,26,0,0,0,0,0,"bass",1,0,1,0,41,400],[0,2,2,2,0,0,0,1,0,"bass",1,0,1,0,42,417],[0,2,2,2,0,0,0,0,0,"bass",1,0,1,0,42,416],[0,2,2,2,0,0,0,1,0,"bass",1,0,1,0,43,433],[0,2,2,2,0,0,0,0,0,"bass",1,0,1,0,43,432],[0,9,9,9,0,0,0,1,0,"bass",1,0,1,0,44,449],[0,9,9,9,0,0,0,0,0,"bass",1,0,1,0,44,448],[0,41,41,41,0,0,0,1,0,"bass",1,0,1,0,45,465],[0,41,41,41,0,0,0,0,0,"bass",1,0,1,0,45,464],[0,25,25,25,0,0,0,1,0,"bass",1,0,1,0,46,481],[0,25,25,25,0,0,0,0,0,"bass",1,0,1,0,46,480],[0,1,1,1,0,0,0,1,0,"bass",1,0,1,0,47,497],[0,1,1,1,0,0,0,0,0,"bass",1,0,1,0,47,496],[0,1,1,1,0,0,0,1,0,"bass",1,0,1,0,48,513],[0,1,1,1,0,0,0,0,0,"bass",1,0,1,0,48,512],[0,18,18,18,0,0,0,1,0,"bass",1,0,1,0,49,529],[0,18,18,18,0,0,0,0,0,"bass",1,0,1,0,49,528],[0,17,17,17,0,0,0,1,0,"bass",1,0,1,0,50,545],[0,17,17,17,0,0,0,0,0,"bass",1,0,1,0,50,544],[0,34,34,34,0,0,0,1,0,"bass",1,0,1,0,51,561],[0,34,34,34,0,0,0,0,0,"bass",1,0,1,0,51,560],[0,33,33,33,0,0,0,1,0,"bass",1,0,1,0,52,577],[0,33,33,33,0,0,0,0,0,"bass",1,0,1,0,52,576],[0,0,1,0,0,0,0,1,1,"bass",1,0,1,16,59,1],[0,0,1,0,0,0,0,0,1,"bass",1,0,1,16,59,0],[0,0,33,0,0,0,0,1,1,"bass",1,0,1,16,60,1],[0,0,33,0,0,0,0,0,1,"bass",1,0,1,16,60,0],[0,0,17,0,0,0,0,1,1,"bass",1,0,1,16,61,1],[0,0,17,0,0,0,0,0,1,"bass",1,0,1,16,61,0],[0,0,5,0,0,0,0,1,1,"bass",1,0,1,16,62,1],[0,0,5,0,0,0,0,0,1,"bass",1,0,1,16,62,0],[0,0,9,0,0,0,0,1,1,"bass",1,0,1,16,63,1],[0,0,9,0,0,0,0,0,1,"bass",1,0,1,16,63,0],[0,0,0,0,1,0,0,0,0,"harp",0,0,1,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,2,0,0],[0,1,61,1,0,0,0,0,0,"harp",1,0,1,0,64,688],[0,0,0,0,0,0,0,1,0,"bass",1,0,1,16,0,1],[0,0,0,0,0,0,0,0,0,"bass",1,0,1,16,0,0],[0,16,16,16,0,0,0,0,0,"bass",1,0,0,2,65,0],[0,8,8,8,0,0,0,0,0,"bass",1,0,0,2,66,0],[0,32,32,32,0,0,0,0,0,"bass",1,0,0,2,67,0],[0,16,16,16,0,0,0,0,0,"bass",1,0,1,2,65,0],[0,8,8,8,0,0,0,0,0,"bass",1,0,1,2,66,0],[0,32,32,32,0,0,0,0,0,"bass",1,0,1,2,67,0],[0,4,4,4,0,0,0,0,0,"bass",1,0,0,2,68,0],[0,4,4,4,0,0,0,0,0,"bass",1,0,1,2,68,0],[0,8,8,8,0,0,0,1,0,"harp",0,0,1,2,66,1],[0,8,8,8,0,0,0,0,0,"harp",0,0,1,2,66,0],[0,4,4,4,0,0,0,1,0,"harp",0,0,1,2,68,1],[0,4,4,4,0,0,0,0,0,"harp",0,0,1,2,68,0],[0,32,32,32,0,0,0,1,0,"harp",0,0,1,2,67,1],[0,32,32,32,0,0,0,0,0,"harp",0,0,1,2,67,0],[0,16,16,16,0,0,0,1,0,"harp",0,0,1,2,65,1],[0,16,16,16,0,0,0,0,0,"harp",0,0,1,2,65,0],[0,6,6,6,0,0,0,1,0,"basedrum",1,0,1,0,29,209],[0,6,6,6,0,0,0,0,0,"basedrum",1,0,1,0,29,208],[0,22,22,22,0,0,0,1,0,"basedrum",1,0,1,0,30,225],[0,22,22,22,0,0,0,0,0,"basedrum",1,0,1,0,30,224],[0,38,38,38,0,0,0,1,0,"basedrum",1,0,1,0,31,241],[0,38,38,38,0,0,0,0,0,"basedrum",1,0,1,0,31,240],[0,2,2,2,0,0,0,1,0,"basedrum",1,0,1,0,32,257],[0,2,2,2,0,0,0,0,0,"basedrum",1,0,1,0,32,256],[0,2,2,2,0,0,0,1,0,"basedrum",1,0,1,0,33,273],[0,2,2,2,0,0,0,0,0,"basedrum",1,0,1,0,33,272],[0,5,5,5,0,0,0,1,0,"basedrum",1,0,1,0,34,289],[0,5,5,5,0,0,0,0,0,"basedrum",1,0,1,0,34,288],[0,21,21,21,0,0,0,1,0,"basedrum",1,0,1,0,35,305],[0,21,21,21,0,0,0,0,0,"basedrum",1,0,1,0,35,304],[0,37,37,37,0,0,0,1,0,"basedrum",1,0,1,0,36,321],[0,37,37,37,0,0,0,0,0,"basedrum",1,0,1,0,36,320],[0,1,1,1,0,0,0,1,0,"basedrum",1,0,1,0,37,337],[0,1,1,1,0,0,0,0,0,"basedrum",1,0,1,0,37,336],[0,1,1,1,0,0,0,1,0,"basedrum",1,0,1,0,38,353],[0,1,1,1,0,0,0,0,0,"basedrum",1,0,1,0,38,352],[0,10,10,10,0,0,0,1,0,"basedrum",1,0,1,0,39,369],[0,10,10,10,0,0,0,0,0,"basedrum",1,0,1,0,39,368],[0,42,42,42,0,0,0,1,0,"basedrum",1,0,1,0,40,385],[0,42,42,42,0,0,0,0,0,"basedrum",1,0,1,0,40,384],[0,26,26,26,0,0,0,1,0,"basedrum",1,0,1,0,41,401],[0,26,26,26,0,0,0,0,0,"basedrum",1,0,1,0,41,400],[0,2,2,2,0,0,0,1,0,"basedrum",1,0,1,0,42,417],[0,2,2,2,0,0,0,0,0,"basedrum",1,0,1,0,42,416],[0,2,2,2,0,0,0,1,0,"basedrum",1,0,1,0,43,433],[0,2,2,2,0,0,0,0,0,"basedrum",1,0,1,0,43,432],[0,9,9,9,0,0,0,1,0,"basedrum",1,0,1,0,44,449],[0,9,9,9,0,0,0,0,0,"basedrum",1,0,1,0,44,448],[0,41,41,41,0,0,0,1,0,"basedrum",1,0,1,0,45,465],[0,41,41,41,0,0,0,0,0,"basedrum",1,0,1,0,45,464],[0,25,25,25,0,0,0,1,0,"basedrum",1,0,1,0,46,481],[0,25,25,25,0,0,0,0,0,"basedrum",1,0,1,0,46,480],[0,1,1,1,0,0,0,1,0,"basedrum",1,0,1,0,47,497],[0,1,1,1,0,0,0,0,0,"basedrum",1,0,1,0,47,496],[0,1,1,1,0,0,0,1,0,"basedrum",1,0,1,0,48,513],[0,1,1,1,0,0,0,0,0,"basedrum",1,0,1,0,48,512],[0,18,18,18,0,0,0,1,0,"basedrum",1,0,1,0,49,529],[0,18,18,18,0,0,0,0,0,"basedrum",1,0,1,0,49,528],[0,17,17,17,0,0,0,1,0,"basedrum",1,0,1,0,50,545],[0,17,17,17,0,0,0,0,0,"basedrum",1,0,1,0,50,544],[0,34,34,34,0,0,0,1,0,"basedrum",1,0,1,0,51,561],[0,34,34,34,0,0,0,0,0,"basedrum",1,0,1,0,51,560],[0,33,33,33,0,0,0,1,0,"basedrum",1,0,1,0,52,577],[0,33,33,33,0,0,0,0,0,"basedrum",1,0,1,0,52,576],[0,0,1,0,0,0,0,1,0,"bass",1,0,1,16,0,1],[0,0,1,0,0,0,0,0,0,"bass",1,0,1,16,0,0],[0,0,3,0,0,0,0,1,0,"bass",1,0,1,16,0,1],[0,0,3,0,0,0,0,0,0,"bass",1,0,1,16,0,0],[0,0,3,0,0,0,0,1,0,"bass",1,0,1,16,69,1],[0,0,3,0,0,0,0,0,0,"bass",1,0,1,16,69,0],[0,0,3,0,0,0,0,1,0,"bass",1,0,1,16,70,1],[0,0,3,0,0,0,0,0,0,"bass",1,0,1,16,70,0],[0,0,0,0,1,0,0,0,0,"basedrum",1,0,1,2,0,0],[0,16,16,16,0,0,0,0,0,"harp",1,0,0,2,65,0],[0,8,8,8,0,0,0,0,0,"harp",1,0,0,2,66,0],[0,32,32,32,0,0,0,0,0,"harp",1,0,0,2,67,0],[0,16,16,16,0,0,0,0,0,"harp",1,0,1,2,65,0],[0,8,8,8,0,0,0,0,0,"harp",1,0,1,2,66,0],[0,32,32,32,0,0,0,0,0,"harp",1,0,1,2,67,0],[0,4,4,4,0,0,0,0,0,"harp",1,0,0,2,68,0],[0,4,4,4,0,0,0,0,0,"harp",1,0,1,2,68,0],[0,0,0,0,1,0,0,0,0,"bass",1,0,1,2,0,0],[0,1,1,1,0,0,0,0,0,"harp",0,1,0,2,0,704],[0,1,1,1,0,0,0,0,0,"harp",0,1,0,2,71,720],[0,1,1,1,0,0,0,0,0,"harp",0,1,0,2,7,736],[0,1,1,1,0,0,0,0,0,"harp",0,1,0,2,72,608],[0,1,61,1,0,0,0,0,0,"harp",0,1,0,2,54,752],[0,1,61,1,0,0,0,0,0,"harp",0,1,0,2,73,80],[0,1,61,1,0,0,0,0,0,"harp",0,1,0,2,15,768],[0,63,63,63,0,0,1,0,0,"harp",0,1,0,2,74,799],[0,63,63,63,0,0,0,0,0,"harp",1,0,0,0,1,1],[0,2,2,2,0,0,0,1,0,"harp",1,0,1,0,53,593],[0,2,2,2,0,0,0,0,0,"harp",1,0,1,0,53,592],[0,1,1,1,0,0,0,1,0,"harp",1,0,1,0,54,609],[0,1,1,1,0,0,0,0,0,"harp",1,0,1,0,54,608],[1,63,63,63,0,0,1,1,0,"harp",1,0,1,0,1,15],[0,6,6,6,0,0,0,1,0,"harp",1,0,1,0,29,209],[0,6,6,6,0,0,0,0,0,"harp",1,0,1,0,29,208],[0,22,22,22,0,0,0,1,0,"harp",1,0,1,0,30,225],[0,22,22,22,0,0,0,0,0,"harp",1,0,1,0,30,224],[0,38,38,38,0,0,0,1,0,"harp",1,0,1,0,31,241],[0,38,38,38,0,0,0,0,0,"harp",1,0,1,0,31,240],[0,2,2,2,0,0,0,1,0,"harp",1,0,1,0,32,257],[0,2,2,2,0,0,0,0,0,"harp",1,0,1,0,32,256],[0,2,2,2,0,0,0,1,0,"harp",1,0,1,0,33,273],[0,2,2,2,0,0,0,0,0,"harp",1,0,1,0,33,272],[0,5,5,5,0,0,0,1,0,"harp",1,0,1,0,34,289],[0,5,5,5,0,0,0,0,0,"harp",1,0,1,0,34,288],[0,21,21,21,0,0,0,1,0,"harp",1,0,1,0,35,305],[0,21,21,21,0,0,0,0,0,"harp",1,0,1,0,35,304],[0,37,37,37,0,0,0,1,0,"harp",1,0,1,0,36,321],[0,37,37,37,0,0,0,0,0,"harp",1,0,1,0,36,320],[0,1,1,1,0,0,0,1,0,"harp",1,0,1,0,37,337],[0,1,1,1,0,0,0,0,0,"harp",1,0,1,0,37,336],[0,1,1,1,0,0,0,1,0,"harp",1,0,1,0,38,353],[0,1,1,1,0,0,0,0,0,"harp",1,0,1,0,38,352],[0,10,10,10,0,0,0,1,0,"harp",1,0,1,0,39,369],[0,10,10,10,0,0,0,0,0,"harp",1,0,1,0,39,368],[0,42,42,42,0,0,0,1,0,"harp",1,0,1,0,40,385],[0,42,42,42,0,0,0,0,0,"harp",1,0,1,0,40,384],[0,26,26,26,0,0,0,1,0,"harp",1,0,1,0,41,401],[0,26,26,26,0,0,0,0,0,"harp",1,0,1,0,41,400],[0,2,2,2,0,0,0,1,0,"harp",1,0,1,0,42,417],[0,2,2,2,0,0,0,0,0,"harp",1,0,1,0,42,416],[0,2,2,2,0,0,0,1,0,"harp",1,0,1,0,43,433],[0,2,2,2,0,0,0,0,0,"harp",1,0,1,0,43,432],[0,9,9,9,0,0,0,1,0,"harp",1,0,1,0,44,449],[0,9,9,9,0,0,0,0,0,"harp",1,0,1,0,44,448],[0,41,41,41,0,0,0,1,0,"harp",1,0,1,0,45,465],[0,41,41,41,0,0,0,0,0,"harp",1,0,1,0,45,464],[0,25,25,25,0,0,0,1,0,"harp",1,0,1,0,46,481],[0,25,25,25,0,0,0,0,0,"harp",1,0,1,0,46,480],[0,1,1,1,0,0,0,1,0,"harp",1,0,1,0,47,497],[0,1,1,1,0,0,0,0,0,"harp",1,0,1,0,47,496],[0,1,1,1,0,0,0,1,0,"harp",1,0,1,0,48,513],[0,1,1,1,0,0,0,0,0,"harp",1,0,1,0,48,512],[0,18,18,18,0,0,0,1,0,"harp",1,0,1,0,49,529],[0,18,18,18,0,0,0,0,0,"harp",1,0,1,0,49,528],[0,17,17,17,0,0,0,1,0,"harp",1,0,1,0,50,545],[0,17,17,17,0,0,0,0,0,"harp",1,0,1,0,50,544],[0,34,34,34,0,0,0,1,0,"harp",1,0,1,0,51,561],[0,34,34,34,0,0,0,0,0,"harp",1,0,1,0,51,560],[0,33,33,33,0,0,0,1,0,"harp",1,0,1,0,52,577],[0,33,33,33,0,0,0,0,0,"harp",1,0,1,0,52,576],[0,0,3,0,0,0,0,1,0,"harp",1,0,1,0,75,1],[0,0,19,0,0,0,0,1,0,"harp",1,0,1,0,76,1],[0,0,3,0,0,0,0,0,0,"harp",1,0,1,0,75,0],[0,0,19,0,0,0,0,0,0,"harp",1,0,1,0,76,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,1,0,0,1],[0,0,19,0,0,0,0,1,0,"harp",1,0,1,0,77,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,0,0,0],[0,0,19,0,0,0,0,0,0,"harp",1,0,1,0,77,0],[0,0,11,0,0,0,0,1,0,"harp",1,0,1,0,78,1],[0,0,27,0,0,0,0,1,0,"harp",1,0,1,0,79,1],[0,0,11,0,0,0,0,0,0,"harp",1,0,1,0,78,0],[0,0,27,0,0,0,0,0,0,"harp",1,0,1,0,79,0],[0,0,11,0,0,0,0,1,0,"harp",1,0,1,0,80,1],[0,0,27,0,0,0,0,1,0,"harp",1,0,1,0,81,1],[0,0,11,0,0,0,0,0,0,"harp",1,0,1,0,80,0],[0,0,27,0,0,0,0,0,0,"harp",1,0,1,0,81,0],[0,0,7,0,0,0,0,1,0,"harp",1,0,1,0,82,1],[0,0,23,0,0,0,0,1,0,"harp",1,0,1,0,83,1],[0,0,7,0,0,0,0,0,0,"harp",1,0,1,0,82,0],[0,0,23,0,0,0,0,0,0,"harp",1,0,1,0,83,0],[0,0,7,0,0,0,0,1,0,"harp",1,0,1,0,84,1],[0,0,23,0,0,0,0,1,0,"harp",1,0,1,0,85,1],[0,0,7,0,0,0,0,0,0,"harp",1,0,1,0,84,0],[0,0,23,0,0,0,0,0,0,"harp",1,0,1,0,85,0],[0,0,15,0,0,0,0,1,0,"harp",1,0,1,0,86,1],[0,0,31,0,0,0,0,1,0,"harp",1,0,1,0,87,1],[0,0,15,0,0,0,0,0,0,"harp",1,0,1,0,86,0],[0,0,31,0,0,0,0,0,0,"harp",1,0,1,0,87,0],[0,0,15,0,0,0,0,1,0,"harp",1,0,1,0,88,1],[0,0,31,0,0,0,0,1,0,"harp",1,0,1,0,89,1],[0,0,15,0,0,0,0,0,0,"harp",1,0,1,0,88,0],[0,0,31,0,0,0,0,0,0,"harp",1,0,1,0,89,0],[0,0,35,0,0,0,0,1,0,"harp",1,0,1,0,90,1],[0,0,51,0,0,0,0,1,0,"harp",1,0,1,0,91,1],[0,0,35,0,0,0,0,0,0,"harp",1,0,1,0,90,0],[0,0,51,0,0,0,0,0,0,"harp",1,0,1,0,91,0],[0,0,35,0,0,0,0,1,0,"harp",1,0,1,0,92,1],[0,0,51,0,0,0,0,1,0,"harp",1,0,1,0,93,1],[0,0,35,0,0,0,0,0,0,"harp",1,0,1,0,92,0],[0,0,51,0,0,0,0,0,0,"harp",1,0,1,0,93,0],[0,0,43,0,0,0,0,1,0,"harp",1,0,1,0,94,1],[0,0,59,0,0,0,0,1,0,"harp",1,0,1,0,95,1],[0,0,43,0,0,0,0,0,0,"harp",1,0,1,0,94,0],[0,0,59,0,0,0,0,0,0,"harp",1,0,1,0,95,0],[0,0,43,0,0,0,0,1,0,"harp",1,0,1,0,96,1],[0,0,59,0,0,0,0,1,0,"harp",1,0,1,0,97,1],[0,0,43,0,0,0,0,0,0,"harp",1,0,1,0,96,0],[0,0,59,0,0,0,0,0,0,"harp",1,0,1,0,97,0],[0,0,39,0,0,0,0,1,0,"harp",1,0,1,0,98,1],[0,0,55,0,0,0,0,1,0,"harp",1,0,1,0,99,1],[0,0,39,0,0,0,0,0,0,"harp",1,0,1,0,98,0],[0,0,55,0,0,0,0,0,0,"harp",1,0,1,0,99,0],[0,0,39,0,0,0,0,1,0,"harp",1,0,1,0,100,1],[0,0,55,0,0,0,0,1,0,"harp",1,0,1,0,101,1],[0,0,39,0,0,0,0,0,0,"harp",1,0,1,0,100,0],[0,0,55,0,0,0,0,0,0,"harp",1,0,1,0,101,0],[0,0,47,0,0,0,0,1,0,"harp",1,0,1,0,102,1],[0,0,63,0,0,0,0,1,0,"harp",1,0,1,0,103,1],[0,0,47,0,0,0,0,0,0,"harp",1,0,1,0,102,0],[0,0,63,0,0,0,0,0,0,"harp",1,0,1,0,103,0],[0,0,47,0,0,0,0,1,0,"harp",1,0,1,0,104,1],[0,0,63,0,0,0,0,1,0,"harp",1,0,1,0,105,1],[0,0,47,0,0,0,0,0,0,"harp",1,0,1,0,104,0],[0,0,63,0,0,0,0,0,0,"harp",1,0,1,0,105,0],[0,0,1,0,0,0,0,0,0,"harp",1,0,1,2,106,0],[1,63,63,63,0,0,1,0,0,"flute",1,0,1,0,1,15],[1,63,63,63,1,0,1,0,1,"bass",1,0,1,16,1,15],[0,0,63,0,0,0,0,1,0,"bass",1,0,1,0,107,1],[0,0,47,0,0,0,0,1,0,"bass",1,0,1,0,108,1],[0,0,63,0,0,0,0,0,0,"bass",1,0,1,0,107,0],[0,0,47,0,0,0,0,0,0,"bass",1,0,1,0,108,0],[0,0,55,0,0,0,0,1,0,"bass",1,0,1,0,109,1],[0,0,39,0,0,0,0,1,0,"bass",1,0,1,0,110,1],[0,0,55,0,0,0,0,0,0,"bass",1,0,1,0,109,0],[0,0,39,0,0,0,0,0,0,"bass",1,0,1,0,110,0],[0,0,59,0,0,0,0,1,0,"bass",1,0,1,0,111,1],[0,0,43,0,0,0,0,1,0,"bass",1,0,1,0,112,1],[0,0,59,0,0,0,0,0,0,"bass",1,0,1,0,111,0],[0,0,43,0,0,0,0,0,0,"bass",1,0,1,0,112,0],[0,0,51,0,0,0,0,1,0,"bass",1,0,1,0,113,1],[0,0,35,0,0,0,0,1,0,"bass",1,0,1,0,114,1],[0,0,51,0,0,0,0,0,0,"bass",1,0,1,0,113,0],[0,0,35,0,0,0,0,0,0,"bass",1,0,1,0,114,0],[0,0,31,0,0,0,0,1,0,"bass",1,0,1,0,115,1],[0,0,15,0,0,0,0,1,0,"bass",1,0,1,0,116,1],[0,0,31,0,0,0,0,0,0,"bass",1,0,1,0,115,0],[0,0,15,0,0,0,0,0,0,"bass",1,0,1,0,116,0],[0,0,23,0,0,0,0,1,0,"bass",1,0,1,0,117,1],[0,0,7,0,0,0,0,1,0,"bass",1,0,1,0,118,1],[0,0,23,0,0,0,0,0,0,"bass",1,0,1,0,117,0],[0,0,7,0,0,0,0,0,0,"bass",1,0,1,0,118,0],[0,0,27,0,0,0,0,1,0,"bass",1,0,1,0,119,1],[0,0,11,0,0,0,0,1,0,"bass",1,0,1,0,120,1],[0,0,27,0,0,0,0,0,0,"bass",1,0,1,0,119,0],[0,0,11,0,0,0,0,0,0,"bass",1,0,1,0,120,0],[0,0,19,0,0,0,0,1,0,"bass",1,0,1,0,121,1],[0,0,3,0,0,0,0,1,0,"bass",1,0,1,0,122,1],[0,0,19,0,0,0,0,0,0,"bass",1,0,1,0,121,0],[0,0,3,0,0,0,0,0,0,"bass",1,0,1,0,122,0],[1,63,63,63,0,0,1,0,0,"cow_bell",1,0,1,0,74,15],[0,63,63,63,0,0,1,0,0,"pling",1,0,1,0,1,15],[0,0,0,0,0,0,0,0,0,"harp",0,0,0,11,0,0],[1,63,63,63,0,0,1,0,0,"harp",1,0,1,2,1,15],[0,0,1,0,0,0,0,0,1,"harp",1,0,0,2,123,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,0,2,124,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,0,2,125,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,0,2,126,0],[0,0,0,0,0,0,0,0,1,"harp",1,0,0,2,127,0],[0,0,0,0,0,0,0,0,1,"harp",1,0,0,2,128,0],[0,0,0,0,0,0,0,0,1,"harp",1,0,0,2,129,0],[0,1,1,1,1,0,0,0,0,"harp",0,0,1,2,71,0],[0,8,8,8,0,0,0,1,0,"bass",1,0,1,0,66,1],[0,8,8,8,0,0,0,0,0,"bass",1,0,1,0,66,0],[0,2,2,2,0,0,0,1,0,"bass",1,0,1,0,130,1],[0,2,2,2,0,0,0,0,0,"bass",1,0,1,0,130,0],[0,1,1,1,0,0,0,1,0,"bass",1,0,1,0,131,1],[0,1,1,1,0,0,0,0,0,"bass",1,0,1,0,131,0],[0,4,4,4,0,0,0,1,0,"bass",1,0,1,0,68,1],[0,4,4,4,0,0,0,0,0,"bass",1,0,1,0,68,0],[0,32,32,32,0,0,0,1,0,"bass",1,0,1,0,67,1],[0,32,32,32,0,0,0,0,0,"bass",1,0,1,0,67,0],[0,16,16,16,0,0,0,1,0,"bass",1,0,1,0,65,1],[0,16,16,16,0,0,0,0,0,"bass",1,0,1,0,65,0],[1,63,63,63,0,0,1,0,0,"harp",1,0,0,0,1,15],[1,63,63,63,0,0,1,0,0,"bass",1,0,0,0,1,15],[0,0,63,0,0,0,0,1,0,"harp",1,0,1,0,132,1],[0,0,47,0,0,0,0,1,0,"harp",1,0,1,0,133,1],[0,0,63,0,0,0,0,0,0,"harp",1,0,1,0,132,0],[0,0,47,0,0,0,0,0,0,"harp",1,0,1,0,133,0],[0,0,55,0,0,0,0,1,0,"harp",1,0,1,0,134,1],[0,0,39,0,0,0,0,1,0,"harp",1,0,1,0,135,1],[0,0,55,0,0,0,0,0,0,"harp",1,0,1,0,134,0],[0,0,39,0,0,0,0,0,0,"harp",1,0,1,0,135,0],[0,0,59,0,0,0,0,1,0,"harp",1,0,1,0,136,1],[0,0,43,0,0,0,0,1,0,"harp",1,0,1,0,137,1],[0,0,59,0,0,0,0,0,0,"harp",1,0,1,0,136,0],[0,0,43,0,0,0,0,0,0,"harp",1,0,1,0,137,0],[0,0,51,0,0,0,0,1,0,"harp",1,0,1,0,138,1],[0,0,35,0,0,0,0,1,0,"harp",1,0,1,0,139,1],[0,0,51,0,0,0,0,0,0,"harp",1,0,1,0,138,0],[0,0,35,0,0,0,0,0,0,"harp",1,0,1,0,139,0],[0,0,31,0,0,0,0,1,0,"harp",1,0,1,0,140,1],[0,0,15,0,0,0,0,1,0,"harp",1,0,1,0,141,1],[0,0,31,0,0,0,0,0,0,"harp",1,0,1,0,140,0],[0,0,15,0,0,0,0,0,0,"harp",1,0,1,0,141,0],[0,0,23,0,0,0,0,1,0,"harp",1,0,1,0,142,1],[0,0,7,0,0,0,0,1,0,"harp",1,0,1,0,143,1],[0,0,23,0,0,0,0,0,0,"harp",1,0,1,0,142,0],[0,0,7,0,0,0,0,0,0,"harp",1,0,1,0,143,0],[0,0,27,0,0,0,0,1,0,"harp",1,0,1,0,144,1],[0,0,11,0,0,0,0,1,0,"harp",1,0,1,0,145,1],[0,0,27,0,0,0,0,0,0,"harp",1,0,1,0,144,0],[0,0,11,0,0,0,0,0,0,"harp",1,0,1,0,145,0],[0,0,19,0,0,0,0,1,0,"harp",1,0,1,0,146,1],[0,0,3,0,0,0,0,1,0,"harp",1,0,1,0,147,1],[0,0,19,0,0,0,0,0,0,"harp",1,0,1,0,146,0],[0,0,3,0,0,0,0,0,0,"harp",1,0,1,0,147,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,1,0,148,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,0,148,0],[0,0,3,0,0,0,0,1,0,"harp",1,0,1,0,149,1],[0,0,3,0,0,0,0,0,0,"harp",1,0,1,0,149,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,1,0,150,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,0,150,0],[0,0,63,0,0,0,0,1,0,"hat",1,0,0,0,132,1],[0,0,47,0,0,0,0,1,0,"hat",1,0,0,0,133,1],[0,0,63,0,0,0,0,0,0,"hat",1,0,0,0,132,0],[0,0,47,0,0,0,0,0,0,"hat",1,0,0,0,133,0],[0,0,55,0,0,0,0,1,0,"hat",1,0,0,0,134,1],[0,0,39,0,0,0,0,1,0,"hat",1,0,0,0,135,1],[0,0,55,0,0,0,0,0,0,"hat",1,0,0,0,134,0],[0,0,39,0,0,0,0,0,0,"hat",1,0,0,0,135,0],[0,0,59,0,0,0,0,1,0,"hat",1,0,0,0,136,1],[0,0,43,0,0,0,0,1,0,"hat",1,0,0,0,137,1],[0,0,59,0,0,0,0,0,0,"hat",1,0,0,0,136,0],[0,0,43,0,0,0,0,0,0,"hat",1,0,0,0,137,0],[0,0,51,0,0,0,0,1,0,"hat",1,0,0,0,138,1],[0,0,35,0,0,0,0,1,0,"hat",1,0,0,0,139,1],[0,0,51,0,0,0,0,0,0,"hat",1,0,0,0,138,0],[0,0,35,0,0,0,0,0,0,"hat",1,0,0,0,139,0],[0,0,31,0,0,0,0,1,0,"hat",1,0,0,0,140,1],[0,0,15,0,0,0,0,1,0,"hat",1,0,0,0,141,1],[0,0,31,0,0,0,0,0,0,"hat",1,0,0,0,140,0],[0,0,15,0,0,0,0,0,0,"hat",1,0,0,0,141,0],[0,0,23,0,0,0,0,1,0,"hat",1,0,0,0,142,1],[0,0,7,0,0,0,0,1,0,"hat",1,0,0,0,143,1],[0,0,23,0,0,0,0,0,0,"hat",1,0,0,0,142,0],[0,0,7,0,0,0,0,0,0,"hat",1,0,0,0,143,0],[0,0,27,0,0,0,0,1,0,"hat",1,0,0,0,144,1],[0,0,11,0,0,0,0,1,0,"hat",1,0,0,0,145,1],[0,0,27,0,0,0,0,0,0,"hat",1,0,0,0,144,0],[0,0,11,0,0,0,0,0,0,"hat",1,0,0,0,145,0],[0,0,19,0,0,0,0,1,0,"hat",1,0,0,0,146,1],[0,0,3,0,0,0,0,1,0,"hat",1,0,0,0,147,1],[0,0,19,0,0,0,0,0,0,"hat",1,0,0,0,146,0],[0,0,3,0,0,0,0,0,0,"hat",1,0,0,0,147,0],[1,63,63,63,0,0,1,0,0,"didgeridoo",1,0,1,2,1,15],[0,0,0,0,0,0,0,1,0,"harp",0,1,1,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,1,1,2,0,1],[0,0,0,0,0,0,0,0,0,"bass",1,0,1,0,0,0],[0,0,2,0,0,0,0,0,0,"bass",1,0,1,0,113,0],[0,0,2,0,0,0,0,0,0,"bass",1,0,1,0,116,0],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,151,0],[0,2,2,2,0,0,0,1,0,"basedrum",1,0,1,0,53,593],[0,2,2,2,0,0,0,0,0,"basedrum",1,0,1,0,53,592],[0,1,1,1,0,0,0,1,0,"basedrum",1,0,1,0,54,609],[0,1,1,1,0,0,0,0,0,"basedrum",1,0,1,0,54,608],[1,63,63,63,0,0,1,1,0,"basedrum",1,0,1,0,1,15],[0,0,3,0,0,0,0,1,0,"basedrum",1,0,1,0,75,1],[0,0,19,0,0,0,0,1,0,"basedrum",1,0,1,0,76,1],[0,0,3,0,0,0,0,0,0,"basedrum",1,0,1,0,75,0],[0,0,19,0,0,0,0,0,0,"basedrum",1,0,1,0,76,0],[0,0,0,0,0,0,0,1,0,"basedrum",1,0,1,0,0,1],[0,0,19,0,0,0,0,1,0,"basedrum",1,0,1,0,77,1],[0,0,0,0,0,0,0,0,0,"basedrum",1,0,1,0,0,0],[0,0,19,0,0,0,0,0,0,"basedrum",1,0,1,0,77,0],[0,0,11,0,0,0,0,1,0,"basedrum",1,0,1,0,78,1],[0,0,27,0,0,0,0,1,0,"basedrum",1,0,1,0,79,1],[0,0,11,0,0,0,0,0,0,"basedrum",1,0,1,0,78,0],[0,0,27,0,0,0,0,0,0,"basedrum",1,0,1,0,79,0],[0,0,11,0,0,0,0,1,0,"basedrum",1,0,1,0,80,1],[0,0,27,0,0,0,0,1,0,"basedrum",1,0,1,0,81,1],[0,0,11,0,0,0,0,0,0,"basedrum",1,0,1,0,80,0],[0,0,27,0,0,0,0,0,0,"basedrum",1,0,1,0,81,0],[0,0,7,0,0,0,0,1,0,"basedrum",1,0,1,0,82,1],[0,0,23,0,0,0,0,1,0,"basedrum",1,0,1,0,83,1],[0,0,7,0,0,0,0,0,0,"basedrum",1,0,1,0,82,0],[0,0,23,0,0,0,0,0,0,"basedrum",1,0,1,0,83,0],[0,0,7,0,0,0,0,1,0,"basedrum",1,0,1,0,84,1],[0,0,23,0,0,0,0,1,0,"basedrum",1,0,1,0,85,1],[0,0,7,0,0,0,0,0,0,"basedrum",1,0,1,0,84,0],[0,0,23,0,0,0,0,0,0,"basedrum",1,0,1,0,85,0],[0,0,15,0,0,0,0,1,0,"basedrum",1,0,1,0,86,1],[0,0,31,0,0,0,0,1,0,"basedrum",1,0,1,0,87,1],[0,0,15,0,0,0,0,0,0,"basedrum",1,0,1,0,86,0],[0,0,31,0,0,0,0,0,0,"basedrum",1,0,1,0,87,0],[0,0,15,0,0,0,0,1,0,"basedrum",1,0,1,0,88,1],[0,0,31,0,0,0,0,1,0,"basedrum",1,0,1,0,89,1],[0,0,15,0,0,0,0,0,0,"basedrum",1,0,1,0,88,0],[0,0,31,0,0,0,0,0,0,"basedrum",1,0,1,0,89,0],[0,0,35,0,0,0,0,1,0,"basedrum",1,0,1,0,90,1],[0,0,51,0,0,0,0,1,0,"basedrum",1,0,1,0,91,1],[0,0,35,0,0,0,0,0,0,"basedrum",1,0,1,0,90,0],[0,0,51,0,0,0,0,0,0,"basedrum",1,0,1,0,91,0],[0,0,35,0,0,0,0,1,0,"basedrum",1,0,1,0,92,1],[0,0,51,0,0,0,0,1,0,"basedrum",1,0,1,0,93,1],[0,0,35,0,0,0,0,0,0,"basedrum",1,0,1,0,92,0],[0,0,51,0,0,0,0,0,0,"basedrum",1,0,1,0,93,0],[0,0,43,0,0,0,0,1,0,"basedrum",1,0,1,0,94,1],[0,0,59,0,0,0,0,1,0,"basedrum",1,0,1,0,95,1],[0,0,43,0,0,0,0,0,0,"basedrum",1,0,1,0,94,0],[0,0,59,0,0,0,0,0,0,"basedrum",1,0,1,0,95,0],[0,0,43,0,0,0,0,1,0,"basedrum",1,0,1,0,96,1],[0,0,59,0,0,0,0,1,0,"basedrum",1,0,1,0,97,1],[0,0,43,0,0,0,0,0,0,"basedrum",1,0,1,0,96,0],[0,0,59,0,0,0,0,0,0,"basedrum",1,0,1,0,97,0],[0,0,39,0,0,0,0,1,0,"basedrum",1,0,1,0,98,1],[0,0,55,0,0,0,0,1,0,"basedrum",1,0,1,0,99,1],[0,0,39,0,0,0,0,0,0,"basedrum",1,0,1,0,98,0],[0,0,55,0,0,0,0,0,0,"basedrum",1,0,1,0,99,0],[0,0,39,0,0,0,0,1,0,"basedrum",1,0,1,0,100,1],[0,0,55,0,0,0,0,1,0,"basedrum",1,0,1,0,101,1],[0,0,39,0,0,0,0,0,0,"basedrum",1,0,1,0,100,0],[0,0,55,0,0,0,0,0,0,"basedrum",1,0,1,0,101,0],[0,0,47,0,0,0,0,1,0,"basedrum",1,0,1,0,102,1],[0,0,63,0,0,0,0,1,0,"basedrum",1,0,1,0,103,1],[0,0,47,0,0,0,0,0,0,"basedrum",1,0,1,0,102,0],[0,0,63,0,0,0,0,0,0,"basedrum",1,0,1,0,103,0],[0,0,47,0,0,0,0,1,0,"basedrum",1,0,1,0,104,1],[0,0,63,0,0,0,0,1,0,"basedrum",1,0,1,0,105,1],[0,0,47,0,0,0,0,0,0,"basedrum",1,0,1,0,104,0],[0,0,63,0,0,0,0,0,0,"basedrum",1,0,1,0,105,0],[0,0,63,0,0,0,0,1,0,"basedrum",1,0,1,0,107,1],[0,0,47,0,0,0,0,1,0,"basedrum",1,0,1,0,108,1],[0,0,63,0,0,0,0,0,0,"basedrum",1,0,1,0,107,0],[0,0,47,0,0,0,0,0,0,"basedrum",1,0,1,0,108,0],[0,0,55,0,0,0,0,1,0,"basedrum",1,0,1,0,109,1],[0,0,39,0,0,0,0,1,0,"basedrum",1,0,1,0,110,1],[0,0,55,0,0,0,0,0,0,"basedrum",1,0,1,0,109,0],[0,0,39,0,0,0,0,0,0,"basedrum",1,0,1,0,110,0],[0,0,59,0,0,0,0,1,0,"basedrum",1,0,1,0,111,1],[0,0,43,0,0,0,0,1,0,"basedrum",1,0,1,0,112,1],[0,0,59,0,0,0,0,0,0,"basedrum",1,0,1,0,111,0],[0,0,43,0,0,0,0,0,0,"basedrum",1,0,1,0,112,0],[0,0,51,0,0,0,0,1,0,"basedrum",1,0,1,0,113,1],[0,0,35,0,0,0,0,1,0,"basedrum",1,0,1,0,114,1],[0,0,51,0,0,0,0,0,0,"basedrum",1,0,1,0,113,0],[0,0,35,0,0,0,0,0,0,"basedrum",1,0,1,0,114,0],[0,0,31,0,0,0,0,1,0,"basedrum",1,0,1,0,115,1],[0,0,15,0,0,0,0,1,0,"basedrum",1,0,1,0,116,1],[0,0,31,0,0,0,0,0,0,"basedrum",1,0,1,0,115,0],[0,0,15,0,0,0,0,0,0,"basedrum",1,0,1,0,116,0],[0,0,23,0,0,0,0,1,0,"basedrum",1,0,1,0,117,1],[0,0,7,0,0,0,0,1,0,"basedrum",1,0,1,0,118,1],[0,0,23,0,0,0,0,0,0,"basedrum",1,0,1,0,117,0],[0,0,7,0,0,0,0,0,0,"basedrum",1,0,1,0,118,0],[0,0,27,0,0,0,0,1,0,"basedrum",1,0,1,0,119,1],[0,0,11,0,0,0,0,1,0,"basedrum",1,0,1,0,120,1],[0,0,27,0,0,0,0,0,0,"basedrum",1,0,1,0,119,0],[0,0,11,0,0,0,0,0,0,"basedrum",1,0,1,0,120,0],[0,0,19,0,0,0,0,1,0,"basedrum",1,0,1,0,121,1],[0,0,3,0,0,0,0,1,0,"basedrum",1,0,1,0,122,1],[0,0,19,0,0,0,0,0,0,"basedrum",1,0,1,0,121,0],[0,0,3,0,0,0,0,0,0,"basedrum",1,0,1,0,122,0],[0,1,61,1,0,0,0,0,0,"basedrum",1,0,1,16,15,80],[0,0,1,0,0,0,0,0,1,"harp",1,0,1,16,152,0],[0,0,0,2,0,0,0,0,1,"harp",1,0,1,0,153,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,0,27,0,0],[0,1,63,1,0,0,0,0,1,"basedrum",1,0,0,8,154,800],[0,1,61,1,0,0,0,0,1,"basedrum",1,0,0,8,155,816],[0,0,3,0,0,0,0,0,0,"harp",1,0,1,2,156,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,157,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,158,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,159,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,160,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,161,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,162,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,163,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,164,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,165,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,166,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,167,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,168,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,169,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,170,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,171,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,172,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,173,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,174,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,175,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,176,0],[0,0,1,0,0,0,0,1,0,"basedrum",1,0,1,16,59,1],[0,0,1,0,0,0,0,0,0,"basedrum",1,0,1,16,59,0],[1,63,63,63,0,0,1,0,0,"bit",1,0,1,0,1,15],[1,63,63,63,0,0,1,0,1,"harp",1,0,0,24,1,15],[0,63,63,63,0,0,0,0,0,"hat",1,0,1,16,1,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,177,0],[0,0,1,0,0,0,0,0,0,"harp",0,0,2,2,177,0],[0,0,1,0,0,0,0,0,0,"skeleton",0,0,1,18,178,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,18,179,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,18,180,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,18,181,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,18,182,0],[0,0,1,0,0,0,0,0,0,"wither_skeleton",0,0,1,18,178,0],[0,0,1,0,0,0,0,0,0,"zombie",0,0,1,18,178,0],[0,0,1,0,0,0,0,0,0,"custom_head",0,0,1,18,178,0],[0,0,1,0,0,0,0,0,0,"creeper",0,0,1,18,178,0],[0,0,1,0,0,0,0,0,0,"dragon",0,0,1,18,178,0],[0,0,1,0,0,0,0,0,0,"piglin",0,0,1,18,183,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,18,184,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,18,185,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,18,186,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,18,187,0],[0,0,3,0,0,0,0,0,0,"harp",1,0,1,3,188,0],[0,0,3,0,0,0,0,0,0,"harp",1,0,1,3,189,0],[0,0,1,0,1,0,0,1,1,"bass",1,0,1,16,59,1],[0,0,1,0,1,0,0,0,1,"bass",1,0,1,16,59,0],[0,0,33,0,1,0,0,1,1,"bass",1,0,1,16,60,1],[0,0,33,0,1,0,0,0,1,"bass",1,0,1,16,60,0],[0,0,17,0,1,0,0,1,1,"bass",1,0,1,16,61,1],[0,0,17,0,1,0,0,0,1,"bass",1,0,1,16,61,0],[0,0,5,0,1,0,0,1,1,"bass",1,0,1,16,62,1],[0,0,5,0,1,0,0,0,1,"bass",1,0,1,16,62,0],[0,0,9,0,1,0,0,1,1,"bass",1,0,1,16,63,1],[0,0,9,0,1,0,0,0,1,"bass",1,0,1,16,63,0],[0,0,0,0,1,0,0,0,0,"harp",1,0,1,2,0,0],[0,1,1,1,1,0,0,0,0,"harp",0,0,1,18,71,0],[0,1,1,1,1,0,0,0,0,"bass",1,0,1,16,72,736],[0,63,63,63,1,0,1,0,0,"harp",1,0,1,0,1,15],[0,0,1,2,0,0,0,0,1,"harp",1,0,1,16,190,0],[0,0,0,2,0,0,0,0,1,"harp",1,0,1,16,191,0],[0,0,0,2,0,0,0,0,1,"harp",1,0,1,16,192,0],[0,0,0,2,0,0,0,0,1,"harp",1,0,1,16,193,0],[0,0,0,2,0,0,0,0,1,"harp",1,0,1,16,194,0],[1,63,63,63,0,0,0,0,0,"harp",1,0,1,0,1,1],[1,63,63,63,0,0,0,1,0,"harp",1,0,0,11,1,1],[1,63,63,63,0,0,0,0,0,"harp",1,0,0,11,1,0],[0,0,0,0,0,0,0,1,0,"harp",0,1,0,8,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,1,0,8,0,0],[0,8,8,8,0,0,0,1,0,"harp",1,0,1,0,66,1],[0,8,8,8,0,0,0,0,0,"harp",1,0,1,0,66,0],[0,2,2,2,0,0,0,1,0,"harp",1,0,1,0,130,1],[0,2,2,2,0,0,0,0,0,"harp",1,0,1,0,130,0],[0,1,1,1,0,0,0,1,0,"harp",1,0,1,0,131,1],[0,1,1,1,0,0,0,0,0,"harp",1,0,1,0,131,0],[0,4,4,4,0,0,0,1,0,"harp",1,0,1,0,68,1],[0,4,4,4,0,0,0,0,0,"harp",1,0,1,0,68,0],[0,32,32,32,0,0,0,1,0,"harp",1,0,1,0,67,1],[0,32,32,32,0,0,0,0,0,"harp",1,0,1,0,67,0],[0,16,16,16,0,0,0,1,0,"harp",1,0,1,0,65,1],[0,16,16,16,0,0,0,0,0,"harp",1,0,1,0,65,0],[0,63,63,63,0,0,1,0,0,"hat",1,0,1,0,1,15],[1,63,63,63,0,0,1,0,0,"banjo",1,0,1,0,1,15],[0,1,1,1,0,0,0,0,0,"harp",0,0,1,0,195,0],[1,63,63,63,0,0,1,0,0,"chime",1,0,0,0,1,15],[1,63,63,63,0,0,1,0,0,"chime",1,0,1,0,1,15],[0,2,2,2,0,0,0,1,0,"chime",1,0,1,0,53,593],[0,2,2,2,0,0,0,0,0,"chime",1,0,1,0,53,592],[0,1,1,1,0,0,0,1,0,"chime",1,0,1,0,54,609],[0,1,1,1,0,0,0,0,0,"chime",1,0,1,0,54,608],[1,63,63,63,0,0,1,1,0,"chime",1,0,1,0,1,15],[0,6,6,6,0,0,0,1,0,"chime",1,0,1,0,29,209],[0,6,6,6,0,0,0,0,0,"chime",1,0,1,0,29,208],[0,22,22,22,0,0,0,1,0,"chime",1,0,1,0,30,225],[0,22,22,22,0,0,0,0,0,"chime",1,0,1,0,30,224],[0,38,38,38,0,0,0,1,0,"chime",1,0,1,0,31,241],[0,38,38,38,0,0,0,0,0,"chime",1,0,1,0,31,240],[0,2,2,2,0,0,0,1,0,"chime",1,0,1,0,32,257],[0,2,2,2,0,0,0,0,0,"chime",1,0,1,0,32,256],[0,2,2,2,0,0,0,1,0,"chime",1,0,1,0,33,273],[0,2,2,2,0,0,0,0,0,"chime",1,0,1,0,33,272],[0,5,5,5,0,0,0,1,0,"chime",1,0,1,0,34,289],[0,5,5,5,0,0,0,0,0,"chime",1,0,1,0,34,288],[0,21,21,21,0,0,0,1,0,"chime",1,0,1,0,35,305],[0,21,21,21,0,0,0,0,0,"chime",1,0,1,0,35,304],[0,37,37,37,0,0,0,1,0,"chime",1,0,1,0,36,321],[0,37,37,37,0,0,0,0,0,"chime",1,0,1,0,36,320],[0,1,1,1,0,0,0,1,0,"chime",1,0,1,0,37,337],[0,1,1,1,0,0,0,0,0,"chime",1,0,1,0,37,336],[0,1,1,1,0,0,0,1,0,"chime",1,0,1,0,38,353],[0,1,1,1,0,0,0,0,0,"chime",1,0,1,0,38,352],[0,10,10,10,0,0,0,1,0,"chime",1,0,1,0,39,369],[0,10,10,10,0,0,0,0,0,"chime",1,0,1,0,39,368],[0,42,42,42,0,0,0,1,0,"chime",1,0,1,0,40,385],[0,42,42,42,0,0,0,0,0,"chime",1,0,1,0,40,384],[0,26,26,26,0,0,0,1,0,"chime",1,0,1,0,41,401],[0,26,26,26,0,0,0,0,0,"chime",1,0,1,0,41,400],[0,2,2,2,0,0,0,1,0,"chime",1,0,1,0,42,417],[0,2,2,2,0,0,0,0,0,"chime",1,0,1,0,42,416],[0,2,2,2,0,0,0,1,0,"chime",1,0,1,0,43,433],[0,2,2,2,0,0,0,0,0,"chime",1,0,1,0,43,432],[0,9,9,9,0,0,0,1,0,"chime",1,0,1,0,44,449],[0,9,9,9,0,0,0,0,0,"chime",1,0,1,0,44,448],[0,41,41,41,0,0,0,1,0,"chime",1,0,1,0,45,465],[0,41,41,41,0,0,0,0,0,"chime",1,0,1,0,45,464],[0,25,25,25,0,0,0,1,0,"chime",1,0,1,0,46,481],[0,25,25,25,0,0,0,0,0,"chime",1,0,1,0,46,480],[0,1,1,1,0,0,0,1,0,"chime",1,0,1,0,47,497],[0,1,1,1,0,0,0,0,0,"chime",1,0,1,0,47,496],[0,1,1,1,0,0,0,1,0,"chime",1,0,1,0,48,513],[0,1,1,1,0,0,0,0,0,"chime",1,0,1,0,48,512],[0,18,18,18,0,0,0,1,0,"chime",1,0,1,0,49,529],[0,18,18,18,0,0,0,0,0,"chime",1,0,1,0,49,528],[0,17,17,17,0,0,0,1,0,"chime",1,0,1,0,50,545],[0,17,17,17,0,0,0,0,0,"chime",1,0,1,0,50,544],[0,34,34,34,0,0,0,1,0,"chime",1,0,1,0,51,561],[0,34,34,34,0,0,0,0,0,"chime",1,0,1,0,51,560],[0,33,33,33,0,0,0,1,0,"chime",1,0,1,0,52,577],[0,33,33,33,0,0,0,0,0,"chime",1,0,1,0,52,576],[0,0,3,0,0,0,0,1,0,"chime",1,0,1,0,75,1],[0,0,19,0,0,0,0,1,0,"chime",1,0,1,0,76,1],[0,0,3,0,0,0,0,0,0,"chime",1,0,1,0,75,0],[0,0,19,0,0,0,0,0,0,"chime",1,0,1,0,76,0],[0,0,0,0,0,0,0,1,0,"chime",1,0,1,0,0,1],[0,0,19,0,0,0,0,1,0,"chime",1,0,1,0,77,1],[0,0,0,0,0,0,0,0,0,"chime",1,0,1,0,0,0],[0,0,19,0,0,0,0,0,0,"chime",1,0,1,0,77,0],[0,0,11,0,0,0,0,1,0,"chime",1,0,1,0,78,1],[0,0,27,0,0,0,0,1,0,"chime",1,0,1,0,79,1],[0,0,11,0,0,0,0,0,0,"chime",1,0,1,0,78,0],[0,0,27,0,0,0,0,0,0,"chime",1,0,1,0,79,0],[0,0,11,0,0,0,0,1,0,"chime",1,0,1,0,80,1],[0,0,27,0,0,0,0,1,0,"chime",1,0,1,0,81,1],[0,0,11,0,0,0,0,0,0,"chime",1,0,1,0,80,0],[0,0,27,0,0,0,0,0,0,"chime",1,0,1,0,81,0],[0,0,7,0,0,0,0,1,0,"chime",1,0,1,0,82,1],[0,0,23,0,0,0,0,1,0,"chime",1,0,1,0,83,1],[0,0,7,0,0,0,0,0,0,"chime",1,0,1,0,82,0],[0,0,23,0,0,0,0,0,0,"chime",1,0,1,0,83,0],[0,0,7,0,0,0,0,1,0,"chime",1,0,1,0,84,1],[0,0,23,0,0,0,0,1,0,"chime",1,0,1,0,85,1],[0,0,7,0,0,0,0,0,0,"chime",1,0,1,0,84,0],[0,0,23,0,0,0,0,0,0,"chime",1,0,1,0,85,0],[0,0,15,0,0,0,0,1,0,"chime",1,0,1,0,86,1],[0,0,31,0,0,0,0,1,0,"chime",1,0,1,0,87,1],[0,0,15,0,0,0,0,0,0,"chime",1,0,1,0,86,0],[0,0,31,0,0,0,0,0,0,"chime",1,0,1,0,87,0],[0,0,15,0,0,0,0,1,0,"chime",1,0,1,0,88,1],[0,0,31,0,0,0,0,1,0,"chime",1,0,1,0,89,1],[0,0,15,0,0,0,0,0,0,"chime",1,0,1,0,88,0],[0,0,31,0,0,0,0,0,0,"chime",1,0,1,0,89,0],[0,0,35,0,0,0,0,1,0,"chime",1,0,1,0,90,1],[0,0,51,0,0,0,0,1,0,"chime",1,0,1,0,91,1],[0,0,35,0,0,0,0,0,0,"chime",1,0,1,0,90,0],[0,0,51,0,0,0,0,0,0,"chime",1,0,1,0,91,0],[0,0,35,0,0,0,0,1,0,"chime",1,0,1,0,92,1],[0,0,51,0,0,0,0,1,0,"chime",1,0,1,0,93,1],[0,0,35,0,0,0,0,0,0,"chime",1,0,1,0,92,0],[0,0,51,0,0,0,0,0,0,"chime",1,0,1,0,93,0],[0,0,43,0,0,0,0,1,0,"chime",1,0,1,0,94,1],[0,0,59,0,0,0,0,1,0,"chime",1,0,1,0,95,1],[0,0,43,0,0,0,0,0,0,"chime",1,0,1,0,94,0],[0,0,59,0,0,0,0,0,0,"chime",1,0,1,0,95,0],[0,0,43,0,0,0,0,1,0,"chime",1,0,1,0,96,1],[0,0,59,0,0,0,0,1,0,"chime",1,0,1,0,97,1],[0,0,43,0,0,0,0,0,0,"chime",1,0,1,0,96,0],[0,0,59,0,0,0,0,0,0,"chime",1,0,1,0,97,0],[0,0,39,0,0,0,0,1,0,"chime",1,0,1,0,98,1],[0,0,55,0,0,0,0,1,0,"chime",1,0,1,0,99,1],[0,0,39,0,0,0,0,0,0,"chime",1,0,1,0,98,0],[0,0,55,0,0,0,0,0,0,"chime",1,0,1,0,99,0],[0,0,39,0,0,0,0,1,0,"chime",1,0,1,0,100,1],[0,0,55,0,0,0,0,1,0,"chime",1,0,1,0,101,1],[0,0,39,0,0,0,0,0,0,"chime",1,0,1,0,100,0],[0,0,55,0,0,0,0,0,0,"chime",1,0,1,0,101,0],[0,0,47,0,0,0,0,1,0,"chime",1,0,1,0,102,1],[0,0,63,0,0,0,0,1,0,"chime",1,0,1,0,103,1],[0,0,47,0,0,0,0,0,0,"chime",1,0,1,0,102,0],[0,0,63,0,0,0,0,0,0,"chime",1,0,1,0,103,0],[0,0,47,0,0,0,0,1,0,"chime",1,0,1,0,104,1],[0,0,63,0,0,0,0,1,0,"chime",1,0,1,0,105,1],[0,0,47,0,0,0,0,0,0,"chime",1,0,1,0,104,0],[0,0,63,0,0,0,0,0,0,"chime",1,0,1,0,105,0],[0,2,2,2,0,0,0,1,0,"bass",1,0,1,0,53,593],[0,2,2,2,0,0,0,0,0,"bass",1,0,1,0,53,592],[0,1,1,1,0,0,0,1,0,"bass",1,0,1,0,54,609],[0,1,1,1,0,0,0,0,0,"bass",1,0,1,0,54,608],[1,63,63,63,0,0,1,1,0,"bass",1,0,1,0,1,15],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,0,196,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,0,197,0],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,0,198,0],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,199,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,200,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,201,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,202,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,203,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,204,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,205,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,206,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,207,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,208,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,209,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,210,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,211,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,212,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,213,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,214,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,215,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,216,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,217,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,218,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,219,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,220,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,221,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,222,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,223,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,224,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,225,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,226,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,227,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,1,2,228,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,229,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,230,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,231,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,232,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,233,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,234,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,235,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,236,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,237,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,238,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,239,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,240,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,241,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,242,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,243,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,244,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,245,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,246,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,247,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,248,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,249,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,250,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,251,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,252,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,253,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,254,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,255,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,256,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,257,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,258,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,259,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,1,2,260,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,261,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,262,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,0,2,1,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,263,0],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,264,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,0,27,0,1],[0,63,63,63,0,0,0,0,0,"chime",1,0,0,2,1,1],[1,63,63,63,0,0,1,0,0,"xylophone",1,0,1,0,1,15],[0,63,63,63,1,0,1,0,0,"basedrum",1,0,1,0,1,15],[1,63,63,63,0,0,0,0,1,"harp",1,0,1,18,1,1],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,1,1,1,15],[0,0,1,0,0,0,0,0,0,"harp",1,0,0,2,265,0],[0,0,1,0,0,0,0,0,0,"harp",1,0,0,2,266,0],[0,0,3,0,0,0,0,0,0,"harp",1,0,1,0,267,0],[0,0,1,0,0,0,0,1,0,"harp",1,0,1,0,268,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,1,0,268,0],[0,0,0,0,0,0,0,1,0,"basedrum",1,0,0,0,0,1],[0,0,0,0,0,0,0,0,0,"basedrum",1,0,0,0,0,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,1,2,269,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,269,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,1,2,270,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,270,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,1,2,271,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,271,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,1,2,272,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,272,0],[0,0,0,0,0,0,0,1,0,"hat",1,0,1,16,273,1],[0,0,0,0,0,0,0,0,0,"hat",1,0,1,16,273,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,274,0],[0,2,2,2,0,0,0,1,0,"harp",0,0,1,2,275,1],[0,2,2,2,0,0,0,0,0,"harp",0,0,1,2,275,0],[1,63,63,63,0,0,1,0,1,"bass",1,0,1,16,1,15],[0,0,2,0,0,0,0,0,0,"harp",1,0,1,3,276,0],[0,0,2,0,0,0,0,0,0,"harp",1,0,1,3,277,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,3,278,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,3,279,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,3,280,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,3,281,0],[0,0,1,0,0,0,0,0,0,"harp",1,0,1,3,282,0],[0,0,1,0,0,0,0,0,0,"harp",1,0,1,3,283,0],[0,1,1,1,1,0,0,0,1,"bass",1,0,1,16,284,704],[0,1,1,1,0,0,0,0,0,"basedrum",1,0,1,0,285,832],[0,0,51,0,0,0,0,0,0,"harp",1,0,1,18,286,0],[0,0,15,0,0,0,0,0,0,"harp",1,0,1,18,287,0],[0,0,2,0,0,0,0,0,0,"harp",1,0,1,18,288,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,18,289,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,18,290,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,18,291,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,18,292,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,18,293,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,18,294,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,1,2,295,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,295,0],[0,0,1,0,0,0,0,1,0,"harp",1,0,1,2,296,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,1,2,296,0],[0,1,1,1,0,0,0,1,0,"bass",1,0,1,16,297,1],[0,1,1,1,0,0,0,0,0,"bass",1,0,1,16,297,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,0,0],[1,63,63,63,0,0,1,0,0,"harp",1,0,0,24,1,15],[1,63,63,63,0,0,0,0,0,"harp",1,0,0,24,1,1],[0,61,61,63,0,0,0,0,1,"bass",1,0,1,0,298,0],[0,61,61,63,0,0,0,0,1,"bass",1,0,2,0,298,0],[1,63,63,63,1,0,1,0,0,"harp",1,0,1,0,1,15],[0,63,63,63,0,0,0,0,0,"harp",1,0,1,0,106,1],[1,63,63,63,0,0,1,0,1,"basedrum",1,0,1,3,1,15],[1,63,63,63,0,0,1,0,0,"harp",1,0,1,3,1,15],[0,0,1,0,0,0,0,1,0,"harp",0,0,1,2,299,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,299,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,1,2,300,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,300,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,1,2,301,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,301,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,1,2,302,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,1,2,302,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,1,2,303,0],[0,0,0,0,0,0,0,1,0,"chime",0,0,1,2,304,1],[0,0,0,0,0,0,0,0,0,"chime",0,0,1,2,304,0],[0,0,0,0,0,0,0,1,0,"chime",0,0,1,2,305,1],[0,0,0,0,0,0,0,0,0,"chime",0,0,1,2,305,0],[0,0,0,0,0,0,0,1,0,"chime",0,0,1,2,306,1],[0,0,0,0,0,0,0,0,0,"chime",0,0,1,2,306,0],[0,0,0,0,0,0,0,1,0,"chime",0,0,1,2,307,1],[0,0,0,0,0,0,0,0,0,"chime",0,0,1,2,307,0],[0,0,1,0,0,0,0,1,0,"chime",0,0,1,2,308,1],[0,0,1,0,0,0,0,0,0,"chime",0,0,1,2,308,0],[0,0,2,0,0,0,0,1,0,"chime",0,0,1,2,309,1],[0,0,2,0,0,0,0,0,0,"chime",0,0,1,2,309,0],[1,63,63,63,0,0,1,0,0,"harp",1,0,0,2,1,15],[0,0,0,0,0,0,0,1,0,"harp",1,0,1,2,304,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,304,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,1,2,305,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,305,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,1,2,306,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,306,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,1,2,307,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,1,2,307,0],[0,0,1,0,0,0,0,1,0,"harp",1,0,1,2,308,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,1,2,308,0],[0,0,2,0,0,0,0,1,0,"harp",1,0,1,2,309,1],[0,0,2,0,0,0,0,0,0,"harp",1,0,1,2,309,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,310,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,310,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,311,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,311,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,312,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,312,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,313,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,313,0],[0,0,1,0,0,0,0,1,0,"harp",1,0,0,2,314,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,0,2,314,0],[0,0,2,0,0,0,0,1,0,"harp",1,0,0,2,315,1],[0,0,2,0,0,0,0,0,0,"harp",1,0,0,2,315,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,316,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,316,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,317,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,317,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,318,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,318,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,319,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,319,0],[0,0,1,0,0,0,0,1,0,"harp",1,0,0,2,320,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,0,2,320,0],[0,0,2,0,0,0,0,1,0,"harp",1,0,0,2,321,1],[0,0,2,0,0,0,0,0,0,"harp",1,0,0,2,321,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,322,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,322,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,323,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,323,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,324,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,324,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,325,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,325,0],[0,0,1,0,0,0,0,1,0,"harp",1,0,0,2,326,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,0,2,326,0],[0,0,2,0,0,0,0,1,0,"harp",1,0,0,2,327,1],[0,0,2,0,0,0,0,0,0,"harp",1,0,0,2,327,0],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,1,16,1,15],[0,63,63,63,0,0,0,0,0,"hat",1,0,1,0,1,15],[0,0,0,0,0,0,0,0,0,"harp",0,0,0,0,0,1],[0,1,1,1,1,0,0,1,1,"harp",1,0,0,16,54,609],[0,1,1,1,1,0,0,0,1,"harp",1,0,0,16,54,608],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,0,1],[1,63,63,63,0,0,1,0,0,"harp",1,0,0,16,1,15],[0,1,1,1,0,0,0,1,0,"harp",1,0,0,16,54,609],[0,1,1,1,0,0,0,0,0,"harp",1,0,0,16,54,609],[1,63,63,63,0,0,1,0,0,"trumpet",1,0,1,0,1,15],[1,63,63,63,0,0,1,0,0,"trumpet_exposed",1,0,1,0,1,15],[1,63,63,63,0,0,1,0,0,"trumpet_weathered",1,0,1,0,1,15],[1,63,63,63,0,0,1,0,0,"trumpet_oxidized",1,0,1,0,1,15],[0,6,6,6,0,0,0,1,0,"trumpet",1,0,1,0,29,209],[0,6,6,6,0,0,0,0,0,"trumpet",1,0,1,0,29,208],[0,22,22,22,0,0,0,1,0,"trumpet",1,0,1,0,30,225],[0,22,22,22,0,0,0,0,0,"trumpet",1,0,1,0,30,224],[0,38,38,38,0,0,0,1,0,"trumpet",1,0,1,0,31,241],[0,38,38,38,0,0,0,0,0,"trumpet",1,0,1,0,31,240],[0,2,2,2,0,0,0,1,0,"trumpet",1,0,1,0,32,257],[0,2,2,2,0,0,0,0,0,"trumpet",1,0,1,0,32,256],[0,2,2,2,0,0,0,1,0,"trumpet",1,0,1,0,33,273],[0,2,2,2,0,0,0,0,0,"trumpet",1,0,1,0,33,272],[0,5,5,5,0,0,0,1,0,"trumpet",1,0,1,0,34,289],[0,5,5,5,0,0,0,0,0,"trumpet",1,0,1,0,34,288],[0,21,21,21,0,0,0,1,0,"trumpet",1,0,1,0,35,305],[0,21,21,21,0,0,0,0,0,"trumpet",1,0,1,0,35,304],[0,37,37,37,0,0,0,1,0,"trumpet",1,0,1,0,36,321],[0,37,37,37,0,0,0,0,0,"trumpet",1,0,1,0,36,320],[0,1,1,1,0,0,0,1,0,"trumpet",1,0,1,0,37,337],[0,1,1,1,0,0,0,0,0,"trumpet",1,0,1,0,37,336],[0,1,1,1,0,0,0,1,0,"trumpet",1,0,1,0,38,353],[0,1,1,1,0,0,0,0,0,"trumpet",1,0,1,0,38,352],[0,10,10,10,0,0,0,1,0,"trumpet",1,0,1,0,39,369],[0,10,10,10,0,0,0,0,0,"trumpet",1,0,1,0,39,368],[0,42,42,42,0,0,0,1,0,"trumpet",1,0,1,0,40,385],[0,42,42,42,0,0,0,0,0,"trumpet",1,0,1,0,40,384],[0,26,26,26,0,0,0,1,0,"trumpet",1,0,1,0,41,401],[0,26,26,26,0,0,0,0,0,"trumpet",1,0,1,0,41,400],[0,2,2,2,0,0,0,1,0,"trumpet",1,0,1,0,42,417],[0,2,2,2,0,0,0,0,0,"trumpet",1,0,1,0,42,416],[0,2,2,2,0,0,0,1,0,"trumpet",1,0,1,0,43,433],[0,2,2,2,0,0,0,0,0,"trumpet",1,0,1,0,43,432],[0,9,9,9,0,0,0,1,0,"trumpet",1,0,1,0,44,449],[0,9,9,9,0,0,0,0,0,"trumpet",1,0,1,0,44,448],[0,41,41,41,0,0,0,1,0,"trumpet",1,0,1,0,45,465],[0,41,41,41,0,0,0,0,0,"trumpet",1,0,1,0,45,464],[0,25,25,25,0,0,0,1,0,"trumpet",1,0,1,0,46,481],[0,25,25,25,0,0,0,0,0,"trumpet",1,0,1,0,46,480],[0,1,1,1,0,0,0,1,0,"trumpet",1,0,1,0,47,497],[0,1,1,1,0,0,0,0,0,"trumpet",1,0,1,0,47,496],[0,1,1,1,0,0,0,1,0,"trumpet",1,0,1,0,48,513],[0,1,1,1,0,0,0,0,0,"trumpet",1,0,1,0,48,512],[0,18,18,18,0,0,0,1,0,"trumpet",1,0,1,0,49,529],[0,18,18,18,0,0,0,0,0,"trumpet",1,0,1,0,49,528],[0,17,17,17,0,0,0,1,0,"trumpet",1,0,1,0,50,545],[0,17,17,17,0,0,0,0,0,"trumpet",1,0,1,0,50,544],[0,34,34,34,0,0,0,1,0,"trumpet",1,0,1,0,51,561],[0,34,34,34,0,0,0,0,0,"trumpet",1,0,1,0,51,560],[0,33,33,33,0,0,0,1,0,"trumpet",1,0,1,0,52,577],[0,33,33,33,0,0,0,0,0,"trumpet",1,0,1,0,52,576],[0,6,6,6,0,0,0,1,0,"trumpet_exposed",1,0,1,0,29,209],[0,6,6,6,0,0,0,0,0,"trumpet_exposed",1,0,1,0,29,208],[0,22,22,22,0,0,0,1,0,"trumpet_exposed",1,0,1,0,30,225],[0,22,22,22,0,0,0,0,0,"trumpet_exposed",1,0,1,0,30,224],[0,38,38,38,0,0,0,1,0,"trumpet_exposed",1,0,1,0,31,241],[0,38,38,38,0,0,0,0,0,"trumpet_exposed",1,0,1,0,31,240],[0,2,2,2,0,0,0,1,0,"trumpet_exposed",1,0,1,0,32,257],[0,2,2,2,0,0,0,0,0,"trumpet_exposed",1,0,1,0,32,256],[0,2,2,2,0,0,0,1,0,"trumpet_exposed",1,0,1,0,33,273],[0,2,2,2,0,0,0,0,0,"trumpet_exposed",1,0,1,0,33,272],[0,5,5,5,0,0,0,1,0,"trumpet_exposed",1,0,1,0,34,289],[0,5,5,5,0,0,0,0,0,"trumpet_exposed",1,0,1,0,34,288],[0,21,21,21,0,0,0,1,0,"trumpet_exposed",1,0,1,0,35,305],[0,21,21,21,0,0,0,0,0,"trumpet_exposed",1,0,1,0,35,304],[0,37,37,37,0,0,0,1,0,"trumpet_exposed",1,0,1,0,36,321],[0,37,37,37,0,0,0,0,0,"trumpet_exposed",1,0,1,0,36,320],[0,1,1,1,0,0,0,1,0,"trumpet_exposed",1,0,1,0,37,337],[0,1,1,1,0,0,0,0,0,"trumpet_exposed",1,0,1,0,37,336],[0,1,1,1,0,0,0,1,0,"trumpet_exposed",1,0,1,0,38,353],[0,1,1,1,0,0,0,0,0,"trumpet_exposed",1,0,1,0,38,352],[0,10,10,10,0,0,0,1,0,"trumpet_exposed",1,0,1,0,39,369],[0,10,10,10,0,0,0,0,0,"trumpet_exposed",1,0,1,0,39,368],[0,42,42,42,0,0,0,1,0,"trumpet_exposed",1,0,1,0,40,385],[0,42,42,42,0,0,0,0,0,"trumpet_exposed",1,0,1,0,40,384],[0,26,26,26,0,0,0,1,0,"trumpet_exposed",1,0,1,0,41,401],[0,26,26,26,0,0,0,0,0,"trumpet_exposed",1,0,1,0,41,400],[0,2,2,2,0,0,0,1,0,"trumpet_exposed",1,0,1,0,42,417],[0,2,2,2,0,0,0,0,0,"trumpet_exposed",1,0,1,0,42,416],[0,2,2,2,0,0,0,1,0,"trumpet_exposed",1,0,1,0,43,433],[0,2,2,2,0,0,0,0,0,"trumpet_exposed",1,0,1,0,43,432],[0,9,9,9,0,0,0,1,0,"trumpet_exposed",1,0,1,0,44,449],[0,9,9,9,0,0,0,0,0,"trumpet_exposed",1,0,1,0,44,448],[0,41,41,41,0,0,0,1,0,"trumpet_exposed",1,0,1,0,45,465],[0,41,41,41,0,0,0,0,0,"trumpet_exposed",1,0,1,0,45,464],[0,25,25,25,0,0,0,1,0,"trumpet_exposed",1,0,1,0,46,481],[0,25,25,25,0,0,0,0,0,"trumpet_exposed",1,0,1,0,46,480],[0,1,1,1,0,0,0,1,0,"trumpet_exposed",1,0,1,0,47,497],[0,1,1,1,0,0,0,0,0,"trumpet_exposed",1,0,1,0,47,496],[0,1,1,1,0,0,0,1,0,"trumpet_exposed",1,0,1,0,48,513],[0,1,1,1,0,0,0,0,0,"trumpet_exposed",1,0,1,0,48,512],[0,18,18,18,0,0,0,1,0,"trumpet_exposed",1,0,1,0,49,529],[0,18,18,18,0,0,0,0,0,"trumpet_exposed",1,0,1,0,49,528],[0,17,17,17,0,0,0,1,0,"trumpet_exposed",1,0,1,0,50,545],[0,17,17,17,0,0,0,0,0,"trumpet_exposed",1,0,1,0,50,544],[0,34,34,34,0,0,0,1,0,"trumpet_exposed",1,0,1,0,51,561],[0,34,34,34,0,0,0,0,0,"trumpet_exposed",1,0,1,0,51,560],[0,33,33,33,0,0,0,1,0,"trumpet_exposed",1,0,1,0,52,577],[0,33,33,33,0,0,0,0,0,"trumpet_exposed",1,0,1,0,52,576],[0,6,6,6,0,0,0,1,0,"trumpet_weathered",1,0,1,0,29,209],[0,6,6,6,0,0,0,0,0,"trumpet_weathered",1,0,1,0,29,208],[0,22,22,22,0,0,0,1,0,"trumpet_weathered",1,0,1,0,30,225],[0,22,22,22,0,0,0,0,0,"trumpet_weathered",1,0,1,0,30,224],[0,38,38,38,0,0,0,1,0,"trumpet_weathered",1,0,1,0,31,241],[0,38,38,38,0,0,0,0,0,"trumpet_weathered",1,0,1,0,31,240],[0,2,2,2,0,0,0,1,0,"trumpet_weathered",1,0,1,0,32,257],[0,2,2,2,0,0,0,0,0,"trumpet_weathered",1,0,1,0,32,256],[0,2,2,2,0,0,0,1,0,"trumpet_weathered",1,0,1,0,33,273],[0,2,2,2,0,0,0,0,0,"trumpet_weathered",1,0,1,0,33,272],[0,5,5,5,0,0,0,1,0,"trumpet_weathered",1,0,1,0,34,289],[0,5,5,5,0,0,0,0,0,"trumpet_weathered",1,0,1,0,34,288],[0,21,21,21,0,0,0,1,0,"trumpet_weathered",1,0,1,0,35,305],[0,21,21,21,0,0,0,0,0,"trumpet_weathered",1,0,1,0,35,304],[0,37,37,37,0,0,0,1,0,"trumpet_weathered",1,0,1,0,36,321],[0,37,37,37,0,0,0,0,0,"trumpet_weathered",1,0,1,0,36,320],[0,1,1,1,0,0,0,1,0,"trumpet_weathered",1,0,1,0,37,337],[0,1,1,1,0,0,0,0,0,"trumpet_weathered",1,0,1,0,37,336],[0,1,1,1,0,0,0,1,0,"trumpet_weathered",1,0,1,0,38,353],[0,1,1,1,0,0,0,0,0,"trumpet_weathered",1,0,1,0,38,352],[0,10,10,10,0,0,0,1,0,"trumpet_weathered",1,0,1,0,39,369],[0,10,10,10,0,0,0,0,0,"trumpet_weathered",1,0,1,0,39,368],[0,42,42,42,0,0,0,1,0,"trumpet_weathered",1,0,1,0,40,385],[0,42,42,42,0,0,0,0,0,"trumpet_weathered",1,0,1,0,40,384],[0,26,26,26,0,0,0,1,0,"trumpet_weathered",1,0,1,0,41,401],[0,26,26,26,0,0,0,0,0,"trumpet_weathered",1,0,1,0,41,400],[0,2,2,2,0,0,0,1,0,"trumpet_weathered",1,0,1,0,42,417],[0,2,2,2,0,0,0,0,0,"trumpet_weathered",1,0,1,0,42,416],[0,2,2,2,0,0,0,1,0,"trumpet_weathered",1,0,1,0,43,433],[0,2,2,2,0,0,0,0,0,"trumpet_weathered",1,0,1,0,43,432],[0,9,9,9,0,0,0,1,0,"trumpet_weathered",1,0,1,0,44,449],[0,9,9,9,0,0,0,0,0,"trumpet_weathered",1,0,1,0,44,448],[0,41,41,41,0,0,0,1,0,"trumpet_weathered",1,0,1,0,45,465],[0,41,41,41,0,0,0,0,0,"trumpet_weathered",1,0,1,0,45,464],[0,25,25,25,0,0,0,1,0,"trumpet_weathered",1,0,1,0,46,481],[0,25,25,25,0,0,0,0,0,"trumpet_weathered",1,0,1,0,46,480],[0,1,1,1,0,0,0,1,0,"trumpet_weathered",1,0,1,0,47,497],[0,1,1,1,0,0,0,0,0,"trumpet_weathered",1,0,1,0,47,496],[0,1,1,1,0,0,0,1,0,"trumpet_weathered",1,0,1,0,48,513],[0,1,1,1,0,0,0,0,0,"trumpet_weathered",1,0,1,0,48,512],[0,18,18,18,0,0,0,1,0,"trumpet_weathered",1,0,1,0,49,529],[0,18,18,18,0,0,0,0,0,"trumpet_weathered",1,0,1,0,49,528],[0,17,17,17,0,0,0,1,0,"trumpet_weathered",1,0,1,0,50,545],[0,17,17,17,0,0,0,0,0,"trumpet_weathered",1,0,1,0,50,544],[0,34,34,34,0,0,0,1,0,"trumpet_weathered",1,0,1,0,51,561],[0,34,34,34,0,0,0,0,0,"trumpet_weathered",1,0,1,0,51,560],[0,33,33,33,0,0,0,1,0,"trumpet_weathered",1,0,1,0,52,577],[0,33,33,33,0,0,0,0,0,"trumpet_weathered",1,0,1,0,52,576],[0,6,6,6,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,29,209],[0,6,6,6,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,29,208],[0,22,22,22,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,30,225],[0,22,22,22,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,30,224],[0,38,38,38,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,31,241],[0,38,38,38,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,31,240],[0,2,2,2,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,32,257],[0,2,2,2,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,32,256],[0,2,2,2,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,33,273],[0,2,2,2,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,33,272],[0,5,5,5,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,34,289],[0,5,5,5,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,34,288],[0,21,21,21,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,35,305],[0,21,21,21,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,35,304],[0,37,37,37,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,36,321],[0,37,37,37,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,36,320],[0,1,1,1,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,37,337],[0,1,1,1,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,37,336],[0,1,1,1,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,38,353],[0,1,1,1,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,38,352],[0,10,10,10,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,39,369],[0,10,10,10,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,39,368],[0,42,42,42,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,40,385],[0,42,42,42,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,40,384],[0,26,26,26,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,41,401],[0,26,26,26,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,41,400],[0,2,2,2,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,42,417],[0,2,2,2,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,42,416],[0,2,2,2,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,43,433],[0,2,2,2,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,43,432],[0,9,9,9,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,44,449],[0,9,9,9,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,44,448],[0,41,41,41,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,45,465],[0,41,41,41,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,45,464],[0,25,25,25,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,46,481],[0,25,25,25,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,46,480],[0,1,1,1,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,47,497],[0,1,1,1,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,47,496],[0,1,1,1,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,48,513],[0,1,1,1,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,48,512],[0,18,18,18,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,49,529],[0,18,18,18,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,49,528],[0,17,17,17,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,50,545],[0,17,17,17,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,50,544],[0,34,34,34,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,51,561],[0,34,34,34,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,51,560],[0,33,33,33,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,52,577],[0,33,33,33,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,52,576],[0,2,2,2,0,0,0,1,0,"trumpet",1,0,1,0,53,593],[0,2,2,2,0,0,0,0,0,"trumpet",1,0,1,0,53,592],[0,1,1,1,0,0,0,1,0,"trumpet",1,0,1,0,54,609],[0,1,1,1,0,0,0,0,0,"trumpet",1,0,1,0,54,608],[1,63,63,63,0,0,1,1,0,"trumpet",1,0,1,0,1,15],[0,2,2,2,0,0,0,1,0,"trumpet_exposed",1,0,1,0,53,593],[0,2,2,2,0,0,0,0,0,"trumpet_exposed",1,0,1,0,53,592],[0,1,1,1,0,0,0,1,0,"trumpet_exposed",1,0,1,0,54,609],[0,1,1,1,0,0,0,0,0,"trumpet_exposed",1,0,1,0,54,608],[1,63,63,63,0,0,1,1,0,"trumpet_exposed",1,0,1,0,1,15],[0,2,2,2,0,0,0,1,0,"trumpet_weathered",1,0,1,0,53,593],[0,2,2,2,0,0,0,0,0,"trumpet_weathered",1,0,1,0,53,592],[0,1,1,1,0,0,0,1,0,"trumpet_weathered",1,0,1,0,54,609],[0,1,1,1,0,0,0,0,0,"trumpet_weathered",1,0,1,0,54,608],[1,63,63,63,0,0,1,1,0,"trumpet_weathered",1,0,1,0,1,15],[0,2,2,2,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,53,593],[0,2,2,2,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,53,592],[0,1,1,1,0,0,0,1,0,"trumpet_oxidized",1,0,1,0,54,609],[0,1,1,1,0,0,0,0,0,"trumpet_oxidized",1,0,1,0,54,608],[1,63,63,63,0,0,1,1,0,"trumpet_oxidized",1,0,1,0,1,15],[0,63,63,63,0,0,0,1,0,"harp",1,0,1,0,1,0],[0,63,63,63,0,0,0,0,0,"harp",1,0,1,0,1,0],[0,63,63,63,0,0,1,0,1,"harp",1,0,1,0,1,15],[0,0,1,0,0,0,0,1,1,"harp",1,0,1,16,59,1],[0,0,1,0,0,0,0,0,1,"harp",1,0,1,16,59,0],[0,0,33,0,0,0,0,1,1,"harp",1,0,1,16,60,1],[0,0,33,0,0,0,0,0,1,"harp",1,0,1,16,60,0],[0,0,17,0,0,0,0,1,1,"harp",1,0,1,16,61,1],[0,0,17,0,0,0,0,0,1,"harp",1,0,1,16,61,0],[0,0,5,0,0,0,0,1,1,"harp",1,0,1,16,62,1],[0,0,5,0,0,0,0,0,1,"harp",1,0,1,16,62,0],[0,0,9,0,0,0,0,1,1,"harp",1,0,1,16,63,1],[0,0,9,0,0,0,0,0,1,"harp",1,0,1,16,63,0],[0,0,1,0,0,0,0,1,1,"harp",0,0,1,18,328,1],[0,0,1,0,0,0,0,0,1,"harp",0,0,1,18,328,0],[0,0,0,0,1,0,0,1,0,"harp",1,0,1,0,196,1],[0,0,0,0,1,0,0,0,0,"harp",1,0,1,0,196,0],[0,0,0,0,1,0,0,1,0,"harp",1,0,1,0,197,1],[0,0,0,0,1,0,0,0,0,"harp",1,0,1,0,197,0],[0,0,3,0,1,0,0,1,0,"harp",1,0,1,0,198,1],[0,0,3,0,1,0,0,0,0,"harp",1,0,1,0,198,0],[0,0,3,0,0,0,0,1,0,"chime",1,0,1,2,329,1],[0,0,3,0,0,0,0,0,0,"chime",1,0,1,2,329,0],[0,0,1,0,0,0,0,1,0,"chime",1,0,1,2,330,1],[0,0,1,0,0,0,0,0,0,"chime",1,0,1,2,330,0],[0,0,2,0,0,0,0,1,0,"chime",1,0,1,2,331,1],[0,0,2,0,0,0,0,0,0,"chime",1,0,1,2,331,0],[0,0,3,0,0,0,0,1,0,"chime",1,0,1,2,332,1],[0,0,3,0,0,0,0,0,0,"chime",1,0,1,2,332,0],[0,0,3,0,0,0,0,1,0,"chime",1,0,1,2,228,1],[0,0,3,0,0,0,0,0,0,"chime",1,0,1,2,228,0],[0,0,3,0,0,0,0,1,0,"chime",1,0,1,2,333,1],[0,0,3,0,0,0,0,0,0,"chime",1,0,1,2,333,0],[0,0,3,0,0,0,0,1,0,"basedrum",1,0,1,2,334,1],[0,0,3,0,0,0,0,0,0,"basedrum",1,0,1,2,334,0],[0,0,1,0,0,0,0,1,0,"basedrum",1,0,1,2,335,1],[0,0,1,0,0,0,0,0,0,"basedrum",1,0,1,2,335,0],[0,0,2,0,0,0,0,1,0,"basedrum",1,0,1,2,336,1],[0,0,2,0,0,0,0,0,0,"basedrum",1,0,1,2,336,0],[0,0,3,0,0,0,0,1,0,"basedrum",1,0,1,2,337,1],[0,0,3,0,0,0,0,0,0,"basedrum",1,0,1,2,337,0],[0,0,3,0,0,0,0,1,0,"basedrum",1,0,1,2,338,1],[0,0,3,0,0,0,0,0,0,"basedrum",1,0,1,2,338,0],[0,0,23,0,0,0,0,1,0,"basedrum",1,0,1,2,339,1],[0,0,23,0,0,0,0,0,0,"basedrum",1,0,1,2,339,0],[0,2,3,2,0,0,0,0,0,"harp",0,0,1,2,340,0],[0,1,1,1,0,0,0,0,0,"harp",0,0,1,2,195,0],[0,0,0,0,0,0,0,1,0,"harp",0,0,1,2,341,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,341,0],[0,0,0,0,0,0,0,1,0,"harp",0,0,1,2,342,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,1,2,342,0],[1,63,63,63,0,0,1,0,0,"harp",1,0,1,0,74,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,0,3,1,15],[0,0,3,0,0,0,0,1,1,"harp",1,0,0,18,156,1],[0,0,3,0,0,0,0,0,1,"harp",1,0,0,18,156,0],[0,0,3,0,0,0,0,1,1,"harp",1,0,1,18,156,1],[0,0,3,0,0,0,0,0,1,"harp",1,0,1,18,156,0],[1,63,63,63,0,0,1,0,1,"harp",1,0,1,16,1,15],[0,0,1,0,0,0,0,1,0,"snare",0,0,1,0,178,1],[0,0,1,0,0,0,0,0,0,"snare",0,0,1,0,178,0]],"lists":{"default":["equip_sulfur_cube","drop_item"],"chest":["equip_chest","drop_item"],"carved_pumpkin":["spawn_golem_from_carved_pumpkin","equip_sulfur_cube","equip"],"glowstone":["charge_respawn_anchor","equip_sulfur_cube","drop_item"],"equipment":["equip","drop_item"],"shulker_box":["place_block"],"tnt":["equip_sulfur_cube","spawn_tnt"],"minecart":["place_minecart","drop_item"],"boat":["place_boat","drop_item"],"flint_and_steel":["ignite"],"default_projectile":["shoot_projectile"],"empty_bucket":["fill_bucket","drop_item"],"filled_bucket":["empty_bucket","drop_item"],"bone_meal":["grow_plant"],"shears":["shear"],"glass_bottle":["fill_bottle","drop_item"],"potion":["convert_to_mud","drop_item"],"spawn_egg":["spawn_mob"],"thrown_potion":["shoot_projectile"],"fire_charge":["shoot_projectile"],"wind_charge":["shoot_projectile"],"wither_skeleton_skull":["spawn_wither_from_wither_skeleton_skull","equip"],"firework_rocket":["shoot_projectile"],"armor_stand":["place_armor_stand"],"honeycomb":["transform_block","drop_item"],"brush":["brush_armadillo"]},"shapes":[[],[[0,0,0,16,16,16]],[[0,0,0,3,9,3],[13,0,0,16,9,3],[0,3,3,16,9,16],[3,3,0,13,9,3]],[[0,0,13,3,9,16],[13,0,13,16,9,16],[0,3,0,16,9,13],[3,3,13,13,9,16]],[[0,0,0,3,9,3],[0,0,13,3,9,16],[0,3,3,16,9,13],[3,3,0,16,9,3],[3,3,13,16,9,16]],[[13,0,0,16,9,3],[13,0,13,16,9,16],[0,3,0,13,9,16],[13,3,3,16,9,13]],[[0,0,0,16,4,16],[0,4,0,16,5,8]],[[0,0,0,16,4,16]],[[0,0,0,16,4,16],[0,4,8,16,5,16]],[[0,0,0,16,4,16],[0,4,0,8,5,16]],[[0,0,0,16,4,16],[8,4,0,16,5,16]],[[0,0,4,16,16,16]],[[0,0,0,12,16,16]],[[0,0,0,16,16,12]],[[4,0,0,16,16,16]],[[0,0,0,16,12,16]],[[0,4,0,16,16,16]],[[0,0,0,16,16,4],[6,6,4,10,10,16]],[[0,0,0,16,16,4],[6,6,4,10,10,20]],[[12,0,0,16,16,16],[0,6,6,12,10,10]],[[12,0,0,16,16,16],[-4,6,6,12,10,10]],[[0,0,12,16,16,16],[6,6,0,10,10,12]],[[0,0,12,16,16,16],[6,6,-4,10,10,12]],[[0,0,0,4,16,16],[4,6,6,16,10,10]],[[0,0,0,4,16,16],[4,6,6,20,10,10]],[[6,0,6,10,16,10],[0,12,0,6,16,16],[6,12,0,16,16,6],[6,12,10,16,16,16],[10,12,6,16,16,10]],[[6,-4,6,10,16,10],[0,12,0,6,16,16],[6,12,0,16,16,6],[6,12,10,16,16,16],[10,12,6,16,16,10]],[[0,0,0,16,4,16],[6,4,6,10,16,10]],[[0,0,0,16,4,16],[6,4,6,10,20,10]],[[0,0,0,16,16,8],[0,8,8,16,16,16]],[[0,0,0,8,16,16],[8,0,0,16,16,8],[8,8,8,16,16,16]],[[0,0,0,16,16,8],[8,0,8,16,16,16],[0,8,8,8,16,16]],[[0,0,0,8,16,8],[0,8,8,16,16,16],[8,8,0,16,16,8]],[[8,0,0,16,16,8],[0,8,0,8,16,16],[8,8,8,16,16,16]],[[0,0,0,16,8,16],[0,8,0,16,16,8]],[[0,0,0,16,8,16],[0,8,0,8,16,16],[8,8,0,16,16,8]],[[0,0,0,16,8,16],[0,8,0,16,16,8],[8,8,8,16,16,16]],[[0,0,0,16,8,16],[0,8,0,8,16,8]],[[0,0,0,16,8,16],[8,8,0,16,16,8]],[[0,0,8,16,16,16],[0,8,0,16,16,8]],[[0,0,8,16,16,16],[8,0,0,16,16,8],[0,8,0,8,16,8]],[[0,0,0,8,16,16],[8,0,8,16,16,16],[8,8,0,16,16,8]],[[8,0,8,16,16,16],[0,8,0,8,16,16],[8,8,0,16,16,8]],[[0,0,8,8,16,16],[0,8,0,16,16,8],[8,8,8,16,16,16]],[[0,0,0,16,8,16],[0,8,8,16,16,16]],[[0,0,0,16,8,16],[0,8,8,16,16,16],[8,8,0,16,16,8]],[[0,0,0,16,8,16],[0,8,0,8,16,16],[8,8,8,16,16,16]],[[0,0,0,16,8,16],[8,8,8,16,16,16]],[[0,0,0,16,8,16],[0,8,8,8,16,16]],[[0,0,0,8,16,16],[8,8,0,16,16,16]],[[0,0,0,16,8,16],[0,8,0,8,16,16]],[[8,0,0,16,16,16],[0,8,0,8,16,16]],[[0,0,0,16,8,16],[8,8,0,16,16,16]],[[0,8,0,16,16,16]],[[0,0,0,16,8,16]],[[0,0,11,16,4,16],[0,4,13,16,16,16],[0,12,11,16,16,13]],[[0,0,0,16,4,5],[0,4,0,16,16,3],[0,12,3,16,16,5]],[[11,0,0,16,4,16],[13,4,0,16,16,16],[11,12,0,13,16,16]],[[0,0,0,5,4,16],[0,4,0,3,16,16],[3,12,0,5,16,16]],[[1,0,1,15,14,15]],[[1,0,1,16,14,15]],[[0,0,1,15,14,15]],[[1,0,0,15,14,15]],[[1,0,1,15,14,16]],[[0,0,0,16,15,16]],[[0,0,0,3,16,16]],[[0,0,13,16,16,16]],[[13,0,0,16,16,16]],[[0,0,0,16,16,3]],[[0,14,6,16,16,10]],[[6,14,0,10,16,16]],[[0,0,0,16,2,16]],[[0,0,0,16,6,16]],[[0,0,0,16,10,16]],[[0,0,0,16,14,16]],[[4,0,4,12,24,12]],[[0,0,5,12,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12]],[[0,0,5,11,24,11]],[[4,0,4,12,24,12],[5,0,12,11,24,16]],[[0,0,5,12,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12],[5,0,12,11,24,16]],[[5,0,5,11,24,16]],[[0,0,5,11,24,11],[5,0,11,11,24,16]],[[4,0,4,12,24,12],[5,0,0,11,24,4]],[[0,0,5,12,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12],[5,0,0,11,24,4]],[[5,0,0,11,24,11]],[[0,0,5,11,24,11],[5,0,0,11,24,5]],[[4,0,4,12,24,12],[5,0,0,11,24,4],[5,0,12,11,24,16]],[[0,0,5,12,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12],[5,0,0,11,24,4],[5,0,12,11,24,16]],[[5,0,0,11,24,16]],[[0,0,5,11,24,11],[5,0,0,11,24,5],[5,0,11,11,24,16]],[[4,0,4,12,24,12],[12,0,5,16,24,11]],[[0,0,5,16,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12]],[[5,0,5,16,24,11]],[[0,0,5,16,24,11]],[[4,0,4,12,24,12],[5,0,12,11,24,16],[12,0,5,16,24,11]],[[0,0,5,16,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12],[5,0,12,11,24,16]],[[5,0,5,11,24,16],[11,0,5,16,24,11]],[[0,0,5,16,24,11],[5,0,11,11,24,16]],[[4,0,4,12,24,12],[5,0,0,11,24,4],[12,0,5,16,24,11]],[[0,0,5,16,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12],[5,0,0,11,24,4]],[[5,0,0,11,24,11],[11,0,5,16,24,11]],[[0,0,5,16,24,11],[5,0,0,11,24,5]],[[4,0,4,12,24,12],[5,0,0,11,24,4],[5,0,12,11,24,16],[12,0,5,16,24,11]],[[0,0,5,16,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12],[5,0,0,11,24,4],[5,0,12,11,24,16]],[[5,0,0,11,24,16],[11,0,5,16,24,11]],[[0,0,5,16,24,11],[5,0,0,11,24,5],[5,0,11,11,24,16]],[[1,0,1,15,15,15]],[[0,0,6,16,24,10],[6,0,0,10,24,6],[6,0,10,10,24,16]],[[6,0,0,10,24,16],[10,0,6,16,24,10]],[[0,0,6,16,24,10],[6,0,0,10,24,6]],[[6,0,0,10,24,10],[10,0,6,16,24,10]],[[0,0,6,16,24,10],[6,0,10,10,24,16]],[[6,0,6,10,24,16],[10,0,6,16,24,10]],[[0,0,6,16,24,10]],[[6,0,6,16,24,10]],[[0,0,6,10,24,10],[6,0,0,10,24,6],[6,0,10,10,24,16]],[[6,0,0,10,24,16]],[[0,0,6,10,24,10],[6,0,0,10,24,6]],[[6,0,0,10,24,10]],[[0,0,6,10,24,10],[6,0,10,10,24,16]],[[6,0,6,10,24,16]],[[0,0,6,10,24,10]],[[6,0,6,10,24,10]],[[1,0,1,15,8,15]],[[3,0,1,15,8,15]],[[5,0,1,15,8,15]],[[7,0,1,15,8,15]],[[9,0,1,15,8,15]],[[11,0,1,15,8,15]],[[13,0,1,15,8,15]],[[0,13,0,16,16,16]],[[0,0,0,16,3,16]],[[0,0,7,16,16,9],[7,0,0,9,16,7],[7,0,9,9,16,16]],[[7,0,0,9,16,16],[9,0,7,16,16,9]],[[0,0,7,16,16,9],[7,0,0,9,16,7]],[[7,0,0,9,16,9],[9,0,7,16,16,9]],[[0,0,7,16,16,9],[7,0,9,9,16,16]],[[7,0,7,9,16,16],[9,0,7,16,16,9]],[[0,0,7,16,16,9]],[[7,0,7,16,16,9]],[[0,0,7,9,16,9],[7,0,0,9,16,7],[7,0,9,9,16,16]],[[7,0,0,9,16,16]],[[0,0,7,9,16,9],[7,0,0,9,16,7]],[[7,0,0,9,16,9]],[[0,0,7,9,16,9],[7,0,9,9,16,16]],[[7,0,7,9,16,16]],[[0,0,7,9,16,9]],[[7,0,7,9,16,9]],[[0,6.5,6.5,16,9.5,9.5]],[[6.5,0,6.5,9.5,16,9.5]],[[6.5,6.5,0,9.5,9.5,16]],[[1,0,1,15,1.5,15]],[[1,0,1,15,2,15],[7,2,7,9,14,9]],[[0,0,0,2,16,4],[0,0,12,2,16,16],[2,0,0,4,16,2],[2,0,14,4,16,16],[12,0,0,16,16,2],[12,0,14,16,16,16],[14,0,2,16,16,4],[14,0,12,16,16,14],[0,3,4,16,4,12],[2,3,2,14,4,4],[2,3,12,14,4,14],[4,3,0,12,16,2],[4,3,14,12,16,16],[0,4,4,2,16,12],[14,4,4,16,16,12]],[[0,0,0,16,13,16],[4,13,4,12,16,12]],[[0,0,0,16,13,16]],[[1,0,1,15,16,15]],[[6,7,1,10,12,5]],[[6,7,11,10,12,15]],[[1,7,6,5,12,10]],[[11,7,6,15,12,10]],[[5,5,1,11,12,7]],[[5,5,9,11,12,15]],[[1,5,5,7,12,11]],[[9,5,5,15,12,11]],[[4,3,1,12,12,9]],[[4,3,7,12,12,15]],[[1,3,4,9,12,12]],[[7,3,4,15,12,12]],[[5,8,12,11,11,16],[3,9,9,5,11,16],[5,9,9,13,11,12],[11,9,12,13,11,16]],[[5,8,0,11,11,4],[3,9,0,5,11,7],[5,9,4,13,11,7],[11,9,0,13,11,4]],[[12,8,5,16,11,11],[9,9,3,12,11,13],[12,9,3,16,11,5],[12,9,11,16,11,13]],[[0,8,5,4,11,11],[0,9,3,7,11,5],[0,9,11,7,11,13],[4,9,5,7,11,11]],[[4,6,10,12,11,16],[1,8,6,4,11,16],[4,8,6,15,11,10],[12,8,10,15,11,16]],[[4,6,0,12,11,6],[1,8,0,4,11,10],[4,8,6,15,11,10],[12,8,0,15,11,6]],[[10,6,4,16,11,12],[6,8,1,10,11,15],[10,8,1,16,11,4],[10,8,12,16,11,15]],[[0,6,4,6,11,12],[0,8,1,10,11,4],[0,8,12,10,11,15],[6,8,4,10,11,12]],[[5,0,5,11,6,11]],[[4,0,4,12,8,12]],[[4,4,8,12,12,16]],[[4,4,0,12,12,8]],[[8,4,4,16,12,12]],[[0,4,4,8,12,12]],[[3,0,3,13,8,13]],[[3,4,8,13,12,16]],[[3,4,0,13,12,8]],[[8,4,3,16,12,13]],[[0,4,3,8,12,13]],[[2,0,2,14,4,14],[4,4,3,12,5,13],[6,5,4,10,16,12],[3,10,0,6,16,16],[6,10,0,13,16,4],[6,10,12,13,16,16],[10,10,4,13,16,12]],[[2,0,2,14,4,14],[3,4,4,13,5,12],[4,5,6,12,16,10],[0,10,3,4,16,13],[4,10,3,16,16,6],[4,10,10,16,16,13],[12,10,6,16,16,10]],[[6,0,6,10,11,10],[4,4,4,6,11,12],[6,4,4,12,11,6],[6,4,10,12,11,12],[10,4,6,12,11,10],[0,10,0,4,11,16],[4,10,0,16,11,4],[4,10,12,16,11,16],[12,10,4,16,11,12],[0,11,0,2,16,16],[2,11,0,16,16,2],[2,11,14,16,16,16],[14,11,2,16,16,14]],[[4,4,4,12,11,12],[6,4,0,10,8,4],[0,10,0,4,11,16],[4,10,0,16,11,4],[4,10,12,16,11,16],[12,10,4,16,11,12],[0,11,0,2,16,16],[2,11,0,16,16,2],[2,11,14,16,16,16],[14,11,2,16,16,14]],[[4,4,4,12,11,12],[6,4,12,10,8,16],[0,10,0,4,11,16],[4,10,0,16,11,4],[4,10,12,16,11,16],[12,10,4,16,11,12],[0,11,0,2,16,16],[2,11,0,16,16,2],[2,11,14,16,16,16],[14,11,2,16,16,14]],[[0,4,6,12,8,10],[4,4,4,12,11,6],[4,4,10,12,11,12],[4,8,6,12,11,10],[0,10,0,4,11,16],[4,10,0,16,11,4],[4,10,12,16,11,16],[12,10,4,16,11,12],[0,11,0,2,16,16],[2,11,0,16,16,2],[2,11,14,16,16,16],[14,11,2,16,16,14]],[[4,4,4,12,11,12],[12,4,6,16,8,10],[0,10,0,4,11,16],[4,10,0,16,11,4],[4,10,12,16,11,16],[12,10,4,16,11,12],[0,11,0,2,16,16],[2,11,0,16,16,2],[2,11,14,16,16,16],[14,11,2,16,16,14]],[[0,0,0,16,1,16]],[[6,6,0,10,10,16]],[[0,6,6,16,10,10]],[[6,0,6,10,16,10]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[3,3,0,13,13,3],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[3,3,0,13,13,3],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[3,3,0,13,13,3],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[3,3,0,13,13,3],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[3,3,0,13,13,3],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16]],[[3,0,3,13,16,13],[3,3,0,13,13,3],[3,3,13,13,13,16]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16]],[[3,0,3,13,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[3,3,0,13,13,3]],[[3,0,3,13,16,13],[3,3,0,13,13,3]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[3,3,0,13,13,3]],[[3,0,3,13,13,13],[3,3,0,13,13,3]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[3,3,13,13,13,16]],[[3,0,3,13,16,13],[3,3,13,13,13,16]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[3,3,13,13,13,16]],[[3,0,3,13,13,13],[3,3,13,13,13,16]],[[3,0,3,13,16,13],[0,3,3,3,13,13]],[[3,0,3,13,16,13]],[[3,0,3,13,13,13],[0,3,3,3,13,13]],[[3,0,3,13,13,13]],[[0,3,3,16,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16],[3,13,3,13,16,13]],[[3,3,0,13,13,16],[13,3,3,16,13,13],[3,13,3,13,16,13]],[[0,3,3,16,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16]],[[3,3,0,13,13,16],[13,3,3,16,13,13]],[[0,3,3,16,13,13],[3,3,0,13,13,3],[3,13,3,13,16,13]],[[3,3,0,13,13,13],[13,3,3,16,13,13],[3,13,3,13,16,13]],[[0,3,3,16,13,13],[3,3,0,13,13,3]],[[3,3,0,13,13,13],[13,3,3,16,13,13]],[[0,3,3,16,13,13],[3,3,13,13,13,16],[3,13,3,13,16,13]],[[3,3,3,13,13,16],[13,3,3,16,13,13],[3,13,3,13,16,13]],[[0,3,3,16,13,13],[3,3,13,13,13,16]],[[3,3,3,13,13,16],[13,3,3,16,13,13]],[[0,3,3,16,13,13],[3,13,3,13,16,13]],[[3,3,3,16,13,13],[3,13,3,13,16,13]],[[0,3,3,16,13,13]],[[3,3,3,16,13,13]],[[0,3,3,13,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16],[3,13,3,13,16,13]],[[3,3,0,13,13,16],[3,13,3,13,16,13]],[[0,3,3,13,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16]],[[3,3,0,13,13,16]],[[0,3,3,13,13,13],[3,3,0,13,13,3],[3,13,3,13,16,13]],[[3,3,0,13,13,13],[3,13,3,13,16,13]],[[0,3,3,13,13,13],[3,3,0,13,13,3]],[[3,3,0,13,13,13]],[[0,3,3,13,13,13],[3,3,13,13,13,16],[3,13,3,13,16,13]],[[3,3,3,13,13,16],[3,13,3,13,16,13]],[[0,3,3,13,13,13],[3,3,13,13,13,16]],[[3,3,3,13,13,16]],[[0,3,3,13,13,13],[3,13,3,13,16,13]],[[3,3,3,13,16,13]],[[0,3,3,13,13,13]],[[3,3,3,13,13,13]],[[5,-1,5,11,3,11]],[[3,-1,3,13,5,13]],[[3,0,3,12,7,12]],[[1,0,1,15,7,15]],[[1,0,2,15,16,14]],[[3,0,3,13,10,13]],[[6,0,6,10,6,10]],[[3,0,3,13,6,13]],[[2,0,2,14,6,14]],[[2,0,2,14,7,14]],[[5,5,5,11,11,11]],[[2.5,0,2.5,5.5,16,5.5]],[[0,0,0,2,16,2],[0,0,14,2,16,16],[14,0,0,16,16,2],[14,0,14,16,16,16],[0,14,2,16,16,14],[2,14,0,14,16,2],[2,14,14,14,16,16]],[[2,0,6,4,13,10],[12,0,6,14,13,10],[4,4,2,12,16,14],[2,7,5,4,13,6],[2,7,10,4,13,11],[12,7,5,14,13,6],[12,7,10,14,13,11]],[[6,0,2,10,13,4],[6,0,12,10,13,14],[2,4,4,14,16,12],[5,7,2,6,13,4],[5,7,12,6,13,14],[10,7,2,11,13,4],[10,7,12,11,13,14]],[[4,2,0,12,14,12],[2,5,3,4,11,9],[12,5,3,14,11,9],[2,6,9,4,10,16],[12,6,9,14,10,16]],[[4,2,4,12,14,16],[2,5,7,4,11,13],[12,5,7,14,11,13],[2,6,0,4,10,7],[12,6,0,14,10,7]],[[0,2,4,12,14,12],[3,5,2,9,11,4],[3,5,12,9,11,14],[9,6,2,16,10,4],[9,6,12,16,10,14]],[[4,2,4,16,14,12],[7,5,2,13,11,4],[7,5,12,13,11,14],[0,6,2,7,10,4],[0,6,12,7,10,14]],[[4,0,2,12,12,14],[2,3,5,4,9,11],[12,3,5,14,9,11],[2,9,6,4,16,10],[12,9,6,14,16,10]],[[2,0,4,14,12,12],[5,3,2,11,9,4],[5,3,12,11,9,14],[6,9,2,10,16,4],[6,9,12,10,16,14]],[[0,0,0,16,2,16],[4,2,4,12,14,12]],[[0,0,0,16,9,16]],[[0,0,4,16,16,12]],[[4,0,0,12,16,16]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[7,13,7,9,16,9]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[7,13,0,9,15,13]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[7,13,3,9,15,16]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[0,13,7,13,15,9]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[3,13,7,16,15,9]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[7,13,0,9,15,16]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[0,13,7,16,15,9]],[[5,1,5,11,8,11],[6,8,6,10,10,10]],[[5,0,5,11,7,11],[6,7,6,10,9,10]],[[0,0,0,16,7,16]],[[0,0,0,16,2,16],[0,2,0,2,16,16],[2,2,0,16,16,2],[2,2,14,16,16,16],[14,2,2,16,16,14]],[[7,0,7,9,6,9]],[[5,0,6,11,6,9]],[[5,0,6,10,6,11]],[[5,0,5,11,6,10]],[[1,0,1,15,8,15],[7,8,7,9,14,9]],[[3,3,9,13,13,16]],[[0,3,3,7,13,13]],[[3,3,0,13,13,7]],[[9,3,3,16,13,13]],[[3,0,3,13,7,13]],[[3,9,3,13,16,13]],[[3,3,11,13,13,16]],[[0,3,3,5,13,13]],[[3,3,0,13,13,5]],[[11,3,3,16,13,13]],[[3,0,3,13,5,13]],[[3,11,3,13,16,13]],[[3,3,12,13,13,16]],[[0,3,3,4,13,13]],[[3,3,0,13,13,4]],[[12,3,3,16,13,13]],[[3,0,3,13,4,13]],[[3,12,3,13,16,13]],[[4,4,13,12,12,16]],[[0,4,4,3,12,12]],[[4,4,0,12,12,3]],[[13,4,4,16,12,12]],[[4,0,4,12,3,12]],[[4,13,4,12,16,12]],[[3,0,3,13,14,13]],[[5,0,5,11,16,11]],[[5,0,5,11,11,11]],[[5,5,5,11,16,11]],[[4,0,4,12,16,12]],[[2,0,2,14,16,14]],[[3,0,3,9,16,9]],[[3,0,3,9,11,9]],[[3,5,3,9,16,9]],[[2,0,2,10,16,10]],[[1,0,1,11,16,11]],[[0,0,0,12,16,12]],[[6,0,6,10,16,10],[0,8,0,6,16,16],[6,8,0,16,16,6],[6,8,10,16,16,16],[10,8,6,16,16,10]],[[0,11,0,16,15,16]],[[0,11,0,16,13,16]]],"veils":[null,[[[0,4,16,16]],[[0,4,16,16]],[],[[0,0,16,16]],[[4,0,16,16]],[[4,0,16,16]]],[[[0,0,12,16]],[[0,0,12,16]],[[0,0,12,16]],[[0,0,12,16]],[[0,0,16,16]],[]],[[[0,0,16,12]],[[0,0,16,12]],[[0,0,16,16]],[],[[0,0,12,16]],[[0,0,12,16]]],[[[4,0,16,16]],[[4,0,16,16]],[[4,0,16,16]],[[4,0,16,16]],[],[[0,0,16,16]]],[[[0,0,16,16]],[],[[0,0,16,12]],[[0,0,16,12]],[[0,0,16,12]],[[0,0,16,12]]],[[],[[0,0,16,16]],[[0,4,16,16]],[[0,4,16,16]],[[0,4,16,16]],[[0,4,16,16]]],[[[0,0,16,4]],[[0,0,16,4]],[[0,0,16,16]],[[6,6,10,10]],[[0,0,4,16]],[[0,0,4,16]]],[[[12,0,16,16]],[[12,0,16,16]],[[12,0,16,16]],[[12,0,16,16]],[[6,6,10,10]],[[0,0,16,16]]],[[[0,12,16,16]],[[0,12,16,16]],[[6,6,10,10]],[[0,0,16,16]],[[12,0,16,16]],[[12,0,16,16]]],[[[0,0,4,16]],[[0,0,4,16]],[[0,0,4,16]],[[0,0,4,16]],[[0,0,16,16]],[[6,6,10,10]]],[[[6,6,10,10]],[[0,0,16,16]],[[0,12,16,16]],[[0,12,16,16]],[[0,12,16,16]],[[0,12,16,16]]],[[[0,0,16,16]],[[6,6,10,10]],[[0,0,16,4]],[[0,0,16,4]],[[0,0,16,4]],[[0,0,16,4]]],[[[0,0,16,8]],[[0,0,16,16]],[[0,0,16,16]],[[0,8,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,8,16],[8,8,16,16]]],[[[0,0,8,16],[8,0,16,8]],[[0,0,16,16]],[[0,0,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,16,16]],[[0,0,8,16],[8,8,16,16]]],[[[0,0,16,8],[8,8,16,16]],[[0,0,16,16]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,16,16]]],[[[0,0,8,8]],[[0,0,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,8,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,8,16,16]]],[[[8,0,16,8]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]],[[0,8,16,16]],[[0,8,16,16]],[[0,0,8,16],[8,8,16,16]]],[[[0,0,16,16]],[[0,0,16,8]],[[0,0,16,16]],[[0,0,16,8]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,8],[0,8,8,16]]],[[[0,0,16,16]],[[0,0,8,16],[8,0,16,8]],[[0,0,16,16]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,16]],[[0,0,16,8],[0,8,8,16]]],[[[0,0,16,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,16]]],[[[0,0,16,16]],[[0,0,8,8]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,8]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,8]]],[[[0,0,16,16]],[[8,0,16,8]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8]],[[0,0,16,8]],[[0,0,16,8],[0,8,8,16]]],[[[0,8,16,16]],[[0,0,16,16]],[[0,8,16,16]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]],[[8,0,16,16],[0,8,8,16]]],[[[0,8,16,16],[8,0,16,8]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]],[[0,0,16,16]]],[[[0,0,8,16],[8,8,16,16]],[[0,0,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,16,16]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]]],[[[8,8,16,16]],[[0,0,16,16]],[[0,8,16,16]],[[8,0,16,16],[0,8,8,16]],[[0,8,16,16]],[[8,0,16,16],[0,8,8,16]]],[[[0,8,8,16]],[[0,0,16,16]],[[0,8,16,16]],[[0,0,8,16],[8,8,16,16]],[[8,0,16,16],[0,8,8,16]],[[0,8,16,16]]],[[[0,0,16,16]],[[0,8,16,16]],[[0,0,16,8]],[[0,0,16,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8],[8,8,16,16]]],[[[0,0,16,16]],[[0,8,16,16],[8,0,16,8]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,16]]],[[[0,0,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,16]],[[0,0,16,16]],[[0,0,16,8],[8,8,16,16]]],[[[0,0,16,16]],[[8,8,16,16]],[[0,0,16,8]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8]],[[0,0,16,8],[8,8,16,16]]],[[[0,0,16,16]],[[0,8,8,16]],[[0,0,16,8]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8]]],[[[0,0,8,16]],[[0,0,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,16,16]],[[0,8,16,16]]],[[[0,0,16,16]],[[0,0,8,16]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,16]],[[0,0,16,8]]],[[[8,0,16,16]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]],[[8,0,16,16],[0,8,8,16]],[[0,8,16,16]],[[0,0,16,16]]],[[[0,0,16,16]],[[8,0,16,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8]],[[0,0,16,16]]],[[],[[0,0,16,16]],[[0,8,16,16]],[[0,8,16,16]],[[0,8,16,16]],[[0,8,16,16]]],[[[0,0,16,16]],[],[[0,0,16,8]],[[0,0,16,8]],[[0,0,16,8]],[[0,0,16,8]]],[[[0,11,16,16]],[[0,11,16,16]],[],[[0,0,16,16]],[[11,0,16,4],[13,4,16,16],[11,12,13,16]],[[11,0,16,4],[13,4,16,16],[11,12,13,16]]],[[[0,0,16,5]],[[0,0,16,5]],[[0,0,16,16]],[],[[0,0,5,4],[0,4,3,16],[3,12,5,16]],[[0,0,5,4],[0,4,3,16],[3,12,5,16]]],[[[11,0,16,16]],[[11,0,16,16]],[[11,0,16,4],[13,4,16,16],[11,12,13,16]],[[11,0,16,4],[13,4,16,16],[11,12,13,16]],[],[[0,0,16,16]]],[[[0,0,5,16]],[[0,0,5,16]],[[0,0,5,4],[0,4,3,16],[3,12,5,16]],[[0,0,5,4],[0,4,3,16],[3,12,5,16]],[[0,0,16,16]],[]],[[[0,0,16,16]],[],[[0,0,16,15]],[[0,0,16,15]],[[0,0,16,15]],[[0,0,16,15]]],[[[0,0,16,16]],[],[[0,0,16,2]],[[0,0,16,2]],[[0,0,16,2]],[[0,0,16,2]]],[[[0,0,16,16]],[],[[0,0,16,4]],[[0,0,16,4]],[[0,0,16,4]],[[0,0,16,4]]],[[[0,0,16,16]],[],[[0,0,16,6]],[[0,0,16,6]],[[0,0,16,6]],[[0,0,16,6]]],[[[0,0,16,16]],[],[[0,0,16,10]],[[0,0,16,10]],[[0,0,16,10]],[[0,0,16,10]]],[[[0,0,16,16]],[],[[0,0,16,14]],[[0,0,16,14]],[[0,0,16,14]],[[0,0,16,14]]],[[[0,0,16,16]],[[0,0,16,16]],[[0,0,16,16]],[[0,0,16,16]],[[0,0,16,16]],[[0,0,16,16]]],[[[0,0,16,16]],[[4,4,12,12]],[[0,0,16,13]],[[0,0,16,13]],[[0,0,16,13]],[[0,0,16,13]]],[[[0,0,16,16]],[],[[0,0,16,13]],[[0,0,16,13]],[[0,0,16,13]],[[0,0,16,13]]],[[[0,0,16,16]],[],[[0,0,16,9]],[[0,0,16,9]],[[0,0,16,9]],[[0,0,16,9]]]],"items":{"wall_post_override":["brown_mushroom","red_mushroom","torch","oak_sign","spruce_sign","birch_sign","acacia_sign","cherry_sign","jungle_sign","dark_oak_sign","pale_oak_sign","mangrove_sign","poplar_sign","bamboo_sign","oak_wall_sign","spruce_wall_sign","birch_wall_sign","acacia_wall_sign","cherry_wall_sign","jungle_wall_sign","dark_oak_wall_sign","pale_oak_wall_sign","mangrove_wall_sign","poplar_wall_sign","bamboo_wall_sign","stone_pressure_plate","oak_pressure_plate","spruce_pressure_plate","birch_pressure_plate","jungle_pressure_plate","acacia_pressure_plate","cherry_pressure_plate","dark_oak_pressure_plate","pale_oak_pressure_plate","mangrove_pressure_plate","poplar_pressure_plate","bamboo_pressure_plate","redstone_torch","cactus_flower","soul_torch","copper_torch","tripwire","light_weighted_pressure_plate","heavy_weighted_pressure_plate","white_banner","orange_banner","magenta_banner","light_blue_banner","yellow_banner","lime_banner","pink_banner","gray_banner","light_gray_banner","cyan_banner","purple_banner","blue_banner","brown_banner","green_banner","red_banner","black_banner","white_wall_banner","orange_wall_banner","magenta_wall_banner","light_blue_wall_banner","yellow_wall_banner","lime_wall_banner","pink_wall_banner","gray_wall_banner","light_gray_wall_banner","cyan_wall_banner","purple_wall_banner","blue_wall_banner","brown_wall_banner","green_wall_banner","red_wall_banner","black_wall_banner","crimson_pressure_plate","warped_pressure_plate","crimson_sign","warped_sign","crimson_wall_sign","warped_wall_sign","polished_blackstone_pressure_plate"],"wooden_shelves":["acacia_shelf","bamboo_shelf","birch_shelf","cherry_shelf","crimson_shelf","dark_oak_shelf","jungle_shelf","mangrove_shelf","oak_shelf","pale_oak_shelf","poplar_shelf","spruce_shelf","warped_shelf"],"jukebox_containers":["chest","trapped_chest","copper_chest","exposed_copper_chest","weathered_copper_chest","oxidized_copper_chest","waxed_copper_chest","waxed_exposed_copper_chest","waxed_weathered_copper_chest","waxed_oxidized_copper_chest"],"wall_side_shape_override":["honey_block"],"brewing_reagents":["stone","cobweb","redstone","slime_block","phantom_membrane","turtle_helmet","gunpowder","ice_ball","glowstone_dust","pufferfish","sugar","ghast_tear","nether_wart","spider_eye","fermented_spider_eye","blaze_powder","magma_cream","glistering_melon_slice","breeze_rod","golden_carrot","rabbit_foot","dragon_breath"],"cooking_fuel":["oak_planks","spruce_planks","birch_planks","jungle_planks","acacia_planks","cherry_planks","dark_oak_planks","pale_oak_planks","mangrove_planks","poplar_planks","bamboo_planks","bamboo_mosaic","oak_sapling","spruce_sapling","birch_sapling","jungle_sapling","acacia_sapling","cherry_sapling","dark_oak_sapling","pale_oak_sapling","mangrove_propagule","poplar_sapling","coal_block","oak_log","spruce_log","birch_log","jungle_log","acacia_log","cherry_log","pale_oak_log","dark_oak_log","mangrove_log","poplar_log","mangrove_roots","bamboo_block","stripped_oak_log","stripped_spruce_log","stripped_birch_log","stripped_jungle_log","stripped_acacia_log","stripped_cherry_log","stripped_dark_oak_log","stripped_pale_oak_log","stripped_mangrove_log","stripped_poplar_log","stripped_oak_wood","stripped_spruce_wood","stripped_birch_wood","stripped_jungle_wood","stripped_acacia_wood","stripped_cherry_wood","stripped_dark_oak_wood","stripped_pale_oak_wood","stripped_mangrove_wood","stripped_poplar_wood","stripped_bamboo_block","oak_wood","spruce_wood","birch_wood","jungle_wood","acacia_wood","cherry_wood","pale_oak_wood","dark_oak_wood","mangrove_wood","poplar_wood","azalea","flowering_azalea","dead_bush","short_dry_grass","tall_dry_grass","white_wool","orange_wool","magenta_wool","light_blue_wool","yellow_wool","lime_wool","pink_wool","gray_wool","light_gray_wool","cyan_wool","purple_wool","blue_wool","brown_wool","green_wool","red_wool","black_wool","white_wool_stairs","orange_wool_stairs","magenta_wool_stairs","light_blue_wool_stairs","yellow_wool_stairs","lime_wool_stairs","pink_wool_stairs","gray_wool_stairs","light_gray_wool_stairs","cyan_wool_stairs","purple_wool_stairs","blue_wool_stairs","brown_wool_stairs","green_wool_stairs","red_wool_stairs","black_wool_stairs","white_wool_slab","orange_wool_slab","magenta_wool_slab","light_blue_wool_slab","yellow_wool_slab","lime_wool_slab","pink_wool_slab","gray_wool_slab","light_gray_wool_slab","cyan_wool_slab","purple_wool_slab","blue_wool_slab","brown_wool_slab","green_wool_slab","red_wool_slab","black_wool_slab","leaf_litter","bamboo","oak_slab","spruce_slab","birch_slab","jungle_slab","acacia_slab","cherry_slab","dark_oak_slab","pale_oak_slab","mangrove_slab","poplar_slab","bamboo_slab","bamboo_mosaic_slab","acacia_shelf","bamboo_shelf","birch_shelf","cherry_shelf","dark_oak_shelf","jungle_shelf","mangrove_shelf","poplar_shelf","oak_shelf","pale_oak_shelf","spruce_shelf","bookshelf","chiseled_bookshelf","chest","crafting_table","ladder","jukebox","oak_fence","spruce_fence","birch_fence","jungle_fence","acacia_fence","cherry_fence","dark_oak_fence","pale_oak_fence","mangrove_fence","poplar_fence","bamboo_fence","oak_stairs","spruce_stairs","birch_stairs","jungle_stairs","acacia_stairs","cherry_stairs","dark_oak_stairs","pale_oak_stairs","mangrove_stairs","poplar_stairs","bamboo_stairs","bamboo_mosaic_stairs","white_carpet","orange_carpet","magenta_carpet","light_blue_carpet","yellow_carpet","lime_carpet","pink_carpet","gray_carpet","light_gray_carpet","cyan_carpet","purple_carpet","blue_carpet","brown_carpet","green_carpet","red_carpet","black_carpet","scaffolding","lectern","daylight_detector","trapped_chest","note_block","oak_button","spruce_button","birch_button","jungle_button","acacia_button","cherry_button","dark_oak_button","pale_oak_button","mangrove_button","poplar_button","bamboo_button","oak_pressure_plate","spruce_pressure_plate","birch_pressure_plate","jungle_pressure_plate","acacia_pressure_plate","cherry_pressure_plate","dark_oak_pressure_plate","pale_oak_pressure_plate","mangrove_pressure_plate","poplar_pressure_plate","bamboo_pressure_plate","oak_door","spruce_door","birch_door","jungle_door","acacia_door","cherry_door","dark_oak_door","pale_oak_door","mangrove_door","poplar_door","bamboo_door","oak_trapdoor","spruce_trapdoor","birch_trapdoor","jungle_trapdoor","acacia_trapdoor","cherry_trapdoor","dark_oak_trapdoor","pale_oak_trapdoor","mangrove_trapdoor","poplar_trapdoor","bamboo_trapdoor","oak_fence_gate","spruce_fence_gate","birch_fence_gate","jungle_fence_gate","acacia_fence_gate","cherry_fence_gate","dark_oak_fence_gate","pale_oak_fence_gate","mangrove_fence_gate","poplar_fence_gate","bamboo_fence_gate","oak_boat","oak_chest_boat","spruce_boat","spruce_chest_boat","birch_boat","birch_chest_boat","jungle_boat","jungle_chest_boat","acacia_boat","acacia_chest_boat","cherry_boat","cherry_chest_boat","dark_oak_boat","dark_oak_chest_boat","pale_oak_boat","pale_oak_chest_boat","mangrove_boat","mangrove_chest_boat","poplar_boat","poplar_chest_boat","bamboo_raft","bamboo_chest_raft","bowl","bow","coal","charcoal","wooden_sword","wooden_shovel","wooden_pickaxe","wooden_axe","wooden_hoe","stick","oak_sign","spruce_sign","birch_sign","jungle_sign","acacia_sign","cherry_sign","dark_oak_sign","pale_oak_sign","mangrove_sign","poplar_sign","bamboo_sign","oak_hanging_sign","spruce_hanging_sign","birch_hanging_sign","jungle_hanging_sign","acacia_hanging_sign","cherry_hanging_sign","dark_oak_hanging_sign","pale_oak_hanging_sign","mangrove_hanging_sign","poplar_hanging_sign","bamboo_hanging_sign","lava_bucket","dried_kelp_block","white_cushion","orange_cushion","magenta_cushion","light_blue_cushion","yellow_cushion","lime_cushion","pink_cushion","gray_cushion","light_gray_cushion","cyan_cushion","purple_cushion","blue_cushion","brown_cushion","green_cushion","red_cushion","black_cushion","fishing_rod","blaze_rod","white_banner","orange_banner","magenta_banner","light_blue_banner","yellow_banner","lime_banner","pink_banner","gray_banner","light_gray_banner","cyan_banner","purple_banner","blue_banner","brown_banner","green_banner","red_banner","black_banner","wooden_spear","crossbow","loom","composter","barrel","cartography_table","fletching_table","smithing_table"],"compost":{"oak_sapling":"low","spruce_sapling":"low","birch_sapling":"low","jungle_sapling":"low","acacia_sapling":"low","cherry_sapling":"low","dark_oak_sapling":"low","pale_oak_sapling":"low","mangrove_propagule":"low","poplar_sapling":"low","mangrove_roots":"low","oak_leaves":"low","spruce_leaves":"low","birch_leaves":"low","jungle_leaves":"low","acacia_leaves":"low","cherry_leaves":"low","dark_oak_leaves":"low","pale_oak_leaves":"low","mangrove_leaves":"low","red_poplar_leaves":"low","orange_poplar_leaves":"low","yellow_poplar_leaves":"low","azalea_leaves":"low","flowering_azalea_leaves":"low_medium","short_grass":"low","fern":"medium","bush":"low","red_shrub":"low","azalea":"medium","flowering_azalea":"medium_high","firefly_bush":"low","short_dry_grass":"low","tall_dry_grass":"low","seagrass":"low","sea_pickle":"medium","dandelion":"medium","open_eyeblossom":"medium","closed_eyeblossom":"medium","poppy":"medium","blue_orchid":"medium","allium":"medium","azure_bluet":"medium","red_tulip":"medium","orange_tulip":"medium","white_tulip":"medium","pink_tulip":"medium","oxeye_daisy":"medium","cornflower":"medium","lily_of_the_valley":"medium","wither_rose":"medium","torchflower":"medium_high","pitcher_plant":"medium_high","spore_blossom":"medium","brown_mushroom":"medium","red_mushroom":"medium","shelf_mushroom":"medium","crimson_fungus":"medium","warped_fungus":"medium","crimson_roots":"medium","warped_roots":"medium","nether_sprouts":"low_medium","weeping_vines":"low_medium","twisting_vines":"low_medium","sugar_cane":"low_medium","kelp":"low","pink_petals":"low","wildflowers":"low","leaf_litter":"low","moss_carpet":"low","moss_block":"medium","pale_moss_carpet":"low","pale_hanging_moss":"low","pale_moss_block":"medium","hanging_roots":"low","big_dripleaf":"medium","small_dripleaf":"low","cactus":"low_medium","cactus_flower":"low","pumpkin":"medium","carved_pumpkin":"medium","brown_mushroom_block":"medium_high","red_mushroom_block":"medium_high","mushroom_stem":"medium","melon":"medium","vine":"low_medium","glow_lichen":"low_medium","lily_pad":"medium","hay_block":"medium_high","sunflower":"medium","lilac":"medium","rose_bush":"medium","peony":"medium","tall_grass":"low_medium","large_fern":"medium","nether_wart_block":"medium_high","warped_wart_block":"medium_high","apple":"medium","wheat_seeds":"low","wheat":"medium","bread":"medium_high","dried_kelp_block":"low_medium","cocoa_beans":"medium","cake":"always_add_one","straw_bed":"medium_high","cookie":"medium_high","melon_slice":"low_medium","dried_kelp":"low","pumpkin_seeds":"low","melon_seeds":"low","nether_wart":"medium","carrot":"medium","potato":"medium","baked_potato":"medium_high","pumpkin_pie":"always_add_one","torchflower_seeds":"low","pitcher_pod":"low","beetroot":"medium","beetroot_seeds":"low","sweet_berries":"low","glow_berries":"low","shroomlight":"medium"},"furnace_fuel_bottom_takeable":["bucket","water_bucket"],"bookshelf_books":["book","writable_book","written_book","enchanted_book","knowledge_book"],"potion_inputs":["glass_bottle","potion","splash_potion","lingering_potion"],"brewing_fuel":["blaze_powder"],"lectern_books":["writable_book","written_book"],"songs":{"music_disc_13":[1,3560],"music_disc_cat":[2,3700],"music_disc_blocks":[3,6900],"music_disc_bounce":[8,4680],"music_disc_chirp":[4,3700],"music_disc_creator":[12,3520],"music_disc_creator_music_box":[11,1460],"music_disc_far":[5,3480],"music_disc_flurry":[7,3080],"music_disc_lava_chicken":[9,2680],"music_disc_mall":[6,3940],"music_disc_mellohi":[7,1920],"music_disc_stal":[8,3000],"music_disc_strad":[9,3760],"music_disc_ward":[10,5020],"music_disc_11":[11,1420],"music_disc_wait":[12,4760],"music_disc_otherside":[14,3900],"music_disc_relic":[14,4360],"music_disc_5":[15,3560],"music_disc_pigstep":[13,2980],"music_disc_precipice":[13,5980],"music_disc_tears":[10,3500]},"makes":{"furnace":{"stone":["smooth_stone",1,200,0.1],"cobbled_deepslate":["deepslate",1,200,0.1],"cobblestone":["stone",1,200,0.1],"sand":["glass",1,200,0.1],"red_sand":["glass",1,200,0.1],"coal_ore":["coal",1,200,0.1],"deepslate_coal_ore":["coal",1,200,0.1],"iron_ore":["iron_ingot",1,200,0.7],"deepslate_iron_ore":["iron_ingot",1,200,0.7],"copper_ore":["copper_ingot",1,200,0.7],"deepslate_copper_ore":["copper_ingot",1,200,0.7],"gold_ore":["gold_ingot",1,200,1],"deepslate_gold_ore":["gold_ingot",1,200,1],"redstone_ore":["redstone",1,200,0.7],"deepslate_redstone_ore":["redstone",1,200,0.7],"emerald_ore":["emerald",1,200,1],"deepslate_emerald_ore":["emerald",1,200,1],"lapis_ore":["lapis_lazuli",1,200,0.2],"deepslate_lapis_ore":["lapis_lazuli",1,200,0.2],"diamond_ore":["diamond",1,200,1],"deepslate_diamond_ore":["diamond",1,200,1],"nether_gold_ore":["gold_ingot",1,200,1],"nether_quartz_ore":["quartz",1,200,0.2],"ancient_debris":["netherite_scrap",1,200,2],"oak_log":["charcoal",1,200,0.15],"spruce_log":["charcoal",1,200,0.15],"birch_log":["charcoal",1,200,0.15],"jungle_log":["charcoal",1,200,0.15],"acacia_log":["charcoal",1,200,0.15],"cherry_log":["charcoal",1,200,0.15],"pale_oak_log":["charcoal",1,200,0.15],"dark_oak_log":["charcoal",1,200,0.15],"mangrove_log":["charcoal",1,200,0.15],"poplar_log":["charcoal",1,200,0.15],"stripped_oak_log":["charcoal",1,200,0.15],"stripped_spruce_log":["charcoal",1,200,0.15],"stripped_birch_log":["charcoal",1,200,0.15],"stripped_jungle_log":["charcoal",1,200,0.15],"stripped_acacia_log":["charcoal",1,200,0.15],"stripped_cherry_log":["charcoal",1,200,0.15],"stripped_dark_oak_log":["charcoal",1,200,0.15],"stripped_pale_oak_log":["charcoal",1,200,0.15],"stripped_mangrove_log":["charcoal",1,200,0.15],"stripped_poplar_log":["charcoal",1,200,0.15],"stripped_oak_wood":["charcoal",1,200,0.15],"stripped_spruce_wood":["charcoal",1,200,0.15],"stripped_birch_wood":["charcoal",1,200,0.15],"stripped_jungle_wood":["charcoal",1,200,0.15],"stripped_acacia_wood":["charcoal",1,200,0.15],"stripped_cherry_wood":["charcoal",1,200,0.15],"stripped_dark_oak_wood":["charcoal",1,200,0.15],"stripped_pale_oak_wood":["charcoal",1,200,0.15],"stripped_mangrove_wood":["charcoal",1,200,0.15],"stripped_poplar_wood":["charcoal",1,200,0.15],"oak_wood":["charcoal",1,200,0.15],"spruce_wood":["charcoal",1,200,0.15],"birch_wood":["charcoal",1,200,0.15],"jungle_wood":["charcoal",1,200,0.15],"acacia_wood":["charcoal",1,200,0.15],"cherry_wood":["charcoal",1,200,0.15],"pale_oak_wood":["charcoal",1,200,0.15],"dark_oak_wood":["charcoal",1,200,0.15],"mangrove_wood":["charcoal",1,200,0.15],"poplar_wood":["charcoal",1,200,0.15],"oak_leaves":["leaf_litter",1,200,0.1],"spruce_leaves":["leaf_litter",1,200,0.1],"birch_leaves":["leaf_litter",1,200,0.1],"jungle_leaves":["leaf_litter",1,200,0.1],"acacia_leaves":["leaf_litter",1,200,0.1],"cherry_leaves":["leaf_litter",1,200,0.1],"dark_oak_leaves":["leaf_litter",1,200,0.1],"pale_oak_leaves":["leaf_litter",1,200,0.1],"mangrove_leaves":["leaf_litter",1,200,0.1],"red_poplar_leaves":["leaf_litter",1,200,0.1],"orange_poplar_leaves":["leaf_litter",1,200,0.1],"yellow_poplar_leaves":["leaf_litter",1,200,0.1],"azalea_leaves":["leaf_litter",1,200,0.1],"flowering_azalea_leaves":["leaf_litter",1,200,0.1],"wet_sponge":["sponge",1,200,0.15],"sandstone":["smooth_sandstone",1,200,0.1],"sea_pickle":["lime_dye",1,200,0.1],"kelp":["dried_kelp",1,200,0.1],"cactus":["green_dye",1,200,1],"clay":["terracotta",1,200,0.35],"netherrack":["nether_brick",1,200,0.1],"basalt":["smooth_basalt",1,200,0.1],"stone_bricks":["cracked_stone_bricks",1,200,0.1],"deepslate_bricks":["cracked_deepslate_bricks",1,200,0.1],"deepslate_tiles":["cracked_deepslate_tiles",1,200,0.1],"resin_clump":["resin_brick",1,200,0.1],"nether_bricks":["cracked_nether_bricks",1,200,0.1],"quartz_block":["smooth_quartz",1,200,0.1],"white_terracotta":["white_glazed_terracotta",1,200,0.1],"orange_terracotta":["orange_glazed_terracotta",1,200,0.1],"magenta_terracotta":["magenta_glazed_terracotta",1,200,0.1],"light_blue_terracotta":["light_blue_glazed_terracotta",1,200,0.1],"yellow_terracotta":["yellow_glazed_terracotta",1,200,0.1],"lime_terracotta":["lime_glazed_terracotta",1,200,0.1],"pink_terracotta":["pink_glazed_terracotta",1,200,0.1],"gray_terracotta":["gray_glazed_terracotta",1,200,0.1],"light_gray_terracotta":["light_gray_glazed_terracotta",1,200,0.1],"cyan_terracotta":["cyan_glazed_terracotta",1,200,0.1],"purple_terracotta":["purple_glazed_terracotta",1,200,0.1],"blue_terracotta":["blue_glazed_terracotta",1,200,0.1],"brown_terracotta":["brown_glazed_terracotta",1,200,0.1],"green_terracotta":["green_glazed_terracotta",1,200,0.1],"red_terracotta":["red_glazed_terracotta",1,200,0.1],"black_terracotta":["black_glazed_terracotta",1,200,0.1],"red_sandstone":["smooth_red_sandstone",1,200,0.1],"raw_iron":["iron_ingot",1,200,0.7],"raw_copper":["copper_ingot",1,200,0.7],"raw_gold":["gold_ingot",1,200,1],"copper_sword":["copper_nugget",1,200,0.1],"copper_shovel":["copper_nugget",1,200,0.1],"copper_pickaxe":["copper_nugget",1,200,0.1],"copper_axe":["copper_nugget",1,200,0.1],"copper_hoe":["copper_nugget",1,200,0.1],"golden_sword":["gold_nugget",1,200,0.1],"golden_shovel":["gold_nugget",1,200,0.1],"golden_pickaxe":["gold_nugget",1,200,0.1],"golden_axe":["gold_nugget",1,200,0.1],"golden_hoe":["gold_nugget",1,200,0.1],"iron_sword":["iron_nugget",1,200,0.1],"iron_shovel":["iron_nugget",1,200,0.1],"iron_pickaxe":["iron_nugget",1,200,0.1],"iron_axe":["iron_nugget",1,200,0.1],"iron_hoe":["iron_nugget",1,200,0.1],"copper_helmet":["copper_nugget",1,200,0.1],"copper_chestplate":["copper_nugget",1,200,0.1],"copper_leggings":["copper_nugget",1,200,0.1],"copper_boots":["copper_nugget",1,200,0.1],"chainmail_helmet":["iron_nugget",1,200,0.1],"chainmail_chestplate":["iron_nugget",1,200,0.1],"chainmail_leggings":["iron_nugget",1,200,0.1],"chainmail_boots":["iron_nugget",1,200,0.1],"iron_helmet":["iron_nugget",1,200,0.1],"iron_chestplate":["iron_nugget",1,200,0.1],"iron_leggings":["iron_nugget",1,200,0.1],"iron_boots":["iron_nugget",1,200,0.1],"golden_helmet":["gold_nugget",1,200,0.1],"golden_chestplate":["gold_nugget",1,200,0.1],"golden_leggings":["gold_nugget",1,200,0.1],"golden_boots":["gold_nugget",1,200,0.1],"porkchop":["cooked_porkchop",1,200,0.35],"clay_ball":["brick",1,200,0.3],"cod":["cooked_cod",1,200,0.35],"salmon":["cooked_salmon",1,200,0.35],"beef":["cooked_beef",1,200,0.35],"chicken":["cooked_chicken",1,200,0.35],"potato":["baked_potato",1,200,0.35],"rabbit":["cooked_rabbit",1,200,0.35],"copper_horse_armor":["copper_nugget",1,200,0.1],"iron_horse_armor":["iron_nugget",1,200,0.1],"golden_horse_armor":["gold_nugget",1,200,0.1],"mutton":["cooked_mutton",1,200,0.35],"chorus_fruit":["popped_chorus_fruit",1,200,0.1],"copper_spear":["copper_nugget",1,200,0.1],"iron_spear":["iron_nugget",1,200,0.1],"golden_spear":["gold_nugget",1,200,0.1],"iron_nautilus_armor":["iron_nugget",1,200,0.1],"golden_nautilus_armor":["gold_nugget",1,200,0.1],"copper_nautilus_armor":["copper_nugget",1,200,0.1],"polished_blackstone_bricks":["cracked_polished_blackstone_bricks",1,200,0.1]},"blast_furnace":{"coal_ore":["coal",1,200,0.1],"deepslate_coal_ore":["coal",1,200,0.1],"iron_ore":["iron_ingot",1,200,0.7],"deepslate_iron_ore":["iron_ingot",1,200,0.7],"copper_ore":["copper_ingot",1,200,0.7],"deepslate_copper_ore":["copper_ingot",1,200,0.7],"gold_ore":["gold_ingot",1,200,1],"deepslate_gold_ore":["gold_ingot",1,200,1],"redstone_ore":["redstone",1,200,0.7],"deepslate_redstone_ore":["redstone",1,200,0.7],"emerald_ore":["emerald",1,200,1],"deepslate_emerald_ore":["emerald",1,200,1],"lapis_ore":["lapis_lazuli",1,200,0.2],"deepslate_lapis_ore":["lapis_lazuli",1,200,0.2],"diamond_ore":["diamond",1,200,1],"deepslate_diamond_ore":["diamond",1,200,1],"nether_gold_ore":["gold_ingot",1,200,1],"nether_quartz_ore":["quartz",1,200,0.2],"ancient_debris":["netherite_scrap",1,200,2],"raw_iron":["iron_ingot",1,200,0.7],"raw_copper":["copper_ingot",1,200,0.7],"raw_gold":["gold_ingot",1,200,1],"copper_sword":["copper_nugget",1,200,0.1],"copper_shovel":["copper_nugget",1,200,0.1],"copper_pickaxe":["copper_nugget",1,200,0.1],"copper_axe":["copper_nugget",1,200,0.1],"copper_hoe":["copper_nugget",1,200,0.1],"golden_sword":["gold_nugget",1,200,0.1],"golden_shovel":["gold_nugget",1,200,0.1],"golden_pickaxe":["gold_nugget",1,200,0.1],"golden_axe":["gold_nugget",1,200,0.1],"golden_hoe":["gold_nugget",1,200,0.1],"iron_sword":["iron_nugget",1,200,0.1],"iron_shovel":["iron_nugget",1,200,0.1],"iron_pickaxe":["iron_nugget",1,200,0.1],"iron_axe":["iron_nugget",1,200,0.1],"iron_hoe":["iron_nugget",1,200,0.1],"copper_helmet":["copper_nugget",1,200,0.1],"copper_chestplate":["copper_nugget",1,200,0.1],"copper_leggings":["copper_nugget",1,200,0.1],"copper_boots":["copper_nugget",1,200,0.1],"chainmail_helmet":["iron_nugget",1,200,0.1],"chainmail_chestplate":["iron_nugget",1,200,0.1],"chainmail_leggings":["iron_nugget",1,200,0.1],"chainmail_boots":["iron_nugget",1,200,0.1],"iron_helmet":["iron_nugget",1,200,0.1],"iron_chestplate":["iron_nugget",1,200,0.1],"iron_leggings":["iron_nugget",1,200,0.1],"iron_boots":["iron_nugget",1,200,0.1],"golden_helmet":["gold_nugget",1,200,0.1],"golden_chestplate":["gold_nugget",1,200,0.1],"golden_leggings":["gold_nugget",1,200,0.1],"golden_boots":["gold_nugget",1,200,0.1],"copper_horse_armor":["copper_nugget",1,200,0.1],"iron_horse_armor":["iron_nugget",1,200,0.1],"golden_horse_armor":["gold_nugget",1,200,0.1],"copper_spear":["copper_nugget",1,200,0.1],"iron_spear":["iron_nugget",1,200,0.1],"golden_spear":["gold_nugget",1,200,0.1],"iron_nautilus_armor":["iron_nugget",1,200,0.1],"golden_nautilus_armor":["gold_nugget",1,200,0.1],"copper_nautilus_armor":["copper_nugget",1,200,0.1]},"smoker":{"kelp":["dried_kelp",1,200,0.1],"porkchop":["cooked_porkchop",1,200,0.35],"cod":["cooked_cod",1,200,0.35],"salmon":["cooked_salmon",1,200,0.35],"beef":["cooked_beef",1,200,0.35],"chicken":["cooked_chicken",1,200,0.35],"potato":["baked_potato",1,200,0.35],"rabbit":["cooked_rabbit",1,200,0.35],"mutton":["cooked_mutton",1,200,0.35]}},"burns":{"furnace":[[300,1,null,["oak_planks","spruce_planks","birch_planks","jungle_planks","acacia_planks","cherry_planks","dark_oak_planks","pale_oak_planks","mangrove_planks","poplar_planks","bamboo_planks","bamboo_mosaic","oak_log","spruce_log","birch_log","jungle_log","acacia_log","cherry_log","pale_oak_log","dark_oak_log","mangrove_log","poplar_log","mangrove_roots","bamboo_block","stripped_oak_log","stripped_spruce_log","stripped_birch_log","stripped_jungle_log","stripped_acacia_log","stripped_cherry_log","stripped_dark_oak_log","stripped_pale_oak_log","stripped_mangrove_log","stripped_poplar_log","stripped_oak_wood","stripped_spruce_wood","stripped_birch_wood","stripped_jungle_wood","stripped_acacia_wood","stripped_cherry_wood","stripped_dark_oak_wood","stripped_pale_oak_wood","stripped_mangrove_wood","stripped_poplar_wood","stripped_bamboo_block","oak_wood","spruce_wood","birch_wood","jungle_wood","acacia_wood","cherry_wood","pale_oak_wood","dark_oak_wood","mangrove_wood","poplar_wood","acacia_shelf","bamboo_shelf","birch_shelf","cherry_shelf","dark_oak_shelf","jungle_shelf","mangrove_shelf","poplar_shelf","oak_shelf","pale_oak_shelf","spruce_shelf","bookshelf","chiseled_bookshelf","chest","crafting_table","ladder","jukebox","oak_fence","spruce_fence","birch_fence","jungle_fence","acacia_fence","cherry_fence","dark_oak_fence","pale_oak_fence","mangrove_fence","poplar_fence","bamboo_fence","oak_stairs","spruce_stairs","birch_stairs","jungle_stairs","acacia_stairs","cherry_stairs","dark_oak_stairs","pale_oak_stairs","mangrove_stairs","poplar_stairs","bamboo_stairs","bamboo_mosaic_stairs","lectern","daylight_detector","trapped_chest","note_block","oak_pressure_plate","spruce_pressure_plate","birch_pressure_plate","jungle_pressure_plate","acacia_pressure_plate","cherry_pressure_plate","dark_oak_pressure_plate","pale_oak_pressure_plate","mangrove_pressure_plate","poplar_pressure_plate","bamboo_pressure_plate","oak_trapdoor","spruce_trapdoor","birch_trapdoor","jungle_trapdoor","acacia_trapdoor","cherry_trapdoor","dark_oak_trapdoor","pale_oak_trapdoor","mangrove_trapdoor","poplar_trapdoor","bamboo_trapdoor","oak_fence_gate","spruce_fence_gate","birch_fence_gate","jungle_fence_gate","acacia_fence_gate","cherry_fence_gate","dark_oak_fence_gate","pale_oak_fence_gate","mangrove_fence_gate","poplar_fence_gate","bamboo_fence_gate","bow","fishing_rod","white_banner","orange_banner","magenta_banner","light_blue_banner","yellow_banner","lime_banner","pink_banner","gray_banner","light_gray_banner","cyan_banner","purple_banner","blue_banner","brown_banner","green_banner","red_banner","black_banner","crossbow","loom","composter","barrel","cartography_table","fletching_table","smithing_table"]],[100,1,null,["oak_sapling","spruce_sapling","birch_sapling","jungle_sapling","acacia_sapling","cherry_sapling","dark_oak_sapling","pale_oak_sapling","mangrove_propagule","poplar_sapling","azalea","flowering_azalea","dead_bush","short_dry_grass","tall_dry_grass","white_wool","orange_wool","magenta_wool","light_blue_wool","yellow_wool","lime_wool","pink_wool","gray_wool","light_gray_wool","cyan_wool","purple_wool","blue_wool","brown_wool","green_wool","red_wool","black_wool","white_wool_stairs","orange_wool_stairs","magenta_wool_stairs","light_blue_wool_stairs","yellow_wool_stairs","lime_wool_stairs","pink_wool_stairs","gray_wool_stairs","light_gray_wool_stairs","cyan_wool_stairs","purple_wool_stairs","blue_wool_stairs","brown_wool_stairs","green_wool_stairs","red_wool_stairs","black_wool_stairs","leaf_litter","oak_button","spruce_button","birch_button","jungle_button","acacia_button","cherry_button","dark_oak_button","pale_oak_button","mangrove_button","poplar_button","bamboo_button","bowl","stick"]],[16000,1,null,["coal_block"]],[50,1,null,["white_wool_slab","orange_wool_slab","magenta_wool_slab","light_blue_wool_slab","yellow_wool_slab","lime_wool_slab","pink_wool_slab","gray_wool_slab","light_gray_wool_slab","cyan_wool_slab","purple_wool_slab","blue_wool_slab","brown_wool_slab","green_wool_slab","red_wool_slab","black_wool_slab","bamboo","scaffolding","white_cushion","orange_cushion","magenta_cushion","light_blue_cushion","yellow_cushion","lime_cushion","pink_cushion","gray_cushion","light_gray_cushion","cyan_cushion","purple_cushion","blue_cushion","brown_cushion","green_cushion","red_cushion","black_cushion"]],[150,1,null,["oak_slab","spruce_slab","birch_slab","jungle_slab","acacia_slab","cherry_slab","dark_oak_slab","pale_oak_slab","mangrove_slab","poplar_slab","bamboo_slab","bamboo_mosaic_slab"]],[67,1,null,["white_carpet","orange_carpet","magenta_carpet","light_blue_carpet","yellow_carpet","lime_carpet","pink_carpet","gray_carpet","light_gray_carpet","cyan_carpet","purple_carpet","blue_carpet","brown_carpet","green_carpet","red_carpet","black_carpet"]],[200,1,null,["oak_door","spruce_door","birch_door","jungle_door","acacia_door","cherry_door","dark_oak_door","pale_oak_door","mangrove_door","poplar_door","bamboo_door","wooden_sword","wooden_shovel","wooden_pickaxe","wooden_axe","wooden_hoe","oak_sign","spruce_sign","birch_sign","jungle_sign","acacia_sign","cherry_sign","dark_oak_sign","pale_oak_sign","mangrove_sign","poplar_sign","bamboo_sign","wooden_spear"]],[1200,1,null,["oak_boat","oak_chest_boat","spruce_boat","spruce_chest_boat","birch_boat","birch_chest_boat","jungle_boat","jungle_chest_boat","acacia_boat","acacia_chest_boat","cherry_boat","cherry_chest_boat","dark_oak_boat","dark_oak_chest_boat","pale_oak_boat","pale_oak_chest_boat","mangrove_boat","mangrove_chest_boat","poplar_boat","poplar_chest_boat","bamboo_raft","bamboo_chest_raft"]],[1600,1,null,["coal","charcoal"]],[800,1,null,["oak_hanging_sign","spruce_hanging_sign","birch_hanging_sign","jungle_hanging_sign","acacia_hanging_sign","cherry_hanging_sign","dark_oak_hanging_sign","pale_oak_hanging_sign","mangrove_hanging_sign","poplar_hanging_sign","bamboo_hanging_sign"]],[20000,1,"bucket",["lava_bucket"]],[4001,1,null,["dried_kelp_block"]],[2400,1,null,["blaze_rod"]]],"blast_furnace":[[150,2,null,["oak_planks","spruce_planks","birch_planks","jungle_planks","acacia_planks","cherry_planks","dark_oak_planks","pale_oak_planks","mangrove_planks","poplar_planks","bamboo_planks","bamboo_mosaic","oak_log","spruce_log","birch_log","jungle_log","acacia_log","cherry_log","pale_oak_log","dark_oak_log","mangrove_log","poplar_log","mangrove_roots","bamboo_block","stripped_oak_log","stripped_spruce_log","stripped_birch_log","stripped_jungle_log","stripped_acacia_log","stripped_cherry_log","stripped_dark_oak_log","stripped_pale_oak_log","stripped_mangrove_log","stripped_poplar_log","stripped_oak_wood","stripped_spruce_wood","stripped_birch_wood","stripped_jungle_wood","stripped_acacia_wood","stripped_cherry_wood","stripped_dark_oak_wood","stripped_pale_oak_wood","stripped_mangrove_wood","stripped_poplar_wood","stripped_bamboo_block","oak_wood","spruce_wood","birch_wood","jungle_wood","acacia_wood","cherry_wood","pale_oak_wood","dark_oak_wood","mangrove_wood","poplar_wood","acacia_shelf","bamboo_shelf","birch_shelf","cherry_shelf","dark_oak_shelf","jungle_shelf","mangrove_shelf","poplar_shelf","oak_shelf","pale_oak_shelf","spruce_shelf","bookshelf","chiseled_bookshelf","chest","crafting_table","ladder","jukebox","oak_fence","spruce_fence","birch_fence","jungle_fence","acacia_fence","cherry_fence","dark_oak_fence","pale_oak_fence","mangrove_fence","poplar_fence","bamboo_fence","oak_stairs","spruce_stairs","birch_stairs","jungle_stairs","acacia_stairs","cherry_stairs","dark_oak_stairs","pale_oak_stairs","mangrove_stairs","poplar_stairs","bamboo_stairs","bamboo_mosaic_stairs","lectern","daylight_detector","trapped_chest","note_block","oak_pressure_plate","spruce_pressure_plate","birch_pressure_plate","jungle_pressure_plate","acacia_pressure_plate","cherry_pressure_plate","dark_oak_pressure_plate","pale_oak_pressure_plate","mangrove_pressure_plate","poplar_pressure_plate","bamboo_pressure_plate","oak_trapdoor","spruce_trapdoor","birch_trapdoor","jungle_trapdoor","acacia_trapdoor","cherry_trapdoor","dark_oak_trapdoor","pale_oak_trapdoor","mangrove_trapdoor","poplar_trapdoor","bamboo_trapdoor","oak_fence_gate","spruce_fence_gate","birch_fence_gate","jungle_fence_gate","acacia_fence_gate","cherry_fence_gate","dark_oak_fence_gate","pale_oak_fence_gate","mangrove_fence_gate","poplar_fence_gate","bamboo_fence_gate","bow","fishing_rod","white_banner","orange_banner","magenta_banner","light_blue_banner","yellow_banner","lime_banner","pink_banner","gray_banner","light_gray_banner","cyan_banner","purple_banner","blue_banner","brown_banner","green_banner","red_banner","black_banner","crossbow","loom","composter","barrel","cartography_table","fletching_table","smithing_table"]],[50,2,null,["oak_sapling","spruce_sapling","birch_sapling","jungle_sapling","acacia_sapling","cherry_sapling","dark_oak_sapling","pale_oak_sapling","mangrove_propagule","poplar_sapling","azalea","flowering_azalea","dead_bush","short_dry_grass","tall_dry_grass","white_wool","orange_wool","magenta_wool","light_blue_wool","yellow_wool","lime_wool","pink_wool","gray_wool","light_gray_wool","cyan_wool","purple_wool","blue_wool","brown_wool","green_wool","red_wool","black_wool","white_wool_stairs","orange_wool_stairs","magenta_wool_stairs","light_blue_wool_stairs","yellow_wool_stairs","lime_wool_stairs","pink_wool_stairs","gray_wool_stairs","light_gray_wool_stairs","cyan_wool_stairs","purple_wool_stairs","blue_wool_stairs","brown_wool_stairs","green_wool_stairs","red_wool_stairs","black_wool_stairs","leaf_litter","oak_button","spruce_button","birch_button","jungle_button","acacia_button","cherry_button","dark_oak_button","pale_oak_button","mangrove_button","poplar_button","bamboo_button","bowl","stick"]],[8000,2,null,["coal_block"]],[25,2,null,["white_wool_slab","orange_wool_slab","magenta_wool_slab","light_blue_wool_slab","yellow_wool_slab","lime_wool_slab","pink_wool_slab","gray_wool_slab","light_gray_wool_slab","cyan_wool_slab","purple_wool_slab","blue_wool_slab","brown_wool_slab","green_wool_slab","red_wool_slab","black_wool_slab","bamboo","scaffolding","white_cushion","orange_cushion","magenta_cushion","light_blue_cushion","yellow_cushion","lime_cushion","pink_cushion","gray_cushion","light_gray_cushion","cyan_cushion","purple_cushion","blue_cushion","brown_cushion","green_cushion","red_cushion","black_cushion"]],[75,2,null,["oak_slab","spruce_slab","birch_slab","jungle_slab","acacia_slab","cherry_slab","dark_oak_slab","pale_oak_slab","mangrove_slab","poplar_slab","bamboo_slab","bamboo_mosaic_slab"]],[33,2,null,["white_carpet","orange_carpet","magenta_carpet","light_blue_carpet","yellow_carpet","lime_carpet","pink_carpet","gray_carpet","light_gray_carpet","cyan_carpet","purple_carpet","blue_carpet","brown_carpet","green_carpet","red_carpet","black_carpet"]],[100,2,null,["oak_door","spruce_door","birch_door","jungle_door","acacia_door","cherry_door","dark_oak_door","pale_oak_door","mangrove_door","poplar_door","bamboo_door","wooden_sword","wooden_shovel","wooden_pickaxe","wooden_axe","wooden_hoe","oak_sign","spruce_sign","birch_sign","jungle_sign","acacia_sign","cherry_sign","dark_oak_sign","pale_oak_sign","mangrove_sign","poplar_sign","bamboo_sign","wooden_spear"]],[600,2,null,["oak_boat","oak_chest_boat","spruce_boat","spruce_chest_boat","birch_boat","birch_chest_boat","jungle_boat","jungle_chest_boat","acacia_boat","acacia_chest_boat","cherry_boat","cherry_chest_boat","dark_oak_boat","dark_oak_chest_boat","pale_oak_boat","pale_oak_chest_boat","mangrove_boat","mangrove_chest_boat","poplar_boat","poplar_chest_boat","bamboo_raft","bamboo_chest_raft"]],[800,2,null,["coal","charcoal"]],[400,2,null,["oak_hanging_sign","spruce_hanging_sign","birch_hanging_sign","jungle_hanging_sign","acacia_hanging_sign","cherry_hanging_sign","dark_oak_hanging_sign","pale_oak_hanging_sign","mangrove_hanging_sign","poplar_hanging_sign","bamboo_hanging_sign"]],[10000,2,"bucket",["lava_bucket"]],[2000,2,null,["dried_kelp_block"]],[1200,2,null,["blaze_rod"]]],"smoker":[[150,2,null,["oak_planks","spruce_planks","birch_planks","jungle_planks","acacia_planks","cherry_planks","dark_oak_planks","pale_oak_planks","mangrove_planks","poplar_planks","bamboo_planks","bamboo_mosaic","oak_log","spruce_log","birch_log","jungle_log","acacia_log","cherry_log","pale_oak_log","dark_oak_log","mangrove_log","poplar_log","mangrove_roots","bamboo_block","stripped_oak_log","stripped_spruce_log","stripped_birch_log","stripped_jungle_log","stripped_acacia_log","stripped_cherry_log","stripped_dark_oak_log","stripped_pale_oak_log","stripped_mangrove_log","stripped_poplar_log","stripped_oak_wood","stripped_spruce_wood","stripped_birch_wood","stripped_jungle_wood","stripped_acacia_wood","stripped_cherry_wood","stripped_dark_oak_wood","stripped_pale_oak_wood","stripped_mangrove_wood","stripped_poplar_wood","stripped_bamboo_block","oak_wood","spruce_wood","birch_wood","jungle_wood","acacia_wood","cherry_wood","pale_oak_wood","dark_oak_wood","mangrove_wood","poplar_wood","acacia_shelf","bamboo_shelf","birch_shelf","cherry_shelf","dark_oak_shelf","jungle_shelf","mangrove_shelf","poplar_shelf","oak_shelf","pale_oak_shelf","spruce_shelf","bookshelf","chiseled_bookshelf","chest","crafting_table","ladder","jukebox","oak_fence","spruce_fence","birch_fence","jungle_fence","acacia_fence","cherry_fence","dark_oak_fence","pale_oak_fence","mangrove_fence","poplar_fence","bamboo_fence","oak_stairs","spruce_stairs","birch_stairs","jungle_stairs","acacia_stairs","cherry_stairs","dark_oak_stairs","pale_oak_stairs","mangrove_stairs","poplar_stairs","bamboo_stairs","bamboo_mosaic_stairs","lectern","daylight_detector","trapped_chest","note_block","oak_pressure_plate","spruce_pressure_plate","birch_pressure_plate","jungle_pressure_plate","acacia_pressure_plate","cherry_pressure_plate","dark_oak_pressure_plate","pale_oak_pressure_plate","mangrove_pressure_plate","poplar_pressure_plate","bamboo_pressure_plate","oak_trapdoor","spruce_trapdoor","birch_trapdoor","jungle_trapdoor","acacia_trapdoor","cherry_trapdoor","dark_oak_trapdoor","pale_oak_trapdoor","mangrove_trapdoor","poplar_trapdoor","bamboo_trapdoor","oak_fence_gate","spruce_fence_gate","birch_fence_gate","jungle_fence_gate","acacia_fence_gate","cherry_fence_gate","dark_oak_fence_gate","pale_oak_fence_gate","mangrove_fence_gate","poplar_fence_gate","bamboo_fence_gate","bow","fishing_rod","white_banner","orange_banner","magenta_banner","light_blue_banner","yellow_banner","lime_banner","pink_banner","gray_banner","light_gray_banner","cyan_banner","purple_banner","blue_banner","brown_banner","green_banner","red_banner","black_banner","crossbow","loom","composter","barrel","cartography_table","fletching_table","smithing_table"]],[50,2,null,["oak_sapling","spruce_sapling","birch_sapling","jungle_sapling","acacia_sapling","cherry_sapling","dark_oak_sapling","pale_oak_sapling","mangrove_propagule","poplar_sapling","azalea","flowering_azalea","dead_bush","short_dry_grass","tall_dry_grass","white_wool","orange_wool","magenta_wool","light_blue_wool","yellow_wool","lime_wool","pink_wool","gray_wool","light_gray_wool","cyan_wool","purple_wool","blue_wool","brown_wool","green_wool","red_wool","black_wool","white_wool_stairs","orange_wool_stairs","magenta_wool_stairs","light_blue_wool_stairs","yellow_wool_stairs","lime_wool_stairs","pink_wool_stairs","gray_wool_stairs","light_gray_wool_stairs","cyan_wool_stairs","purple_wool_stairs","blue_wool_stairs","brown_wool_stairs","green_wool_stairs","red_wool_stairs","black_wool_stairs","leaf_litter","oak_button","spruce_button","birch_button","jungle_button","acacia_button","cherry_button","dark_oak_button","pale_oak_button","mangrove_button","poplar_button","bamboo_button","bowl","stick"]],[8000,2,null,["coal_block"]],[25,2,null,["white_wool_slab","orange_wool_slab","magenta_wool_slab","light_blue_wool_slab","yellow_wool_slab","lime_wool_slab","pink_wool_slab","gray_wool_slab","light_gray_wool_slab","cyan_wool_slab","purple_wool_slab","blue_wool_slab","brown_wool_slab","green_wool_slab","red_wool_slab","black_wool_slab","bamboo","scaffolding","white_cushion","orange_cushion","magenta_cushion","light_blue_cushion","yellow_cushion","lime_cushion","pink_cushion","gray_cushion","light_gray_cushion","cyan_cushion","purple_cushion","blue_cushion","brown_cushion","green_cushion","red_cushion","black_cushion"]],[75,2,null,["oak_slab","spruce_slab","birch_slab","jungle_slab","acacia_slab","cherry_slab","dark_oak_slab","pale_oak_slab","mangrove_slab","poplar_slab","bamboo_slab","bamboo_mosaic_slab"]],[33,2,null,["white_carpet","orange_carpet","magenta_carpet","light_blue_carpet","yellow_carpet","lime_carpet","pink_carpet","gray_carpet","light_gray_carpet","cyan_carpet","purple_carpet","blue_carpet","brown_carpet","green_carpet","red_carpet","black_carpet"]],[100,2,null,["oak_door","spruce_door","birch_door","jungle_door","acacia_door","cherry_door","dark_oak_door","pale_oak_door","mangrove_door","poplar_door","bamboo_door","wooden_sword","wooden_shovel","wooden_pickaxe","wooden_axe","wooden_hoe","oak_sign","spruce_sign","birch_sign","jungle_sign","acacia_sign","cherry_sign","dark_oak_sign","pale_oak_sign","mangrove_sign","poplar_sign","bamboo_sign","wooden_spear"]],[600,2,null,["oak_boat","oak_chest_boat","spruce_boat","spruce_chest_boat","birch_boat","birch_chest_boat","jungle_boat","jungle_chest_boat","acacia_boat","acacia_chest_boat","cherry_boat","cherry_chest_boat","dark_oak_boat","dark_oak_chest_boat","pale_oak_boat","pale_oak_chest_boat","mangrove_boat","mangrove_chest_boat","poplar_boat","poplar_chest_boat","bamboo_raft","bamboo_chest_raft"]],[800,2,null,["coal","charcoal"]],[400,2,null,["oak_hanging_sign","spruce_hanging_sign","birch_hanging_sign","jungle_hanging_sign","acacia_hanging_sign","cherry_hanging_sign","dark_oak_hanging_sign","pale_oak_hanging_sign","mangrove_hanging_sign","poplar_hanging_sign","bamboo_hanging_sign"]],[10000,2,"bucket",["lava_bucket"]],[2000,2,null,["dried_kelp_block"]],[1200,2,null,["blaze_rod"]]]}},"blocks":[["air void_air cave_air",{"f":0}],["stone granite polished_granite diorite polished_diorite andesite polished_andesite cobblestone gold_ore deepslate_gold_ore iron_ore deepslate_iron_ore coal_ore deepslate_coal_ore nether_gold_ore lapis_ore deepslate_lapis_ore sandstone chiseled_sandstone cut_sandstone bricks mossy_cobblestone diamond_ore deepslate_diamond_ore netherrack stone_bricks mossy_stone_bricks cracked_stone_bricks chiseled_stone_bricks mud_bricks resin_block resin_bricks chiseled_resin_bricks nether_bricks end_stone emerald_ore deepslate_emerald_ore nether_quartz_ore quartz_block chiseled_quartz_block white_terracotta orange_terracotta magenta_terracotta light_blue_terracotta yellow_terracotta lime_terracotta pink_terracotta gray_terracotta light_gray_terracotta cyan_terracotta purple_terracotta blue_terracotta brown_terracotta green_terracotta red_terracotta black_terracotta prismarine prismarine_bricks dark_prismarine terracotta coal_block red_sandstone chiseled_red_sandstone cut_red_sandstone smooth_stone smooth_sandstone smooth_quartz smooth_red_sandstone purpur_block end_stone_bricks magma_block red_nether_bricks white_concrete orange_concrete magenta_concrete light_blue_concrete yellow_concrete lime_concrete pink_concrete gray_concrete light_gray_concrete cyan_concrete purple_concrete blue_concrete brown_concrete green_concrete red_concrete black_concrete dead_tube_coral_block dead_brain_coral_block dead_bubble_coral_block dead_fire_coral_block dead_horn_coral_block tube_coral_block brain_coral_block bubble_coral_block fire_coral_block horn_coral_block warped_nylium crimson_nylium blackstone polished_blackstone polished_blackstone_bricks cracked_polished_blackstone_bricks chiseled_polished_blackstone gilded_blackstone chiseled_nether_bricks cracked_nether_bricks quartz_bricks tuff polished_tuff chiseled_tuff tuff_bricks chiseled_tuff_bricks sulfur polished_sulfur sulfur_bricks chiseled_sulfur cinnabar polished_cinnabar cinnabar_bricks chiseled_cinnabar calcite polished_calcite polished_calcite_bricks copper_ore deepslate_copper_ore dripstone_block cobbled_deepslate polished_deepslate deepslate_tiles deepslate_bricks chiseled_deepslate cracked_deepslate_bricks cracked_deepslate_tiles smooth_basalt raw_iron_block raw_copper_block raw_gold_block",{"f":1}],["grass_block podzol mycelium",{"p":{"snowy":["true","false"]},"d":["false"],"f":2}],["dirt coarse_dirt sponge wet_sponge lapis_block diamond_block snow_block snow_bricks soul_soil packed_mud nether_wart_block dried_kelp_block warped_wart_block shroomlight honeycomb_block netherite_block ancient_debris amethyst_block chiseled_soulshale rooted_dirt",{"f":2}],["oak_planks spruce_planks birch_planks jungle_planks acacia_planks cherry_planks dark_oak_planks pale_oak_planks mangrove_planks poplar_planks bamboo_planks bamboo_mosaic bookshelf crafting_table cartography_table fletching_table smithing_table crimson_planks warped_planks",{"f":3}],["pale_oak_wood oak_log spruce_log birch_log jungle_log acacia_log cherry_log dark_oak_log pale_oak_log mangrove_log poplar_log bamboo_block stripped_spruce_log stripped_birch_log stripped_jungle_log stripped_acacia_log stripped_cherry_log stripped_dark_oak_log stripped_pale_oak_log stripped_oak_log stripped_mangrove_log stripped_poplar_log stripped_bamboo_block oak_wood spruce_wood birch_wood jungle_wood acacia_wood cherry_wood dark_oak_wood mangrove_wood poplar_wood stripped_oak_wood stripped_spruce_wood stripped_birch_wood stripped_jungle_wood stripped_acacia_wood stripped_cherry_wood stripped_dark_oak_wood stripped_pale_oak_wood stripped_mangrove_wood stripped_poplar_wood warped_stem stripped_warped_stem warped_hyphae stripped_warped_hyphae crimson_stem stripped_crimson_stem crimson_hyphae stripped_crimson_hyphae",{"p":{"axis":["x","y","z"]},"d":["y"],"f":3}],["oak_sapling spruce_sapling birch_sapling jungle_sapling acacia_sapling cherry_sapling dark_oak_sapling pale_oak_sapling poplar_sapling",{"p":{"stage":["0","1"]},"d":["0"],"f":4}],["mangrove_propagule",{"p":{"age":["0","1","2","3","4"],"hanging":["true","false"],"stage":["0","1"],"waterlogged":["true","false"]},"d":["0","false","0","false"],"by":["age","waterlogged"],"f":[5,6,5,6,5,6,5,6,7,4]}],["bedrock",{"f":8}],["water lava",{"p":{"level":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["0"],"f":9}],["sand red_sand gravel white_concrete_powder orange_concrete_powder magenta_concrete_powder light_blue_concrete_powder yellow_concrete_powder lime_concrete_powder pink_concrete_powder gray_concrete_powder light_gray_concrete_powder cyan_concrete_powder purple_concrete_powder blue_concrete_powder brown_concrete_powder green_concrete_powder red_concrete_powder black_concrete_powder",{"f":10}],["suspicious_sand suspicious_gravel",{"p":{"dusted":["0","1","2","3"]},"d":["0"],"f":11}],["mangrove_roots",{"p":{"waterlogged":["true","false"]},"d":["false"],"by":["waterlogged"],"f":[12,13]}],["muddy_mangrove_roots ochre_froglight verdant_froglight pearlescent_froglight",{"p":{"axis":["x","y","z"]},"d":["y"],"f":2}],["oak_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[14,15,14,15,14,16,14,15,14,15,17,15,14,16,14,15,17,16,14,15,17,15,14,15,14,15,14,15]}],["spruce_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[14,15,14,15,14,15,14,15,14,15,14,15,14,18,14,15,17,15,14,15,14,15,14,15,14,15,14,18]}],["birch_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[14,15,14,15,14,15,14,15,14,15,14,15,14,15,14,15,17,15,14,15,14,15,14,15,14,15,14,15]}],["jungle_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[14,15,17,15,14,16,17,15,14,15,14,15,14,15,14,15,14,15,14,16,14,15,14,15,14,16,14,15]}],["acacia_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[17,16,17,15,14,15,17,15,14,15,14,15,14,15,14,15,14,15,14,15,14,15,14,16,14,15,14,15]}],["cherry_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[14,15,14,15,14,16,14,15,17,15,17,15,14,15,14,15,14,15,14,15,14,15,14,15,17,15,14,15]}],["dark_oak_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[14,15,14,15,14,15,14,15,17,15,14,15,14,15,14,15,14,15,17,15,14,18,14,15,17,15,14,15]}],["pale_oak_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[14,15,14,15,14,15,14,16,17,15,14,15,17,15,14,15,14,15,14,15,14,15,14,15,17,15,14,15]}],["mangrove_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[14,15,17,15,14,15,14,15,14,16,14,15,14,15,14,15,14,15,14,15,14,15,14,15,14,15,14,15]}],["red_poplar_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[17,16,14,15,14,15,14,15,14,15,14,16,14,18,14,15,14,15,14,15,14,15,17,15,17,15,14,15]}],["orange_poplar_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[14,15,14,16,14,15,14,15,14,15,14,15,14,16,14,15,14,15,17,15,14,15,14,16,14,15,14,15]}],["yellow_poplar_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[14,15,14,16,14,15,14,16,14,15,17,15,14,15,14,15,14,16,14,16,14,15,14,15,14,15,14,15]}],["azalea_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[17,15,14,15,14,15,14,15,14,15,14,15,14,16,14,15,14,16,14,15,14,16,14,15,14,15,14,15]}],["flowering_azalea_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["distance","persistent","waterlogged"],"f":[14,15,14,15,14,15,14,15,14,15,17,15,14,15,14,15,14,15,14,15,14,16,14,15,14,15,14,15]}],["glass white_stained_glass orange_stained_glass magenta_stained_glass light_blue_stained_glass yellow_stained_glass lime_stained_glass pink_stained_glass gray_stained_glass light_gray_stained_glass cyan_stained_glass purple_stained_glass blue_stained_glass brown_stained_glass green_stained_glass red_stained_glass black_stained_glass",{"f":19}],["dispenser dropper",{"p":{"facing":["north","east","south","west","up","down"],"triggered":["true","false"]},"d":["north","false"],"f":20}],["note_block",{"p":{"instrument":["harp","basedrum","snare","hat","bass","flute","bell","guitar","chime","xylophone","iron_xylophone","cow_bell","didgeridoo","bit","banjo","pling","trumpet","trumpet_exposed","trumpet_oxidized","trumpet_weathered","zombie","skeleton","creeper","dragon","wither_skeleton","piglin","custom_head"],"note":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24"],"powered":["true","false"]},"d":["harp","0","false"],"f":3}],["white_bed orange_bed magenta_bed light_blue_bed yellow_bed lime_bed pink_bed gray_bed light_gray_bed cyan_bed purple_bed blue_bed brown_bed green_bed red_bed black_bed",{"p":{"facing":["north","south","west","east"],"occupied":["true","false"],"part":["head","foot"]},"d":["north","false","foot"],"by":["facing","part"],"f":[21,22,23,24,25,26,27,28]}],["straw_bed",{"p":{"facing":["north","south","west","east"],"occupied":["true","false"],"part":["head","foot"]},"d":["north","false","foot"],"by":["facing","part"],"f":[29,30,31,30,32,30,33,30]}],["powered_rail activator_rail",{"p":{"powered":["true","false"],"shape":["north_south","east_west","ascending_east","ascending_west","ascending_north","ascending_south"],"waterlogged":["true","false"]},"d":["false","north_south","false"],"by":["waterlogged"],"f":[34,35]}],["detector_rail",{"p":{"powered":["true","false"],"shape":["north_south","east_west","ascending_east","ascending_west","ascending_north","ascending_south"],"waterlogged":["true","false"]},"d":["false","north_south","false"],"by":["waterlogged"],"f":[36,37]}],["sticky_piston piston",{"p":{"extended":["true","false"],"facing":["north","east","south","west","up","down"]},"d":["false","north"],"by":["extended","facing"],"f":[38,39,40,41,42,43,44,44,44,44,44,44]}],["cobweb",{"f":45}],["short_grass bush short_dry_grass tall_dry_grass soul_fire structure_void nether_sprouts",{"f":46}],["fern",{"f":47}],["dead_bush red_shrub warped_roots crimson_roots",{"f":48}],["seagrass",{"f":9}],["tall_seagrass",{"p":{"half":["upper","lower"]},"d":["lower"],"f":9}],["piston_head",{"p":{"facing":["north","east","south","west","up","down"],"short":["true","false"],"type":["normal","sticky"]},"d":["north","false","normal"],"by":["facing","short"],"f":[49,50,51,52,53,54,55,56,57,58,59,60]}],["white_wool orange_wool magenta_wool light_blue_wool yellow_wool lime_wool pink_wool gray_wool light_gray_wool cyan_wool purple_wool blue_wool brown_wool green_wool red_wool black_wool",{"f":61}],["white_wool_stairs orange_wool_stairs magenta_wool_stairs light_blue_wool_stairs yellow_wool_stairs lime_wool_stairs pink_wool_stairs gray_wool_stairs light_gray_wool_stairs cyan_wool_stairs purple_wool_stairs blue_wool_stairs brown_wool_stairs green_wool_stairs red_wool_stairs black_wool_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,86,87,64,65,90,91,68,69,104,105,96,97,74,75,100,101,78,79,106,107,66,67,84,85,70,71,88,89,108,109,76,77,94,95,80,81,98,99]}],["white_wool_slab orange_wool_slab magenta_wool_slab light_blue_wool_slab yellow_wool_slab lime_wool_slab pink_wool_slab gray_wool_slab light_gray_wool_slab cyan_wool_slab purple_wool_slab blue_wool_slab brown_wool_slab green_wool_slab red_wool_slab black_wool_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[110,111,112,113,114,61]}],["moving_piston",{"p":{"facing":["north","east","south","west","up","down"],"type":["normal","sticky"]},"d":["north","normal"],"f":115}],["dandelion golden_dandelion torchflower poppy blue_orchid allium azure_bluet red_tulip orange_tulip white_tulip pink_tulip oxeye_daisy cornflower wither_rose lily_of_the_valley brown_mushroom red_mushroom torch cactus_flower soul_torch copper_torch warped_fungus crimson_fungus spore_blossom open_eyeblossom closed_eyeblossom firefly_bush",{"f":4}],["gold_block",{"f":116}],["iron_block",{"f":117}],["tnt",{"p":{"unstable":["true","false"]},"d":["false"],"by":["unstable"],"f":[118,119]}],["chiseled_bookshelf",{"p":{"facing":["north","south","west","east"],"slot_0_occupied":["true","false"],"slot_1_occupied":["true","false"],"slot_2_occupied":["true","false"],"slot_3_occupied":["true","false"],"slot_4_occupied":["true","false"],"slot_5_occupied":["true","false"]},"d":["north","false","false","false","false","false","false"],"f":120}],["acacia_shelf bamboo_shelf birch_shelf cherry_shelf crimson_shelf dark_oak_shelf jungle_shelf mangrove_shelf oak_shelf pale_oak_shelf poplar_shelf spruce_shelf warped_shelf",{"p":{"facing":["north","south","west","east"],"powered":["true","false"],"side_chain":["unconnected","right","center","left"],"waterlogged":["true","false"]},"d":["north","false","unconnected","false"],"by":["facing","waterlogged"],"f":[121,122,123,124,125,126,127,128]}],["obsidian crying_obsidian",{"f":129}],["wall_torch soul_wall_torch copper_wall_torch attached_pumpkin_stem attached_melon_stem",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":4}],["fire",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"west":["true","false"]},"d":["0","false","false","false","false","false"],"f":46}],["spawner",{"f":130}],["creaking_heart",{"p":{"axis":["x","y","z"],"creaking_heart_state":["uprooted","dormant","awake"],"natural":["true","false"]},"d":["y","uprooted","false"],"f":20}],["oak_stairs spruce_stairs birch_stairs jungle_stairs acacia_stairs cherry_stairs dark_oak_stairs pale_oak_stairs mangrove_stairs poplar_stairs bamboo_stairs bamboo_mosaic_stairs crimson_stairs warped_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[131,132,133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,148,149,150,151,152,153,154,155,156,157,158,159,160,161,162,163,164,165,166,167,168,169,170,171,172,155,156,133,134,159,160,137,138,173,174,165,166,143,144,169,170,147,148,175,176,135,136,153,154,139,140,157,158,177,178,145,146,163,164,149,150,167,168]}],["chest",{"p":{"facing":["north","south","west","east"],"type":["single","left","right"],"waterlogged":["true","false"]},"d":["north","single","false"],"by":["facing","type","waterlogged"],"f":[179,180,181,182,183,184,179,180,183,184,181,182,179,180,185,186,187,188,179,180,187,188,185,186]}],["redstone_wire",{"p":{"east":["up","side","none"],"north":["up","side","none"],"power":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"south":["up","side","none"],"west":["up","side","none"]},"d":["none","none","0","none","none"],"f":189}],["wheat carrots potatoes",{"p":{"age":["0","1","2","3","4","5","6","7"]},"d":["0"],"by":["age"],"f":[4,4,4,4,4,4,4,190]}],["farmland",{"p":{"moisture":["0","1","2","3","4","5","6","7"]},"d":["0"],"f":191}],["furnace smoker blast_furnace",{"p":{"facing":["north","south","west","east"],"lit":["true","false"]},"d":["north","false"],"f":20}],["oak_sign spruce_sign birch_sign acacia_sign cherry_sign jungle_sign dark_oak_sign pale_oak_sign mangrove_sign poplar_sign bamboo_sign crimson_sign warped_sign",{"p":{"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"waterlogged":["true","false"]},"d":["8","false"],"by":["waterlogged"],"f":[192,193]}],["oak_door spruce_door birch_door jungle_door acacia_door cherry_door dark_oak_door pale_oak_door mangrove_door poplar_door bamboo_door crimson_door warped_door",{"p":{"facing":["north","south","west","east"],"half":["upper","lower"],"hinge":["left","right"],"open":["true","false"],"powered":["true","false"]},"d":["north","lower","left","false","false"],"by":["facing","half","hinge","open"],"f":[194,195,196,195,197,198,199,198,196,200,194,200,199,201,197,201,195,196,200,196,198,199,201,199,200,194,195,194,201,197,198,197]}],["ladder",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","false"],"by":["facing","waterlogged"],"f":[202,203,204,205,206,207,208,209]}],["rail",{"p":{"shape":["north_south","east_west","ascending_east","ascending_west","ascending_north","ascending_south","south_east","south_west","north_west","north_east"],"waterlogged":["true","false"]},"d":["north_south","false"],"by":["waterlogged"],"f":[34,35]}],["cobblestone_stairs brick_stairs stone_brick_stairs mud_brick_stairs resin_brick_stairs nether_brick_stairs sandstone_stairs quartz_stairs prismarine_stairs prismarine_brick_stairs dark_prismarine_stairs red_sandstone_stairs purpur_stairs white_concrete_stairs orange_concrete_stairs magenta_concrete_stairs light_blue_concrete_stairs yellow_concrete_stairs lime_concrete_stairs pink_concrete_stairs gray_concrete_stairs light_gray_concrete_stairs cyan_concrete_stairs purple_concrete_stairs blue_concrete_stairs brown_concrete_stairs green_concrete_stairs red_concrete_stairs black_concrete_stairs polished_granite_stairs smooth_red_sandstone_stairs mossy_stone_brick_stairs polished_diorite_stairs mossy_cobblestone_stairs end_stone_brick_stairs stone_stairs smooth_sandstone_stairs smooth_quartz_stairs granite_stairs andesite_stairs red_nether_brick_stairs polished_andesite_stairs diorite_stairs blackstone_stairs polished_blackstone_brick_stairs polished_blackstone_stairs tuff_stairs polished_tuff_stairs tuff_brick_stairs sulfur_stairs polished_sulfur_stairs sulfur_brick_stairs cinnabar_stairs polished_cinnabar_stairs cinnabar_brick_stairs calcite_stairs polished_calcite_stairs polished_calcite_brick_stairs cobbled_deepslate_stairs polished_deepslate_stairs deepslate_tile_stairs deepslate_brick_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[210,211,212,213,214,215,216,217,218,219,220,221,222,223,224,225,226,227,228,229,230,231,232,233,234,235,236,237,238,239,240,241,242,243,244,245,246,247,248,249,250,251,234,235,212,213,238,239,216,217,252,253,244,245,222,223,248,249,226,227,254,255,214,215,232,233,218,219,236,237,256,257,224,225,242,243,228,229,246,247]}],["oak_wall_sign spruce_wall_sign birch_wall_sign acacia_wall_sign cherry_wall_sign jungle_wall_sign dark_oak_wall_sign pale_oak_wall_sign mangrove_wall_sign poplar_wall_sign bamboo_wall_sign crimson_wall_sign warped_wall_sign",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","false"],"by":["waterlogged"],"f":[192,193]}],["oak_hanging_sign spruce_hanging_sign birch_hanging_sign acacia_hanging_sign cherry_hanging_sign jungle_hanging_sign dark_oak_hanging_sign pale_oak_hanging_sign crimson_hanging_sign warped_hanging_sign mangrove_hanging_sign poplar_hanging_sign bamboo_hanging_sign",{"p":{"attached":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"waterlogged":["true","false"]},"d":["false","8","false"],"by":["rotation","waterlogged"],"f":[258,259,260,261,260,261,260,261,258,259,260,261,260,261,260,261,258,259,260,261,260,261,260,261,258,259,260,261,260,261,260,261]}],["oak_wall_hanging_sign spruce_wall_hanging_sign birch_wall_hanging_sign acacia_wall_hanging_sign cherry_wall_hanging_sign jungle_wall_hanging_sign dark_oak_wall_hanging_sign pale_oak_wall_hanging_sign mangrove_wall_hanging_sign poplar_wall_hanging_sign crimson_wall_hanging_sign warped_wall_hanging_sign bamboo_wall_hanging_sign",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","false"],"by":["facing","waterlogged"],"f":[262,263,262,263,264,265,264,265]}],["lever stone_button oak_button spruce_button birch_button jungle_button acacia_button cherry_button dark_oak_button pale_oak_button mangrove_button poplar_button bamboo_button crimson_button warped_button polished_blackstone_button",{"p":{"face":["floor","wall","ceiling"],"facing":["north","south","west","east"],"powered":["true","false"]},"d":["wall","north","false"],"f":189}],["stone_pressure_plate polished_blackstone_pressure_plate",{"p":{"powered":["true","false"]},"d":["false"],"f":266}],["iron_door copper_door exposed_copper_door weathered_copper_door oxidized_copper_door waxed_copper_door waxed_exposed_copper_door waxed_weathered_copper_door waxed_oxidized_copper_door",{"p":{"facing":["north","south","west","east"],"half":["upper","lower"],"hinge":["left","right"],"open":["true","false"],"powered":["true","false"]},"d":["north","lower","left","false","false"],"by":["facing","half","hinge","open"],"f":[267,268,269,268,270,271,272,271,269,273,267,273,272,274,270,274,268,269,273,269,271,272,274,272,273,267,268,267,274,270,271,270]}],["oak_pressure_plate spruce_pressure_plate birch_pressure_plate jungle_pressure_plate acacia_pressure_plate cherry_pressure_plate dark_oak_pressure_plate pale_oak_pressure_plate mangrove_pressure_plate poplar_pressure_plate bamboo_pressure_plate crimson_pressure_plate warped_pressure_plate",{"p":{"powered":["true","false"]},"d":["false"],"f":275}],["redstone_ore deepslate_redstone_ore",{"p":{"lit":["true","false"]},"d":["false"],"f":1}],["redstone_torch",{"p":{"lit":["true","false"]},"d":["true"],"f":189}],["redstone_wall_torch",{"p":{"facing":["north","south","west","east"],"lit":["true","false"]},"d":["north","true"],"f":189}],["snow",{"p":{"layers":["1","2","3","4","5","6","7","8"]},"d":["1"],"by":["layers"],"f":[276,277,278,279,280,281,282,283]}],["ice",{"f":284}],["snow_brick_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[285,286,287,288,289,2]}],["snow_brick_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[290,291,292,293,294,295,296,297,298,299,300,301,302,303,304,305,306,307,308,309,310,311,312,313,314,315,316,317,318,319,320,321,322,323,324,325,326,327,328,329,330,331,314,315,292,293,318,319,296,297,332,333,324,325,302,303,328,329,306,307,334,335,294,295,312,313,298,299,316,317,336,337,304,305,322,323,308,309,326,327]}],["snow_brick_wall",{"p":{"east":["none","low","tall"],"north":["none","low","tall"],"south":["none","low","tall"],"up":["true","false"],"waterlogged":["true","false"],"west":["none","low","tall"]},"d":["none","none","none","true","false","none"],"by":["east","north","south","up","waterlogged","west"],"f":[338,339,339,340,341,341,342,343,343,344,345,345,346,347,347,348,349,349,350,351,351,352,353,353,346,347,347,348,349,349,350,351,351,352,353,353,354,355,355,356,357,357,358,359,359,360,361,361,362,363,363,364,365,365,366,367,367,368,369,369,362,363,363,364,365,365,366,367,367,368,369,369,354,355,355,356,357,357,358,359,359,360,361,361,362,363,363,364,365,365,366,367,367,368,369,369,362,363,363,364,365,365,366,367,367,368,369,369,370,371,371,372,373,373,374,375,375,376,377,377,378,379,379,380,381,381,382,383,383,384,385,385,378,379,379,380,381,381,382,383,383,384,385,385,386,387,387,388,389,389,390,391,391,392,393,393,394,395,395,396,397,397,398,399,399,400,401,401,394,395,395,396,397,397,398,399,399,400,401,401,386,387,387,388,389,389,390,391,391,392,393,393,394,395,395,396,397,397,398,399,399,400,401,401,394,395,395,396,397,397,398,399,399,400,401,401,370,371,371,372,373,373,374,375,375,376,377,377,378,379,379,380,381,381,382,383,383,384,385,385,378,379,379,380,381,381,382,383,383,384,385,385,386,387,387,388,389,389,390,391,391,392,393,393,394,395,395,396,397,397,398,399,399,400,401,401,394,395,395,396,397,397,398,399,399,400,401,401,386,387,387,388,389,389,390,391,391,392,393,393,394,395,395,396,397,397,398,399,399,400,401,401,394,395,395,396,397,397,398,399,399,400,401,401]}],["cactus",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["0"],"f":402}],["clay",{"f":403}],["sugar_cane",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["0"],"f":4}],["jukebox",{"p":{"has_record":["true","false"],"playlist_mode":["true","false"]},"d":["false","false"],"f":404}],["oak_fence spruce_fence birch_fence jungle_fence acacia_fence cherry_fence dark_oak_fence pale_oak_fence mangrove_fence poplar_fence bamboo_fence crimson_fence warped_fence",{"p":{"east":["true","false"],"north":["true","false"],"south":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false"],"by":["east","north","south","waterlogged","west"],"f":[405,406,407,408,409,410,411,412,413,414,415,416,417,418,419,420,421,422,423,424,425,426,427,428,429,430,431,432,433,434,435,436]}],["soul_sand",{"f":437}],["basalt polished_basalt quartz_pillar purpur_pillar calcite_pillar deepslate",{"p":{"axis":["x","y","z"]},"d":["y"],"f":1}],["glowstone",{"f":438}],["nether_portal",{"p":{"axis":["x","z"]},"d":["x"],"f":439}],["carved_pumpkin jack_o_lantern",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":440}],["cake",{"p":{"bites":["0","1","2","3","4","5","6"]},"d":["0"],"by":["bites"],"f":[441,442,443,444,445,446,447]}],["repeater",{"p":{"delay":["1","2","3","4"],"facing":["north","south","west","east"],"locked":["true","false"],"powered":["true","false"]},"d":["1","north","false","false"],"f":448}],["oak_trapdoor spruce_trapdoor birch_trapdoor jungle_trapdoor acacia_trapdoor cherry_trapdoor dark_oak_trapdoor pale_oak_trapdoor mangrove_trapdoor poplar_trapdoor bamboo_trapdoor crimson_trapdoor warped_trapdoor",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"open":["true","false"],"powered":["true","false"],"waterlogged":["true","false"]},"d":["north","bottom","false","false","false"],"by":["facing","half","open","waterlogged"],"f":[449,450,451,452,449,450,453,454,455,456,451,452,455,456,453,454,457,458,451,452,457,458,453,454,459,460,451,452,459,460,453,454]}],["infested_stone infested_cobblestone infested_stone_bricks infested_mossy_stone_bricks infested_cracked_stone_bricks infested_chiseled_stone_bricks blue_ice sculk",{"f":461}],["brown_mushroom_block red_mushroom_block",{"p":{"down":["true","false"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"west":["true","false"]},"d":["true","true","true","true","true","true"],"f":3}],["mushroom_stem",{"p":{"down":["true","false"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"west":["true","false"]},"d":["true","true","true","true","true","true"],"f":462}],["iron_bars copper_bars exposed_copper_bars weathered_copper_bars oxidized_copper_bars waxed_copper_bars waxed_exposed_copper_bars waxed_weathered_copper_bars waxed_oxidized_copper_bars",{"p":{"east":["true","false"],"north":["true","false"],"south":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false"],"by":["east","north","south","waterlogged","west"],"f":[463,464,465,466,467,468,469,470,471,472,473,474,475,476,477,478,479,480,481,482,483,484,485,486,487,488,489,490,491,492,493,494]}],["iron_chain copper_chain exposed_copper_chain weathered_copper_chain oxidized_copper_chain waxed_copper_chain waxed_exposed_copper_chain waxed_weathered_copper_chain waxed_oxidized_copper_chain",{"p":{"axis":["x","y","z"],"waterlogged":["true","false"]},"d":["y","false"],"by":["axis","waterlogged"],"f":[495,496,497,498,499,500]}],["glass_pane white_stained_glass_pane orange_stained_glass_pane magenta_stained_glass_pane light_blue_stained_glass_pane yellow_stained_glass_pane lime_stained_glass_pane pink_stained_glass_pane gray_stained_glass_pane light_gray_stained_glass_pane cyan_stained_glass_pane purple_stained_glass_pane blue_stained_glass_pane brown_stained_glass_pane green_stained_glass_pane red_stained_glass_pane black_stained_glass_pane",{"p":{"east":["true","false"],"north":["true","false"],"south":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false"],"by":["east","north","south","waterlogged","west"],"f":[501,502,503,504,505,506,507,508,509,510,511,512,513,514,515,516,517,518,519,520,521,522,523,524,525,526,527,528,529,530,531,532]}],["pumpkin",{"f":533}],["melon moss_block pale_moss_block",{"f":440}],["pumpkin_stem melon_stem",{"p":{"age":["0","1","2","3","4","5","6","7"]},"d":["0"],"f":4}],["vine",{"p":{"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false"],"f":46}],["glow_lichen",{"p":{"down":["true","false"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false","false","false"],"by":["waterlogged"],"f":[9,46]}],["resin_clump",{"p":{"down":["true","false"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false","false","false"],"by":["down","east","north","south","up","waterlogged","west"],"f":[534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,48,534,534,48,535]}],["oak_fence_gate spruce_fence_gate birch_fence_gate jungle_fence_gate acacia_fence_gate cherry_fence_gate dark_oak_fence_gate pale_oak_fence_gate mangrove_fence_gate poplar_fence_gate bamboo_fence_gate crimson_fence_gate warped_fence_gate",{"p":{"facing":["north","south","west","east"],"in_wall":["true","false"],"open":["true","false"],"powered":["true","false"]},"d":["north","false","false","false"],"by":["facing","open"],"f":[536,537,536,537,536,538,536,538]}],["lily_pad",{"f":539}],["resin_brick_slab prismarine_slab prismarine_brick_slab dark_prismarine_slab stone_slab sandstone_slab cut_sandstone_slab petrified_oak_slab cobblestone_slab brick_slab stone_brick_slab mud_brick_slab nether_brick_slab quartz_slab red_sandstone_slab cut_red_sandstone_slab smooth_stone_slab purpur_slab white_concrete_slab orange_concrete_slab magenta_concrete_slab light_blue_concrete_slab yellow_concrete_slab lime_concrete_slab pink_concrete_slab gray_concrete_slab light_gray_concrete_slab cyan_concrete_slab purple_concrete_slab blue_concrete_slab brown_concrete_slab green_concrete_slab red_concrete_slab black_concrete_slab polished_granite_slab smooth_red_sandstone_slab mossy_stone_brick_slab polished_diorite_slab mossy_cobblestone_slab end_stone_brick_slab smooth_sandstone_slab smooth_quartz_slab granite_slab andesite_slab red_nether_brick_slab polished_andesite_slab diorite_slab blackstone_slab polished_blackstone_brick_slab polished_blackstone_slab tuff_slab polished_tuff_slab tuff_brick_slab sulfur_slab polished_sulfur_slab sulfur_brick_slab cinnabar_slab polished_cinnabar_slab cinnabar_brick_slab calcite_slab polished_calcite_slab polished_calcite_brick_slab cobbled_deepslate_slab polished_deepslate_slab deepslate_tile_slab deepslate_brick_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[540,541,542,543,544,1]}],["resin_brick_wall cobblestone_wall mossy_cobblestone_wall brick_wall prismarine_wall red_sandstone_wall mossy_stone_brick_wall granite_wall stone_brick_wall mud_brick_wall nether_brick_wall andesite_wall red_nether_brick_wall sandstone_wall end_stone_brick_wall diorite_wall blackstone_wall polished_blackstone_brick_wall polished_blackstone_wall tuff_wall polished_tuff_wall tuff_brick_wall sulfur_wall polished_sulfur_wall sulfur_brick_wall cinnabar_wall polished_cinnabar_wall cinnabar_brick_wall calcite_wall polished_calcite_wall polished_calcite_brick_wall cobbled_deepslate_wall polished_deepslate_wall deepslate_tile_wall deepslate_brick_wall",{"p":{"east":["none","low","tall"],"north":["none","low","tall"],"south":["none","low","tall"],"up":["true","false"],"waterlogged":["true","false"],"west":["none","low","tall"]},"d":["none","none","none","true","false","none"],"by":["east","north","south","up","waterlogged","west"],"f":[545,546,546,547,548,548,549,550,550,551,552,552,553,554,554,555,556,556,557,558,558,559,560,560,553,554,554,555,556,556,557,558,558,559,560,560,561,562,562,563,564,564,565,566,566,567,568,568,569,570,570,571,572,572,573,574,574,575,576,576,569,570,570,571,572,572,573,574,574,575,576,576,561,562,562,563,564,564,565,566,566,567,568,568,569,570,570,571,572,572,573,574,574,575,576,576,569,570,570,571,572,572,573,574,574,575,576,576,577,578,578,579,580,580,581,582,582,583,584,584,585,586,586,587,588,588,589,590,590,591,592,592,585,586,586,587,588,588,589,590,590,591,592,592,593,594,594,595,596,596,597,598,598,599,600,600,601,602,602,603,604,604,605,606,606,607,608,608,601,602,602,603,604,604,605,606,606,607,608,608,593,594,594,595,596,596,597,598,598,599,600,600,601,602,602,603,604,604,605,606,606,607,608,608,601,602,602,603,604,604,605,606,606,607,608,608,577,578,578,579,580,580,581,582,582,583,584,584,585,586,586,587,588,588,589,590,590,591,592,592,585,586,586,587,588,588,589,590,590,591,592,592,593,594,594,595,596,596,597,598,598,599,600,600,601,602,602,603,604,604,605,606,606,607,608,608,601,602,602,603,604,604,605,606,606,607,608,608,593,594,594,595,596,596,597,598,598,599,600,600,601,602,602,603,604,604,605,606,606,607,608,608,601,602,602,603,604,604,605,606,606,607,608,608]}],["nether_brick_fence",{"p":{"east":["true","false"],"north":["true","false"],"south":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false"],"by":["east","north","south","waterlogged","west"],"f":[609,610,611,612,613,614,615,616,617,618,619,620,621,622,623,624,625,626,627,628,629,630,631,632,633,634,635,636,637,638,639,640]}],["nether_wart",{"p":{"age":["0","1","2","3"]},"d":["0"],"f":4}],["enchanting_table",{"f":641}],["brewing_stand",{"p":{"has_bottle_0":["true","false"],"has_bottle_1":["true","false"],"has_bottle_2":["true","false"]},"d":["false","false","false"],"f":642}],["cauldron lava_cauldron",{"f":643}],["water_cauldron powder_snow_cauldron",{"p":{"level":["1","2","3"]},"d":["1"],"f":643}],["end_portal",{"f":644}],["end_portal_frame",{"p":{"eye":["true","false"],"facing":["north","south","west","east"]},"d":["false","north"],"by":["eye"],"f":[645,646]}],["dragon_egg",{"f":647}],["redstone_lamp",{"p":{"lit":["true","false"]},"d":["false"],"f":2}],["cocoa",{"p":{"age":["0","1","2"],"facing":["north","south","west","east"]},"d":["0","north"],"by":["age","facing"],"f":[648,649,650,651,652,653,654,655,656,657,658,659]}],["shelf_mushroom",{"p":{"age":["0","1"],"facing":["north","south","west","east"]},"d":["0","north"],"by":["age","facing"],"f":[660,661,662,663,664,665,666,667]}],["ender_chest",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","false"],"by":["waterlogged"],"f":[668,669]}],["tripwire_hook",{"p":{"attached":["true","false"],"facing":["north","south","west","east"],"powered":["true","false"]},"d":["false","north","false"],"f":189}],["tripwire",{"p":{"attached":["true","false"],"disarmed":["true","false"],"east":["true","false"],"north":["true","false"],"powered":["true","false"],"south":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false","false","false"],"f":4}],["emerald_block",{"f":670}],["command_block repeating_command_block chain_command_block",{"p":{"conditional":["true","false"],"facing":["north","east","south","west","up","down"]},"d":["false","north"],"f":671}],["beacon",{"f":672}],["flower_pot",{"f":673}],["potted_torchflower potted_oak_sapling potted_spruce_sapling potted_birch_sapling potted_jungle_sapling potted_acacia_sapling potted_cherry_sapling potted_dark_oak_sapling potted_pale_oak_sapling potted_poplar_sapling potted_mangrove_propagule potted_fern potted_dandelion potted_golden_dandelion potted_poppy potted_blue_orchid potted_allium potted_azure_bluet potted_red_tulip potted_orange_tulip potted_white_tulip potted_pink_tulip potted_oxeye_daisy potted_cornflower potted_lily_of_the_valley potted_wither_rose potted_red_mushroom potted_brown_mushroom potted_dead_bush potted_cactus potted_bamboo potted_crimson_fungus potted_warped_fungus potted_crimson_roots potted_warped_roots potted_azalea_bush potted_flowering_azalea_bush potted_open_eyeblossom potted_closed_eyeblossom",{"f":674}],["skeleton_skull",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":675}],["skeleton_wall_skull wither_skeleton_wall_skull zombie_wall_head player_wall_head creeper_wall_head dragon_wall_head",{"p":{"facing":["north","south","west","east"],"powered":["true","false"]},"d":["north","false"],"by":["facing"],"f":[676,677,678,679]}],["wither_skeleton_skull",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":680}],["zombie_head",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":681}],["player_head",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":682}],["creeper_head",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":683}],["dragon_head",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":684}],["piglin_head",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":685}],["piglin_wall_head",{"p":{"facing":["north","south","west","east"],"powered":["true","false"]},"d":["north","false"],"by":["facing"],"f":[686,687,688,689]}],["anvil chipped_anvil damaged_anvil",{"p":{"facing":["north","south","west","east"]},"d":["north"],"by":["facing"],"f":[690,690,691,691]}],["trapped_chest",{"p":{"facing":["north","south","west","east"],"type":["single","left","right"],"waterlogged":["true","false"]},"d":["north","single","false"],"by":["facing","type","waterlogged"],"f":[692,693,694,695,696,697,692,693,696,697,694,695,692,693,698,699,700,701,692,693,700,701,698,699]}],["light_weighted_pressure_plate heavy_weighted_pressure_plate",{"p":{"power":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["0"],"f":702}],["comparator",{"p":{"facing":["north","south","west","east"],"mode":["compare","subtract"],"powered":["true","false"]},"d":["north","compare","false"],"f":703}],["daylight_detector",{"p":{"inverted":["true","false"],"power":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":704}],["redstone_block",{"f":705}],["hopper",{"p":{"enabled":["true","false"],"facing":["down","north","south","west","east"]},"d":["true","down"],"by":["facing"],"f":[706,707,708,709,710]}],["slime_block",{"f":711}],["barrier",{"p":{"waterlogged":["true","false"]},"d":["false"],"by":["waterlogged"],"f":[712,713]}],["light",{"p":{"level":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"waterlogged":["true","false"]},"d":["15","false"],"by":["waterlogged"],"f":[714,715]}],["iron_trapdoor copper_trapdoor exposed_copper_trapdoor weathered_copper_trapdoor oxidized_copper_trapdoor waxed_copper_trapdoor waxed_exposed_copper_trapdoor waxed_weathered_copper_trapdoor waxed_oxidized_copper_trapdoor",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"open":["true","false"],"powered":["true","false"],"waterlogged":["true","false"]},"d":["north","bottom","false","false","false"],"by":["facing","half","open","waterlogged"],"f":[716,717,718,719,716,717,720,721,722,723,718,719,722,723,720,721,724,725,718,719,724,725,720,721,726,727,718,719,726,727,720,721]}],["sea_lantern",{"f":728}],["hay_block",{"p":{"axis":["x","y","z"]},"d":["y"],"f":729}],["white_carpet orange_carpet magenta_carpet light_blue_carpet yellow_carpet lime_carpet pink_carpet gray_carpet light_gray_carpet cyan_carpet purple_carpet blue_carpet brown_carpet green_carpet red_carpet black_carpet",{"f":730}],["packed_ice",{"f":731}],["packed_ice_bricks chiseled_packed_ice",{"f":732}],["packed_ice_brick_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[733,734,735,736,737,732]}],["packed_ice_brick_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[738,739,740,741,742,743,744,745,746,747,748,749,750,751,752,753,754,755,756,757,758,759,760,761,762,763,764,765,766,767,768,769,770,771,772,773,774,775,776,777,778,779,762,763,740,741,766,767,744,745,780,781,772,773,750,751,776,777,754,755,782,783,742,743,760,761,746,747,764,765,784,785,752,753,770,771,756,757,774,775]}],["packed_ice_brick_wall",{"p":{"east":["none","low","tall"],"north":["none","low","tall"],"south":["none","low","tall"],"up":["true","false"],"waterlogged":["true","false"],"west":["none","low","tall"]},"d":["none","none","none","true","false","none"],"by":["east","north","south","up","waterlogged","west"],"f":[786,787,787,788,789,789,790,791,791,792,793,793,794,795,795,796,797,797,798,799,799,800,801,801,794,795,795,796,797,797,798,799,799,800,801,801,802,803,803,804,805,805,806,807,807,808,809,809,810,811,811,812,813,813,814,815,815,816,817,817,810,811,811,812,813,813,814,815,815,816,817,817,802,803,803,804,805,805,806,807,807,808,809,809,810,811,811,812,813,813,814,815,815,816,817,817,810,811,811,812,813,813,814,815,815,816,817,817,818,819,819,820,821,821,822,823,823,824,825,825,826,827,827,828,829,829,830,831,831,832,833,833,826,827,827,828,829,829,830,831,831,832,833,833,834,835,835,836,837,837,838,839,839,840,841,841,842,843,843,844,845,845,846,847,847,848,849,849,842,843,843,844,845,845,846,847,847,848,849,849,834,835,835,836,837,837,838,839,839,840,841,841,842,843,843,844,845,845,846,847,847,848,849,849,842,843,843,844,845,845,846,847,847,848,849,849,818,819,819,820,821,821,822,823,823,824,825,825,826,827,827,828,829,829,830,831,831,832,833,833,826,827,827,828,829,829,830,831,831,832,833,833,834,835,835,836,837,837,838,839,839,840,841,841,842,843,843,844,845,845,846,847,847,848,849,849,842,843,843,844,845,845,846,847,847,848,849,849,834,835,835,836,837,837,838,839,839,840,841,841,842,843,843,844,845,845,846,847,847,848,849,849,842,843,843,844,845,845,846,847,847,848,849,849]}],["sunflower lilac rose_bush peony pitcher_plant",{"p":{"half":["upper","lower"]},"d":["lower"],"by":["half"],"f":[6,4]}],["tall_grass large_fern",{"p":{"half":["upper","lower"]},"d":["lower"],"f":46}],["white_banner orange_banner magenta_banner light_blue_banner yellow_banner lime_banner pink_banner gray_banner light_gray_banner cyan_banner purple_banner blue_banner brown_banner green_banner red_banner black_banner",{"p":{"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["8"],"f":193}],["white_wall_banner orange_wall_banner magenta_wall_banner light_blue_wall_banner yellow_wall_banner lime_wall_banner pink_wall_banner gray_wall_banner light_gray_wall_banner cyan_wall_banner purple_wall_banner blue_wall_banner brown_wall_banner green_wall_banner red_wall_banner black_wall_banner",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":193}],["oak_slab spruce_slab birch_slab jungle_slab acacia_slab cherry_slab dark_oak_slab pale_oak_slab mangrove_slab poplar_slab bamboo_slab bamboo_mosaic_slab crimson_slab warped_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[850,851,852,853,854,3]}],["end_rod",{"p":{"facing":["north","east","south","west","up","down"]},"d":["up"],"by":["facing"],"f":[855,856,855,856,857,857]}],["chorus_plant",{"p":{"down":["true","false"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false","false"],"by":["down","east","north","south","up","west"],"f":[858,859,860,861,862,863,864,865,866,867,868,869,870,871,872,873,874,875,876,877,878,879,880,881,882,883,884,885,886,887,888,889,890,891,892,893,894,895,896,897,898,899,900,901,902,903,904,905,906,907,908,909,910,911,912,913,914,915,916,917,918,919,920,921]}],["chorus_flower",{"p":{"age":["0","1","2","3","4","5"]},"d":["0"],"f":922}],["torchflower_crop",{"p":{"age":["0","1"]},"d":["0"],"f":4}],["pitcher_crop",{"p":{"age":["0","1","2","3","4"],"half":["upper","lower"]},"d":["0","lower"],"by":["age","half"],"f":[6,923,6,924,6,924,6,924,6,924]}],["beetroots",{"p":{"age":["0","1","2","3"]},"d":["0"],"by":["age"],"f":[4,4,4,190]}],["dirt_path",{"f":191}],["end_gateway",{"f":925}],["frosted_ice",{"p":{"age":["0","1","2","3"]},"d":["0"],"f":284}],["brittle_ice",{"p":{"age":["0","1","2","3"]},"d":["0"],"f":926}],["bone_block",{"p":{"axis":["x","y","z"]},"d":["y"],"f":927}],["observer",{"p":{"facing":["north","east","south","west","up","down"],"powered":["true","false"]},"d":["south","false"],"f":928}],["shulker_box white_shulker_box orange_shulker_box magenta_shulker_box light_blue_shulker_box yellow_shulker_box lime_shulker_box pink_shulker_box gray_shulker_box light_gray_shulker_box cyan_shulker_box purple_shulker_box blue_shulker_box brown_shulker_box green_shulker_box red_shulker_box black_shulker_box",{"p":{"facing":["north","east","south","west","up","down"]},"d":["up"],"f":929}],["white_glazed_terracotta orange_glazed_terracotta magenta_glazed_terracotta light_blue_glazed_terracotta yellow_glazed_terracotta lime_glazed_terracotta pink_glazed_terracotta gray_glazed_terracotta light_gray_glazed_terracotta cyan_glazed_terracotta purple_glazed_terracotta blue_glazed_terracotta brown_glazed_terracotta green_glazed_terracotta red_glazed_terracotta black_glazed_terracotta",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":930}],["kelp",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25"]},"d":["0"],"f":7}],["kelp_plant",{"f":7}],["turtle_egg",{"p":{"eggs":["1","2","3","4"],"hatch":["0","1","2"]},"d":["1","0"],"by":["eggs"],"f":[931,932,932,932]}],["sniffer_egg",{"p":{"hatch":["0","1","2"]},"d":["0"],"f":933}],["dried_ghast",{"p":{"facing":["north","south","west","east"],"hydration":["0","1","2","3"],"waterlogged":["true","false"]},"d":["north","0","false"],"by":["waterlogged"],"f":[934,935]}],["dead_tube_coral dead_brain_coral dead_bubble_coral dead_fire_coral dead_horn_coral dead_tube_coral_fan dead_brain_coral_fan dead_bubble_coral_fan dead_fire_coral_fan dead_horn_coral_fan",{"p":{"waterlogged":["true","false"]},"d":["true"],"by":["waterlogged"],"f":[936,937]}],["tube_coral brain_coral bubble_coral fire_coral horn_coral tube_coral_fan brain_coral_fan bubble_coral_fan fire_coral_fan horn_coral_fan",{"p":{"waterlogged":["true","false"]},"d":["true"],"by":["waterlogged"],"f":[5,6]}],["dead_tube_coral_wall_fan dead_brain_coral_wall_fan dead_bubble_coral_wall_fan dead_fire_coral_wall_fan dead_horn_coral_wall_fan",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","true"],"by":["waterlogged"],"f":[936,937]}],["tube_coral_wall_fan brain_coral_wall_fan bubble_coral_wall_fan fire_coral_wall_fan horn_coral_wall_fan",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","true"],"by":["waterlogged"],"f":[5,6]}],["sea_pickle",{"p":{"pickles":["1","2","3","4"],"waterlogged":["true","false"]},"d":["1","true"],"by":["pickles","waterlogged"],"f":[938,939,940,941,942,943,944,945]}],["conduit",{"p":{"waterlogged":["true","false"]},"d":["true"],"by":["waterlogged"],"f":[946,947]}],["bamboo_sapling",{"f":948}],["bamboo",{"p":{"age":["0","1"],"leaves":["none","small","large"],"stage":["0","1"]},"d":["0","none","0"],"f":949}],["bubble_column",{"p":{"drag":["true","false"]},"d":["true"],"f":9}],["scaffolding",{"p":{"bottom":["true","false"],"distance":["0","1","2","3","4","5","6","7"],"waterlogged":["true","false"]},"d":["false","7","false"],"by":["waterlogged"],"f":[950,951]}],["loom",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":3}],["barrel",{"p":{"facing":["north","east","south","west","up","down"],"open":["true","false"]},"d":["north","false"],"f":952}],["grindstone",{"p":{"face":["floor","wall","ceiling"],"facing":["north","south","west","east"]},"d":["wall","north"],"by":["face","facing"],"f":[953,953,954,954,955,956,957,958,959,959,960,960]}],["lectern",{"p":{"facing":["north","south","west","east"],"has_book":["true","false"],"powered":["true","false"]},"d":["north","false","false"],"f":961}],["stonecutter",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":962}],["bell",{"p":{"attachment":["floor","ceiling","single_wall","double_wall"],"facing":["north","south","west","east"],"powered":["true","false"]},"d":["floor","north","false"],"by":["attachment","facing"],"f":[963,963,964,964,965,965,965,965,966,967,968,969,970,970,971,971]}],["lantern soul_lantern copper_lantern exposed_copper_lantern weathered_copper_lantern oxidized_copper_lantern waxed_copper_lantern waxed_exposed_copper_lantern waxed_weathered_copper_lantern waxed_oxidized_copper_lantern",{"p":{"hanging":["true","false"],"waterlogged":["true","false"]},"d":["false","false"],"by":["hanging","waterlogged"],"f":[972,973,974,975]}],["campfire soul_campfire",{"p":{"facing":["north","south","west","east"],"lit":["true","false"],"signal_fire":["true","false"],"waterlogged":["true","false"]},"d":["north","true","false","false"],"by":["waterlogged"],"f":[976,977]}],["sweet_berry_bush",{"p":{"age":["0","1","2","3"]},"d":["0"],"by":["age"],"f":[6,6,4,4]}],["weeping_vines",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25"]},"d":["0"],"by":["age"],"f":[978,6,6,6,978,978,978,978,978,6,6,978,4,4,6,978,6,6,978,978,6,978,4,978,6,978]}],["weeping_vines_plant twisting_vines_plant frogspawn",{"f":6}],["twisting_vines",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25"]},"d":["0"],"by":["age"],"f":[6,4,6,4,6,6,978,978,6,6,978,6,978,6,978,6,978,978,6,6,6,6,978,978,6,6]}],["structure_block",{"p":{"mode":["save","load","corner","data"]},"d":["load"],"f":979}],["jigsaw",{"p":{"orientation":["down_east","down_north","down_south","down_west","up_east","up_north","up_south","up_west","west_up","east_up","north_up","south_up"]},"d":["north_up"],"f":979}],["test_block",{"p":{"mode":["start","log","fail","accept"]},"d":["start"],"f":979}],["test_instance_block",{"f":980}],["composter",{"p":{"level":["0","1","2","3","4","5","6","7","8"]},"d":["0"],"by":["level"],"f":[981,981,981,981,981,981,981,981,982]}],["target",{"p":{"power":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["0"],"f":983}],["bee_nest",{"p":{"facing":["north","south","west","east"],"honey_level":["0","1","2","3","4","5"]},"d":["north","0"],"f":120}],["beehive",{"p":{"facing":["north","south","west","east"],"honey_level":["0","1","2","3","4","5"]},"d":["north","0"],"f":952}],["honey_block",{"f":984}],["respawn_anchor",{"p":{"charges":["0","1","2","3","4"]},"d":["0"],"f":985}],["lodestone",{"f":986}],["candle white_candle orange_candle magenta_candle light_blue_candle yellow_candle lime_candle pink_candle gray_candle light_gray_candle cyan_candle purple_candle blue_candle brown_candle green_candle red_candle black_candle",{"p":{"candles":["1","2","3","4"],"lit":["true","false"],"waterlogged":["true","false"]},"d":["1","false","false"],"by":["candles","waterlogged"],"f":[987,988,989,990,991,992,993,994]}],["candle_cake white_candle_cake orange_candle_cake magenta_candle_cake light_blue_candle_cake yellow_candle_cake lime_candle_cake pink_candle_cake gray_candle_cake light_gray_candle_cake cyan_candle_cake purple_candle_cake blue_candle_cake brown_candle_cake green_candle_cake red_candle_cake black_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":995}],["ice_crystal",{"p":{"facing":["north","east","south","west","up","down"],"waterlogged":["true","false"]},"d":["up","false"],"by":["facing","waterlogged"],"f":[996,997,998,999,1000,1001,1002,1003,1004,1005,1006,1007]}],["budding_amethyst",{"f":1008}],["amethyst_cluster",{"p":{"facing":["north","east","south","west","up","down"],"waterlogged":["true","false"]},"d":["up","false"],"by":["facing","waterlogged"],"f":[1009,1010,1011,1012,1013,1014,1015,1016,1017,1018,1019,1020]}],["large_amethyst_bud",{"p":{"facing":["north","east","south","west","up","down"],"waterlogged":["true","false"]},"d":["up","false"],"by":["facing","waterlogged"],"f":[1021,1022,1023,1024,1025,1026,1027,1028,1029,1030,1031,1032]}],["medium_amethyst_bud",{"p":{"facing":["north","east","south","west","up","down"],"waterlogged":["true","false"]},"d":["up","false"],"by":["facing","waterlogged"],"f":[1033,1034,1035,1036,1037,1038,1039,1040,1041,1042,1043,1044]}],["small_amethyst_bud",{"p":{"facing":["north","east","south","west","up","down"],"waterlogged":["true","false"]},"d":["up","false"],"by":["facing","waterlogged"],"f":[1045,1046,1047,1048,1049,1050,1051,1052,1053,1054,1055,1056]}],["potent_sulfur",{"p":{"potent_sulfur_state":["dry","wet","dormant","erupting","continuous"]},"d":["dry"],"f":1057}],["tinted_glass",{"f":1058}],["powder_snow",{"f":1059}],["sculk_sensor",{"p":{"power":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"sculk_sensor_phase":["inactive","active","cooldown"],"waterlogged":["true","false"]},"d":["0","inactive","false"],"by":["waterlogged"],"f":[1060,1061]}],["calibrated_sculk_sensor",{"p":{"facing":["north","south","west","east"],"power":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"sculk_sensor_phase":["inactive","active","cooldown"],"waterlogged":["true","false"]},"d":["north","0","inactive","false"],"by":["waterlogged"],"f":[1060,1061]}],["sculk_vein",{"p":{"down":["true","false"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false","false","false"],"by":["down","east","north","south","up","waterlogged","west"],"f":[1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1063,1062,1062,1063,1064]}],["sculk_catalyst",{"p":{"bloom":["true","false"]},"d":["false"],"f":1065}],["sculk_shrieker",{"p":{"can_summon":["true","false"],"shrieking":["true","false"],"waterlogged":["true","false"]},"d":["false","false","false"],"by":["waterlogged"],"f":[1066,1067]}],["copper_block waxed_copper_block cut_copper waxed_cut_copper chiseled_copper waxed_chiseled_copper",{"f":1068}],["exposed_copper waxed_exposed_copper exposed_cut_copper waxed_exposed_cut_copper exposed_chiseled_copper waxed_exposed_chiseled_copper",{"f":1069}],["weathered_copper waxed_weathered_copper weathered_cut_copper waxed_weathered_cut_copper weathered_chiseled_copper waxed_weathered_chiseled_copper",{"f":1070}],["oxidized_copper waxed_oxidized_copper oxidized_cut_copper waxed_oxidized_cut_copper oxidized_chiseled_copper waxed_oxidized_chiseled_copper",{"f":1071}],["cut_copper_stairs waxed_cut_copper_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[1072,1073,1074,1075,1076,1077,1078,1079,1080,1081,1082,1083,1084,1085,1086,1087,1088,1089,1090,1091,1092,1093,1094,1095,1096,1097,1098,1099,1100,1101,1102,1103,1104,1105,1106,1107,1108,1109,1110,1111,1112,1113,1096,1097,1074,1075,1100,1101,1078,1079,1114,1115,1106,1107,1084,1085,1110,1111,1088,1089,1116,1117,1076,1077,1094,1095,1080,1081,1098,1099,1118,1119,1086,1087,1104,1105,1090,1091,1108,1109]}],["exposed_cut_copper_stairs waxed_exposed_cut_copper_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[1120,1121,1122,1123,1124,1125,1126,1127,1128,1129,1130,1131,1132,1133,1134,1135,1136,1137,1138,1139,1140,1141,1142,1143,1144,1145,1146,1147,1148,1149,1150,1151,1152,1153,1154,1155,1156,1157,1158,1159,1160,1161,1144,1145,1122,1123,1148,1149,1126,1127,1162,1163,1154,1155,1132,1133,1158,1159,1136,1137,1164,1165,1124,1125,1142,1143,1128,1129,1146,1147,1166,1167,1134,1135,1152,1153,1138,1139,1156,1157]}],["weathered_cut_copper_stairs waxed_weathered_cut_copper_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[1168,1169,1170,1171,1172,1173,1174,1175,1176,1177,1178,1179,1180,1181,1182,1183,1184,1185,1186,1187,1188,1189,1190,1191,1192,1193,1194,1195,1196,1197,1198,1199,1200,1201,1202,1203,1204,1205,1206,1207,1208,1209,1192,1193,1170,1171,1196,1197,1174,1175,1210,1211,1202,1203,1180,1181,1206,1207,1184,1185,1212,1213,1172,1173,1190,1191,1176,1177,1194,1195,1214,1215,1182,1183,1200,1201,1186,1187,1204,1205]}],["oxidized_cut_copper_stairs waxed_oxidized_cut_copper_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[1216,1217,1218,1219,1220,1221,1222,1223,1224,1225,1226,1227,1228,1229,1230,1231,1232,1233,1234,1235,1236,1237,1238,1239,1240,1241,1242,1243,1244,1245,1246,1247,1248,1249,1250,1251,1252,1253,1254,1255,1256,1257,1240,1241,1218,1219,1244,1245,1222,1223,1258,1259,1250,1251,1228,1229,1254,1255,1232,1233,1260,1261,1220,1221,1238,1239,1224,1225,1242,1243,1262,1263,1230,1231,1248,1249,1234,1235,1252,1253]}],["cut_copper_slab waxed_cut_copper_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[1264,1265,1266,1267,1268,1068]}],["exposed_cut_copper_slab waxed_exposed_cut_copper_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[1269,1270,1271,1272,1273,1069]}],["weathered_cut_copper_slab waxed_weathered_cut_copper_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[1274,1275,1276,1277,1278,1070]}],["oxidized_cut_copper_slab waxed_oxidized_cut_copper_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[1279,1280,1281,1282,1283,1071]}],["copper_grate exposed_copper_grate weathered_copper_grate oxidized_copper_grate waxed_copper_grate waxed_exposed_copper_grate waxed_weathered_copper_grate waxed_oxidized_copper_grate",{"p":{"waterlogged":["true","false"]},"d":["false"],"by":["waterlogged"],"f":[1284,1285]}],["copper_bulb exposed_copper_bulb weathered_copper_bulb oxidized_copper_bulb waxed_copper_bulb waxed_exposed_copper_bulb waxed_weathered_copper_bulb waxed_oxidized_copper_bulb",{"p":{"lit":["true","false"],"powered":["true","false"]},"d":["false","false"],"f":1286}],["copper_chest exposed_copper_chest weathered_copper_chest oxidized_copper_chest waxed_copper_chest waxed_exposed_copper_chest waxed_weathered_copper_chest waxed_oxidized_copper_chest",{"p":{"facing":["north","south","west","east"],"type":["single","left","right"],"waterlogged":["true","false"]},"d":["north","single","false"],"by":["facing","type","waterlogged"],"f":[1287,1288,1289,1290,1291,1292,1287,1288,1291,1292,1289,1290,1287,1288,1293,1294,1295,1296,1287,1288,1295,1296,1293,1294]}],["copper_golem_statue exposed_copper_golem_statue weathered_copper_golem_statue oxidized_copper_golem_statue waxed_copper_golem_statue waxed_exposed_copper_golem_statue waxed_weathered_copper_golem_statue waxed_oxidized_copper_golem_statue",{"p":{"copper_golem_pose":["standing","sitting","running","star"],"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["standing","north","false"],"by":["waterlogged"],"f":[1297,1298]}],["lightning_rod exposed_lightning_rod weathered_lightning_rod oxidized_lightning_rod waxed_lightning_rod waxed_exposed_lightning_rod waxed_weathered_lightning_rod waxed_oxidized_lightning_rod",{"p":{"facing":["north","east","south","west","up","down"],"powered":["true","false"],"waterlogged":["true","false"]},"d":["up","false","false"],"by":["facing","waterlogged"],"f":[1299,1300,1301,1302,1299,1300,1301,1302,1303,1304,1303,1304]}],["icicle",{"p":{"attached":["true","false"],"thickness":["tip_merge","tip","frustum","middle","base"],"vertical_direction":["up","down"],"waterlogged":["true","false"]},"d":["false","tip","up","false"],"by":["thickness","vertical_direction","waterlogged"],"f":[1305,1306,1305,1306,1307,1308,1309,1310,1311,1312,1311,1312,1313,1314,1313,1314,1315,1316,1315,1316]}],["pointed_dripstone sulfur_spike",{"p":{"thickness":["tip_merge","tip","frustum","middle","base"],"vertical_direction":["up","down"],"waterlogged":["true","false"]},"d":["tip","up","false"],"by":["thickness","vertical_direction","waterlogged"],"f":[1317,1318,1317,1318,1319,1320,1321,1322,1323,1324,1323,1324,1325,1326,1325,1326,1327,1328,1327,1328]}],["cave_vines",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25"],"berries":["true","false"]},"d":["0","false"],"by":["berries"],"f":[4,6]}],["cave_vines_plant",{"p":{"berries":["true","false"]},"d":["false"],"by":["berries"],"f":[4,6]}],["azalea flowering_azalea",{"f":1329}],["moss_carpet",{"f":1330}],["pink_petals wildflowers",{"p":{"facing":["north","south","west","east"],"flower_amount":["1","2","3","4"]},"d":["north","1"],"f":4}],["leaf_litter",{"p":{"facing":["north","south","west","east"],"segment_amount":["1","2","3","4"]},"d":["north","1"],"f":48}],["big_dripleaf",{"p":{"facing":["north","south","west","east"],"tilt":["none","unstable","partial","full"],"waterlogged":["true","false"]},"d":["north","none","false"],"by":["tilt","waterlogged"],"f":[1331,1332,1331,1332,1333,1334,7,4]}],["big_dripleaf_stem",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","false"],"by":["waterlogged"],"f":[7,4]}],["small_dripleaf",{"p":{"facing":["north","south","west","east"],"half":["upper","lower"],"waterlogged":["true","false"]},"d":["north","lower","false"],"by":["waterlogged"],"f":[5,6]}],["hanging_roots",{"p":{"waterlogged":["true","false"]},"d":["false"],"by":["waterlogged"],"f":[9,46]}],["mud",{"f":1335}],["infested_deepslate",{"p":{"axis":["x","y","z"]},"d":["y"],"f":461}],["reinforced_deepslate",{"f":1336}],["decorated_pot",{"p":{"cracked":["true","false"],"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["false","north","false"],"by":["cracked","waterlogged"],"f":[1337,1338,1339,1340]}],["crafter",{"p":{"crafting":["true","false"],"orientation":["down_east","down_north","down_south","down_west","up_east","up_north","up_south","up_west","west_up","east_up","north_up","south_up"],"triggered":["true","false"]},"d":["false","north_up","false"],"f":1341}],["trial_spawner",{"p":{"ominous":["true","false"],"trial_spawner_state":["inactive","waiting_for_players","active","waiting_for_reward_ejection","ejecting_reward","cooldown"]},"d":["false","inactive"],"f":130}],["vault",{"p":{"facing":["north","south","west","east"],"ominous":["true","false"],"vault_state":["inactive","active","unlocking","ejecting"]},"d":["north","false","inactive"],"f":130}],["heavy_core",{"p":{"waterlogged":["true","false"]},"d":["false"],"by":["waterlogged"],"f":[1342,1343]}],["pale_moss_carpet",{"p":{"bottom":["true","false"],"east":["none","low","tall"],"north":["none","low","tall"],"south":["none","low","tall"],"west":["none","low","tall"]},"d":["true","none","none","none","none"],"by":["bottom"],"f":[1330,6]}],["pale_hanging_moss",{"p":{"tip":["true","false"]},"d":["true"],"f":6}]],"full":"redstone phantom_membrane turtle_scute armadillo_scute bowl apple arrow coal charcoal diamond emerald lapis_lazuli quartz amethyst_shard raw_iron iron_ingot raw_copper copper_ingot raw_gold gold_ingot netherite_ingot netherite_scrap stick string feather gunpowder wheat_seeds bread flint porkchop cooked_porkchop painting golden_apple enchanted_golden_apple leather brick clay_ball paper book slime_ball compass recovery_compass clock glowstone_dust cod salmon tropical_fish pufferfish cooked_cod cooked_salmon ink_sac glow_ink_sac cocoa_beans white_dye orange_dye magenta_dye light_blue_dye yellow_dye lime_dye pink_dye gray_dye light_gray_dye cyan_dye purple_dye blue_dye brown_dye green_dye red_dye black_dye bone_meal bone sugar cookie filled_map ocean_monument_map woodland_mansion_map buried_trial_chambers_map jungle_pyramid_map swamp_hut_map desert_village_map plains_village_map savanna_village_map snowy_village_map taiga_village_map buried_treasure_map buried_ancient_city_map buried_mineshaft_map desert_pyramid_map abandoned_camp_map warm_ocean_ruins_map melon_slice dried_kelp pumpkin_seeds melon_seeds beef cooked_beef chicken cooked_chicken rotten_flesh blaze_rod ghast_tear gold_nugget glass_bottle spider_eye fermented_spider_eye blaze_powder magma_cream ender_eye glistering_melon_slice chicken_spawn_egg cow_spawn_egg pig_spawn_egg sheep_spawn_egg camel_spawn_egg donkey_spawn_egg horse_spawn_egg mule_spawn_egg cat_spawn_egg parrot_spawn_egg wolf_spawn_egg armadillo_spawn_egg bat_spawn_egg bee_spawn_egg fox_spawn_egg goat_spawn_egg llama_spawn_egg ocelot_spawn_egg panda_spawn_egg polar_bear_spawn_egg rabbit_spawn_egg axolotl_spawn_egg cod_spawn_egg dolphin_spawn_egg frog_spawn_egg glow_squid_spawn_egg nautilus_spawn_egg pufferfish_spawn_egg salmon_spawn_egg squid_spawn_egg tadpole_spawn_egg tropical_fish_spawn_egg turtle_spawn_egg allay_spawn_egg mooshroom_spawn_egg sniffer_spawn_egg sulfur_cube_spawn_egg copper_golem_spawn_egg iron_golem_spawn_egg snow_golem_spawn_egg trader_llama_spawn_egg villager_spawn_egg wandering_trader_spawn_egg bogged_spawn_egg camel_husk_spawn_egg drowned_spawn_egg frostbite_spawn_egg husk_spawn_egg parched_spawn_egg skeleton_spawn_egg skeleton_horse_spawn_egg stray_spawn_egg wither_spawn_egg wither_skeleton_spawn_egg zombie_spawn_egg zombie_horse_spawn_egg zombie_nautilus_spawn_egg zombie_villager_spawn_egg cave_spider_spawn_egg spider_spawn_egg breeze_spawn_egg creaking_spawn_egg creeper_spawn_egg elder_guardian_spawn_egg guardian_spawn_egg phantom_spawn_egg silverfish_spawn_egg slime_spawn_egg warden_spawn_egg witch_spawn_egg evoker_spawn_egg pillager_spawn_egg ravager_spawn_egg vindicator_spawn_egg vex_spawn_egg blaze_spawn_egg ghast_spawn_egg happy_ghast_spawn_egg hoglin_spawn_egg magma_cube_spawn_egg piglin_spawn_egg piglin_brute_spawn_egg strider_spawn_egg zoglin_spawn_egg zombified_piglin_spawn_egg ender_dragon_spawn_egg enderman_spawn_egg endermite_spawn_egg shulker_spawn_egg experience_bottle fire_charge wind_charge breeze_rod item_frame glow_item_frame carrot potato baked_potato poisonous_potato map golden_carrot nether_star pumpkin_pie firework_rocket firework_star nether_brick resin_brick prismarine_shard prismarine_crystals rabbit cooked_rabbit rabbit_foot rabbit_hide lead name_tag mutton cooked_mutton end_crystal chorus_fruit popped_chorus_fruit torchflower_seeds pitcher_pod beetroot beetroot_seeds dragon_breath spectral_arrow tipped_arrow shulker_shell iron_nugget copper_nugget disc_fragment_5 nautilus_shell heart_of_the_sea sweet_berries glow_berries honeycomb echo_shard netherite_upgrade_smithing_template sentry_armor_trim_smithing_template dune_armor_trim_smithing_template coast_armor_trim_smithing_template wild_armor_trim_smithing_template ward_armor_trim_smithing_template eye_armor_trim_smithing_template vex_armor_trim_smithing_template tide_armor_trim_smithing_template snout_armor_trim_smithing_template rib_armor_trim_smithing_template spire_armor_trim_smithing_template wayfinder_armor_trim_smithing_template shaper_armor_trim_smithing_template silence_armor_trim_smithing_template raiser_armor_trim_smithing_template host_armor_trim_smithing_template flow_armor_trim_smithing_template bolt_armor_trim_smithing_template angler_pottery_sherd archer_pottery_sherd arms_up_pottery_sherd blade_pottery_sherd brewer_pottery_sherd burn_pottery_sherd danger_pottery_sherd explorer_pottery_sherd flow_pottery_sherd friend_pottery_sherd guster_pottery_sherd heart_pottery_sherd heartbreak_pottery_sherd howl_pottery_sherd miner_pottery_sherd mourner_pottery_sherd plenty_pottery_sherd prize_pottery_sherd scrape_pottery_sherd sheaf_pottery_sherd shelter_pottery_sherd skull_pottery_sherd snort_pottery_sherd trial_key ominous_trial_key ominous_bottle","blocksNoItem":"water lava tall_seagrass piston_head moving_piston wall_torch fire soul_fire redstone_wire oak_wall_sign spruce_wall_sign birch_wall_sign acacia_wall_sign cherry_wall_sign jungle_wall_sign dark_oak_wall_sign pale_oak_wall_sign mangrove_wall_sign poplar_wall_sign bamboo_wall_sign oak_wall_hanging_sign spruce_wall_hanging_sign birch_wall_hanging_sign acacia_wall_hanging_sign cherry_wall_hanging_sign jungle_wall_hanging_sign dark_oak_wall_hanging_sign pale_oak_wall_hanging_sign mangrove_wall_hanging_sign poplar_wall_hanging_sign crimson_wall_hanging_sign warped_wall_hanging_sign bamboo_wall_hanging_sign redstone_wall_torch soul_wall_torch copper_wall_torch nether_portal attached_pumpkin_stem attached_melon_stem pumpkin_stem melon_stem water_cauldron lava_cauldron powder_snow_cauldron end_portal cocoa tripwire potted_torchflower potted_oak_sapling potted_spruce_sapling potted_birch_sapling potted_jungle_sapling potted_acacia_sapling potted_cherry_sapling potted_dark_oak_sapling potted_pale_oak_sapling potted_poplar_sapling potted_mangrove_propagule potted_fern potted_dandelion potted_golden_dandelion potted_poppy potted_blue_orchid potted_allium potted_azure_bluet potted_red_tulip potted_orange_tulip potted_white_tulip potted_pink_tulip potted_oxeye_daisy potted_cornflower potted_lily_of_the_valley potted_wither_rose potted_red_mushroom potted_brown_mushroom potted_dead_bush potted_cactus carrots potatoes skeleton_wall_skull wither_skeleton_wall_skull zombie_wall_head player_wall_head creeper_wall_head dragon_wall_head piglin_wall_head white_wall_banner orange_wall_banner magenta_wall_banner light_blue_wall_banner yellow_wall_banner lime_wall_banner pink_wall_banner gray_wall_banner light_gray_wall_banner cyan_wall_banner purple_wall_banner blue_wall_banner brown_wall_banner green_wall_banner red_wall_banner black_wall_banner torchflower_crop pitcher_crop beetroots end_gateway frosted_ice kelp_plant dead_tube_coral_wall_fan dead_brain_coral_wall_fan dead_bubble_coral_wall_fan dead_fire_coral_wall_fan dead_horn_coral_wall_fan tube_coral_wall_fan brain_coral_wall_fan bubble_coral_wall_fan fire_coral_wall_fan horn_coral_wall_fan bamboo_sapling potted_bamboo void_air cave_air bubble_column sweet_berry_bush weeping_vines_plant twisting_vines_plant crimson_wall_sign warped_wall_sign potted_crimson_fungus potted_warped_fungus potted_crimson_roots potted_warped_roots candle_cake white_candle_cake orange_candle_cake magenta_candle_cake light_blue_candle_cake yellow_candle_cake lime_candle_cake pink_candle_cake gray_candle_cake light_gray_candle_cake cyan_candle_cake purple_candle_cake blue_candle_cake brown_candle_cake green_candle_cake red_candle_cake black_candle_cake powder_snow cave_vines cave_vines_plant big_dripleaf_stem potted_azalea_bush potted_flowering_azalea_bush potted_open_eyeblossom potted_closed_eyeblossom","stacks":{"1":"air shulker_box white_shulker_box orange_shulker_box magenta_shulker_box light_blue_shulker_box yellow_shulker_box lime_shulker_box pink_shulker_box gray_shulker_box light_gray_shulker_box cyan_shulker_box purple_shulker_box blue_shulker_box brown_shulker_box green_shulker_box red_shulker_box black_shulker_box saddle white_harness orange_harness magenta_harness light_blue_harness yellow_harness lime_harness pink_harness gray_harness light_gray_harness cyan_harness purple_harness blue_harness brown_harness green_harness red_harness black_harness minecart chest_minecart furnace_minecart tnt_minecart hopper_minecart carrot_on_a_stick warped_fungus_on_a_stick elytra oak_boat oak_chest_boat spruce_boat spruce_chest_boat birch_boat birch_chest_boat jungle_boat jungle_chest_boat acacia_boat acacia_chest_boat cherry_boat cherry_chest_boat dark_oak_boat dark_oak_chest_boat pale_oak_boat pale_oak_chest_boat mangrove_boat mangrove_chest_boat poplar_boat poplar_chest_boat bamboo_raft bamboo_chest_raft turtle_helmet wolf_armor flint_and_steel bow wooden_sword wooden_shovel wooden_pickaxe wooden_axe wooden_hoe copper_sword copper_shovel copper_pickaxe copper_axe copper_hoe stone_sword stone_shovel stone_pickaxe stone_axe stone_hoe golden_sword golden_shovel golden_pickaxe golden_axe golden_hoe iron_sword iron_shovel iron_pickaxe iron_axe iron_hoe diamond_sword diamond_shovel diamond_pickaxe diamond_axe diamond_hoe netherite_sword netherite_shovel netherite_pickaxe netherite_axe netherite_hoe mushroom_stew leather_helmet leather_chestplate leather_leggings leather_boots copper_helmet copper_chestplate copper_leggings copper_boots chainmail_helmet chainmail_chestplate chainmail_leggings chainmail_boots iron_helmet iron_chestplate iron_leggings iron_boots diamond_helmet diamond_chestplate diamond_leggings diamond_boots golden_helmet golden_chestplate golden_leggings golden_boots netherite_helmet netherite_chestplate netherite_leggings netherite_boots water_bucket lava_bucket powder_snow_bucket milk_bucket pufferfish_bucket salmon_bucket cod_bucket tropical_fish_bucket axolotl_bucket sulfur_cube_bucket tadpole_bucket bundle white_bundle orange_bundle magenta_bundle light_blue_bundle yellow_bundle lime_bundle pink_bundle gray_bundle light_gray_bundle cyan_bundle purple_bundle blue_bundle brown_bundle green_bundle red_bundle black_bundle fishing_rod spyglass cake white_bed orange_bed magenta_bed light_blue_bed yellow_bed lime_bed pink_bed gray_bed light_gray_bed cyan_bed purple_bed blue_bed brown_bed green_bed red_bed black_bed shears potion writable_book mace enchanted_book rabbit_stew copper_horse_armor iron_horse_armor golden_horse_armor diamond_horse_armor netherite_horse_armor leather_horse_armor command_block_minecart beetroot_soup splash_potion lingering_potion shield wooden_spear stone_spear copper_spear iron_spear golden_spear diamond_spear netherite_spear totem_of_undying knowledge_book debug_stick music_disc_13 music_disc_cat music_disc_blocks music_disc_bounce music_disc_chirp music_disc_creator music_disc_creator_music_box music_disc_far music_disc_flurry music_disc_lava_chicken music_disc_mall music_disc_mellohi music_disc_stal music_disc_strad music_disc_ward music_disc_11 music_disc_wait music_disc_otherside music_disc_relic music_disc_5 music_disc_pigstep music_disc_precipice music_disc_tears trident iron_nautilus_armor golden_nautilus_armor diamond_nautilus_armor netherite_nautilus_armor copper_nautilus_armor crossbow suspicious_stew flower_banner_pattern creeper_banner_pattern skull_banner_pattern mojang_banner_pattern globe_banner_pattern piglin_banner_pattern flow_banner_pattern guster_banner_pattern field_masoned_banner_pattern bordure_indented_banner_pattern goat_horn brush","16":"oak_sign spruce_sign birch_sign jungle_sign acacia_sign cherry_sign dark_oak_sign pale_oak_sign mangrove_sign poplar_sign bamboo_sign crimson_sign warped_sign oak_hanging_sign spruce_hanging_sign birch_hanging_sign jungle_hanging_sign acacia_hanging_sign cherry_hanging_sign dark_oak_hanging_sign pale_oak_hanging_sign mangrove_hanging_sign poplar_hanging_sign bamboo_hanging_sign crimson_hanging_sign warped_hanging_sign bucket snowball ice_ball egg blue_egg brown_egg white_cushion orange_cushion magenta_cushion light_blue_cushion yellow_cushion lime_cushion pink_cushion gray_cushion light_gray_cushion cyan_cushion purple_cushion blue_cushion brown_cushion green_cushion red_cushion black_cushion straw_bed ender_pearl written_book armor_stand white_banner orange_banner magenta_banner light_blue_banner yellow_banner lime_banner pink_banner gray_banner light_gray_banner cyan_banner purple_banner blue_banner brown_banner green_banner red_banner black_banner honey_bottle"},"dispense":{"chest":"chest","carved_pumpkin":"carved_pumpkin","glowstone":"glowstone","equipment":"white_carpet orange_carpet magenta_carpet light_blue_carpet yellow_carpet lime_carpet pink_carpet gray_carpet light_gray_carpet cyan_carpet purple_carpet blue_carpet brown_carpet green_carpet red_carpet black_carpet saddle white_harness orange_harness magenta_harness light_blue_harness yellow_harness lime_harness pink_harness gray_harness light_gray_harness cyan_harness purple_harness blue_harness brown_harness green_harness red_harness black_harness elytra turtle_helmet wolf_armor leather_helmet leather_chestplate leather_leggings leather_boots copper_helmet copper_chestplate copper_leggings copper_boots chainmail_helmet chainmail_chestplate chainmail_leggings chainmail_boots iron_helmet iron_chestplate iron_leggings iron_boots diamond_helmet diamond_chestplate diamond_leggings diamond_boots golden_helmet golden_chestplate golden_leggings golden_boots netherite_helmet netherite_chestplate netherite_leggings netherite_boots skeleton_skull player_head zombie_head creeper_head dragon_head piglin_head copper_horse_armor iron_horse_armor golden_horse_armor diamond_horse_armor netherite_horse_armor leather_horse_armor shield iron_nautilus_armor golden_nautilus_armor diamond_nautilus_armor netherite_nautilus_armor copper_nautilus_armor","shulker_box":"shulker_box white_shulker_box orange_shulker_box magenta_shulker_box light_blue_shulker_box yellow_shulker_box lime_shulker_box pink_shulker_box gray_shulker_box light_gray_shulker_box cyan_shulker_box purple_shulker_box blue_shulker_box brown_shulker_box green_shulker_box red_shulker_box black_shulker_box","tnt":"tnt","minecart":"minecart chest_minecart furnace_minecart tnt_minecart hopper_minecart command_block_minecart","boat":"oak_boat oak_chest_boat spruce_boat spruce_chest_boat birch_boat birch_chest_boat jungle_boat jungle_chest_boat acacia_boat acacia_chest_boat cherry_boat cherry_chest_boat dark_oak_boat dark_oak_chest_boat pale_oak_boat pale_oak_chest_boat mangrove_boat mangrove_chest_boat poplar_boat poplar_chest_boat bamboo_raft bamboo_chest_raft","flint_and_steel":"flint_and_steel","default_projectile":"arrow snowball ice_ball egg blue_egg brown_egg spectral_arrow tipped_arrow","empty_bucket":"bucket","filled_bucket":"water_bucket lava_bucket powder_snow_bucket pufferfish_bucket salmon_bucket cod_bucket tropical_fish_bucket axolotl_bucket sulfur_cube_bucket tadpole_bucket","bone_meal":"bone_meal","shears":"shears","glass_bottle":"glass_bottle","potion":"potion","spawn_egg":"chicken_spawn_egg cow_spawn_egg pig_spawn_egg sheep_spawn_egg camel_spawn_egg donkey_spawn_egg horse_spawn_egg mule_spawn_egg cat_spawn_egg parrot_spawn_egg wolf_spawn_egg armadillo_spawn_egg bat_spawn_egg bee_spawn_egg fox_spawn_egg goat_spawn_egg llama_spawn_egg ocelot_spawn_egg panda_spawn_egg polar_bear_spawn_egg rabbit_spawn_egg axolotl_spawn_egg cod_spawn_egg dolphin_spawn_egg frog_spawn_egg glow_squid_spawn_egg nautilus_spawn_egg pufferfish_spawn_egg salmon_spawn_egg squid_spawn_egg tadpole_spawn_egg tropical_fish_spawn_egg turtle_spawn_egg allay_spawn_egg mooshroom_spawn_egg sniffer_spawn_egg sulfur_cube_spawn_egg copper_golem_spawn_egg iron_golem_spawn_egg snow_golem_spawn_egg trader_llama_spawn_egg villager_spawn_egg wandering_trader_spawn_egg bogged_spawn_egg camel_husk_spawn_egg drowned_spawn_egg frostbite_spawn_egg husk_spawn_egg parched_spawn_egg skeleton_spawn_egg skeleton_horse_spawn_egg stray_spawn_egg wither_spawn_egg wither_skeleton_spawn_egg zombie_spawn_egg zombie_horse_spawn_egg zombie_nautilus_spawn_egg zombie_villager_spawn_egg cave_spider_spawn_egg spider_spawn_egg breeze_spawn_egg creaking_spawn_egg creeper_spawn_egg elder_guardian_spawn_egg guardian_spawn_egg phantom_spawn_egg silverfish_spawn_egg slime_spawn_egg warden_spawn_egg witch_spawn_egg evoker_spawn_egg pillager_spawn_egg ravager_spawn_egg vindicator_spawn_egg vex_spawn_egg blaze_spawn_egg ghast_spawn_egg happy_ghast_spawn_egg hoglin_spawn_egg magma_cube_spawn_egg piglin_spawn_egg piglin_brute_spawn_egg strider_spawn_egg zoglin_spawn_egg zombified_piglin_spawn_egg ender_dragon_spawn_egg enderman_spawn_egg endermite_spawn_egg shulker_spawn_egg","thrown_potion":"experience_bottle splash_potion lingering_potion","fire_charge":"fire_charge","wind_charge":"wind_charge","wither_skeleton_skull":"wither_skeleton_skull","firework_rocket":"firework_rocket","armor_stand":"armor_stand","honeycomb":"honeycomb","brush":"brush"},"noDispense":"air"}));
tester(CORE, FACTS);
