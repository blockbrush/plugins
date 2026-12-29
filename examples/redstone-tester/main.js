// The Redstone tester, put together by scripts/redstone/build.js: change the files in scripts/redstone, not this one.
// First the plugin itself, then the simulator it runs (core.js), then what the game says about every block (facts.js and a table).
// Runs the redstone in the build: reads the blocks, lets them go in the simulator below, and shows what changes with view.look.
// The build itself is never touched.
//   CORE   the simulator, scripts/redstone/core.js: the game's rules, blocks and clicks in, changed blocks out after every tick.
//          Its dice run on from another number at every Start over (`wild`), so what works only most of the time shows
//   FACTS  scripts/redstone/facts.js: what the game says about each block
//   SERVERS scripts/redstone/servers.js: the servers it can run as, Paper's and Spigot's settings
// This part is written by hand in scripts/redstone/plugin.js. main.js is made from the three by scripts/redstone/build.js.
function tester(CORE, FACTS, SERVERS) {
  "use strict";
  const DIRS = { down: [0, -1, 0], up: [0, 1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] };
  const SIX = Object.values(DIRS), BACK = { down: "up", up: "down", north: "south", south: "north", west: "east", east: "west" };
  const SPEEDS = [["sprint", "Sprint, as fast as it goes"], ["5", "Five times as fast"], ["1", "As in the game"], ["0.5", "Half as fast"], ["0.2", "Slow, 4 ticks a second"], ["0.05", "Very slow, 1 tick a second"], ["rate", "A tick rate you type"], ["step", "One step at a time"]];
  // The servers: each is a set of the switches below, and Custom is any other set. Purpur has Paper's settings with Paper's defaults
  const SERVER_CHOICES = [["vanilla", "Normal Minecraft"], ["paper", "Paper"], ["purpur", "Purpur"], ["spigot", "Spigot"], ["custom", "Custom"]];
  // the switches by the field each has in the panel, and what the server files call it
  const SWITCHES = { transfer: "hopperTransfer", every: "hopperCheck", amount: "hopperAmount", full: "whenFull", dupe: "dupe", dust: "redstone", order: "acOrder" };
  // How dust is worked out; with Alternate Current, the order it tells the blocks round a wire
  const DUST_CHOICES = [["VANILLA", "As in Minecraft"], ["ALTERNATE_CURRENT", "Alternate Current"], ["EIGENCRAFT", "Eigencraft"]];
  const ORDER_CHOICES = [["HORIZONTAL_FIRST_OUTWARD", "Sideways first, nearest first"], ["HORIZONTAL_FIRST_INWARD", "Sideways first, farthest first"],
    ["VERTICAL_FIRST_OUTWARD", "Up and down first, nearest first"], ["VERTICAL_FIRST_INWARD", "Up and down first, farthest first"]];
  const DUST_SAYS = {
    ALTERNATE_CURRENT: "Alternate Current works dust out faster than the game does. What stands beside the dust can switch in another order, so two pistons may race the other way.",
    EIGENCRAFT: "Eigencraft works dust out faster than the game does, and it leaves the order beside the first dust to chance. The check tries every order it can pick."
  };
  const TICK = 50, FAR = 200;   // a game tick in milliseconds; how far from the build something may fly before it stops
  const keyOf = (x, y, z) => ((x + 262144) * 8192 + y + 4096) * 524288 + z + 262144;
  const cellOf = k => { const xy = Math.floor(k / 524288); return [Math.floor(xy / 8192) - 262144, xy % 8192 - 4096, k % 524288 - 262144]; };
  const NAMED = { redstone_wire: "Redstone dust", redstone_wall_torch: "Redstone torch" };
  const words = name => { if (NAMED[name]) return NAMED[name]; const t = name.replace(/_/g, " "); return t[0].toUpperCase() + t.slice(1); };

  let lit = false, hears = false, ears0 = false;   // is there a daylight detector in it, a sculk sensor?
  let sim = null, base = new Map(), held = new Set();   // the build as read, what holds it up unseen
  let moving = new Map(), dirty = new Set(), shown = new Map(), ticks = 0;               // what pistons carry, what to look at again, what's sent
  let falling = new Map();                                                               // the blocks in the air, by the place each is drawn from
  let on = true, playing = true, speed = 1, next = 0, slow = false, tooFar = false, spot = null, values = {}, words0 = "", rows0 = "", sky0 = "", missing = new Map(), marks0 = "";
  let thrown = false, lying0 = "";
  let run = null;   // the stopwatch: { on, from, last, hand, was }, ticks; from what set the circuit off to the last thing that changed
  let stirred = -99, usedAt = new Map(), hasty = false;   // the tick a piston last moved something, when each switch was last used, and whether one was used again before the pistons were done
  let srvKey = "vanilla", from = "vanilla", tps = 20, rate = 20, drawn = 0, acts = [], copies = 0, diff = null;   // the server, the one picked last, its TPS, a typed tick rate; what was done since Start over, for the check   // has anything been thrown or dropped since the start; what the panel says of it

  // The time of day and the weather, asked for only while the build has a daylight detector. `day` and `weather` are what the player
  // picked last, so Start over goes back to them; the clock goes on from there with the ticks.
  let day = 6000, weather = "clear", handsOff = 0;   // (handsOff: the slider was moved just now, so the clock leaves it alone for a moment)
  const hasSky = () => { for (const s of base.values()) if (s.startsWith("daylight_detector")) return true; return false; };
  const hasEars = () => { for (const s of base.values()) if (/^(calibrated_)?sculk_sensor/.test(s)) return true; return false; };
  const hours = d => Math.floor((d / 1000 + 6) % 24 * 10) / 10, ofHours = h => Math.round((h + 18) % 24 * 1000) % 24000;
  const clock = d => { const m = Math.floor((d / 1000 + 6) % 24 * 60); return Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0"); };

  // the server as its switches stand; all but Minecraft's own run as Paper does
  const presetOf = key => SERVERS.server(key), serverNow = () => {
    const o = { ...presetOf(srvKey === "custom" ? "paper" : srvKey) };
    for (const [id, k] of Object.entries(SWITCHES)) if (values[id] !== undefined) o[k] = values[id];
    return SERVERS.server(o);
  };
  // the server menu puts the switches where that server has them
  const switchTo = key => { const o = presetOf(key); for (const [id, k] of Object.entries(SWITCHES)) values[id] = o[k]; };
  const isAs = key => { const o = presetOf(key), n = serverNow(); return Object.values(SWITCHES).every(k => o[k] === n[k]); };
  const switchFields = () => [...["tps", "check"].map(id => ({ id, hidden: !values.rules })), ...Object.keys(SWITCHES).map(id => ({ id, value: values[id], hidden: !values.rules || id === "order" && values.dust !== "ALTERNATE_CURRENT" }))];
  // what the panel says of the server: only what isn't as in Minecraft, so nothing for normal Minecraft
  function srvSays() {
    if (srvKey === "vanilla") return "";
    const o = serverNow(), v = SERVERS.VANILLA, has = [], ticks = n => n === 1 ? "tick" : n + " ticks";
    if (o.hopperTransfer !== v.hopperTransfer) has.push(`A hopper moves something every ${ticks(o.hopperTransfer)}, not every ${v.hopperTransfer}.`);
    if (o.hopperCheck !== v.hopperCheck) has.push(`A hopper with nothing to do looks again every ${ticks(o.hopperCheck)}, not every tick.`);
    if (o.hopperAmount !== v.hopperAmount) has.push(`Hoppers move ${o.hopperAmount} items at once.`);
    if (o.whenFull) has.push(`A hopper that can't pass an item on or take one in waits ${o.hopperTransfer === 1 ? "a tick" : o.hopperTransfer + " ticks"} before it tries again.`);
    if (!o.dupe) has.push("Pistons don't duplicate blocks.");
    if (DUST_SAYS[o.redstone]) has.push(DUST_SAYS[o.redstone]);
    return (has.length ? "Not as in normal Minecraft: " + has.join(" ") : "The same rules as normal Minecraft.") + " Item drops fly a little differently than in singleplayer.";
  }
  // what the simulator is told after Start over, kept so the check can do it all again
  const act = (name, ...a) => { acts.push([ticks, name, a]); return sim[name](...a); };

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
  async function read() {
    const { blocks: b, contents } = await blockbrush.build.read({ allLevels: true, allStates: true, contents: true });
    const names = b.palette.map(known), out = new Map(), items = out.items = new Map();   // (items: what each container holds)
    for (let i = 0; i < b.ids.length; i++) { const s = names[b.ids[i]]; if (s) out.set(keyOf(b.xyz[i * 3], b.xyz[i * 3 + 1], b.xyz[i * 3 + 2]), s); }
    for (const c of contents || []) { const k = keyOf(...c.at), s = out.get(k); if (s) items.set(k, inside(s.split("[")[0], c)); }
    return out;
  }
  // Dust on the open ground, or a lever with no wall behind it, has nothing to hold on to: ice nobody sees goes there. Brittle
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
    const got = await read();
    stopWatch();
    sim = null; moving = new Map(); dirty = new Set(); shown = new Map(); missing = new Map(); held = new Set(); ticks = 0; spot = null; tooFar = false; slow = false; thrown = false; stirred = -99; usedAt = new Map(); hasty = false; run = null;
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
    const seed = 1 + Math.floor(Math.random() * 2e9);
    Object.assign(begin, { seed, blocks, day, weather }); acts = []; copies = 0; diff = null; checked("");
    sim = CORE.open({ facts: FACTS, wild: true, seed, server: serverNow() }); falling = new Map();
    sim.ground = lo[1];   // what falls stops on the ground the build stands on
    absorb(sim.load(blocks, "raw").filter(c => c.length > 4 && c[4][0] === "~"));
    sim.sky(day, weather);
    lit = hasSky(); hears = hasEars();
    sim.settle();
    absorb(sim.changed());
    await clear();
    if (!base.size) return say("There's nothing to run yet. Build a circuit or open one.");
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
        moving.set(k, now); stirred = ticks;
      } else if (was) moving.delete(k);
      // a piston coming in draws its head in the places ahead of it
      for (const f of [was, now]) if (f && f.own && !f.out) for (const n of [1, 2]) dirty.add(keyOf(x + n * f.d[0], y + n * f.d[1], z + n * f.d[2]));
      for (let i = 0, c = [x, y, z]; i < 3; i++) if (c[i] < begin.lo[i] - FAR || c[i] > begin.hi[i] + FAR) tooFar = true;
      if (sim && text === "air" && !base.has(k)) continue;
    }
  }
  function step() {
    const now = sim.tick(1)[0];
    absorb(now.changed); drop(now.falling); if (now.items.length) thrown = true;
    ticks++;
    // (a circuit that starts by itself, a clock or a daylight detector, is timed too)
    if (now.changed.length || now.falling.length || sim.passed === sim.time) {
      if (!run || !run.on) run = { on: true, from: ticks - 1, last: ticks, hand: false, was: run };
      run.last = ticks;
    }
    // at rest: nothing is on its way, or nothing has come of it for ten seconds. What ran by itself leaves the last click's time on the panel
    if (run && run.on && (!sim.busy() || ticks - run.last > 200)) { run.on = false; if (!run.hand) run = run.was; }
    notRun();
    if (sim.copied.size !== copies) copied();
  }
  // a piston that moves a block which changed under it: what duplicators do. Only warned about: a server without piston
  // duplication moves the block as it is now, so nothing is copied there
  function copied() {
    copies = sim.copied.size;
    const dupe = serverNow().dupe;
    for (const [x, y, z, name] of sim.copiedAt()) missed(dupe ? "copy" : "nocopy", name, dupe ? "A duplicator: a piston moves a block as it was before it changed. Servers without piston duplication, Paper's default, don't copy it" : "A duplicator: this server doesn't copy the block, so it does nothing here", keyOf(x, y, z));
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
      if (made) { if (name === "crafter") missed("craft", name, "This recipe isn't run", k); else missed("brew", name, "Brewing isn't run", k); }
      else if (name === "dispenser") missed("throw", name, "What it shoots or lights isn't run", k);
      else if (name === "potent_sulfur") missed("geyser", name, "A geyser over magma comes and goes by chance, so it isn't run", k);
      else missed("drop", "air", "Some of what a broken block leaves isn't followed", k);
    }
  }
  // Ticks by the clock. A circuit too big for that runs as fast as it can, and the picture still comes along.
  let timer = 0;
  // it goes by itself unless it's switched off or taken a step at a time
  const goOn = () => { playing = on && values.speed !== "step"; };
  const stopWatch = () => { clearTimeout(timer); timer = 0; };
  function wind() {
    stopWatch();
    if (playing && sim && !tooFar) timer = setTimeout(turn, values.speed === "sprint" ? 0 : Math.max(4, Math.min(60, next - performance.now())));
  }
  // ticks a second: the speed picked on top of the server's TPS, or a tick rate typed in as /tick rate does
  const perSecond = () => values.speed === "rate" ? rate : speed * tps;
  function turn() {
    if (!playing || !sim) return;
    const t0 = performance.now();
    if (values.speed === "sprint") {
      // as /tick sprint: as many ticks as fit, the picture drawn a few times a second
      for (let n = 0; n < 5000 && !tooFar && performance.now() - t0 < 30; n++) step();
      next = performance.now();
      if (tooFar) playing = false;
      if (tooFar || next - drawn > 250) { drawn = next; flush(); }
      tell();
      if (tooFar) buttons();
      return wind();
    }
    const every = 1000 / perSecond();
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
    // the same switch again while its pistons still move jams many a door for good, in the game too, and looks like a fault of the tester's
    const k = keyOf(x, y, z); if (isUsed(s.name)) { hasty = ticks - stirred < 5 && ticks - usedAt.get(k) < 100; usedAt.set(k, ticks); }
    if (isUsed(s.name)) { act("use", x, y, z); spot = null; }
    else if (s.name === "observer") { const d = DIRS[s.p.facing], n = [x + d[0], y + d[1], z + d[2]]; act("poke", x, y, z); spot = at; }
    else spot = at;
    const did = sim.changed();
    absorb(did);
    if (isUsed(s.name) && did.length || s.name === "observer") run = { on: true, from: ticks, last: ticks, hand: true, was: null };
    if (isUsed(s.name)) spot = at;
    await flush(); await tell(true);
  }
  // what lies in a place or on top of it
  function heap(x, y, z) {
    const all = new Map();
    for (const e of sim.lying()) if (Math.floor(e[0]) === x && Math.floor(e[2]) === z && e[1] >= y - 0.01 && e[1] < y + 1.55) all.set(e[3], (all.get(e[3]) || 0) + e[4]);
    return [...all].map(([it, n]) => ({ ...item(it), value: n + (n === 1 ? " lies here" : " lie here") }));
  }
  const item = it => { const id = it.split(/[#(]/)[0]; return { ...(FACTS.has(id) ? { block: "minecraft:" + id } : null), text: words(id) + (id !== it ? ", named or changed" : "") }; };
  // the block clicked, in a few words
  function about(at) { return [...blockAt(at), ...heap(...at)]; }
  function blockAt([x, y, z]) {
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
        for (const [, it, n] of items) rows.push({ ...item(it), value: +n });
        if (!items.length) rows.push({ text: "Nothing in it" });
      }
    }
    return rows;
  }
  function say(text) { broken = text; return tell(true); }
  function status() {
    if (!on) return "Redstone is off. Your build is as you built it.";
    if (broken) return broken;
    if (tooFar) return "Something flew too far from the build. Press Start over to bring it back.";
    // Redstone counts in ticks, so a server that lags only takes longer over the same ticks
    const real = values.speed === "rate" ? rate : tps, n = run ? (run.on ? ticks : run.last) - run.from : 0;
    const secs = per => { const v = +(n / per).toFixed(2); return v + (v === 1 ? " second" : " seconds"); }, took = `${secs(20)}, ${n} ${n === 1 ? "tick" : "ticks"}.`;
    const at = n && real !== 20 ? ` On a server at ${real} ticks a second that's ${secs(real)}.` : "";
    const t = (!run ? "Ready." : run.on ? (playing ? "Running for " : "So far ") + took : n ? "Finished after " + took : "Finished at once, in the same tick.") + at + (lit && sim ? ` It's ${clock(sim.day)}.` : "")
      + (hasty ? " You used that again while pistons were still moving. That can jam a build in the game too. Start over puts it back." : "");
    if (!playing) return t + " Next step moves it on by one tick, a twentieth of a second.";
    if (values.speed === "sprint" && playing) return t + " Sprinting.";
    return slow && playing ? t + " It's a lot of redstone, so it runs slower than it should." : t;
  }
  // Items are moved as in the game but not drawn, so the panel says how many there are
  function onGround() {
    if (!sim || broken) return "";
    const n = sim.lying().reduce((sum, e) => sum + e[4], 0);
    if (n) thrown = true; else if (!thrown) return "";
    return (n ? n === 1 ? "1 item lies on the ground." : n + " items lie on the ground." : "Nothing lies on the ground now.") + " Items aren't drawn. They're thrown a little differently after every Start over, as in the game.";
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
      const lying = onGround();
      if (lying !== lying0) { lying0 = lying; fields.push({ id: "lying", hidden: !lying, ...(lying ? { kind: "note", text: lying } : null) }); }
      if (hears !== ears0) { ears0 = hears; fields.push({ id: "ears", hidden: !hears }); }
      const sky = !lit || !sim ? "" : t < handsOff ? sky0 : hours(sim.day) + weather;
      if (sky !== sky0) { sky0 = sky; fields.push({ id: "time", hidden: !sky, ...(sky ? { value: hours(sim.day) } : null) }, { id: "weather", hidden: !sky }, { id: "sky", hidden: !sky }); }
      if (fields.length) await blockbrush.panel.update({ fields });
      await mark();
    } catch (e) { if (e.code !== "stopped" && e.code !== "rate-limited") throw e; words0 = rows0 = ""; sky0 = lying0 = "?"; ears0 = null; }
    finally { telling = false; }
    if (again) { again = false; return tell(true); }
  }
  // a frame round the block clicked, amber ones where something isn't run
  async function mark() {
    const at = [], ids = [];
    if (spot && sim) { at.push(...spot); ids.push(0); }
    if (diff) { at.push(...diff); ids.push(2); }
    for (const [why, m] of missing) if (why !== "empty" && !/^still /.test(why)) for (const k of m.at) if (ids.length < 5000) { at.push(...cellOf(k)); ids.push(1); }
    const id = at.join() + "/" + ids.length;
    if (id === marks0) return;
    marks0 = id;
    await blockbrush.view.mark(ids.length ? { marks: { palette: [{ color: "#4aa8ff", shape: "box" }, { color: "#f0a020", shape: "box" }, { color: "#ff3b3b", shape: "box" }], xyz: Int32Array.from(at), ids: Uint16Array.from(ids) }, through: true } : {});
  }
  const three = () => !on ? [{ id: "on", label: "Turn on", primary: true }] : [...(values.speed === "step" ? [{ id: "one", label: "Next step", primary: true }] : []), { id: "over", label: "Start over" }, { id: "off", label: "Turn off" }];
  const buttons = () => blockbrush.panel.update({ buttons: three() }).catch(() => {});

  // ---------- will it work on a server? ----------
  // The circuit run twice from Start over, by Minecraft's rules and by the server's (Paper's, when Minecraft is picked), with the
  // same clicks at the same ticks and 60 seconds more, block by block; the first block that differs is marked red
  const checked = text => blockbrush.panel.update({ fields: [{ id: "checked", text, hidden: !text }] }).catch(() => {});
  const CHECK_MORE = 1200;
  function rerun(server) {
    const s = CORE.open({ facts: FACTS, wild: true, seed: begin.seed, server });
    s.ground = begin.lo[1]; s.load(begin.blocks, "raw"); s.sky(begin.day, begin.weather); s.settle();
    return s;
  }
  // a block as the panel tells it: its name, how it stands, what it holds
  function blockSays(v) {
    if (!v) return "air";
    const [key, more] = v.split("|"), m = /^([a-z0-9_]+)(?:\[(.*)\])?/.exec(key), name = m[1];
    let t = words(name);
    if (more && more[0] === "~") return t + " carrying " + words(more.split("~")[1].split("[")[0]).toLowerCase();
    const props = (m[2] || "").split(",").filter(kv => /^(powered|lit|open|power|extended|enabled|triggered|delay|mode|level|locked)=/.test(kv));
    if (props.length) t += ", " + props.join(", ").replace(/=/g, " ");
    if (more && more[0] === "{") { const has = more.slice(1, -1).split(",").filter(Boolean).map(x => { const [, id, n] = x.split(":"); return n + " " + id.split("#")[0].replace(/_/g, " "); }); t += has.length ? ", holding " + has.join(", ") : ", empty"; }
    if (more && more[0] === "=") t += ", giving " + more.slice(1);
    return t;
  }
  async function check() {
    if (!sim || !begin.blocks) return;
    const mine = serverNow();
    const other = presetOf(srvKey === "vanilla" ? "paper" : "vanilla");
    const names = srvKey === "vanilla" ? ["Normal Minecraft", "Paper and Purpur"] : ["Normal Minecraft", SERVER_CHOICES.find(c => c[0] === srvKey)[1]];
    const A = rerun(srvKey === "vanilla" ? mine : other), B = rerun(srvKey === "vanilla" ? other : mine);
    // Eigencraft picks the order beside the first dust by chance: the server side is run with each of the four as well, and four
    // times with a new pick at every change, as a build that changes its dust more than once can end in ways none of the four gives
    const Bs = srvKey !== "vanilla" && mine.redstone === "EIGENCRAFT" ? [B, ...[1, 2, 3].map(f => rerun({ ...mine, eigFirst: f })), ...[1, 2, 3, 4].map(n => rerun({ ...mine, eigFirst: "mixed", eigSeed: n }))] : [B];
    const at3 = c => c[0] + "," + c[1] + "," + c[2], into = (m, list) => { for (const c of list) m.set(at3(c), c[3] === "air" && c.length < 5 ? "" : c.slice(3).join("|")); return list; };
    const mA = new Map(), mBs = Bs.map(() => new Map());
    into(mA, A.all()); Bs.forEach((b, j) => into(mBs[j], b.all()));
    const end = Math.max(ticks, 0) + CHECK_MORE;
    let i = 0, found = null, chance = null;
    await checked("Checking…");
    for (let t = 0; t <= end && !chance; t++) {
      while (i < acts.length && acts[i][0] === t) { const [, name, a] = acts[i++]; A[name](...a); for (const b of Bs) b[name](...a); }
      const keys = new Set(into(mA, A.changed()).map(at3));
      Bs.forEach((b, j) => { for (const c of into(mBs[j], b.changed())) keys.add(at3(c)); });
      for (const k of keys) {
        const v = mBs[0].get(k) || "", j = mBs.findIndex(m => (m.get(k) || "") !== v);
        if (j > 0) { chance = { k, t, a: v, b: mBs[j].get(k) || "" }; break; }
        if (!found && (mA.get(k) || "") !== v) found = { k, t, a: mA.get(k) || "", b: v };
      }
      // with only one way the server can go, the first difference is the answer; else it runs on to see whether chance matters
      if (found && Bs.length === 1 || t === end) break;
      A.step(); for (const b of Bs) b.step();
      if (t % 200 === 199) { await checked(`Checking… tick ${t + 1} of ${end}`); await new Promise(r => setTimeout(r, 0)); }
    }
    if (chance) {
      const at = chance.k.split(",").map(Number);
      diff = at;
      await checked(`At tick ${chance.t}, ${(chance.t / 20).toFixed(1)} seconds in, the block at ${at.join(" ")} doesn't always end the same. This build depends on an order that ${names[1]} picks by chance. One time: ${blockSays(chance.a)}. Another time: ${blockSays(chance.b)}. It's marked red.`);
      return tell(true);
    }
    if (!found) { diff = null; await checked(`It runs the same by both rules for ${end} ticks, ${(end / 20).toFixed(0)} seconds: ${names[0]} and ${names[1]}.`); return tell(true); }
    const at = found.k.split(",").map(Number), { a, b } = found;
    diff = at;
    await checked(`At tick ${found.t}, ${(found.t / 20).toFixed(1)} seconds in, the block at ${at.join(" ")} isn't the same. ${names[0]}: ${blockSays(a)}. ${names[1]}: ${blockSays(b)}. It's marked red.`);
    return tell(true);
  }

  // ---------- what the player does ----------
  // one thing at a time, in the order it came
  let line = Promise.resolve();
  const then = fn => (line = line.then(fn).catch(e => { if (e.code !== "stopped") { playing = false; stopWatch(); buttons(); return say("Something went wrong: " + e.message); } }));
  const over = () => { broken = ""; seenLost().clear(); return begin(); };
  // The player changed the build: the same places change in the circuit, as if the block was put there by hand
  async function follow() {
    if (!sim) return;
    const got = await read(), change = [];
    if (!base.size && got.size) return over();   // (the first blocks of a build that was empty)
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
      if (d && sim.raw(...cellOf(h)).air && !base.has(h)) { held.add(h); act("put", ...cellOf(h), HOLD); }
      act("put", ...c, s);
      shown.delete(k); dirty.add(k);
    }
    for (const k of filled) { const c = cellOf(k); if (sim.raw(...c).name === base.get(k).split("[")[0]) act("refill", ...c, base.items.get(k) || []); }
    absorb(sim.changed());
    await flush(); await tell(true);
  }
  blockbrush.on("pick.clicked", h => then(() => click(h.at)));
  blockbrush.on("build.changed", () => then(follow));
  blockbrush.on("panel.changed", e => then(async () => {
    values = e.values;
    if (e.id === "rules") return blockbrush.panel.update({ fields: switchFields() });
    if (e.id === "server" || SWITCHES[e.id]) {
      // Custom begins with the switches as they stand; a switch moved by hand makes any server Custom, and moved back it's that server again
      if (e.id === "server") { srvKey = values.server; if (srvKey === "custom") values.rules = true; else switchTo(from = srvKey); }
      else srvKey = values.server = isAs(from) ? from : "custom";
      await blockbrush.panel.update({ fields: [{ id: "server", value: srvKey }, { id: "rules", value: !!values.rules }, ...switchFields(), { id: "srvsays", text: srvSays(), hidden: !srvSays() }] });
      // The rules change and the circuit stands as it is. (It started over, and a build saved half-way through something set off by itself)
      if (sim) { sim.serve(serverNow()); diff = null; await checked(""); }
      return tell(true);
    }
    if (e.id === "tps" || e.id === "rate") { tps = +values.tps || 20; rate = Math.max(1, Math.min(1000, +values.rate || 20)); next = performance.now(); wind(); return tell(true); }
    if (e.id === "time" || e.id === "weather") {
      if (e.id === "time") { day = ofHours(values.time); handsOff = performance.now() + 1500; } else weather = values.weather;
      // rain comes and goes slowly, as in the game
      if (sim) act("sky", e.id === "time" ? day : sim.day, weather, true);
      return tell(true);
    }
    speed = +values.speed || 1; next = performance.now();
    await blockbrush.panel.update({ fields: [{ id: "rate", hidden: values.speed !== "rate" }] });
    goOn(); wind(); buttons(); return tell(true);
  }));
  // where the player stands while walking inside: plates and strings there
  blockbrush.on("walk.stand", e => then(async () => {
    if (!sim) return;
    act("stand", e.at);
    const did = sim.changed(); if (!did.length) return;
    absorb(did); run = { on: true, from: ticks, last: ticks, hand: true, was: null };
    await flush(); await tell(true);
  }));
  blockbrush.on("panel.pressed", e => then(async () => {
    if (e.id === "on" || e.id === "off") await blockbrush.store.set(e.id === "off" ? { off: true } : null);   // (switched off, it stays off the next time it starts)
    if (e.id === "over" || e.id === "on") { on = true; goOn(); await over(); return buttons(); }
    if (e.id === "off") {
      on = playing = false; stopWatch(); buttons();
      sim = diff = run = spot = null; broken = ""; moving = new Map(); falling = new Map(); dirty = new Set(); shown = new Map(); missing = new Map(); lit = hears = false;
      await clear(); await checked(""); return tell(true);
    }
    if (e.id === "check") return check();
    if (e.id === "one" && sim && !tooFar) { step(); await flush(); await tell(true); }
  }));
  then(async () => {
    const kept = await blockbrush.store.get();
    if (kept && kept.off) on = playing = false;
    values = (await blockbrush.panel.show({
      title: "Redstone",
      fields: [
        { id: "how", kind: "note", text: "Click a lever, button, door or pressure plate to use it. Any other block shows you its signal." },
        { id: "status", kind: "note", text: "Reading the build." },
        { id: "lying", kind: "note", text: "Nothing lies on the ground.", hidden: true },
        { id: "here", kind: "list", label: "The block you clicked", rows: [], hidden: true },
        { id: "speed", kind: "choice", label: "Speed", value: "1", options: SPEEDS.map(([value, label]) => ({ value, label })) },
        { id: "rate", kind: "number", label: "Ticks a second", min: 1, max: 1000, value: 20, hidden: true },
        { id: "server", kind: "choice", label: "Server", value: "vanilla", options: SERVER_CHOICES.map(([value, label]) => ({ value, label })) },
        { id: "srvsays", kind: "note", text: "", hidden: true },
        { id: "rules", kind: "toggle", fold: true, label: "Server settings", value: false },
        { id: "tps", kind: "slider", label: "Server TPS", min: 1, max: 20, step: 1, value: 20, hidden: true },
        { id: "transfer", kind: "number", label: "Hopper transfer, ticks", min: 1, max: 1000, value: 8, hidden: true },
        { id: "every", kind: "number", label: "Hopper check, ticks", min: 1, max: 1000, value: 1, hidden: true },
        { id: "amount", kind: "number", label: "Hopper amount, items", min: 1, max: 64, value: 1, hidden: true },
        { id: "full", kind: "toggle", label: "Hoppers wait when full", value: false, hidden: true },
        { id: "dupe", kind: "toggle", label: "Pistons can duplicate", value: true, hidden: true },
        { id: "dust", kind: "choice", label: "Redstone dust", value: "VANILLA", options: DUST_CHOICES.map(([value, label]) => ({ value, label })), hidden: true },
        { id: "order", kind: "choice", label: "Order round the dust", value: ORDER_CHOICES[0][0], options: ORDER_CHOICES.map(([value, label]) => ({ value, label })), hidden: true },
        { id: "check", kind: "button", label: "Will it work on a server?", hidden: true },
        { id: "checked", kind: "note", text: "", hidden: true },
        { id: "time", kind: "slider", label: "Time of day in hours", min: 0, max: 23.9, step: 0.1, value: 12, live: true, hidden: true },
        { id: "weather", kind: "choice", label: "Weather", value: "clear", options: [{ value: "clear", label: "Clear" }, { value: "rain", label: "Rain" }, { value: "thunder", label: "Thunder" }], hidden: true },
        { id: "sky", kind: "note", text: "A daylight detector looks at the sky once a second. Click one to invert it.", hidden: true },
        { id: "ears", kind: "note", text: "A sculk sensor hears levers, doors, pistons, breaking blocks and more. Wool in the way keeps the sound out. Footsteps aren't run.", hidden: true },
        { id: "off", kind: "list", label: "Not run here", rows: [], hidden: true }
      ],
      buttons: three()
    })).values;
    day = ofHours(values.time); weather = values.weather;
    srvKey = values.server || "vanilla"; if (srvKey !== "custom") from = srvKey; tps = +values.tps || 20; rate = +values.rate || 20;
    if (on) await begin(); else await tell(true);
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
//              burns: { furnace: [[ticks, times faster, what's left of it or null, [items...]]...], ... }, lectern_books: [items...], jukebox_containers: [blocks...]... ,
//              left: { item: what's left of it in a crafting grid }, crafts: { some: ["items"...], shaped: { "3aab.b.": "a,b,made*n ..." }, loose: "a,b,made*n ...",
//              turned: "what,with,least,most,add,made ..." } }, items there by their place in stacks by the alphabet, in 36s, "~n" any of some[n]; a pattern is its width and its cells
//     shapes: [[[x0, y0, z0, x1, y1, z1]...]...] }  every different set of boxes, in sixteenths of a block
//     loot: [[], [["."]], [["torch"]], [["stick", 2], ["string"]]...]   every different list of what blocks drop, "." the block's own item, "*" what grows in the pot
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
//   drops      what it drops when a change breaks it, as its place in loot (0 nothing), -1 when that's left to chance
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
// What a crafter makes of what lies in its nine places (names, null for nothing): { id, n, keeps }, keeps: the place of the item it's made
// from when it keeps what's on that one, id then null when it stays the same item; null for nothing.
let crafts = null;
function readCrafts(d) {
  const all = Object.keys(d.stacks).sort(), of = t => all[parseInt(t, 36)], c = d.items.crafts, some = c.some.map(l => new Set(l.split(" ").map(of)));
  const part = t => t[0] === "~" ? some[parseInt(t.slice(1), 36)] : new Set([of(t)]), made = t => { const [i, n = 1] = t.split("*"); return { id: of(i), n: +n }; };
  const list = (s, f) => s.split(" ").map(r => f(r.split(",")));
  const shaped = new Map();
  for (const k in c.shaped) {
    const w = +k[0], cells = [...k.slice(1)], at = w + cells.map(x => x === "." ? "." : "x").join("");
    if (!shaped.has(at)) shaped.set(at, []);
    list(c.shaped[k], r => { const to = made(r.pop()), parts = r.map(part); shaped.get(at).push({ cells: cells.map(x => x === "." ? null : parts[x.charCodeAt(0) - 97]), to }); });
  }
  return { d, shaped, loose: list(c.loose, r => { const to = made(r.pop()); return { parts: r.map(part), to }; }),
    turned: list(c.turned, ([a, b, least, most, add, to]) => ({ what: part(a), with: part(b), least: +least, most: +most, add: add === "1", to: to === "=" ? null : of(to) })), seen: new Map() };
}
// can every item have a part of its own?
const fitsAll = (items, parts) => !items.length || parts.some((p, i) => p.has(items[0]) && fitsAll(items.slice(1), parts.filter((_, k) => k !== i)));
function crafted(grid) {
  const d = data();
  if (!crafts || crafts.d !== d) crafts = readCrafts(d);
  const key = grid.map(i => i || "").join();
  if (!crafts.seen.has(key)) { if (crafts.seen.size > 500) crafts.seen.clear(); crafts.seen.set(key, craft(grid)); }
  return crafts.seen.get(key);
}
function craft(grid) {
  const at = grid.map((t, i) => t ? i : -1).filter(i => i >= 0), items = at.map(i => grid[i]);
  if (!at.length) return null;
  const cols = at.map(i => i % 3), rows = at.map(i => Math.floor(i / 3)), x0 = Math.min(...cols), x1 = Math.max(...cols), y0 = Math.min(...rows), y1 = Math.max(...rows), cells = [], over = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { cells.push(grid[y * 3 + x]); over.push(grid[y * 3 + x1 + x0 - x]); }
  for (const c of [cells, over]) for (const r of crafts.shaped.get(x1 - x0 + 1 + c.map(t => t ? "x" : ".").join("")) || []) if (c.every((t, i) => !t || r.cells[i].has(t))) return r.to;
  for (const r of crafts.loose) if (r.parts.length === items.length && fitsAll(items, r.parts)) return r.to;
  for (const r of crafts.turned) {
    const n = items.length - 1, what = items.findIndex(t => r.what.has(t));
    if (n < r.least || n > r.most || what < 0 || !items.every((t, i) => i === what || !r.what.has(t) && r.with.has(t))) continue;
    if (r.add || r.to !== items[what]) return { id: r.to, n: r.add ? n + 1 : 1, keeps: at[what] };
  }
  return null;
}
// what's left of an item in the grid
const leftOf = item => { const l = data().items.left; return Object.prototype.hasOwnProperty.call(l, item) ? l[item] : null; };
// the boxes of a shape by its number, in blocks
let boxes = null;
function shape(i) { const d = data(); if (!boxes || boxes.d !== d) { boxes = d.shapes.map(l => l.map(b => b.map(v => v / 16))); boxes.d = d; } return boxes[i]; }
// what a block drops when a change breaks it, [[item, how many]...], null when that's left to chance
function loot(name, k) { return k < 0 ? null : data().loot[k].map(([i, n = 1]) => [i === "." ? isItem(name) ? name : name.replace("wall_", "") : i === "*" ? name.slice(7) : i, n]); }
// does water run past a block that holds none itself, over the edge behind it
const flowsBy = (name, firm) => is("lets_flow", name) || !firm && !is("stops_flow", name);
// how slippery a block is
const slip = name => { const v = data().items.friction[name]; return v === undefined ? Math.fround(0.6) : Math.fround(v); };
// what a block's sides keep the light from passing, by the number of its veil: six masks of 256 bits, null for none
let masks = null;
function veil(i) {
  const d = data();
  if (!masks || masks.d !== d) { masks = d.veils.map(v => v && v.map(rects => { let m = 0n; for (const [a0, b0, a1, b1] of rects) for (let a = a0; a < a1; a++) for (let b = b0; b < b1; b++) m |= 1n << BigInt(a * 16 + b); return m; })); masks.d = d; }
  return masks[i];
}
module.exports = { use, shape, veil, loot, slip, flowsBy, is, song, compost, cooks, burns, parse, str, canon, facts, props, defaults, names, isItem, stack, dispense, crafted, leftOf, has: n => !!data().blocks[n] };
return module.exports; })();

// ==================== servers.js ====================
const SERVERS = (() => { const module = { exports: {} }, require = () => null;
// The servers the tester can run as, and what each sets. The simulator (core.js) takes one of these as `server`, the lab sets a
// Paper server the same way (lab.paper), so compare.js and random.js can hold one against the other: --server <name>.
//   vanilla  Minecraft as Mojang makes it, singleplayer and its own server alike
//   spigot   Spigot's defaults: its hopper settings are Minecraft's own numbers, so it runs as vanilla until they're changed.
//            Checked on Paper set the way Spigot is (Paper took those settings over), not on Spigot itself
//   paper    Paper's defaults (docs.papermc.io): hoppers wait when what they push into or pull from has no room for the item, no piston
//            duplication, no headless pistons
//   purpur   Purpur, which is Paper with settings of its own on top. Read off a new Purpur 26.4.1 server: Paper's settings have Paper's defaults
//            there, and its own that touch redstone (observer.disable-clock, piston.block-push-limit, powered-rail.activation-range)
//            are Minecraft's numbers until they're changed
//   vanilla-paper  Paper set back to Minecraft's own rules: for checking that the lab on Paper agrees where nothing differs
// Every setting, with Minecraft's own value:
//   hopperTransfer 8   ticks a hopper waits after moving something (tick-rates.hopper-transfer)
//   hopperCheck 1      ticks it waits after a try that moved nothing (tick-rates.hopper-check); 1 is every tick
//   hopperAmount 1     items moved at once (hopper.amount)
//   hangingCheck 100   ticks between an item frame's looks at what holds it (tick-rates.hanging-entity-check). On Paper the first look comes
//                      sooner, by the frame's number, so frames don't all look in the same tick
//   whenFull false     wait hopperTransfer when the other side has no room for what it holds (hopper.cooldown-when-full)
//   dupe true          what a piston moves is what stood there when it began, so a block taken away meanwhile goes as well (unsupported-settings.allow-piston-duplication)
//   headless true      pistons may lose their heads (unsupported-settings.allow-headless-pistons); only explosions do that, and they aren't run
//   redstone "VANILLA" the order dust works in (misc.redstone-implementation): VANILLA, EIGENCRAFT or ALTERNATE_CURRENT
//   acOrder "HORIZONTAL_FIRST_OUTWARD"  with Alternate Current, the order it tells the blocks round a wire (misc.alternate-current-update-order):
//                      HORIZONTAL_FIRST_OUTWARD, HORIZONTAL_FIRST_INWARD, VERTICAL_FIRST_OUTWARD or VERTICAL_FIRST_INWARD
//   eigFirst 0         with EIGENCRAFT, the order the blocks right beside the first wire of a change are told in. Paper draws it at random
//                      each time (ThreadLocalRandom.nextInt(0, 4)), so it isn't a setting on the server and the lab can't set it; here it
//                      picks one of the four. After the two below and the two above, the four sides are told:
//                        0  west, north, east, south (as if the change went north)
//                        1  north, east, south, west (east)
//                        2  east, south, west, north (south)
//                        3  south, west, north, east (west)
//                      Wires further on take their order from the way the change reached them, the same on every run. Paper draws
//                      again for every change, so a build where dust changes more than once can end in more ways than these four:
//                      the core takes the same one each time.
//                        "mixed"  the core draws one of the four anew every time Paper would, from a generator of its own started
//                                 from eigSeed with the world, so a run with the same seed is the same run; several seeds show the
//                                 ways a build with more than one dust change can end
//   eigSeed 0          with eigFirst "mixed", where its draws start: any whole number
"use strict";
const VANILLA = { hopperTransfer: 8, hopperCheck: 1, hopperAmount: 1, hangingCheck: 100, whenFull: false, dupe: true, headless: true, redstone: "VANILLA", acOrder: "HORIZONTAL_FIRST_OUTWARD", eigFirst: 0, eigSeed: 0 };
const REDSTONE = ["VANILLA", "EIGENCRAFT", "ALTERNATE_CURRENT"], AC_ORDERS = ["HORIZONTAL_FIRST_OUTWARD", "HORIZONTAL_FIRST_INWARD", "VERTICAL_FIRST_OUTWARD", "VERTICAL_FIRST_INWARD"];
const SERVERS = {
  vanilla: { ...VANILLA },
  spigot: { ...VANILLA },
  paper: { ...VANILLA, whenFull: true, dupe: false, headless: false },
  purpur: { ...VANILLA, whenFull: true, dupe: false, headless: false },
  "vanilla-paper": { ...VANILLA },
};
// a server by name, or settings over Minecraft's own; checked, so a plugin's panel or a file can't hand the core anything odd
function server(s) {
  const o = typeof s === "string" ? SERVERS[s] : { ...VANILLA, ...(s || {}) };
  if (!o) throw new Error("No server called " + s);
  const n = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+v) || lo));
  return { hopperTransfer: n(o.hopperTransfer, 1, 1000), hopperCheck: n(o.hopperCheck, 1, 1000), hopperAmount: n(o.hopperAmount, 1, 64), hangingCheck: n(o.hangingCheck, 1, 1000), whenFull: !!o.whenFull, dupe: o.dupe !== false,
    headless: o.headless !== false, onPaper: typeof s === "string" ? !!o.onPaper : (s || {}).onPaper !== false, redstone: REDSTONE.includes(o.redstone) ? o.redstone : "VANILLA",
    acOrder: AC_ORDERS.includes(o.acOrder) ? o.acOrder : AC_ORDERS[0], eigFirst: o.eigFirst === "mixed" ? "mixed" : Math.max(0, Math.min(3, Math.round(+o.eigFirst) || 0)),
    eigSeed: Math.max(-2147483648, Math.min(2147483647, Math.round(+o.eigSeed) || 0)) };
}
// all but Minecraft's own run as Paper does: there every entity throws one set of dice (only how things fly changes, by chance either way)
for (const [k, v] of Object.entries(SERVERS)) v.onPaper = k !== "vanilla";
const same = (a, b) => Object.keys(VANILLA).every(k => a[k] === b[k]);
// how the lab sets a Paper server for these
const paperSettings = o => ({ "hopper-transfer": o.hopperTransfer, "hopper-check": o.hopperCheck, "hanging-check": o.hangingCheck, "hopper-amount": o.hopperAmount, "cooldown-when-full": o.whenFull,
  "piston-duplication": o.dupe, "headless-pistons": o.headless, redstone: o.redstone, "update-order": o.acOrder });
// for the command lines: { server, lab } from --server <name or JSON>; no --server or --server vanilla: Mojang's own server
function fromArgs(argv) {
  const i = argv.indexOf("--server");
  if (i < 0) return { server: server("vanilla"), paper: false, rest: argv };
  const v = argv[i + 1], o = server(/^\{/.test(v) ? JSON.parse(v) : v);
  return { server: o, paper: v === "purpur" ? "purpur" : v !== "vanilla", name: v, rest: argv.filter((_, j) => j !== i && j !== i + 1) };
}
// a lab for these settings: Mojang's server, or Paper set this way (Purpur itself for purpur)
async function openLab(a) {
  const lab = await require("./lab").open({ paper: a.paper });
  if (a.paper) await lab.paper(paperSettings(a.server));
  return lab;
}
module.exports = { VANILLA, SERVERS, REDSTONE, AC_ORDERS, server, same, paperSettings, fromArgs, openLab };
return module.exports; })();

// ==================== core.js ====================
const CORE = (() => { const module = { exports: {} }, require = n => /servers/.test(n) ? SERVERS : FACTS;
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
FACTS.use(unpack({"version":"26.4.1","keys":["conductor","sturdy","center","rigid","source","air","solid","fluid","analog","instrument","firm","replace","drops","push","shape","light"],"kinds":[[0,0,0,0,0,1,0,0,0,"harp",0,1,0,0,0,0],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,1,0,1,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,2,0,1,15],[1,63,63,63,0,0,1,0,0,"harp",1,0,3,0,1,15],[1,63,63,63,0,0,1,0,0,"harp",1,0,2,0,1,15],[1,63,63,63,0,0,1,0,0,"bass",1,0,2,0,1,15],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,2,0,0],[0,0,0,0,0,0,0,1,0,"harp",0,0,0,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,0,2,0,0],[0,0,0,0,0,0,0,1,0,"harp",0,0,2,2,0,1],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,0,8,1,15],[0,0,0,0,0,0,0,1,0,"harp",0,1,0,2,0,1],[1,63,63,63,0,0,1,0,0,"snare",1,0,2,0,1,15],[1,63,63,63,0,0,1,0,0,"snare",1,0,0,18,1,15],[1,63,63,63,0,0,1,0,0,"snare",1,0,-1,0,1,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,4,0,1,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,5,0,1,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,6,0,1,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,-1,0,1,15],[1,63,63,63,0,0,0,1,0,"bass",1,0,2,0,1,1],[1,63,63,63,0,0,0,0,0,"bass",1,0,2,0,1,1],[0,0,0,0,0,0,0,1,0,"harp",1,0,-1,2,1,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,-1,2,1,1],[0,63,63,63,0,0,0,0,0,"hat",1,0,0,0,1,0],[1,63,63,63,0,0,1,0,1,"basedrum",1,0,2,16,1,15],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,2,2,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,3,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,2,3,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,2,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,2,4,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,5,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,2,5,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,4,0],[0,1,1,1,0,0,0,0,0,"harp",1,0,2,2,6,0],[0,1,1,1,0,0,0,0,0,"harp",1,0,0,2,7,0],[0,1,1,1,0,0,0,0,0,"harp",1,0,2,2,8,0],[0,1,1,1,0,0,0,0,0,"harp",1,0,2,2,9,0],[0,1,1,1,0,0,0,0,0,"harp",1,0,2,2,10,0],[0,0,0,0,0,0,0,1,0,"harp",0,0,2,0,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,0,0,0],[0,0,0,0,1,0,0,1,1,"harp",0,0,2,0,0,1],[0,0,0,0,1,0,0,0,1,"harp",0,0,2,0,0,0],[0,8,59,8,0,0,0,0,0,"harp",1,0,2,3,11,16],[0,16,31,16,0,0,0,0,0,"harp",1,0,2,3,12,32],[0,4,55,4,0,0,0,0,0,"harp",1,0,2,3,13,48],[0,32,47,32,0,0,0,0,0,"harp",1,0,2,3,14,64],[0,1,61,1,0,0,0,0,0,"harp",1,0,2,3,15,80],[0,2,2,2,0,0,0,0,0,"harp",1,0,2,3,16,96],[0,63,63,63,0,0,1,0,0,"harp",1,0,2,3,1,15],[0,0,0,0,0,0,0,0,0,"harp",1,0,7,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,1,-1,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",0,1,0,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",0,1,2,2,0,0],[0,4,4,4,0,0,0,0,0,"harp",1,0,0,3,17,112],[0,4,4,4,0,0,0,0,0,"harp",1,0,0,3,18,112],[0,32,32,32,0,0,0,0,0,"harp",1,0,0,3,19,128],[0,32,32,32,0,0,0,0,0,"harp",1,0,0,3,20,128],[0,8,8,8,0,0,0,0,0,"harp",1,0,0,3,21,144],[0,8,8,8,0,0,0,0,0,"harp",1,0,0,3,22,144],[0,16,16,16,0,0,0,0,0,"harp",1,0,0,3,23,160],[0,16,16,16,0,0,0,0,0,"harp",1,0,0,3,24,160],[0,2,3,2,0,0,0,0,0,"harp",1,0,0,3,25,176],[0,2,3,2,0,0,0,0,0,"harp",1,0,0,3,26,176],[0,1,3,1,0,0,0,0,0,"harp",1,0,0,3,27,192],[0,1,3,1,0,0,0,0,0,"harp",1,0,0,3,28,192],[1,63,63,63,0,0,1,0,0,"guitar",1,0,2,0,1,15],[0,6,6,6,0,0,0,1,0,"guitar",1,0,2,0,29,209],[0,6,6,6,0,0,0,0,0,"guitar",1,0,2,0,29,208],[0,22,22,22,0,0,0,1,0,"guitar",1,0,2,0,30,225],[0,22,22,22,0,0,0,0,0,"guitar",1,0,2,0,30,224],[0,38,38,38,0,0,0,1,0,"guitar",1,0,2,0,31,241],[0,38,38,38,0,0,0,0,0,"guitar",1,0,2,0,31,240],[0,2,2,2,0,0,0,1,0,"guitar",1,0,2,0,32,257],[0,2,2,2,0,0,0,0,0,"guitar",1,0,2,0,32,256],[0,2,2,2,0,0,0,1,0,"guitar",1,0,2,0,33,273],[0,2,2,2,0,0,0,0,0,"guitar",1,0,2,0,33,272],[0,5,5,5,0,0,0,1,0,"guitar",1,0,2,0,34,289],[0,5,5,5,0,0,0,0,0,"guitar",1,0,2,0,34,288],[0,21,21,21,0,0,0,1,0,"guitar",1,0,2,0,35,305],[0,21,21,21,0,0,0,0,0,"guitar",1,0,2,0,35,304],[0,37,37,37,0,0,0,1,0,"guitar",1,0,2,0,36,321],[0,37,37,37,0,0,0,0,0,"guitar",1,0,2,0,36,320],[0,1,1,1,0,0,0,1,0,"guitar",1,0,2,0,37,337],[0,1,1,1,0,0,0,0,0,"guitar",1,0,2,0,37,336],[0,1,1,1,0,0,0,1,0,"guitar",1,0,2,0,38,353],[0,1,1,1,0,0,0,0,0,"guitar",1,0,2,0,38,352],[0,10,10,10,0,0,0,1,0,"guitar",1,0,2,0,39,369],[0,10,10,10,0,0,0,0,0,"guitar",1,0,2,0,39,368],[0,42,42,42,0,0,0,1,0,"guitar",1,0,2,0,40,385],[0,42,42,42,0,0,0,0,0,"guitar",1,0,2,0,40,384],[0,26,26,26,0,0,0,1,0,"guitar",1,0,2,0,41,401],[0,26,26,26,0,0,0,0,0,"guitar",1,0,2,0,41,400],[0,2,2,2,0,0,0,1,0,"guitar",1,0,2,0,42,417],[0,2,2,2,0,0,0,0,0,"guitar",1,0,2,0,42,416],[0,2,2,2,0,0,0,1,0,"guitar",1,0,2,0,43,433],[0,2,2,2,0,0,0,0,0,"guitar",1,0,2,0,43,432],[0,9,9,9,0,0,0,1,0,"guitar",1,0,2,0,44,449],[0,9,9,9,0,0,0,0,0,"guitar",1,0,2,0,44,448],[0,41,41,41,0,0,0,1,0,"guitar",1,0,2,0,45,465],[0,41,41,41,0,0,0,0,0,"guitar",1,0,2,0,45,464],[0,25,25,25,0,0,0,1,0,"guitar",1,0,2,0,46,481],[0,25,25,25,0,0,0,0,0,"guitar",1,0,2,0,46,480],[0,1,1,1,0,0,0,1,0,"guitar",1,0,2,0,47,497],[0,1,1,1,0,0,0,0,0,"guitar",1,0,2,0,47,496],[0,1,1,1,0,0,0,1,0,"guitar",1,0,2,0,48,513],[0,1,1,1,0,0,0,0,0,"guitar",1,0,2,0,48,512],[0,18,18,18,0,0,0,1,0,"guitar",1,0,2,0,49,529],[0,18,18,18,0,0,0,0,0,"guitar",1,0,2,0,49,528],[0,17,17,17,0,0,0,1,0,"guitar",1,0,2,0,50,545],[0,17,17,17,0,0,0,0,0,"guitar",1,0,2,0,50,544],[0,34,34,34,0,0,0,1,0,"guitar",1,0,2,0,51,561],[0,34,34,34,0,0,0,0,0,"guitar",1,0,2,0,51,560],[0,33,33,33,0,0,0,1,0,"guitar",1,0,2,0,52,577],[0,33,33,33,0,0,0,0,0,"guitar",1,0,2,0,52,576],[0,2,2,2,0,0,0,1,0,"guitar",1,0,2,0,53,593],[0,2,2,2,0,0,0,0,0,"guitar",1,0,2,0,53,592],[0,1,1,1,0,0,0,1,0,"guitar",1,0,2,0,54,609],[0,1,1,1,0,0,0,0,0,"guitar",1,0,2,0,54,608],[1,63,63,63,0,0,1,1,0,"guitar",1,0,8,0,1,15],[1,63,63,63,0,0,1,0,0,"guitar",1,0,8,0,1,15],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,27,0,0],[1,63,63,63,0,0,1,0,0,"bell",1,0,2,0,1,15],[1,63,63,63,0,0,1,0,0,"iron_xylophone",1,0,2,0,1,15],[0,63,63,63,0,0,1,0,0,"harp",1,0,0,0,1,15],[0,63,63,63,0,0,1,0,0,"harp",1,0,2,0,1,15],[1,63,63,63,0,0,1,0,0,"bass",1,0,9,0,1,15],[1,63,63,63,0,0,1,0,1,"bass",1,0,0,16,1,15],[0,8,8,8,0,0,0,1,1,"bass",1,0,2,16,55,625],[0,8,8,8,0,0,0,0,1,"bass",1,0,2,16,55,624],[0,4,4,4,0,0,0,1,1,"bass",1,0,2,16,56,641],[0,4,4,4,0,0,0,0,1,"bass",1,0,2,16,56,640],[0,32,32,32,0,0,0,1,1,"bass",1,0,2,16,57,657],[0,32,32,32,0,0,0,0,1,"bass",1,0,2,16,57,656],[0,16,16,16,0,0,0,1,1,"bass",1,0,2,16,58,673],[0,16,16,16,0,0,0,0,1,"bass",1,0,2,16,58,672],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,2,3,1,15],[1,63,63,63,0,0,0,0,0,"basedrum",1,0,0,16,1,1],[1,63,63,63,0,0,1,0,1,"basedrum",1,0,-1,16,1,15],[0,6,6,6,0,0,0,1,0,"bass",1,0,2,0,29,209],[0,6,6,6,0,0,0,0,0,"bass",1,0,2,0,29,208],[0,22,22,22,0,0,0,1,0,"bass",1,0,2,0,30,225],[0,22,22,22,0,0,0,0,0,"bass",1,0,2,0,30,224],[0,38,38,38,0,0,0,1,0,"bass",1,0,2,0,31,241],[0,38,38,38,0,0,0,0,0,"bass",1,0,2,0,31,240],[0,2,2,2,0,0,0,1,0,"bass",1,0,2,0,32,257],[0,2,2,2,0,0,0,0,0,"bass",1,0,2,0,32,256],[0,2,2,2,0,0,0,1,0,"bass",1,0,2,0,33,273],[0,2,2,2,0,0,0,0,0,"bass",1,0,2,0,33,272],[0,5,5,5,0,0,0,1,0,"bass",1,0,2,0,34,289],[0,5,5,5,0,0,0,0,0,"bass",1,0,2,0,34,288],[0,21,21,21,0,0,0,1,0,"bass",1,0,2,0,35,305],[0,21,21,21,0,0,0,0,0,"bass",1,0,2,0,35,304],[0,37,37,37,0,0,0,1,0,"bass",1,0,2,0,36,321],[0,37,37,37,0,0,0,0,0,"bass",1,0,2,0,36,320],[0,1,1,1,0,0,0,1,0,"bass",1,0,2,0,37,337],[0,1,1,1,0,0,0,0,0,"bass",1,0,2,0,37,336],[0,1,1,1,0,0,0,1,0,"bass",1,0,2,0,38,353],[0,1,1,1,0,0,0,0,0,"bass",1,0,2,0,38,352],[0,10,10,10,0,0,0,1,0,"bass",1,0,2,0,39,369],[0,10,10,10,0,0,0,0,0,"bass",1,0,2,0,39,368],[0,42,42,42,0,0,0,1,0,"bass",1,0,2,0,40,385],[0,42,42,42,0,0,0,0,0,"bass",1,0,2,0,40,384],[0,26,26,26,0,0,0,1,0,"bass",1,0,2,0,41,401],[0,26,26,26,0,0,0,0,0,"bass",1,0,2,0,41,400],[0,2,2,2,0,0,0,1,0,"bass",1,0,2,0,42,417],[0,2,2,2,0,0,0,0,0,"bass",1,0,2,0,42,416],[0,2,2,2,0,0,0,1,0,"bass",1,0,2,0,43,433],[0,2,2,2,0,0,0,0,0,"bass",1,0,2,0,43,432],[0,9,9,9,0,0,0,1,0,"bass",1,0,2,0,44,449],[0,9,9,9,0,0,0,0,0,"bass",1,0,2,0,44,448],[0,41,41,41,0,0,0,1,0,"bass",1,0,2,0,45,465],[0,41,41,41,0,0,0,0,0,"bass",1,0,2,0,45,464],[0,25,25,25,0,0,0,1,0,"bass",1,0,2,0,46,481],[0,25,25,25,0,0,0,0,0,"bass",1,0,2,0,46,480],[0,1,1,1,0,0,0,1,0,"bass",1,0,2,0,47,497],[0,1,1,1,0,0,0,0,0,"bass",1,0,2,0,47,496],[0,1,1,1,0,0,0,1,0,"bass",1,0,2,0,48,513],[0,1,1,1,0,0,0,0,0,"bass",1,0,2,0,48,512],[0,18,18,18,0,0,0,1,0,"bass",1,0,2,0,49,529],[0,18,18,18,0,0,0,0,0,"bass",1,0,2,0,49,528],[0,17,17,17,0,0,0,1,0,"bass",1,0,2,0,50,545],[0,17,17,17,0,0,0,0,0,"bass",1,0,2,0,50,544],[0,34,34,34,0,0,0,1,0,"bass",1,0,2,0,51,561],[0,34,34,34,0,0,0,0,0,"bass",1,0,2,0,51,560],[0,33,33,33,0,0,0,1,0,"bass",1,0,2,0,52,577],[0,33,33,33,0,0,0,0,0,"bass",1,0,2,0,52,576],[0,0,1,0,0,0,0,1,1,"bass",1,0,2,16,59,1],[0,0,1,0,0,0,0,0,1,"bass",1,0,2,16,59,0],[0,0,33,0,0,0,0,1,1,"bass",1,0,2,16,60,1],[0,0,33,0,0,0,0,0,1,"bass",1,0,2,16,60,0],[0,0,17,0,0,0,0,1,1,"bass",1,0,2,16,61,1],[0,0,17,0,0,0,0,0,1,"bass",1,0,2,16,61,0],[0,0,5,0,0,0,0,1,1,"bass",1,0,2,16,62,1],[0,0,5,0,0,0,0,0,1,"bass",1,0,2,16,62,0],[0,0,9,0,0,0,0,1,1,"bass",1,0,2,16,63,1],[0,0,9,0,0,0,0,0,1,"bass",1,0,2,16,63,0],[0,0,0,0,1,0,0,0,0,"harp",0,0,10,2,0,0],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,11,0,1,15],[0,0,0,0,0,0,0,0,0,"harp",0,0,12,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,0,0],[0,1,61,1,0,0,0,0,0,"harp",1,0,3,0,64,688],[0,0,0,0,0,0,0,1,0,"bass",1,0,2,16,0,1],[0,0,0,0,0,0,0,0,0,"bass",1,0,2,16,0,0],[0,16,16,16,0,0,0,0,0,"bass",1,0,0,2,65,0],[0,8,8,8,0,0,0,0,0,"bass",1,0,0,2,66,0],[0,32,32,32,0,0,0,0,0,"bass",1,0,0,2,67,0],[0,16,16,16,0,0,0,0,0,"bass",1,0,2,2,65,0],[0,8,8,8,0,0,0,0,0,"bass",1,0,2,2,66,0],[0,32,32,32,0,0,0,0,0,"bass",1,0,2,2,67,0],[0,4,4,4,0,0,0,0,0,"bass",1,0,0,2,68,0],[0,4,4,4,0,0,0,0,0,"bass",1,0,2,2,68,0],[0,8,8,8,0,0,0,1,0,"harp",0,0,2,2,66,1],[0,8,8,8,0,0,0,0,0,"harp",0,0,2,2,66,0],[0,4,4,4,0,0,0,1,0,"harp",0,0,2,2,68,1],[0,4,4,4,0,0,0,0,0,"harp",0,0,2,2,68,0],[0,32,32,32,0,0,0,1,0,"harp",0,0,2,2,67,1],[0,32,32,32,0,0,0,0,0,"harp",0,0,2,2,67,0],[0,16,16,16,0,0,0,1,0,"harp",0,0,2,2,65,1],[0,16,16,16,0,0,0,0,0,"harp",0,0,2,2,65,0],[0,6,6,6,0,0,0,1,0,"basedrum",1,0,2,0,29,209],[0,6,6,6,0,0,0,0,0,"basedrum",1,0,2,0,29,208],[0,22,22,22,0,0,0,1,0,"basedrum",1,0,2,0,30,225],[0,22,22,22,0,0,0,0,0,"basedrum",1,0,2,0,30,224],[0,38,38,38,0,0,0,1,0,"basedrum",1,0,2,0,31,241],[0,38,38,38,0,0,0,0,0,"basedrum",1,0,2,0,31,240],[0,2,2,2,0,0,0,1,0,"basedrum",1,0,2,0,32,257],[0,2,2,2,0,0,0,0,0,"basedrum",1,0,2,0,32,256],[0,2,2,2,0,0,0,1,0,"basedrum",1,0,2,0,33,273],[0,2,2,2,0,0,0,0,0,"basedrum",1,0,2,0,33,272],[0,5,5,5,0,0,0,1,0,"basedrum",1,0,2,0,34,289],[0,5,5,5,0,0,0,0,0,"basedrum",1,0,2,0,34,288],[0,21,21,21,0,0,0,1,0,"basedrum",1,0,2,0,35,305],[0,21,21,21,0,0,0,0,0,"basedrum",1,0,2,0,35,304],[0,37,37,37,0,0,0,1,0,"basedrum",1,0,2,0,36,321],[0,37,37,37,0,0,0,0,0,"basedrum",1,0,2,0,36,320],[0,1,1,1,0,0,0,1,0,"basedrum",1,0,2,0,37,337],[0,1,1,1,0,0,0,0,0,"basedrum",1,0,2,0,37,336],[0,1,1,1,0,0,0,1,0,"basedrum",1,0,2,0,38,353],[0,1,1,1,0,0,0,0,0,"basedrum",1,0,2,0,38,352],[0,10,10,10,0,0,0,1,0,"basedrum",1,0,2,0,39,369],[0,10,10,10,0,0,0,0,0,"basedrum",1,0,2,0,39,368],[0,42,42,42,0,0,0,1,0,"basedrum",1,0,2,0,40,385],[0,42,42,42,0,0,0,0,0,"basedrum",1,0,2,0,40,384],[0,26,26,26,0,0,0,1,0,"basedrum",1,0,2,0,41,401],[0,26,26,26,0,0,0,0,0,"basedrum",1,0,2,0,41,400],[0,2,2,2,0,0,0,1,0,"basedrum",1,0,2,0,42,417],[0,2,2,2,0,0,0,0,0,"basedrum",1,0,2,0,42,416],[0,2,2,2,0,0,0,1,0,"basedrum",1,0,2,0,43,433],[0,2,2,2,0,0,0,0,0,"basedrum",1,0,2,0,43,432],[0,9,9,9,0,0,0,1,0,"basedrum",1,0,2,0,44,449],[0,9,9,9,0,0,0,0,0,"basedrum",1,0,2,0,44,448],[0,41,41,41,0,0,0,1,0,"basedrum",1,0,2,0,45,465],[0,41,41,41,0,0,0,0,0,"basedrum",1,0,2,0,45,464],[0,25,25,25,0,0,0,1,0,"basedrum",1,0,2,0,46,481],[0,25,25,25,0,0,0,0,0,"basedrum",1,0,2,0,46,480],[0,1,1,1,0,0,0,1,0,"basedrum",1,0,2,0,47,497],[0,1,1,1,0,0,0,0,0,"basedrum",1,0,2,0,47,496],[0,1,1,1,0,0,0,1,0,"basedrum",1,0,2,0,48,513],[0,1,1,1,0,0,0,0,0,"basedrum",1,0,2,0,48,512],[0,18,18,18,0,0,0,1,0,"basedrum",1,0,2,0,49,529],[0,18,18,18,0,0,0,0,0,"basedrum",1,0,2,0,49,528],[0,17,17,17,0,0,0,1,0,"basedrum",1,0,2,0,50,545],[0,17,17,17,0,0,0,0,0,"basedrum",1,0,2,0,50,544],[0,34,34,34,0,0,0,1,0,"basedrum",1,0,2,0,51,561],[0,34,34,34,0,0,0,0,0,"basedrum",1,0,2,0,51,560],[0,33,33,33,0,0,0,1,0,"basedrum",1,0,2,0,52,577],[0,33,33,33,0,0,0,0,0,"basedrum",1,0,2,0,52,576],[0,0,1,0,0,0,0,1,0,"bass",1,0,2,16,0,1],[0,0,1,0,0,0,0,0,0,"bass",1,0,2,16,0,0],[0,0,3,0,0,0,0,1,0,"bass",1,0,2,16,0,1],[0,0,3,0,0,0,0,0,0,"bass",1,0,2,16,0,0],[0,0,3,0,0,0,0,1,0,"bass",1,0,2,16,69,1],[0,0,3,0,0,0,0,0,0,"bass",1,0,2,16,69,0],[0,0,3,0,0,0,0,1,0,"bass",1,0,2,16,70,1],[0,0,3,0,0,0,0,0,0,"bass",1,0,2,16,70,0],[0,0,0,0,1,0,0,0,0,"harp",0,0,2,2,0,0],[0,0,0,0,1,0,0,0,0,"basedrum",1,0,2,2,0,0],[0,16,16,16,0,0,0,0,0,"harp",1,0,0,2,65,0],[0,8,8,8,0,0,0,0,0,"harp",1,0,0,2,66,0],[0,32,32,32,0,0,0,0,0,"harp",1,0,0,2,67,0],[0,16,16,16,0,0,0,0,0,"harp",1,0,2,2,65,0],[0,8,8,8,0,0,0,0,0,"harp",1,0,2,2,66,0],[0,32,32,32,0,0,0,0,0,"harp",1,0,2,2,67,0],[0,4,4,4,0,0,0,0,0,"harp",1,0,0,2,68,0],[0,4,4,4,0,0,0,0,0,"harp",1,0,2,2,68,0],[0,0,0,0,1,0,0,0,0,"bass",1,0,2,2,0,0],[0,1,1,1,0,0,0,0,0,"harp",0,1,0,2,0,704],[0,1,1,1,0,0,0,0,0,"harp",0,1,0,2,71,720],[0,1,1,1,0,0,0,0,0,"harp",0,1,0,2,7,736],[0,1,1,1,0,0,0,0,0,"harp",0,1,0,2,72,608],[0,1,61,1,0,0,0,0,0,"harp",0,1,0,2,54,752],[0,1,61,1,0,0,0,0,0,"harp",0,1,0,2,73,80],[0,1,61,1,0,0,0,0,0,"harp",0,1,0,2,15,768],[0,63,63,63,0,0,1,0,0,"harp",0,1,0,2,74,799],[0,63,63,63,0,0,0,0,0,"harp",1,0,0,0,1,1],[1,63,63,63,0,0,1,0,0,"harp",1,0,13,0,1,15],[0,2,2,2,0,0,0,1,0,"harp",1,0,2,0,53,593],[0,2,2,2,0,0,0,0,0,"harp",1,0,2,0,53,592],[0,1,1,1,0,0,0,1,0,"harp",1,0,2,0,54,609],[0,1,1,1,0,0,0,0,0,"harp",1,0,2,0,54,608],[1,63,63,63,0,0,1,1,0,"harp",1,0,8,0,1,15],[1,63,63,63,0,0,1,0,0,"harp",1,0,8,0,1,15],[0,6,6,6,0,0,0,1,0,"harp",1,0,2,0,29,209],[0,6,6,6,0,0,0,0,0,"harp",1,0,2,0,29,208],[0,22,22,22,0,0,0,1,0,"harp",1,0,2,0,30,225],[0,22,22,22,0,0,0,0,0,"harp",1,0,2,0,30,224],[0,38,38,38,0,0,0,1,0,"harp",1,0,2,0,31,241],[0,38,38,38,0,0,0,0,0,"harp",1,0,2,0,31,240],[0,2,2,2,0,0,0,1,0,"harp",1,0,2,0,32,257],[0,2,2,2,0,0,0,0,0,"harp",1,0,2,0,32,256],[0,2,2,2,0,0,0,1,0,"harp",1,0,2,0,33,273],[0,2,2,2,0,0,0,0,0,"harp",1,0,2,0,33,272],[0,5,5,5,0,0,0,1,0,"harp",1,0,2,0,34,289],[0,5,5,5,0,0,0,0,0,"harp",1,0,2,0,34,288],[0,21,21,21,0,0,0,1,0,"harp",1,0,2,0,35,305],[0,21,21,21,0,0,0,0,0,"harp",1,0,2,0,35,304],[0,37,37,37,0,0,0,1,0,"harp",1,0,2,0,36,321],[0,37,37,37,0,0,0,0,0,"harp",1,0,2,0,36,320],[0,1,1,1,0,0,0,1,0,"harp",1,0,2,0,37,337],[0,1,1,1,0,0,0,0,0,"harp",1,0,2,0,37,336],[0,1,1,1,0,0,0,1,0,"harp",1,0,2,0,38,353],[0,1,1,1,0,0,0,0,0,"harp",1,0,2,0,38,352],[0,10,10,10,0,0,0,1,0,"harp",1,0,2,0,39,369],[0,10,10,10,0,0,0,0,0,"harp",1,0,2,0,39,368],[0,42,42,42,0,0,0,1,0,"harp",1,0,2,0,40,385],[0,42,42,42,0,0,0,0,0,"harp",1,0,2,0,40,384],[0,26,26,26,0,0,0,1,0,"harp",1,0,2,0,41,401],[0,26,26,26,0,0,0,0,0,"harp",1,0,2,0,41,400],[0,2,2,2,0,0,0,1,0,"harp",1,0,2,0,42,417],[0,2,2,2,0,0,0,0,0,"harp",1,0,2,0,42,416],[0,2,2,2,0,0,0,1,0,"harp",1,0,2,0,43,433],[0,2,2,2,0,0,0,0,0,"harp",1,0,2,0,43,432],[0,9,9,9,0,0,0,1,0,"harp",1,0,2,0,44,449],[0,9,9,9,0,0,0,0,0,"harp",1,0,2,0,44,448],[0,41,41,41,0,0,0,1,0,"harp",1,0,2,0,45,465],[0,41,41,41,0,0,0,0,0,"harp",1,0,2,0,45,464],[0,25,25,25,0,0,0,1,0,"harp",1,0,2,0,46,481],[0,25,25,25,0,0,0,0,0,"harp",1,0,2,0,46,480],[0,1,1,1,0,0,0,1,0,"harp",1,0,2,0,47,497],[0,1,1,1,0,0,0,0,0,"harp",1,0,2,0,47,496],[0,1,1,1,0,0,0,1,0,"harp",1,0,2,0,48,513],[0,1,1,1,0,0,0,0,0,"harp",1,0,2,0,48,512],[0,18,18,18,0,0,0,1,0,"harp",1,0,2,0,49,529],[0,18,18,18,0,0,0,0,0,"harp",1,0,2,0,49,528],[0,17,17,17,0,0,0,1,0,"harp",1,0,2,0,50,545],[0,17,17,17,0,0,0,0,0,"harp",1,0,2,0,50,544],[0,34,34,34,0,0,0,1,0,"harp",1,0,2,0,51,561],[0,34,34,34,0,0,0,0,0,"harp",1,0,2,0,51,560],[0,33,33,33,0,0,0,1,0,"harp",1,0,2,0,52,577],[0,33,33,33,0,0,0,0,0,"harp",1,0,2,0,52,576],[0,0,3,0,0,0,0,1,0,"harp",1,0,2,0,75,1],[0,0,19,0,0,0,0,1,0,"harp",1,0,2,0,76,1],[0,0,3,0,0,0,0,0,0,"harp",1,0,2,0,75,0],[0,0,19,0,0,0,0,0,0,"harp",1,0,2,0,76,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,2,0,0,1],[0,0,19,0,0,0,0,1,0,"harp",1,0,2,0,77,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,0,0,0],[0,0,19,0,0,0,0,0,0,"harp",1,0,2,0,77,0],[0,0,11,0,0,0,0,1,0,"harp",1,0,2,0,78,1],[0,0,27,0,0,0,0,1,0,"harp",1,0,2,0,79,1],[0,0,11,0,0,0,0,0,0,"harp",1,0,2,0,78,0],[0,0,27,0,0,0,0,0,0,"harp",1,0,2,0,79,0],[0,0,11,0,0,0,0,1,0,"harp",1,0,2,0,80,1],[0,0,27,0,0,0,0,1,0,"harp",1,0,2,0,81,1],[0,0,11,0,0,0,0,0,0,"harp",1,0,2,0,80,0],[0,0,27,0,0,0,0,0,0,"harp",1,0,2,0,81,0],[0,0,7,0,0,0,0,1,0,"harp",1,0,2,0,82,1],[0,0,23,0,0,0,0,1,0,"harp",1,0,2,0,83,1],[0,0,7,0,0,0,0,0,0,"harp",1,0,2,0,82,0],[0,0,23,0,0,0,0,0,0,"harp",1,0,2,0,83,0],[0,0,7,0,0,0,0,1,0,"harp",1,0,2,0,84,1],[0,0,23,0,0,0,0,1,0,"harp",1,0,2,0,85,1],[0,0,7,0,0,0,0,0,0,"harp",1,0,2,0,84,0],[0,0,23,0,0,0,0,0,0,"harp",1,0,2,0,85,0],[0,0,15,0,0,0,0,1,0,"harp",1,0,2,0,86,1],[0,0,31,0,0,0,0,1,0,"harp",1,0,2,0,87,1],[0,0,15,0,0,0,0,0,0,"harp",1,0,2,0,86,0],[0,0,31,0,0,0,0,0,0,"harp",1,0,2,0,87,0],[0,0,15,0,0,0,0,1,0,"harp",1,0,2,0,88,1],[0,0,31,0,0,0,0,1,0,"harp",1,0,2,0,89,1],[0,0,15,0,0,0,0,0,0,"harp",1,0,2,0,88,0],[0,0,31,0,0,0,0,0,0,"harp",1,0,2,0,89,0],[0,0,35,0,0,0,0,1,0,"harp",1,0,2,0,90,1],[0,0,51,0,0,0,0,1,0,"harp",1,0,2,0,91,1],[0,0,35,0,0,0,0,0,0,"harp",1,0,2,0,90,0],[0,0,51,0,0,0,0,0,0,"harp",1,0,2,0,91,0],[0,0,35,0,0,0,0,1,0,"harp",1,0,2,0,92,1],[0,0,51,0,0,0,0,1,0,"harp",1,0,2,0,93,1],[0,0,35,0,0,0,0,0,0,"harp",1,0,2,0,92,0],[0,0,51,0,0,0,0,0,0,"harp",1,0,2,0,93,0],[0,0,43,0,0,0,0,1,0,"harp",1,0,2,0,94,1],[0,0,59,0,0,0,0,1,0,"harp",1,0,2,0,95,1],[0,0,43,0,0,0,0,0,0,"harp",1,0,2,0,94,0],[0,0,59,0,0,0,0,0,0,"harp",1,0,2,0,95,0],[0,0,43,0,0,0,0,1,0,"harp",1,0,2,0,96,1],[0,0,59,0,0,0,0,1,0,"harp",1,0,2,0,97,1],[0,0,43,0,0,0,0,0,0,"harp",1,0,2,0,96,0],[0,0,59,0,0,0,0,0,0,"harp",1,0,2,0,97,0],[0,0,39,0,0,0,0,1,0,"harp",1,0,2,0,98,1],[0,0,55,0,0,0,0,1,0,"harp",1,0,2,0,99,1],[0,0,39,0,0,0,0,0,0,"harp",1,0,2,0,98,0],[0,0,55,0,0,0,0,0,0,"harp",1,0,2,0,99,0],[0,0,39,0,0,0,0,1,0,"harp",1,0,2,0,100,1],[0,0,55,0,0,0,0,1,0,"harp",1,0,2,0,101,1],[0,0,39,0,0,0,0,0,0,"harp",1,0,2,0,100,0],[0,0,55,0,0,0,0,0,0,"harp",1,0,2,0,101,0],[0,0,47,0,0,0,0,1,0,"harp",1,0,2,0,102,1],[0,0,63,0,0,0,0,1,0,"harp",1,0,2,0,103,1],[0,0,47,0,0,0,0,0,0,"harp",1,0,2,0,102,0],[0,0,63,0,0,0,0,0,0,"harp",1,0,2,0,103,0],[0,0,47,0,0,0,0,1,0,"harp",1,0,2,0,104,1],[0,0,63,0,0,0,0,1,0,"harp",1,0,2,0,105,1],[0,0,47,0,0,0,0,0,0,"harp",1,0,2,0,104,0],[0,0,63,0,0,0,0,0,0,"harp",1,0,2,0,105,0],[0,0,1,0,0,0,0,0,0,"harp",1,0,2,2,106,0],[1,63,63,63,0,0,1,0,0,"flute",1,0,14,0,1,15],[1,63,63,63,1,0,1,0,1,"bass",1,0,2,16,1,15],[0,0,63,0,0,0,0,1,0,"bass",1,0,2,0,107,1],[0,0,47,0,0,0,0,1,0,"bass",1,0,2,0,108,1],[0,0,63,0,0,0,0,0,0,"bass",1,0,2,0,107,0],[0,0,47,0,0,0,0,0,0,"bass",1,0,2,0,108,0],[0,0,55,0,0,0,0,1,0,"bass",1,0,2,0,109,1],[0,0,39,0,0,0,0,1,0,"bass",1,0,2,0,110,1],[0,0,55,0,0,0,0,0,0,"bass",1,0,2,0,109,0],[0,0,39,0,0,0,0,0,0,"bass",1,0,2,0,110,0],[0,0,59,0,0,0,0,1,0,"bass",1,0,2,0,111,1],[0,0,43,0,0,0,0,1,0,"bass",1,0,2,0,112,1],[0,0,59,0,0,0,0,0,0,"bass",1,0,2,0,111,0],[0,0,43,0,0,0,0,0,0,"bass",1,0,2,0,112,0],[0,0,51,0,0,0,0,1,0,"bass",1,0,2,0,113,1],[0,0,35,0,0,0,0,1,0,"bass",1,0,2,0,114,1],[0,0,51,0,0,0,0,0,0,"bass",1,0,2,0,113,0],[0,0,35,0,0,0,0,0,0,"bass",1,0,2,0,114,0],[0,0,31,0,0,0,0,1,0,"bass",1,0,2,0,115,1],[0,0,15,0,0,0,0,1,0,"bass",1,0,2,0,116,1],[0,0,31,0,0,0,0,0,0,"bass",1,0,2,0,115,0],[0,0,15,0,0,0,0,0,0,"bass",1,0,2,0,116,0],[0,0,23,0,0,0,0,1,0,"bass",1,0,2,0,117,1],[0,0,7,0,0,0,0,1,0,"bass",1,0,2,0,118,1],[0,0,23,0,0,0,0,0,0,"bass",1,0,2,0,117,0],[0,0,7,0,0,0,0,0,0,"bass",1,0,2,0,118,0],[0,0,27,0,0,0,0,1,0,"bass",1,0,2,0,119,1],[0,0,11,0,0,0,0,1,0,"bass",1,0,2,0,120,1],[0,0,27,0,0,0,0,0,0,"bass",1,0,2,0,119,0],[0,0,11,0,0,0,0,0,0,"bass",1,0,2,0,120,0],[0,0,19,0,0,0,0,1,0,"bass",1,0,2,0,121,1],[0,0,3,0,0,0,0,1,0,"bass",1,0,2,0,122,1],[0,0,19,0,0,0,0,0,0,"bass",1,0,2,0,121,0],[0,0,3,0,0,0,0,0,0,"bass",1,0,2,0,122,0],[1,63,63,63,0,0,1,0,0,"cow_bell",1,0,2,0,74,15],[0,63,63,63,0,0,1,0,0,"pling",1,0,-1,0,1,15],[0,0,0,0,0,0,0,0,0,"harp",0,0,0,11,0,0],[1,63,63,63,0,0,1,0,0,"harp",1,0,2,2,1,15],[0,0,1,0,0,0,0,0,1,"harp",1,0,0,2,123,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,0,2,124,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,0,2,125,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,0,2,126,0],[0,0,0,0,0,0,0,0,1,"harp",1,0,0,2,127,0],[0,0,0,0,0,0,0,0,1,"harp",1,0,0,2,128,0],[0,0,0,0,0,0,0,0,1,"harp",1,0,0,2,129,0],[0,1,1,1,1,0,0,0,0,"harp",0,0,2,2,71,0],[0,8,8,8,0,0,0,1,0,"bass",1,0,2,0,66,1],[0,8,8,8,0,0,0,0,0,"bass",1,0,2,0,66,0],[0,2,2,2,0,0,0,1,0,"bass",1,0,2,0,130,1],[0,2,2,2,0,0,0,0,0,"bass",1,0,2,0,130,0],[0,1,1,1,0,0,0,1,0,"bass",1,0,2,0,131,1],[0,1,1,1,0,0,0,0,0,"bass",1,0,2,0,131,0],[0,4,4,4,0,0,0,1,0,"bass",1,0,2,0,68,1],[0,4,4,4,0,0,0,0,0,"bass",1,0,2,0,68,0],[0,32,32,32,0,0,0,1,0,"bass",1,0,2,0,67,1],[0,32,32,32,0,0,0,0,0,"bass",1,0,2,0,67,0],[0,16,16,16,0,0,0,1,0,"bass",1,0,2,0,65,1],[0,16,16,16,0,0,0,0,0,"bass",1,0,2,0,65,0],[1,63,63,63,0,0,1,0,0,"harp",1,0,0,0,1,15],[1,63,63,63,0,0,1,0,0,"bass",1,0,-1,0,1,15],[1,63,63,63,0,0,1,0,0,"bass",1,0,0,0,1,15],[0,0,63,0,0,0,0,1,0,"harp",1,0,2,0,132,1],[0,0,47,0,0,0,0,1,0,"harp",1,0,2,0,133,1],[0,0,63,0,0,0,0,0,0,"harp",1,0,2,0,132,0],[0,0,47,0,0,0,0,0,0,"harp",1,0,2,0,133,0],[0,0,55,0,0,0,0,1,0,"harp",1,0,2,0,134,1],[0,0,39,0,0,0,0,1,0,"harp",1,0,2,0,135,1],[0,0,55,0,0,0,0,0,0,"harp",1,0,2,0,134,0],[0,0,39,0,0,0,0,0,0,"harp",1,0,2,0,135,0],[0,0,59,0,0,0,0,1,0,"harp",1,0,2,0,136,1],[0,0,43,0,0,0,0,1,0,"harp",1,0,2,0,137,1],[0,0,59,0,0,0,0,0,0,"harp",1,0,2,0,136,0],[0,0,43,0,0,0,0,0,0,"harp",1,0,2,0,137,0],[0,0,51,0,0,0,0,1,0,"harp",1,0,2,0,138,1],[0,0,35,0,0,0,0,1,0,"harp",1,0,2,0,139,1],[0,0,51,0,0,0,0,0,0,"harp",1,0,2,0,138,0],[0,0,35,0,0,0,0,0,0,"harp",1,0,2,0,139,0],[0,0,31,0,0,0,0,1,0,"harp",1,0,2,0,140,1],[0,0,15,0,0,0,0,1,0,"harp",1,0,2,0,141,1],[0,0,31,0,0,0,0,0,0,"harp",1,0,2,0,140,0],[0,0,15,0,0,0,0,0,0,"harp",1,0,2,0,141,0],[0,0,23,0,0,0,0,1,0,"harp",1,0,2,0,142,1],[0,0,7,0,0,0,0,1,0,"harp",1,0,2,0,143,1],[0,0,23,0,0,0,0,0,0,"harp",1,0,2,0,142,0],[0,0,7,0,0,0,0,0,0,"harp",1,0,2,0,143,0],[0,0,27,0,0,0,0,1,0,"harp",1,0,2,0,144,1],[0,0,11,0,0,0,0,1,0,"harp",1,0,2,0,145,1],[0,0,27,0,0,0,0,0,0,"harp",1,0,2,0,144,0],[0,0,11,0,0,0,0,0,0,"harp",1,0,2,0,145,0],[0,0,19,0,0,0,0,1,0,"harp",1,0,2,0,146,1],[0,0,3,0,0,0,0,1,0,"harp",1,0,2,0,147,1],[0,0,19,0,0,0,0,0,0,"harp",1,0,2,0,146,0],[0,0,3,0,0,0,0,0,0,"harp",1,0,2,0,147,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,2,0,148,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,0,148,0],[0,0,3,0,0,0,0,1,0,"harp",1,0,2,0,149,1],[0,0,3,0,0,0,0,0,0,"harp",1,0,2,0,149,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,2,0,150,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,0,150,0],[0,0,63,0,0,0,0,1,0,"hat",1,0,0,0,132,1],[0,0,47,0,0,0,0,1,0,"hat",1,0,0,0,133,1],[0,0,63,0,0,0,0,0,0,"hat",1,0,0,0,132,0],[0,0,47,0,0,0,0,0,0,"hat",1,0,0,0,133,0],[0,0,55,0,0,0,0,1,0,"hat",1,0,0,0,134,1],[0,0,39,0,0,0,0,1,0,"hat",1,0,0,0,135,1],[0,0,55,0,0,0,0,0,0,"hat",1,0,0,0,134,0],[0,0,39,0,0,0,0,0,0,"hat",1,0,0,0,135,0],[0,0,59,0,0,0,0,1,0,"hat",1,0,0,0,136,1],[0,0,43,0,0,0,0,1,0,"hat",1,0,0,0,137,1],[0,0,59,0,0,0,0,0,0,"hat",1,0,0,0,136,0],[0,0,43,0,0,0,0,0,0,"hat",1,0,0,0,137,0],[0,0,51,0,0,0,0,1,0,"hat",1,0,0,0,138,1],[0,0,35,0,0,0,0,1,0,"hat",1,0,0,0,139,1],[0,0,51,0,0,0,0,0,0,"hat",1,0,0,0,138,0],[0,0,35,0,0,0,0,0,0,"hat",1,0,0,0,139,0],[0,0,31,0,0,0,0,1,0,"hat",1,0,0,0,140,1],[0,0,15,0,0,0,0,1,0,"hat",1,0,0,0,141,1],[0,0,31,0,0,0,0,0,0,"hat",1,0,0,0,140,0],[0,0,15,0,0,0,0,0,0,"hat",1,0,0,0,141,0],[0,0,23,0,0,0,0,1,0,"hat",1,0,0,0,142,1],[0,0,7,0,0,0,0,1,0,"hat",1,0,0,0,143,1],[0,0,23,0,0,0,0,0,0,"hat",1,0,0,0,142,0],[0,0,7,0,0,0,0,0,0,"hat",1,0,0,0,143,0],[0,0,27,0,0,0,0,1,0,"hat",1,0,0,0,144,1],[0,0,11,0,0,0,0,1,0,"hat",1,0,0,0,145,1],[0,0,27,0,0,0,0,0,0,"hat",1,0,0,0,144,0],[0,0,11,0,0,0,0,0,0,"hat",1,0,0,0,145,0],[0,0,19,0,0,0,0,1,0,"hat",1,0,0,0,146,1],[0,0,3,0,0,0,0,1,0,"hat",1,0,0,0,147,1],[0,0,19,0,0,0,0,0,0,"hat",1,0,0,0,146,0],[0,0,3,0,0,0,0,0,0,"hat",1,0,0,0,147,0],[1,63,63,63,0,0,1,0,0,"didgeridoo",1,0,2,2,1,15],[1,63,63,63,0,0,1,0,0,"harp",1,0,-1,2,1,15],[0,0,0,0,0,0,0,1,0,"harp",0,1,15,2,0,1],[0,0,0,0,0,0,0,1,0,"harp",0,1,16,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,1,15,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",0,1,16,2,0,0],[0,0,0,0,0,0,0,1,0,"harp",0,1,17,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,1,17,2,0,0],[0,0,0,0,0,0,0,1,0,"harp",0,1,18,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,1,18,2,0,0],[0,0,0,0,0,0,0,1,0,"harp",0,1,8,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,1,8,2,0,0],[0,0,0,0,0,0,0,1,0,"harp",0,1,2,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,1,0,2,0,1],[0,0,0,0,0,0,0,0,0,"bass",1,0,2,0,0,0],[0,0,2,0,0,0,0,0,0,"bass",1,0,2,0,113,0],[0,0,2,0,0,0,0,0,0,"bass",1,0,2,0,116,0],[0,0,1,0,0,0,0,0,0,"harp",0,0,2,2,151,0],[0,2,2,2,0,0,0,1,0,"basedrum",1,0,2,0,53,593],[0,2,2,2,0,0,0,0,0,"basedrum",1,0,2,0,53,592],[0,1,1,1,0,0,0,1,0,"basedrum",1,0,2,0,54,609],[0,1,1,1,0,0,0,0,0,"basedrum",1,0,2,0,54,608],[1,63,63,63,0,0,1,1,0,"basedrum",1,0,8,0,1,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,8,0,1,15],[0,0,3,0,0,0,0,1,0,"basedrum",1,0,2,0,75,1],[0,0,19,0,0,0,0,1,0,"basedrum",1,0,2,0,76,1],[0,0,3,0,0,0,0,0,0,"basedrum",1,0,2,0,75,0],[0,0,19,0,0,0,0,0,0,"basedrum",1,0,2,0,76,0],[0,0,0,0,0,0,0,1,0,"basedrum",1,0,2,0,0,1],[0,0,19,0,0,0,0,1,0,"basedrum",1,0,2,0,77,1],[0,0,0,0,0,0,0,0,0,"basedrum",1,0,2,0,0,0],[0,0,19,0,0,0,0,0,0,"basedrum",1,0,2,0,77,0],[0,0,11,0,0,0,0,1,0,"basedrum",1,0,2,0,78,1],[0,0,27,0,0,0,0,1,0,"basedrum",1,0,2,0,79,1],[0,0,11,0,0,0,0,0,0,"basedrum",1,0,2,0,78,0],[0,0,27,0,0,0,0,0,0,"basedrum",1,0,2,0,79,0],[0,0,11,0,0,0,0,1,0,"basedrum",1,0,2,0,80,1],[0,0,27,0,0,0,0,1,0,"basedrum",1,0,2,0,81,1],[0,0,11,0,0,0,0,0,0,"basedrum",1,0,2,0,80,0],[0,0,27,0,0,0,0,0,0,"basedrum",1,0,2,0,81,0],[0,0,7,0,0,0,0,1,0,"basedrum",1,0,2,0,82,1],[0,0,23,0,0,0,0,1,0,"basedrum",1,0,2,0,83,1],[0,0,7,0,0,0,0,0,0,"basedrum",1,0,2,0,82,0],[0,0,23,0,0,0,0,0,0,"basedrum",1,0,2,0,83,0],[0,0,7,0,0,0,0,1,0,"basedrum",1,0,2,0,84,1],[0,0,23,0,0,0,0,1,0,"basedrum",1,0,2,0,85,1],[0,0,7,0,0,0,0,0,0,"basedrum",1,0,2,0,84,0],[0,0,23,0,0,0,0,0,0,"basedrum",1,0,2,0,85,0],[0,0,15,0,0,0,0,1,0,"basedrum",1,0,2,0,86,1],[0,0,31,0,0,0,0,1,0,"basedrum",1,0,2,0,87,1],[0,0,15,0,0,0,0,0,0,"basedrum",1,0,2,0,86,0],[0,0,31,0,0,0,0,0,0,"basedrum",1,0,2,0,87,0],[0,0,15,0,0,0,0,1,0,"basedrum",1,0,2,0,88,1],[0,0,31,0,0,0,0,1,0,"basedrum",1,0,2,0,89,1],[0,0,15,0,0,0,0,0,0,"basedrum",1,0,2,0,88,0],[0,0,31,0,0,0,0,0,0,"basedrum",1,0,2,0,89,0],[0,0,35,0,0,0,0,1,0,"basedrum",1,0,2,0,90,1],[0,0,51,0,0,0,0,1,0,"basedrum",1,0,2,0,91,1],[0,0,35,0,0,0,0,0,0,"basedrum",1,0,2,0,90,0],[0,0,51,0,0,0,0,0,0,"basedrum",1,0,2,0,91,0],[0,0,35,0,0,0,0,1,0,"basedrum",1,0,2,0,92,1],[0,0,51,0,0,0,0,1,0,"basedrum",1,0,2,0,93,1],[0,0,35,0,0,0,0,0,0,"basedrum",1,0,2,0,92,0],[0,0,51,0,0,0,0,0,0,"basedrum",1,0,2,0,93,0],[0,0,43,0,0,0,0,1,0,"basedrum",1,0,2,0,94,1],[0,0,59,0,0,0,0,1,0,"basedrum",1,0,2,0,95,1],[0,0,43,0,0,0,0,0,0,"basedrum",1,0,2,0,94,0],[0,0,59,0,0,0,0,0,0,"basedrum",1,0,2,0,95,0],[0,0,43,0,0,0,0,1,0,"basedrum",1,0,2,0,96,1],[0,0,59,0,0,0,0,1,0,"basedrum",1,0,2,0,97,1],[0,0,43,0,0,0,0,0,0,"basedrum",1,0,2,0,96,0],[0,0,59,0,0,0,0,0,0,"basedrum",1,0,2,0,97,0],[0,0,39,0,0,0,0,1,0,"basedrum",1,0,2,0,98,1],[0,0,55,0,0,0,0,1,0,"basedrum",1,0,2,0,99,1],[0,0,39,0,0,0,0,0,0,"basedrum",1,0,2,0,98,0],[0,0,55,0,0,0,0,0,0,"basedrum",1,0,2,0,99,0],[0,0,39,0,0,0,0,1,0,"basedrum",1,0,2,0,100,1],[0,0,55,0,0,0,0,1,0,"basedrum",1,0,2,0,101,1],[0,0,39,0,0,0,0,0,0,"basedrum",1,0,2,0,100,0],[0,0,55,0,0,0,0,0,0,"basedrum",1,0,2,0,101,0],[0,0,47,0,0,0,0,1,0,"basedrum",1,0,2,0,102,1],[0,0,63,0,0,0,0,1,0,"basedrum",1,0,2,0,103,1],[0,0,47,0,0,0,0,0,0,"basedrum",1,0,2,0,102,0],[0,0,63,0,0,0,0,0,0,"basedrum",1,0,2,0,103,0],[0,0,47,0,0,0,0,1,0,"basedrum",1,0,2,0,104,1],[0,0,63,0,0,0,0,1,0,"basedrum",1,0,2,0,105,1],[0,0,47,0,0,0,0,0,0,"basedrum",1,0,2,0,104,0],[0,0,63,0,0,0,0,0,0,"basedrum",1,0,2,0,105,0],[0,0,63,0,0,0,0,1,0,"basedrum",1,0,2,0,107,1],[0,0,47,0,0,0,0,1,0,"basedrum",1,0,2,0,108,1],[0,0,63,0,0,0,0,0,0,"basedrum",1,0,2,0,107,0],[0,0,47,0,0,0,0,0,0,"basedrum",1,0,2,0,108,0],[0,0,55,0,0,0,0,1,0,"basedrum",1,0,2,0,109,1],[0,0,39,0,0,0,0,1,0,"basedrum",1,0,2,0,110,1],[0,0,55,0,0,0,0,0,0,"basedrum",1,0,2,0,109,0],[0,0,39,0,0,0,0,0,0,"basedrum",1,0,2,0,110,0],[0,0,59,0,0,0,0,1,0,"basedrum",1,0,2,0,111,1],[0,0,43,0,0,0,0,1,0,"basedrum",1,0,2,0,112,1],[0,0,59,0,0,0,0,0,0,"basedrum",1,0,2,0,111,0],[0,0,43,0,0,0,0,0,0,"basedrum",1,0,2,0,112,0],[0,0,51,0,0,0,0,1,0,"basedrum",1,0,2,0,113,1],[0,0,35,0,0,0,0,1,0,"basedrum",1,0,2,0,114,1],[0,0,51,0,0,0,0,0,0,"basedrum",1,0,2,0,113,0],[0,0,35,0,0,0,0,0,0,"basedrum",1,0,2,0,114,0],[0,0,31,0,0,0,0,1,0,"basedrum",1,0,2,0,115,1],[0,0,15,0,0,0,0,1,0,"basedrum",1,0,2,0,116,1],[0,0,31,0,0,0,0,0,0,"basedrum",1,0,2,0,115,0],[0,0,15,0,0,0,0,0,0,"basedrum",1,0,2,0,116,0],[0,0,23,0,0,0,0,1,0,"basedrum",1,0,2,0,117,1],[0,0,7,0,0,0,0,1,0,"basedrum",1,0,2,0,118,1],[0,0,23,0,0,0,0,0,0,"basedrum",1,0,2,0,117,0],[0,0,7,0,0,0,0,0,0,"basedrum",1,0,2,0,118,0],[0,0,27,0,0,0,0,1,0,"basedrum",1,0,2,0,119,1],[0,0,11,0,0,0,0,1,0,"basedrum",1,0,2,0,120,1],[0,0,27,0,0,0,0,0,0,"basedrum",1,0,2,0,119,0],[0,0,11,0,0,0,0,0,0,"basedrum",1,0,2,0,120,0],[0,0,19,0,0,0,0,1,0,"basedrum",1,0,2,0,121,1],[0,0,3,0,0,0,0,1,0,"basedrum",1,0,2,0,122,1],[0,0,19,0,0,0,0,0,0,"basedrum",1,0,2,0,121,0],[0,0,3,0,0,0,0,0,0,"basedrum",1,0,2,0,122,0],[0,1,61,1,0,0,0,0,0,"basedrum",1,0,2,16,15,80],[0,0,1,0,0,0,0,0,1,"harp",1,0,2,16,152,0],[0,0,0,2,0,0,0,0,1,"harp",1,0,2,0,153,0],[0,0,0,2,0,0,0,0,1,"harp",1,0,19,0,153,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,0,27,0,0],[0,1,63,1,0,0,0,0,1,"basedrum",1,0,0,8,154,800],[0,1,61,1,0,0,0,0,1,"basedrum",1,0,0,8,155,816],[0,0,3,0,0,0,0,0,0,"harp",1,0,2,2,156,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,20,2,157,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,20,2,158,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,20,2,159,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,20,2,160,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,20,2,161,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,20,2,162,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,20,2,163,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,20,2,164,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,21,2,165,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,21,2,166,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,21,2,167,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,21,2,168,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,2,169,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,2,170,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,2,171,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,2,172,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,8,2,173,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,8,2,174,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,8,2,175,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,8,2,176,0],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,22,0,1,15],[0,0,1,0,0,0,0,1,0,"basedrum",1,0,23,16,59,1],[0,0,1,0,0,0,0,0,0,"basedrum",1,0,23,16,59,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,7,2,0,0],[1,63,63,63,0,0,1,0,0,"bit",1,0,2,0,1,15],[1,63,63,63,0,0,1,0,1,"harp",1,0,0,24,1,15],[0,63,63,63,0,0,0,0,0,"hat",1,0,2,16,1,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,2,2,177,0],[0,0,1,0,0,0,0,0,0,"harp",0,0,24,2,177,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,25,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,26,2,0,0],[0,0,1,0,0,0,0,0,0,"skeleton",0,0,2,18,178,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,18,179,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,18,180,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,18,181,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,18,182,0],[0,0,1,0,0,0,0,0,0,"wither_skeleton",0,0,2,18,178,0],[0,0,1,0,0,0,0,0,0,"zombie",0,0,2,18,178,0],[0,0,1,0,0,0,0,0,0,"custom_head",0,0,2,18,178,0],[0,0,1,0,0,0,0,0,0,"creeper",0,0,2,18,178,0],[0,0,1,0,0,0,0,0,0,"dragon",0,0,2,18,178,0],[0,0,1,0,0,0,0,0,0,"piglin",0,0,2,18,183,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,18,184,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,18,185,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,18,186,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,18,187,0],[0,0,3,0,0,0,0,0,0,"harp",1,0,2,3,188,0],[0,0,3,0,0,0,0,0,0,"harp",1,0,2,3,189,0],[0,0,1,0,1,0,0,1,1,"bass",1,0,2,16,59,1],[0,0,1,0,1,0,0,0,1,"bass",1,0,2,16,59,0],[0,0,33,0,1,0,0,1,1,"bass",1,0,2,16,60,1],[0,0,33,0,1,0,0,0,1,"bass",1,0,2,16,60,0],[0,0,17,0,1,0,0,1,1,"bass",1,0,2,16,61,1],[0,0,17,0,1,0,0,0,1,"bass",1,0,2,16,61,0],[0,0,5,0,1,0,0,1,1,"bass",1,0,2,16,62,1],[0,0,5,0,1,0,0,0,1,"bass",1,0,2,16,62,0],[0,0,9,0,1,0,0,1,1,"bass",1,0,2,16,63,1],[0,0,9,0,1,0,0,0,1,"bass",1,0,2,16,63,0],[0,0,0,0,1,0,0,0,0,"harp",1,0,2,2,0,0],[0,1,1,1,1,0,0,0,0,"harp",0,0,2,18,71,0],[0,1,1,1,1,0,0,0,0,"bass",1,0,2,16,72,736],[0,63,63,63,1,0,1,0,0,"harp",1,0,2,0,1,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,27,0,1,15],[0,0,1,2,0,0,0,0,1,"harp",1,0,2,16,190,0],[0,0,0,2,0,0,0,0,1,"harp",1,0,2,16,191,0],[0,0,0,2,0,0,0,0,1,"harp",1,0,2,16,192,0],[0,0,0,2,0,0,0,0,1,"harp",1,0,2,16,193,0],[0,0,0,2,0,0,0,0,1,"harp",1,0,2,16,194,0],[1,63,63,63,0,0,0,0,0,"harp",1,0,2,0,1,1],[1,63,63,63,0,0,0,1,0,"harp",1,0,0,11,1,1],[1,63,63,63,0,0,0,0,0,"harp",1,0,0,11,1,0],[0,0,0,0,0,0,0,1,0,"harp",0,1,0,8,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,1,0,8,0,0],[0,8,8,8,0,0,0,1,0,"harp",1,0,2,0,66,1],[0,8,8,8,0,0,0,0,0,"harp",1,0,2,0,66,0],[0,2,2,2,0,0,0,1,0,"harp",1,0,2,0,130,1],[0,2,2,2,0,0,0,0,0,"harp",1,0,2,0,130,0],[0,1,1,1,0,0,0,1,0,"harp",1,0,2,0,131,1],[0,1,1,1,0,0,0,0,0,"harp",1,0,2,0,131,0],[0,4,4,4,0,0,0,1,0,"harp",1,0,2,0,68,1],[0,4,4,4,0,0,0,0,0,"harp",1,0,2,0,68,0],[0,32,32,32,0,0,0,1,0,"harp",1,0,2,0,67,1],[0,32,32,32,0,0,0,0,0,"harp",1,0,2,0,67,0],[0,16,16,16,0,0,0,1,0,"harp",1,0,2,0,65,1],[0,16,16,16,0,0,0,0,0,"harp",1,0,2,0,65,0],[0,63,63,63,0,0,1,0,0,"hat",1,0,-1,0,1,15],[1,63,63,63,0,0,1,0,0,"banjo",1,0,2,0,1,15],[0,1,1,1,0,0,0,0,0,"harp",0,0,2,0,195,0],[1,63,63,63,0,0,1,0,0,"chime",1,0,0,0,1,15],[1,63,63,63,0,0,1,0,0,"chime",1,0,2,0,1,15],[0,2,2,2,0,0,0,1,0,"chime",1,0,2,0,53,593],[0,2,2,2,0,0,0,0,0,"chime",1,0,2,0,53,592],[0,1,1,1,0,0,0,1,0,"chime",1,0,2,0,54,609],[0,1,1,1,0,0,0,0,0,"chime",1,0,2,0,54,608],[1,63,63,63,0,0,1,1,0,"chime",1,0,8,0,1,15],[1,63,63,63,0,0,1,0,0,"chime",1,0,8,0,1,15],[0,6,6,6,0,0,0,1,0,"chime",1,0,2,0,29,209],[0,6,6,6,0,0,0,0,0,"chime",1,0,2,0,29,208],[0,22,22,22,0,0,0,1,0,"chime",1,0,2,0,30,225],[0,22,22,22,0,0,0,0,0,"chime",1,0,2,0,30,224],[0,38,38,38,0,0,0,1,0,"chime",1,0,2,0,31,241],[0,38,38,38,0,0,0,0,0,"chime",1,0,2,0,31,240],[0,2,2,2,0,0,0,1,0,"chime",1,0,2,0,32,257],[0,2,2,2,0,0,0,0,0,"chime",1,0,2,0,32,256],[0,2,2,2,0,0,0,1,0,"chime",1,0,2,0,33,273],[0,2,2,2,0,0,0,0,0,"chime",1,0,2,0,33,272],[0,5,5,5,0,0,0,1,0,"chime",1,0,2,0,34,289],[0,5,5,5,0,0,0,0,0,"chime",1,0,2,0,34,288],[0,21,21,21,0,0,0,1,0,"chime",1,0,2,0,35,305],[0,21,21,21,0,0,0,0,0,"chime",1,0,2,0,35,304],[0,37,37,37,0,0,0,1,0,"chime",1,0,2,0,36,321],[0,37,37,37,0,0,0,0,0,"chime",1,0,2,0,36,320],[0,1,1,1,0,0,0,1,0,"chime",1,0,2,0,37,337],[0,1,1,1,0,0,0,0,0,"chime",1,0,2,0,37,336],[0,1,1,1,0,0,0,1,0,"chime",1,0,2,0,38,353],[0,1,1,1,0,0,0,0,0,"chime",1,0,2,0,38,352],[0,10,10,10,0,0,0,1,0,"chime",1,0,2,0,39,369],[0,10,10,10,0,0,0,0,0,"chime",1,0,2,0,39,368],[0,42,42,42,0,0,0,1,0,"chime",1,0,2,0,40,385],[0,42,42,42,0,0,0,0,0,"chime",1,0,2,0,40,384],[0,26,26,26,0,0,0,1,0,"chime",1,0,2,0,41,401],[0,26,26,26,0,0,0,0,0,"chime",1,0,2,0,41,400],[0,2,2,2,0,0,0,1,0,"chime",1,0,2,0,42,417],[0,2,2,2,0,0,0,0,0,"chime",1,0,2,0,42,416],[0,2,2,2,0,0,0,1,0,"chime",1,0,2,0,43,433],[0,2,2,2,0,0,0,0,0,"chime",1,0,2,0,43,432],[0,9,9,9,0,0,0,1,0,"chime",1,0,2,0,44,449],[0,9,9,9,0,0,0,0,0,"chime",1,0,2,0,44,448],[0,41,41,41,0,0,0,1,0,"chime",1,0,2,0,45,465],[0,41,41,41,0,0,0,0,0,"chime",1,0,2,0,45,464],[0,25,25,25,0,0,0,1,0,"chime",1,0,2,0,46,481],[0,25,25,25,0,0,0,0,0,"chime",1,0,2,0,46,480],[0,1,1,1,0,0,0,1,0,"chime",1,0,2,0,47,497],[0,1,1,1,0,0,0,0,0,"chime",1,0,2,0,47,496],[0,1,1,1,0,0,0,1,0,"chime",1,0,2,0,48,513],[0,1,1,1,0,0,0,0,0,"chime",1,0,2,0,48,512],[0,18,18,18,0,0,0,1,0,"chime",1,0,2,0,49,529],[0,18,18,18,0,0,0,0,0,"chime",1,0,2,0,49,528],[0,17,17,17,0,0,0,1,0,"chime",1,0,2,0,50,545],[0,17,17,17,0,0,0,0,0,"chime",1,0,2,0,50,544],[0,34,34,34,0,0,0,1,0,"chime",1,0,2,0,51,561],[0,34,34,34,0,0,0,0,0,"chime",1,0,2,0,51,560],[0,33,33,33,0,0,0,1,0,"chime",1,0,2,0,52,577],[0,33,33,33,0,0,0,0,0,"chime",1,0,2,0,52,576],[0,0,3,0,0,0,0,1,0,"chime",1,0,2,0,75,1],[0,0,19,0,0,0,0,1,0,"chime",1,0,2,0,76,1],[0,0,3,0,0,0,0,0,0,"chime",1,0,2,0,75,0],[0,0,19,0,0,0,0,0,0,"chime",1,0,2,0,76,0],[0,0,0,0,0,0,0,1,0,"chime",1,0,2,0,0,1],[0,0,19,0,0,0,0,1,0,"chime",1,0,2,0,77,1],[0,0,0,0,0,0,0,0,0,"chime",1,0,2,0,0,0],[0,0,19,0,0,0,0,0,0,"chime",1,0,2,0,77,0],[0,0,11,0,0,0,0,1,0,"chime",1,0,2,0,78,1],[0,0,27,0,0,0,0,1,0,"chime",1,0,2,0,79,1],[0,0,11,0,0,0,0,0,0,"chime",1,0,2,0,78,0],[0,0,27,0,0,0,0,0,0,"chime",1,0,2,0,79,0],[0,0,11,0,0,0,0,1,0,"chime",1,0,2,0,80,1],[0,0,27,0,0,0,0,1,0,"chime",1,0,2,0,81,1],[0,0,11,0,0,0,0,0,0,"chime",1,0,2,0,80,0],[0,0,27,0,0,0,0,0,0,"chime",1,0,2,0,81,0],[0,0,7,0,0,0,0,1,0,"chime",1,0,2,0,82,1],[0,0,23,0,0,0,0,1,0,"chime",1,0,2,0,83,1],[0,0,7,0,0,0,0,0,0,"chime",1,0,2,0,82,0],[0,0,23,0,0,0,0,0,0,"chime",1,0,2,0,83,0],[0,0,7,0,0,0,0,1,0,"chime",1,0,2,0,84,1],[0,0,23,0,0,0,0,1,0,"chime",1,0,2,0,85,1],[0,0,7,0,0,0,0,0,0,"chime",1,0,2,0,84,0],[0,0,23,0,0,0,0,0,0,"chime",1,0,2,0,85,0],[0,0,15,0,0,0,0,1,0,"chime",1,0,2,0,86,1],[0,0,31,0,0,0,0,1,0,"chime",1,0,2,0,87,1],[0,0,15,0,0,0,0,0,0,"chime",1,0,2,0,86,0],[0,0,31,0,0,0,0,0,0,"chime",1,0,2,0,87,0],[0,0,15,0,0,0,0,1,0,"chime",1,0,2,0,88,1],[0,0,31,0,0,0,0,1,0,"chime",1,0,2,0,89,1],[0,0,15,0,0,0,0,0,0,"chime",1,0,2,0,88,0],[0,0,31,0,0,0,0,0,0,"chime",1,0,2,0,89,0],[0,0,35,0,0,0,0,1,0,"chime",1,0,2,0,90,1],[0,0,51,0,0,0,0,1,0,"chime",1,0,2,0,91,1],[0,0,35,0,0,0,0,0,0,"chime",1,0,2,0,90,0],[0,0,51,0,0,0,0,0,0,"chime",1,0,2,0,91,0],[0,0,35,0,0,0,0,1,0,"chime",1,0,2,0,92,1],[0,0,51,0,0,0,0,1,0,"chime",1,0,2,0,93,1],[0,0,35,0,0,0,0,0,0,"chime",1,0,2,0,92,0],[0,0,51,0,0,0,0,0,0,"chime",1,0,2,0,93,0],[0,0,43,0,0,0,0,1,0,"chime",1,0,2,0,94,1],[0,0,59,0,0,0,0,1,0,"chime",1,0,2,0,95,1],[0,0,43,0,0,0,0,0,0,"chime",1,0,2,0,94,0],[0,0,59,0,0,0,0,0,0,"chime",1,0,2,0,95,0],[0,0,43,0,0,0,0,1,0,"chime",1,0,2,0,96,1],[0,0,59,0,0,0,0,1,0,"chime",1,0,2,0,97,1],[0,0,43,0,0,0,0,0,0,"chime",1,0,2,0,96,0],[0,0,59,0,0,0,0,0,0,"chime",1,0,2,0,97,0],[0,0,39,0,0,0,0,1,0,"chime",1,0,2,0,98,1],[0,0,55,0,0,0,0,1,0,"chime",1,0,2,0,99,1],[0,0,39,0,0,0,0,0,0,"chime",1,0,2,0,98,0],[0,0,55,0,0,0,0,0,0,"chime",1,0,2,0,99,0],[0,0,39,0,0,0,0,1,0,"chime",1,0,2,0,100,1],[0,0,55,0,0,0,0,1,0,"chime",1,0,2,0,101,1],[0,0,39,0,0,0,0,0,0,"chime",1,0,2,0,100,0],[0,0,55,0,0,0,0,0,0,"chime",1,0,2,0,101,0],[0,0,47,0,0,0,0,1,0,"chime",1,0,2,0,102,1],[0,0,63,0,0,0,0,1,0,"chime",1,0,2,0,103,1],[0,0,47,0,0,0,0,0,0,"chime",1,0,2,0,102,0],[0,0,63,0,0,0,0,0,0,"chime",1,0,2,0,103,0],[0,0,47,0,0,0,0,1,0,"chime",1,0,2,0,104,1],[0,0,63,0,0,0,0,1,0,"chime",1,0,2,0,105,1],[0,0,47,0,0,0,0,0,0,"chime",1,0,2,0,104,0],[0,0,63,0,0,0,0,0,0,"chime",1,0,2,0,105,0],[0,2,2,2,0,0,0,1,0,"bass",1,0,2,0,53,593],[0,2,2,2,0,0,0,0,0,"bass",1,0,2,0,53,592],[0,1,1,1,0,0,0,1,0,"bass",1,0,2,0,54,609],[0,1,1,1,0,0,0,0,0,"bass",1,0,2,0,54,608],[1,63,63,63,0,0,1,1,0,"bass",1,0,8,0,1,15],[1,63,63,63,0,0,1,0,0,"bass",1,0,8,0,1,15],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,0,196,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,0,197,0],[0,0,3,0,0,0,0,0,0,"harp",0,0,2,0,198,0],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,199,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,200,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,201,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,202,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,203,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,204,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,205,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,206,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,207,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,208,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,209,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,210,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,211,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,212,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,213,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,214,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,215,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,216,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,217,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,218,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,219,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,220,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,221,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,222,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,223,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,224,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,225,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,226,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,227,1],[0,0,3,0,0,0,0,0,0,"harp",0,0,-1,2,228,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,229,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,-1,2,230,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,231,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,232,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,233,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,234,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,235,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,236,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,237,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,238,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,239,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,240,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,241,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,242,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,243,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,244,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,245,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,246,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,247,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,248,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,249,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,250,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,251,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,252,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,253,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,254,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,255,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,256,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,257,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,258,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,259,1],[0,0,2,0,0,0,0,0,0,"harp",0,0,-1,2,260,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,261,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,-1,2,262,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,0,2,1,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,28,2,0,0],[0,0,1,0,0,0,0,0,0,"harp",0,0,29,2,263,0],[0,0,1,0,0,0,0,0,0,"harp",0,0,29,2,264,0],[0,0,1,0,0,0,0,0,0,"harp",0,0,30,2,264,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,31,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,0,27,0,1],[0,63,63,63,0,0,0,0,0,"chime",1,0,0,2,1,1],[1,63,63,63,0,0,1,0,0,"xylophone",1,0,2,0,1,15],[0,63,63,63,1,0,1,0,0,"basedrum",1,0,2,0,1,15],[1,63,63,63,0,0,0,0,1,"harp",1,0,2,18,1,1],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,2,1,1,15],[0,0,0,0,0,0,0,1,0,"harp",0,0,32,2,0,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,0,2,265,0],[0,0,1,0,0,0,0,0,0,"harp",1,0,0,2,266,0],[0,0,3,0,0,0,0,0,0,"harp",1,0,2,0,267,0],[0,0,1,0,0,0,0,1,0,"harp",1,0,2,0,268,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,2,0,268,0],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,33,0,1,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,34,0,1,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,35,0,1,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,36,0,1,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,37,0,1,15],[0,0,0,0,0,0,0,1,0,"basedrum",1,0,0,0,0,1],[0,0,0,0,0,0,0,0,0,"basedrum",1,0,0,0,0,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,2,2,269,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,2,2,269,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,8,2,270,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,8,2,270,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,18,2,271,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,18,2,271,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,17,2,272,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,17,2,272,0],[0,0,0,0,0,0,0,1,0,"hat",1,0,2,16,273,1],[0,0,0,0,0,0,0,0,0,"hat",1,0,2,16,273,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,38,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,2,274,0],[0,2,2,2,0,0,0,1,0,"harp",0,0,2,2,275,1],[0,2,2,2,0,0,0,0,0,"harp",0,0,2,2,275,0],[1,63,63,63,0,0,1,0,1,"bass",1,0,2,16,1,15],[0,0,2,0,0,0,0,0,0,"harp",1,0,2,3,276,0],[0,0,2,0,0,0,0,0,0,"harp",1,0,2,3,277,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,3,278,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,3,279,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,3,280,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,3,281,0],[0,0,1,0,0,0,0,0,0,"harp",1,0,2,3,282,0],[0,0,1,0,0,0,0,0,0,"harp",1,0,2,3,283,0],[0,1,1,1,1,0,0,0,1,"bass",1,0,2,16,284,704],[0,1,1,1,0,0,0,0,0,"basedrum",1,0,2,0,285,832],[0,0,51,0,0,0,0,0,0,"harp",1,0,2,18,286,0],[0,0,15,0,0,0,0,0,0,"harp",1,0,2,18,287,0],[0,0,2,0,0,0,0,0,0,"harp",1,0,2,18,288,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,18,289,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,18,290,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,18,291,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,18,292,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,18,293,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,18,294,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,2,2,295,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,2,2,295,0],[0,0,1,0,0,0,0,1,0,"harp",1,0,2,2,296,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,2,2,296,0],[0,1,1,1,0,0,0,1,0,"bass",1,0,39,16,297,1],[0,1,1,1,0,0,0,0,0,"bass",1,0,39,16,297,0],[0,1,1,1,0,0,0,1,0,"bass",1,0,40,16,297,1],[0,1,1,1,0,0,0,0,0,"bass",1,0,40,16,297,0],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,41,0,1,15],[1,63,63,63,0,0,1,0,0,"harp",1,0,0,24,1,15],[1,63,63,63,0,0,0,0,0,"harp",1,0,0,24,1,1],[0,61,61,63,0,0,0,0,1,"bass",1,0,2,0,298,0],[0,61,61,63,0,0,0,0,1,"bass",1,0,42,0,298,0],[1,63,63,63,1,0,1,0,0,"harp",1,0,2,0,1,15],[0,63,63,63,0,0,0,0,0,"harp",1,0,2,0,106,1],[1,63,63,63,0,0,1,0,1,"basedrum",1,0,2,3,1,15],[1,63,63,63,0,0,1,0,0,"harp",1,0,2,3,1,15],[0,0,1,0,0,0,0,1,0,"harp",0,0,2,2,299,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,2,2,299,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,8,2,300,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,8,2,300,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,18,2,301,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,18,2,301,0],[0,0,1,0,0,0,0,1,0,"harp",0,0,17,2,302,1],[0,0,1,0,0,0,0,0,0,"harp",0,0,17,2,302,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,43,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,44,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,45,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,46,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,47,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,48,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,49,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,50,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,51,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,52,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,53,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,54,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,55,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,56,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,57,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,58,2,303,0],[0,0,1,0,0,0,0,0,1,"harp",1,0,59,2,303,0],[0,0,0,0,0,0,0,1,0,"chime",0,0,2,2,304,1],[0,0,0,0,0,0,0,0,0,"chime",0,0,2,2,304,0],[0,0,0,0,0,0,0,1,0,"chime",0,0,2,2,305,1],[0,0,0,0,0,0,0,0,0,"chime",0,0,2,2,305,0],[0,0,0,0,0,0,0,1,0,"chime",0,0,2,2,306,1],[0,0,0,0,0,0,0,0,0,"chime",0,0,2,2,306,0],[0,0,0,0,0,0,0,1,0,"chime",0,0,2,2,307,1],[0,0,0,0,0,0,0,0,0,"chime",0,0,2,2,307,0],[0,0,1,0,0,0,0,1,0,"chime",0,0,2,2,308,1],[0,0,1,0,0,0,0,0,0,"chime",0,0,2,2,308,0],[0,0,2,0,0,0,0,1,0,"chime",0,0,2,2,309,1],[0,0,2,0,0,0,0,0,0,"chime",0,0,2,2,309,0],[1,63,63,63,0,0,1,0,0,"harp",1,0,0,2,1,15],[0,0,0,0,0,0,0,1,0,"harp",1,0,60,2,304,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,60,2,304,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,60,2,305,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,60,2,305,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,60,2,306,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,60,2,306,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,60,2,307,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,60,2,307,0],[0,0,1,0,0,0,0,1,0,"harp",1,0,60,2,308,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,60,2,308,0],[0,0,2,0,0,0,0,1,0,"harp",1,0,60,2,309,1],[0,0,2,0,0,0,0,0,0,"harp",1,0,60,2,309,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,310,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,310,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,311,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,311,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,312,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,312,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,313,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,313,0],[0,0,1,0,0,0,0,1,0,"harp",1,0,0,2,314,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,0,2,314,0],[0,0,2,0,0,0,0,1,0,"harp",1,0,0,2,315,1],[0,0,2,0,0,0,0,0,0,"harp",1,0,0,2,315,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,316,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,316,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,317,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,317,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,318,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,318,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,319,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,319,0],[0,0,1,0,0,0,0,1,0,"harp",1,0,0,2,320,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,0,2,320,0],[0,0,2,0,0,0,0,1,0,"harp",1,0,0,2,321,1],[0,0,2,0,0,0,0,0,0,"harp",1,0,0,2,321,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,322,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,322,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,323,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,323,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,324,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,324,0],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,325,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,325,0],[0,0,1,0,0,0,0,1,0,"harp",1,0,0,2,326,1],[0,0,1,0,0,0,0,0,0,"harp",1,0,0,2,326,0],[0,0,2,0,0,0,0,1,0,"harp",1,0,0,2,327,1],[0,0,2,0,0,0,0,0,0,"harp",1,0,0,2,327,0],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,2,16,1,15],[0,63,63,63,0,0,0,0,0,"hat",1,0,2,0,1,15],[0,0,0,0,0,0,0,0,0,"harp",0,0,0,0,0,1],[0,1,1,1,1,0,0,1,1,"harp",1,0,0,16,54,609],[0,1,1,1,1,0,0,0,1,"harp",1,0,0,16,54,608],[0,0,0,0,0,0,0,1,0,"harp",1,0,0,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",1,0,0,2,0,1],[1,63,63,63,0,0,1,0,0,"harp",1,0,0,16,1,15],[0,1,1,1,0,0,0,1,0,"harp",1,0,0,16,54,609],[0,1,1,1,0,0,0,0,0,"harp",1,0,0,16,54,609],[1,63,63,63,0,0,1,0,0,"trumpet",1,0,2,0,1,15],[1,63,63,63,0,0,1,0,0,"trumpet_exposed",1,0,2,0,1,15],[1,63,63,63,0,0,1,0,0,"trumpet_weathered",1,0,2,0,1,15],[1,63,63,63,0,0,1,0,0,"trumpet_oxidized",1,0,2,0,1,15],[0,6,6,6,0,0,0,1,0,"trumpet",1,0,2,0,29,209],[0,6,6,6,0,0,0,0,0,"trumpet",1,0,2,0,29,208],[0,22,22,22,0,0,0,1,0,"trumpet",1,0,2,0,30,225],[0,22,22,22,0,0,0,0,0,"trumpet",1,0,2,0,30,224],[0,38,38,38,0,0,0,1,0,"trumpet",1,0,2,0,31,241],[0,38,38,38,0,0,0,0,0,"trumpet",1,0,2,0,31,240],[0,2,2,2,0,0,0,1,0,"trumpet",1,0,2,0,32,257],[0,2,2,2,0,0,0,0,0,"trumpet",1,0,2,0,32,256],[0,2,2,2,0,0,0,1,0,"trumpet",1,0,2,0,33,273],[0,2,2,2,0,0,0,0,0,"trumpet",1,0,2,0,33,272],[0,5,5,5,0,0,0,1,0,"trumpet",1,0,2,0,34,289],[0,5,5,5,0,0,0,0,0,"trumpet",1,0,2,0,34,288],[0,21,21,21,0,0,0,1,0,"trumpet",1,0,2,0,35,305],[0,21,21,21,0,0,0,0,0,"trumpet",1,0,2,0,35,304],[0,37,37,37,0,0,0,1,0,"trumpet",1,0,2,0,36,321],[0,37,37,37,0,0,0,0,0,"trumpet",1,0,2,0,36,320],[0,1,1,1,0,0,0,1,0,"trumpet",1,0,2,0,37,337],[0,1,1,1,0,0,0,0,0,"trumpet",1,0,2,0,37,336],[0,1,1,1,0,0,0,1,0,"trumpet",1,0,2,0,38,353],[0,1,1,1,0,0,0,0,0,"trumpet",1,0,2,0,38,352],[0,10,10,10,0,0,0,1,0,"trumpet",1,0,2,0,39,369],[0,10,10,10,0,0,0,0,0,"trumpet",1,0,2,0,39,368],[0,42,42,42,0,0,0,1,0,"trumpet",1,0,2,0,40,385],[0,42,42,42,0,0,0,0,0,"trumpet",1,0,2,0,40,384],[0,26,26,26,0,0,0,1,0,"trumpet",1,0,2,0,41,401],[0,26,26,26,0,0,0,0,0,"trumpet",1,0,2,0,41,400],[0,2,2,2,0,0,0,1,0,"trumpet",1,0,2,0,42,417],[0,2,2,2,0,0,0,0,0,"trumpet",1,0,2,0,42,416],[0,2,2,2,0,0,0,1,0,"trumpet",1,0,2,0,43,433],[0,2,2,2,0,0,0,0,0,"trumpet",1,0,2,0,43,432],[0,9,9,9,0,0,0,1,0,"trumpet",1,0,2,0,44,449],[0,9,9,9,0,0,0,0,0,"trumpet",1,0,2,0,44,448],[0,41,41,41,0,0,0,1,0,"trumpet",1,0,2,0,45,465],[0,41,41,41,0,0,0,0,0,"trumpet",1,0,2,0,45,464],[0,25,25,25,0,0,0,1,0,"trumpet",1,0,2,0,46,481],[0,25,25,25,0,0,0,0,0,"trumpet",1,0,2,0,46,480],[0,1,1,1,0,0,0,1,0,"trumpet",1,0,2,0,47,497],[0,1,1,1,0,0,0,0,0,"trumpet",1,0,2,0,47,496],[0,1,1,1,0,0,0,1,0,"trumpet",1,0,2,0,48,513],[0,1,1,1,0,0,0,0,0,"trumpet",1,0,2,0,48,512],[0,18,18,18,0,0,0,1,0,"trumpet",1,0,2,0,49,529],[0,18,18,18,0,0,0,0,0,"trumpet",1,0,2,0,49,528],[0,17,17,17,0,0,0,1,0,"trumpet",1,0,2,0,50,545],[0,17,17,17,0,0,0,0,0,"trumpet",1,0,2,0,50,544],[0,34,34,34,0,0,0,1,0,"trumpet",1,0,2,0,51,561],[0,34,34,34,0,0,0,0,0,"trumpet",1,0,2,0,51,560],[0,33,33,33,0,0,0,1,0,"trumpet",1,0,2,0,52,577],[0,33,33,33,0,0,0,0,0,"trumpet",1,0,2,0,52,576],[0,6,6,6,0,0,0,1,0,"trumpet_exposed",1,0,2,0,29,209],[0,6,6,6,0,0,0,0,0,"trumpet_exposed",1,0,2,0,29,208],[0,22,22,22,0,0,0,1,0,"trumpet_exposed",1,0,2,0,30,225],[0,22,22,22,0,0,0,0,0,"trumpet_exposed",1,0,2,0,30,224],[0,38,38,38,0,0,0,1,0,"trumpet_exposed",1,0,2,0,31,241],[0,38,38,38,0,0,0,0,0,"trumpet_exposed",1,0,2,0,31,240],[0,2,2,2,0,0,0,1,0,"trumpet_exposed",1,0,2,0,32,257],[0,2,2,2,0,0,0,0,0,"trumpet_exposed",1,0,2,0,32,256],[0,2,2,2,0,0,0,1,0,"trumpet_exposed",1,0,2,0,33,273],[0,2,2,2,0,0,0,0,0,"trumpet_exposed",1,0,2,0,33,272],[0,5,5,5,0,0,0,1,0,"trumpet_exposed",1,0,2,0,34,289],[0,5,5,5,0,0,0,0,0,"trumpet_exposed",1,0,2,0,34,288],[0,21,21,21,0,0,0,1,0,"trumpet_exposed",1,0,2,0,35,305],[0,21,21,21,0,0,0,0,0,"trumpet_exposed",1,0,2,0,35,304],[0,37,37,37,0,0,0,1,0,"trumpet_exposed",1,0,2,0,36,321],[0,37,37,37,0,0,0,0,0,"trumpet_exposed",1,0,2,0,36,320],[0,1,1,1,0,0,0,1,0,"trumpet_exposed",1,0,2,0,37,337],[0,1,1,1,0,0,0,0,0,"trumpet_exposed",1,0,2,0,37,336],[0,1,1,1,0,0,0,1,0,"trumpet_exposed",1,0,2,0,38,353],[0,1,1,1,0,0,0,0,0,"trumpet_exposed",1,0,2,0,38,352],[0,10,10,10,0,0,0,1,0,"trumpet_exposed",1,0,2,0,39,369],[0,10,10,10,0,0,0,0,0,"trumpet_exposed",1,0,2,0,39,368],[0,42,42,42,0,0,0,1,0,"trumpet_exposed",1,0,2,0,40,385],[0,42,42,42,0,0,0,0,0,"trumpet_exposed",1,0,2,0,40,384],[0,26,26,26,0,0,0,1,0,"trumpet_exposed",1,0,2,0,41,401],[0,26,26,26,0,0,0,0,0,"trumpet_exposed",1,0,2,0,41,400],[0,2,2,2,0,0,0,1,0,"trumpet_exposed",1,0,2,0,42,417],[0,2,2,2,0,0,0,0,0,"trumpet_exposed",1,0,2,0,42,416],[0,2,2,2,0,0,0,1,0,"trumpet_exposed",1,0,2,0,43,433],[0,2,2,2,0,0,0,0,0,"trumpet_exposed",1,0,2,0,43,432],[0,9,9,9,0,0,0,1,0,"trumpet_exposed",1,0,2,0,44,449],[0,9,9,9,0,0,0,0,0,"trumpet_exposed",1,0,2,0,44,448],[0,41,41,41,0,0,0,1,0,"trumpet_exposed",1,0,2,0,45,465],[0,41,41,41,0,0,0,0,0,"trumpet_exposed",1,0,2,0,45,464],[0,25,25,25,0,0,0,1,0,"trumpet_exposed",1,0,2,0,46,481],[0,25,25,25,0,0,0,0,0,"trumpet_exposed",1,0,2,0,46,480],[0,1,1,1,0,0,0,1,0,"trumpet_exposed",1,0,2,0,47,497],[0,1,1,1,0,0,0,0,0,"trumpet_exposed",1,0,2,0,47,496],[0,1,1,1,0,0,0,1,0,"trumpet_exposed",1,0,2,0,48,513],[0,1,1,1,0,0,0,0,0,"trumpet_exposed",1,0,2,0,48,512],[0,18,18,18,0,0,0,1,0,"trumpet_exposed",1,0,2,0,49,529],[0,18,18,18,0,0,0,0,0,"trumpet_exposed",1,0,2,0,49,528],[0,17,17,17,0,0,0,1,0,"trumpet_exposed",1,0,2,0,50,545],[0,17,17,17,0,0,0,0,0,"trumpet_exposed",1,0,2,0,50,544],[0,34,34,34,0,0,0,1,0,"trumpet_exposed",1,0,2,0,51,561],[0,34,34,34,0,0,0,0,0,"trumpet_exposed",1,0,2,0,51,560],[0,33,33,33,0,0,0,1,0,"trumpet_exposed",1,0,2,0,52,577],[0,33,33,33,0,0,0,0,0,"trumpet_exposed",1,0,2,0,52,576],[0,6,6,6,0,0,0,1,0,"trumpet_weathered",1,0,2,0,29,209],[0,6,6,6,0,0,0,0,0,"trumpet_weathered",1,0,2,0,29,208],[0,22,22,22,0,0,0,1,0,"trumpet_weathered",1,0,2,0,30,225],[0,22,22,22,0,0,0,0,0,"trumpet_weathered",1,0,2,0,30,224],[0,38,38,38,0,0,0,1,0,"trumpet_weathered",1,0,2,0,31,241],[0,38,38,38,0,0,0,0,0,"trumpet_weathered",1,0,2,0,31,240],[0,2,2,2,0,0,0,1,0,"trumpet_weathered",1,0,2,0,32,257],[0,2,2,2,0,0,0,0,0,"trumpet_weathered",1,0,2,0,32,256],[0,2,2,2,0,0,0,1,0,"trumpet_weathered",1,0,2,0,33,273],[0,2,2,2,0,0,0,0,0,"trumpet_weathered",1,0,2,0,33,272],[0,5,5,5,0,0,0,1,0,"trumpet_weathered",1,0,2,0,34,289],[0,5,5,5,0,0,0,0,0,"trumpet_weathered",1,0,2,0,34,288],[0,21,21,21,0,0,0,1,0,"trumpet_weathered",1,0,2,0,35,305],[0,21,21,21,0,0,0,0,0,"trumpet_weathered",1,0,2,0,35,304],[0,37,37,37,0,0,0,1,0,"trumpet_weathered",1,0,2,0,36,321],[0,37,37,37,0,0,0,0,0,"trumpet_weathered",1,0,2,0,36,320],[0,1,1,1,0,0,0,1,0,"trumpet_weathered",1,0,2,0,37,337],[0,1,1,1,0,0,0,0,0,"trumpet_weathered",1,0,2,0,37,336],[0,1,1,1,0,0,0,1,0,"trumpet_weathered",1,0,2,0,38,353],[0,1,1,1,0,0,0,0,0,"trumpet_weathered",1,0,2,0,38,352],[0,10,10,10,0,0,0,1,0,"trumpet_weathered",1,0,2,0,39,369],[0,10,10,10,0,0,0,0,0,"trumpet_weathered",1,0,2,0,39,368],[0,42,42,42,0,0,0,1,0,"trumpet_weathered",1,0,2,0,40,385],[0,42,42,42,0,0,0,0,0,"trumpet_weathered",1,0,2,0,40,384],[0,26,26,26,0,0,0,1,0,"trumpet_weathered",1,0,2,0,41,401],[0,26,26,26,0,0,0,0,0,"trumpet_weathered",1,0,2,0,41,400],[0,2,2,2,0,0,0,1,0,"trumpet_weathered",1,0,2,0,42,417],[0,2,2,2,0,0,0,0,0,"trumpet_weathered",1,0,2,0,42,416],[0,2,2,2,0,0,0,1,0,"trumpet_weathered",1,0,2,0,43,433],[0,2,2,2,0,0,0,0,0,"trumpet_weathered",1,0,2,0,43,432],[0,9,9,9,0,0,0,1,0,"trumpet_weathered",1,0,2,0,44,449],[0,9,9,9,0,0,0,0,0,"trumpet_weathered",1,0,2,0,44,448],[0,41,41,41,0,0,0,1,0,"trumpet_weathered",1,0,2,0,45,465],[0,41,41,41,0,0,0,0,0,"trumpet_weathered",1,0,2,0,45,464],[0,25,25,25,0,0,0,1,0,"trumpet_weathered",1,0,2,0,46,481],[0,25,25,25,0,0,0,0,0,"trumpet_weathered",1,0,2,0,46,480],[0,1,1,1,0,0,0,1,0,"trumpet_weathered",1,0,2,0,47,497],[0,1,1,1,0,0,0,0,0,"trumpet_weathered",1,0,2,0,47,496],[0,1,1,1,0,0,0,1,0,"trumpet_weathered",1,0,2,0,48,513],[0,1,1,1,0,0,0,0,0,"trumpet_weathered",1,0,2,0,48,512],[0,18,18,18,0,0,0,1,0,"trumpet_weathered",1,0,2,0,49,529],[0,18,18,18,0,0,0,0,0,"trumpet_weathered",1,0,2,0,49,528],[0,17,17,17,0,0,0,1,0,"trumpet_weathered",1,0,2,0,50,545],[0,17,17,17,0,0,0,0,0,"trumpet_weathered",1,0,2,0,50,544],[0,34,34,34,0,0,0,1,0,"trumpet_weathered",1,0,2,0,51,561],[0,34,34,34,0,0,0,0,0,"trumpet_weathered",1,0,2,0,51,560],[0,33,33,33,0,0,0,1,0,"trumpet_weathered",1,0,2,0,52,577],[0,33,33,33,0,0,0,0,0,"trumpet_weathered",1,0,2,0,52,576],[0,6,6,6,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,29,209],[0,6,6,6,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,29,208],[0,22,22,22,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,30,225],[0,22,22,22,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,30,224],[0,38,38,38,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,31,241],[0,38,38,38,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,31,240],[0,2,2,2,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,32,257],[0,2,2,2,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,32,256],[0,2,2,2,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,33,273],[0,2,2,2,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,33,272],[0,5,5,5,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,34,289],[0,5,5,5,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,34,288],[0,21,21,21,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,35,305],[0,21,21,21,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,35,304],[0,37,37,37,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,36,321],[0,37,37,37,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,36,320],[0,1,1,1,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,37,337],[0,1,1,1,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,37,336],[0,1,1,1,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,38,353],[0,1,1,1,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,38,352],[0,10,10,10,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,39,369],[0,10,10,10,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,39,368],[0,42,42,42,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,40,385],[0,42,42,42,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,40,384],[0,26,26,26,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,41,401],[0,26,26,26,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,41,400],[0,2,2,2,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,42,417],[0,2,2,2,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,42,416],[0,2,2,2,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,43,433],[0,2,2,2,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,43,432],[0,9,9,9,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,44,449],[0,9,9,9,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,44,448],[0,41,41,41,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,45,465],[0,41,41,41,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,45,464],[0,25,25,25,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,46,481],[0,25,25,25,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,46,480],[0,1,1,1,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,47,497],[0,1,1,1,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,47,496],[0,1,1,1,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,48,513],[0,1,1,1,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,48,512],[0,18,18,18,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,49,529],[0,18,18,18,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,49,528],[0,17,17,17,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,50,545],[0,17,17,17,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,50,544],[0,34,34,34,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,51,561],[0,34,34,34,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,51,560],[0,33,33,33,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,52,577],[0,33,33,33,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,52,576],[0,2,2,2,0,0,0,1,0,"trumpet",1,0,2,0,53,593],[0,2,2,2,0,0,0,0,0,"trumpet",1,0,2,0,53,592],[0,1,1,1,0,0,0,1,0,"trumpet",1,0,2,0,54,609],[0,1,1,1,0,0,0,0,0,"trumpet",1,0,2,0,54,608],[1,63,63,63,0,0,1,1,0,"trumpet",1,0,8,0,1,15],[1,63,63,63,0,0,1,0,0,"trumpet",1,0,8,0,1,15],[0,2,2,2,0,0,0,1,0,"trumpet_exposed",1,0,2,0,53,593],[0,2,2,2,0,0,0,0,0,"trumpet_exposed",1,0,2,0,53,592],[0,1,1,1,0,0,0,1,0,"trumpet_exposed",1,0,2,0,54,609],[0,1,1,1,0,0,0,0,0,"trumpet_exposed",1,0,2,0,54,608],[1,63,63,63,0,0,1,1,0,"trumpet_exposed",1,0,8,0,1,15],[1,63,63,63,0,0,1,0,0,"trumpet_exposed",1,0,8,0,1,15],[0,2,2,2,0,0,0,1,0,"trumpet_weathered",1,0,2,0,53,593],[0,2,2,2,0,0,0,0,0,"trumpet_weathered",1,0,2,0,53,592],[0,1,1,1,0,0,0,1,0,"trumpet_weathered",1,0,2,0,54,609],[0,1,1,1,0,0,0,0,0,"trumpet_weathered",1,0,2,0,54,608],[1,63,63,63,0,0,1,1,0,"trumpet_weathered",1,0,8,0,1,15],[1,63,63,63,0,0,1,0,0,"trumpet_weathered",1,0,8,0,1,15],[0,2,2,2,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,53,593],[0,2,2,2,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,53,592],[0,1,1,1,0,0,0,1,0,"trumpet_oxidized",1,0,2,0,54,609],[0,1,1,1,0,0,0,0,0,"trumpet_oxidized",1,0,2,0,54,608],[1,63,63,63,0,0,1,1,0,"trumpet_oxidized",1,0,8,0,1,15],[1,63,63,63,0,0,1,0,0,"trumpet_oxidized",1,0,8,0,1,15],[0,63,63,63,0,0,0,1,0,"harp",1,0,2,0,1,0],[0,63,63,63,0,0,0,0,0,"harp",1,0,2,0,1,0],[0,63,63,63,0,0,1,0,1,"harp",1,0,2,0,1,15],[0,0,1,0,0,0,0,1,1,"harp",1,0,2,16,59,1],[0,0,1,0,0,0,0,0,1,"harp",1,0,2,16,59,0],[0,0,33,0,0,0,0,1,1,"harp",1,0,2,16,60,1],[0,0,33,0,0,0,0,0,1,"harp",1,0,2,16,60,0],[0,0,17,0,0,0,0,1,1,"harp",1,0,2,16,61,1],[0,0,17,0,0,0,0,0,1,"harp",1,0,2,16,61,0],[0,0,5,0,0,0,0,1,1,"harp",1,0,2,16,62,1],[0,0,5,0,0,0,0,0,1,"harp",1,0,2,16,62,0],[0,0,9,0,0,0,0,1,1,"harp",1,0,2,16,63,1],[0,0,9,0,0,0,0,0,1,"harp",1,0,2,16,63,0],[0,0,1,0,0,0,0,1,1,"harp",0,0,2,18,328,1],[0,0,1,0,0,0,0,0,1,"harp",0,0,2,18,328,0],[0,0,0,0,1,0,0,1,0,"harp",1,0,2,0,196,1],[0,0,0,0,1,0,0,0,0,"harp",1,0,2,0,196,0],[0,0,0,0,1,0,0,1,0,"harp",1,0,2,0,197,1],[0,0,0,0,1,0,0,0,0,"harp",1,0,2,0,197,0],[0,0,3,0,1,0,0,1,0,"harp",1,0,2,0,198,1],[0,0,3,0,1,0,0,0,0,"harp",1,0,2,0,198,0],[0,0,3,0,0,0,0,1,0,"chime",1,0,2,2,329,1],[0,0,3,0,0,0,0,0,0,"chime",1,0,2,2,329,0],[0,0,1,0,0,0,0,1,0,"chime",1,0,2,2,330,1],[0,0,1,0,0,0,0,0,0,"chime",1,0,2,2,330,0],[0,0,2,0,0,0,0,1,0,"chime",1,0,2,2,331,1],[0,0,2,0,0,0,0,0,0,"chime",1,0,2,2,331,0],[0,0,3,0,0,0,0,1,0,"chime",1,0,2,2,332,1],[0,0,3,0,0,0,0,0,0,"chime",1,0,2,2,332,0],[0,0,3,0,0,0,0,1,0,"chime",1,0,2,2,228,1],[0,0,3,0,0,0,0,0,0,"chime",1,0,2,2,228,0],[0,0,3,0,0,0,0,1,0,"chime",1,0,2,2,333,1],[0,0,3,0,0,0,0,0,0,"chime",1,0,2,2,333,0],[0,0,3,0,0,0,0,1,0,"basedrum",1,0,2,2,334,1],[0,0,3,0,0,0,0,0,0,"basedrum",1,0,2,2,334,0],[0,0,1,0,0,0,0,1,0,"basedrum",1,0,2,2,335,1],[0,0,1,0,0,0,0,0,0,"basedrum",1,0,2,2,335,0],[0,0,2,0,0,0,0,1,0,"basedrum",1,0,2,2,336,1],[0,0,2,0,0,0,0,0,0,"basedrum",1,0,2,2,336,0],[0,0,3,0,0,0,0,1,0,"basedrum",1,0,2,2,337,1],[0,0,3,0,0,0,0,0,0,"basedrum",1,0,2,2,337,0],[0,0,3,0,0,0,0,1,0,"basedrum",1,0,2,2,338,1],[0,0,3,0,0,0,0,0,0,"basedrum",1,0,2,2,338,0],[0,0,23,0,0,0,0,1,0,"basedrum",1,0,2,2,339,1],[0,0,23,0,0,0,0,0,0,"basedrum",1,0,2,2,339,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,61,2,0,0],[0,2,3,2,0,0,0,0,0,"harp",0,0,2,2,340,0],[0,1,1,1,0,0,0,0,0,"harp",0,0,2,2,195,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,8,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,18,2,0,0],[0,0,0,0,0,0,0,0,0,"harp",0,0,17,2,0,0],[0,0,0,0,0,0,0,1,0,"harp",0,0,2,2,341,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,2,341,0],[0,0,0,0,0,0,0,1,0,"harp",0,0,2,2,342,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,2,2,342,0],[0,0,0,0,0,0,0,1,0,"harp",0,0,62,2,0,1],[0,0,0,0,0,0,0,0,0,"harp",0,0,62,2,0,0],[1,63,63,63,0,0,1,0,0,"harp",1,0,2,0,74,15],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,63,0,1,15],[0,0,1,0,0,0,0,0,0,"harp",0,0,64,2,177,0],[0,0,1,0,0,0,0,0,0,"harp",0,0,65,2,177,0],[1,63,63,63,0,0,1,0,0,"basedrum",1,0,0,3,1,15],[0,0,3,0,0,0,0,1,1,"harp",1,0,0,18,156,1],[0,0,3,0,0,0,0,0,1,"harp",1,0,0,18,156,0],[0,0,3,0,0,0,0,1,1,"harp",1,0,2,18,156,1],[0,0,3,0,0,0,0,0,1,"harp",1,0,2,18,156,0],[1,63,63,63,0,0,1,0,1,"harp",1,0,2,16,1,15],[0,0,1,0,0,0,0,1,0,"snare",0,0,2,0,178,1],[0,0,1,0,0,0,0,0,0,"snare",0,0,2,0,178,0]],"lists":{"default":["equip_sulfur_cube","drop_item"],"chest":["equip_chest","drop_item"],"carved_pumpkin":["spawn_golem_from_carved_pumpkin","equip_sulfur_cube","equip"],"glowstone":["charge_respawn_anchor","equip_sulfur_cube","drop_item"],"equipment":["equip","drop_item"],"shulker_box":["place_block"],"tnt":["equip_sulfur_cube","spawn_tnt"],"minecart":["place_minecart","drop_item"],"boat":["place_boat","drop_item"],"flint_and_steel":["ignite"],"default_projectile":["shoot_projectile"],"empty_bucket":["fill_bucket","drop_item"],"filled_bucket":["empty_bucket","drop_item"],"bone_meal":["grow_plant"],"shears":["shear"],"glass_bottle":["fill_bottle","drop_item"],"potion":["convert_to_mud","drop_item"],"spawn_egg":["spawn_mob"],"thrown_potion":["shoot_projectile"],"fire_charge":["shoot_projectile"],"wind_charge":["shoot_projectile"],"wither_skeleton_skull":["spawn_wither_from_wither_skeleton_skull","equip"],"firework_rocket":["shoot_projectile"],"armor_stand":["place_armor_stand"],"honeycomb":["transform_block","drop_item"],"brush":["brush_armadillo"]},"loot":[[],[["cobblestone"]],[["."]],[["dirt"]],[["raw_gold"]],[["raw_iron"]],[["coal"]],[["string"]],[[".",2]],[["book",3]],[["redstone"]],[["diamond"]],[["wheat_seeds"]],[["snowball",4]],[["clay_ball",4]],[[".",6]],[[".",5]],[[".",4]],[[".",3]],[["cauldron"]],[["cocoa_beans"]],[["cocoa_beans",3]],[["emerald"]],[["obsidian",8]],[["flower_pot"],["*"]],[["carrot"]],[["potato"]],[["quartz"]],[["torchflower_seeds"]],[["pitcher_pod"]],[["pitcher_plant"]],[["beetroot_seeds"]],[["kelp"]],[["dead_tube_coral_block"]],[["dead_brain_coral_block"]],[["dead_bubble_coral_block"]],[["dead_fire_coral_block"]],[["dead_horn_coral_block"]],[["bamboo"]],[["charcoal",2]],[["soul_soil"]],[["netherrack"]],[["."],["bone_meal"]],[["candle"]],[["white_candle"]],[["orange_candle"]],[["magenta_candle"]],[["light_blue_candle"]],[["yellow_candle"]],[["lime_candle"]],[["pink_candle"]],[["gray_candle"]],[["light_gray_candle"]],[["cyan_candle"]],[["purple_candle"]],[["blue_candle"]],[["brown_candle"]],[["green_candle"]],[["red_candle"]],[["black_candle"]],[["amethyst_shard",2]],[["glow_berries"]],[["big_dripleaf"]],[["cobbled_deepslate"]],[["flower_pot"],["azalea"]],[["flower_pot"],["flowering_azalea"]]],"shapes":[[],[[0,0,0,16,16,16]],[[0,0,0,3,9,3],[13,0,0,16,9,3],[0,3,3,16,9,16],[3,3,0,13,9,3]],[[0,0,13,3,9,16],[13,0,13,16,9,16],[0,3,0,16,9,13],[3,3,13,13,9,16]],[[0,0,0,3,9,3],[0,0,13,3,9,16],[0,3,3,16,9,13],[3,3,0,16,9,3],[3,3,13,16,9,16]],[[13,0,0,16,9,3],[13,0,13,16,9,16],[0,3,0,13,9,16],[13,3,3,16,9,13]],[[0,0,0,16,4,16],[0,4,0,16,5,8]],[[0,0,0,16,4,16]],[[0,0,0,16,4,16],[0,4,8,16,5,16]],[[0,0,0,16,4,16],[0,4,0,8,5,16]],[[0,0,0,16,4,16],[8,4,0,16,5,16]],[[0,0,4,16,16,16]],[[0,0,0,12,16,16]],[[0,0,0,16,16,12]],[[4,0,0,16,16,16]],[[0,0,0,16,12,16]],[[0,4,0,16,16,16]],[[0,0,0,16,16,4],[6,6,4,10,10,16]],[[0,0,0,16,16,4],[6,6,4,10,10,20]],[[12,0,0,16,16,16],[0,6,6,12,10,10]],[[12,0,0,16,16,16],[-4,6,6,12,10,10]],[[0,0,12,16,16,16],[6,6,0,10,10,12]],[[0,0,12,16,16,16],[6,6,-4,10,10,12]],[[0,0,0,4,16,16],[4,6,6,16,10,10]],[[0,0,0,4,16,16],[4,6,6,20,10,10]],[[6,0,6,10,16,10],[0,12,0,6,16,16],[6,12,0,16,16,6],[6,12,10,16,16,16],[10,12,6,16,16,10]],[[6,-4,6,10,16,10],[0,12,0,6,16,16],[6,12,0,16,16,6],[6,12,10,16,16,16],[10,12,6,16,16,10]],[[0,0,0,16,4,16],[6,4,6,10,16,10]],[[0,0,0,16,4,16],[6,4,6,10,20,10]],[[0,0,0,16,16,8],[0,8,8,16,16,16]],[[0,0,0,8,16,16],[8,0,0,16,16,8],[8,8,8,16,16,16]],[[0,0,0,16,16,8],[8,0,8,16,16,16],[0,8,8,8,16,16]],[[0,0,0,8,16,8],[0,8,8,16,16,16],[8,8,0,16,16,8]],[[8,0,0,16,16,8],[0,8,0,8,16,16],[8,8,8,16,16,16]],[[0,0,0,16,8,16],[0,8,0,16,16,8]],[[0,0,0,16,8,16],[0,8,0,8,16,16],[8,8,0,16,16,8]],[[0,0,0,16,8,16],[0,8,0,16,16,8],[8,8,8,16,16,16]],[[0,0,0,16,8,16],[0,8,0,8,16,8]],[[0,0,0,16,8,16],[8,8,0,16,16,8]],[[0,0,8,16,16,16],[0,8,0,16,16,8]],[[0,0,8,16,16,16],[8,0,0,16,16,8],[0,8,0,8,16,8]],[[0,0,0,8,16,16],[8,0,8,16,16,16],[8,8,0,16,16,8]],[[8,0,8,16,16,16],[0,8,0,8,16,16],[8,8,0,16,16,8]],[[0,0,8,8,16,16],[0,8,0,16,16,8],[8,8,8,16,16,16]],[[0,0,0,16,8,16],[0,8,8,16,16,16]],[[0,0,0,16,8,16],[0,8,8,16,16,16],[8,8,0,16,16,8]],[[0,0,0,16,8,16],[0,8,0,8,16,16],[8,8,8,16,16,16]],[[0,0,0,16,8,16],[8,8,8,16,16,16]],[[0,0,0,16,8,16],[0,8,8,8,16,16]],[[0,0,0,8,16,16],[8,8,0,16,16,16]],[[0,0,0,16,8,16],[0,8,0,8,16,16]],[[8,0,0,16,16,16],[0,8,0,8,16,16]],[[0,0,0,16,8,16],[8,8,0,16,16,16]],[[0,8,0,16,16,16]],[[0,0,0,16,8,16]],[[0,0,11,16,4,16],[0,4,13,16,16,16],[0,12,11,16,16,13]],[[0,0,0,16,4,5],[0,4,0,16,16,3],[0,12,3,16,16,5]],[[11,0,0,16,4,16],[13,4,0,16,16,16],[11,12,0,13,16,16]],[[0,0,0,5,4,16],[0,4,0,3,16,16],[3,12,0,5,16,16]],[[1,0,1,15,14,15]],[[1,0,1,16,14,15]],[[0,0,1,15,14,15]],[[1,0,0,15,14,15]],[[1,0,1,15,14,16]],[[0,0,0,16,15,16]],[[0,0,0,3,16,16]],[[0,0,13,16,16,16]],[[13,0,0,16,16,16]],[[0,0,0,16,16,3]],[[0,14,6,16,16,10]],[[6,14,0,10,16,16]],[[0,0,0,16,2,16]],[[0,0,0,16,6,16]],[[0,0,0,16,10,16]],[[0,0,0,16,14,16]],[[4,0,4,12,24,12]],[[0,0,5,12,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12]],[[0,0,5,11,24,11]],[[4,0,4,12,24,12],[5,0,12,11,24,16]],[[0,0,5,12,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12],[5,0,12,11,24,16]],[[5,0,5,11,24,16]],[[0,0,5,11,24,11],[5,0,11,11,24,16]],[[4,0,4,12,24,12],[5,0,0,11,24,4]],[[0,0,5,12,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12],[5,0,0,11,24,4]],[[5,0,0,11,24,11]],[[0,0,5,11,24,11],[5,0,0,11,24,5]],[[4,0,4,12,24,12],[5,0,0,11,24,4],[5,0,12,11,24,16]],[[0,0,5,12,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12],[5,0,0,11,24,4],[5,0,12,11,24,16]],[[5,0,0,11,24,16]],[[0,0,5,11,24,11],[5,0,0,11,24,5],[5,0,11,11,24,16]],[[4,0,4,12,24,12],[12,0,5,16,24,11]],[[0,0,5,16,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12]],[[5,0,5,16,24,11]],[[0,0,5,16,24,11]],[[4,0,4,12,24,12],[5,0,12,11,24,16],[12,0,5,16,24,11]],[[0,0,5,16,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12],[5,0,12,11,24,16]],[[5,0,5,11,24,16],[11,0,5,16,24,11]],[[0,0,5,16,24,11],[5,0,11,11,24,16]],[[4,0,4,12,24,12],[5,0,0,11,24,4],[12,0,5,16,24,11]],[[0,0,5,16,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12],[5,0,0,11,24,4]],[[5,0,0,11,24,11],[11,0,5,16,24,11]],[[0,0,5,16,24,11],[5,0,0,11,24,5]],[[4,0,4,12,24,12],[5,0,0,11,24,4],[5,0,12,11,24,16],[12,0,5,16,24,11]],[[0,0,5,16,24,11],[4,0,4,12,24,5],[4,0,11,12,24,12],[5,0,0,11,24,4],[5,0,12,11,24,16]],[[5,0,0,11,24,16],[11,0,5,16,24,11]],[[0,0,5,16,24,11],[5,0,0,11,24,5],[5,0,11,11,24,16]],[[1,0,1,15,15,15]],[[0,0,6,16,24,10],[6,0,0,10,24,6],[6,0,10,10,24,16]],[[6,0,0,10,24,16],[10,0,6,16,24,10]],[[0,0,6,16,24,10],[6,0,0,10,24,6]],[[6,0,0,10,24,10],[10,0,6,16,24,10]],[[0,0,6,16,24,10],[6,0,10,10,24,16]],[[6,0,6,10,24,16],[10,0,6,16,24,10]],[[0,0,6,16,24,10]],[[6,0,6,16,24,10]],[[0,0,6,10,24,10],[6,0,0,10,24,6],[6,0,10,10,24,16]],[[6,0,0,10,24,16]],[[0,0,6,10,24,10],[6,0,0,10,24,6]],[[6,0,0,10,24,10]],[[0,0,6,10,24,10],[6,0,10,10,24,16]],[[6,0,6,10,24,16]],[[0,0,6,10,24,10]],[[6,0,6,10,24,10]],[[1,0,1,15,8,15]],[[3,0,1,15,8,15]],[[5,0,1,15,8,15]],[[7,0,1,15,8,15]],[[9,0,1,15,8,15]],[[11,0,1,15,8,15]],[[13,0,1,15,8,15]],[[0,13,0,16,16,16]],[[0,0,0,16,3,16]],[[0,0,7,16,16,9],[7,0,0,9,16,7],[7,0,9,9,16,16]],[[7,0,0,9,16,16],[9,0,7,16,16,9]],[[0,0,7,16,16,9],[7,0,0,9,16,7]],[[7,0,0,9,16,9],[9,0,7,16,16,9]],[[0,0,7,16,16,9],[7,0,9,9,16,16]],[[7,0,7,9,16,16],[9,0,7,16,16,9]],[[0,0,7,16,16,9]],[[7,0,7,16,16,9]],[[0,0,7,9,16,9],[7,0,0,9,16,7],[7,0,9,9,16,16]],[[7,0,0,9,16,16]],[[0,0,7,9,16,9],[7,0,0,9,16,7]],[[7,0,0,9,16,9]],[[0,0,7,9,16,9],[7,0,9,9,16,16]],[[7,0,7,9,16,16]],[[0,0,7,9,16,9]],[[7,0,7,9,16,9]],[[0,6.5,6.5,16,9.5,9.5]],[[6.5,0,6.5,9.5,16,9.5]],[[6.5,6.5,0,9.5,9.5,16]],[[1,0,1,15,1.5,15]],[[1,0,1,15,2,15],[7,2,7,9,14,9]],[[0,0,0,2,16,4],[0,0,12,2,16,16],[2,0,0,4,16,2],[2,0,14,4,16,16],[12,0,0,16,16,2],[12,0,14,16,16,16],[14,0,2,16,16,4],[14,0,12,16,16,14],[0,3,4,16,4,12],[2,3,2,14,4,4],[2,3,12,14,4,14],[4,3,0,12,16,2],[4,3,14,12,16,16],[0,4,4,2,16,12],[14,4,4,16,16,12]],[[0,0,0,16,13,16],[4,13,4,12,16,12]],[[0,0,0,16,13,16]],[[1,0,1,15,16,15]],[[6,7,1,10,12,5]],[[6,7,11,10,12,15]],[[1,7,6,5,12,10]],[[11,7,6,15,12,10]],[[5,5,1,11,12,7]],[[5,5,9,11,12,15]],[[1,5,5,7,12,11]],[[9,5,5,15,12,11]],[[4,3,1,12,12,9]],[[4,3,7,12,12,15]],[[1,3,4,9,12,12]],[[7,3,4,15,12,12]],[[5,8,12,11,11,16],[3,9,9,5,11,16],[5,9,9,13,11,12],[11,9,12,13,11,16]],[[5,8,0,11,11,4],[3,9,0,5,11,7],[5,9,4,13,11,7],[11,9,0,13,11,4]],[[12,8,5,16,11,11],[9,9,3,12,11,13],[12,9,3,16,11,5],[12,9,11,16,11,13]],[[0,8,5,4,11,11],[0,9,3,7,11,5],[0,9,11,7,11,13],[4,9,5,7,11,11]],[[4,6,10,12,11,16],[1,8,6,4,11,16],[4,8,6,15,11,10],[12,8,10,15,11,16]],[[4,6,0,12,11,6],[1,8,0,4,11,10],[4,8,6,15,11,10],[12,8,0,15,11,6]],[[10,6,4,16,11,12],[6,8,1,10,11,15],[10,8,1,16,11,4],[10,8,12,16,11,15]],[[0,6,4,6,11,12],[0,8,1,10,11,4],[0,8,12,10,11,15],[6,8,4,10,11,12]],[[5,0,5,11,6,11]],[[4,0,4,12,8,12]],[[4,4,8,12,12,16]],[[4,4,0,12,12,8]],[[8,4,4,16,12,12]],[[0,4,4,8,12,12]],[[3,0,3,13,8,13]],[[3,4,8,13,12,16]],[[3,4,0,13,12,8]],[[8,4,3,16,12,13]],[[0,4,3,8,12,13]],[[2,0,2,14,4,14],[4,4,3,12,5,13],[6,5,4,10,16,12],[3,10,0,6,16,16],[6,10,0,13,16,4],[6,10,12,13,16,16],[10,10,4,13,16,12]],[[2,0,2,14,4,14],[3,4,4,13,5,12],[4,5,6,12,16,10],[0,10,3,4,16,13],[4,10,3,16,16,6],[4,10,10,16,16,13],[12,10,6,16,16,10]],[[6,0,6,10,11,10],[4,4,4,6,11,12],[6,4,4,12,11,6],[6,4,10,12,11,12],[10,4,6,12,11,10],[0,10,0,4,11,16],[4,10,0,16,11,4],[4,10,12,16,11,16],[12,10,4,16,11,12],[0,11,0,2,16,16],[2,11,0,16,16,2],[2,11,14,16,16,16],[14,11,2,16,16,14]],[[4,4,4,12,11,12],[6,4,0,10,8,4],[0,10,0,4,11,16],[4,10,0,16,11,4],[4,10,12,16,11,16],[12,10,4,16,11,12],[0,11,0,2,16,16],[2,11,0,16,16,2],[2,11,14,16,16,16],[14,11,2,16,16,14]],[[4,4,4,12,11,12],[6,4,12,10,8,16],[0,10,0,4,11,16],[4,10,0,16,11,4],[4,10,12,16,11,16],[12,10,4,16,11,12],[0,11,0,2,16,16],[2,11,0,16,16,2],[2,11,14,16,16,16],[14,11,2,16,16,14]],[[0,4,6,12,8,10],[4,4,4,12,11,6],[4,4,10,12,11,12],[4,8,6,12,11,10],[0,10,0,4,11,16],[4,10,0,16,11,4],[4,10,12,16,11,16],[12,10,4,16,11,12],[0,11,0,2,16,16],[2,11,0,16,16,2],[2,11,14,16,16,16],[14,11,2,16,16,14]],[[4,4,4,12,11,12],[12,4,6,16,8,10],[0,10,0,4,11,16],[4,10,0,16,11,4],[4,10,12,16,11,16],[12,10,4,16,11,12],[0,11,0,2,16,16],[2,11,0,16,16,2],[2,11,14,16,16,16],[14,11,2,16,16,14]],[[0,0,0,16,1,16]],[[6,6,0,10,10,16]],[[0,6,6,16,10,10]],[[6,0,6,10,16,10]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[3,3,0,13,13,3],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[3,3,0,13,13,3],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[3,3,0,13,13,3],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[3,3,0,13,13,3],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[3,3,0,13,13,3],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[3,3,13,13,13,16],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[13,3,3,16,13,13]],[[3,0,3,13,13,13],[13,3,3,16,13,13]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16]],[[3,0,3,13,16,13],[3,3,0,13,13,3],[3,3,13,13,13,16]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16]],[[3,0,3,13,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[3,3,0,13,13,3]],[[3,0,3,13,16,13],[3,3,0,13,13,3]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[3,3,0,13,13,3]],[[3,0,3,13,13,13],[3,3,0,13,13,3]],[[3,0,3,13,16,13],[0,3,3,3,13,13],[3,3,13,13,13,16]],[[3,0,3,13,16,13],[3,3,13,13,13,16]],[[3,0,3,13,13,13],[0,3,3,3,13,13],[3,3,13,13,13,16]],[[3,0,3,13,13,13],[3,3,13,13,13,16]],[[3,0,3,13,16,13],[0,3,3,3,13,13]],[[3,0,3,13,16,13]],[[3,0,3,13,13,13],[0,3,3,3,13,13]],[[3,0,3,13,13,13]],[[0,3,3,16,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16],[3,13,3,13,16,13]],[[3,3,0,13,13,16],[13,3,3,16,13,13],[3,13,3,13,16,13]],[[0,3,3,16,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16]],[[3,3,0,13,13,16],[13,3,3,16,13,13]],[[0,3,3,16,13,13],[3,3,0,13,13,3],[3,13,3,13,16,13]],[[3,3,0,13,13,13],[13,3,3,16,13,13],[3,13,3,13,16,13]],[[0,3,3,16,13,13],[3,3,0,13,13,3]],[[3,3,0,13,13,13],[13,3,3,16,13,13]],[[0,3,3,16,13,13],[3,3,13,13,13,16],[3,13,3,13,16,13]],[[3,3,3,13,13,16],[13,3,3,16,13,13],[3,13,3,13,16,13]],[[0,3,3,16,13,13],[3,3,13,13,13,16]],[[3,3,3,13,13,16],[13,3,3,16,13,13]],[[0,3,3,16,13,13],[3,13,3,13,16,13]],[[3,3,3,16,13,13],[3,13,3,13,16,13]],[[0,3,3,16,13,13]],[[3,3,3,16,13,13]],[[0,3,3,13,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16],[3,13,3,13,16,13]],[[3,3,0,13,13,16],[3,13,3,13,16,13]],[[0,3,3,13,13,13],[3,3,0,13,13,3],[3,3,13,13,13,16]],[[3,3,0,13,13,16]],[[0,3,3,13,13,13],[3,3,0,13,13,3],[3,13,3,13,16,13]],[[3,3,0,13,13,13],[3,13,3,13,16,13]],[[0,3,3,13,13,13],[3,3,0,13,13,3]],[[3,3,0,13,13,13]],[[0,3,3,13,13,13],[3,3,13,13,13,16],[3,13,3,13,16,13]],[[3,3,3,13,13,16],[3,13,3,13,16,13]],[[0,3,3,13,13,13],[3,3,13,13,13,16]],[[3,3,3,13,13,16]],[[0,3,3,13,13,13],[3,13,3,13,16,13]],[[3,3,3,13,16,13]],[[0,3,3,13,13,13]],[[3,3,3,13,13,13]],[[5,-1,5,11,3,11]],[[3,-1,3,13,5,13]],[[3,0,3,12,7,12]],[[1,0,1,15,7,15]],[[1,0,2,15,16,14]],[[3,0,3,13,10,13]],[[6,0,6,10,6,10]],[[3,0,3,13,6,13]],[[2,0,2,14,6,14]],[[2,0,2,14,7,14]],[[5,5,5,11,11,11]],[[2.5,0,2.5,5.5,16,5.5]],[[0,0,0,2,16,2],[0,0,14,2,16,16],[14,0,0,16,16,2],[14,0,14,16,16,16],[0,14,2,16,16,14],[2,14,0,14,16,2],[2,14,14,14,16,16]],[[2,0,6,4,13,10],[12,0,6,14,13,10],[4,4,2,12,16,14],[2,7,5,4,13,6],[2,7,10,4,13,11],[12,7,5,14,13,6],[12,7,10,14,13,11]],[[6,0,2,10,13,4],[6,0,12,10,13,14],[2,4,4,14,16,12],[5,7,2,6,13,4],[5,7,12,6,13,14],[10,7,2,11,13,4],[10,7,12,11,13,14]],[[4,2,0,12,14,12],[2,5,3,4,11,9],[12,5,3,14,11,9],[2,6,9,4,10,16],[12,6,9,14,10,16]],[[4,2,4,12,14,16],[2,5,7,4,11,13],[12,5,7,14,11,13],[2,6,0,4,10,7],[12,6,0,14,10,7]],[[0,2,4,12,14,12],[3,5,2,9,11,4],[3,5,12,9,11,14],[9,6,2,16,10,4],[9,6,12,16,10,14]],[[4,2,4,16,14,12],[7,5,2,13,11,4],[7,5,12,13,11,14],[0,6,2,7,10,4],[0,6,12,7,10,14]],[[4,0,2,12,12,14],[2,3,5,4,9,11],[12,3,5,14,9,11],[2,9,6,4,16,10],[12,9,6,14,16,10]],[[2,0,4,14,12,12],[5,3,2,11,9,4],[5,3,12,11,9,14],[6,9,2,10,16,4],[6,9,12,10,16,14]],[[0,0,0,16,2,16],[4,2,4,12,14,12]],[[0,0,0,16,9,16]],[[0,0,4,16,16,12]],[[4,0,0,12,16,16]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[7,13,7,9,16,9]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[7,13,0,9,15,13]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[7,13,3,9,15,16]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[0,13,7,13,15,9]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[3,13,7,16,15,9]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[7,13,0,9,15,16]],[[4,4,4,12,6,12],[5,6,5,11,13,11],[0,13,7,16,15,9]],[[5,1,5,11,8,11],[6,8,6,10,10,10]],[[5,0,5,11,7,11],[6,7,6,10,9,10]],[[0,0,0,16,7,16]],[[0,0,0,16,2,16],[0,2,0,2,16,16],[2,2,0,16,16,2],[2,2,14,16,16,16],[14,2,2,16,16,14]],[[7,0,7,9,6,9]],[[5,0,6,11,6,9]],[[5,0,6,10,6,11]],[[5,0,5,11,6,10]],[[1,0,1,15,8,15],[7,8,7,9,14,9]],[[3,3,9,13,13,16]],[[0,3,3,7,13,13]],[[3,3,0,13,13,7]],[[9,3,3,16,13,13]],[[3,0,3,13,7,13]],[[3,9,3,13,16,13]],[[3,3,11,13,13,16]],[[0,3,3,5,13,13]],[[3,3,0,13,13,5]],[[11,3,3,16,13,13]],[[3,0,3,13,5,13]],[[3,11,3,13,16,13]],[[3,3,12,13,13,16]],[[0,3,3,4,13,13]],[[3,3,0,13,13,4]],[[12,3,3,16,13,13]],[[3,0,3,13,4,13]],[[3,12,3,13,16,13]],[[4,4,13,12,12,16]],[[0,4,4,3,12,12]],[[4,4,0,12,12,3]],[[13,4,4,16,12,12]],[[4,0,4,12,3,12]],[[4,13,4,12,16,12]],[[3,0,3,13,14,13]],[[5,0,5,11,16,11]],[[5,0,5,11,11,11]],[[5,5,5,11,16,11]],[[4,0,4,12,16,12]],[[2,0,2,14,16,14]],[[3,0,3,9,16,9]],[[3,0,3,9,11,9]],[[3,5,3,9,16,9]],[[2,0,2,10,16,10]],[[1,0,1,11,16,11]],[[0,0,0,12,16,12]],[[6,0,6,10,16,10],[0,8,0,6,16,16],[6,8,0,16,16,6],[6,8,10,16,16,16],[10,8,6,16,16,10]],[[0,11,0,16,15,16]],[[0,11,0,16,13,16]]],"veils":[null,[[[0,4,16,16]],[[0,4,16,16]],[],[[0,0,16,16]],[[4,0,16,16]],[[4,0,16,16]]],[[[0,0,12,16]],[[0,0,12,16]],[[0,0,12,16]],[[0,0,12,16]],[[0,0,16,16]],[]],[[[0,0,16,12]],[[0,0,16,12]],[[0,0,16,16]],[],[[0,0,12,16]],[[0,0,12,16]]],[[[4,0,16,16]],[[4,0,16,16]],[[4,0,16,16]],[[4,0,16,16]],[],[[0,0,16,16]]],[[[0,0,16,16]],[],[[0,0,16,12]],[[0,0,16,12]],[[0,0,16,12]],[[0,0,16,12]]],[[],[[0,0,16,16]],[[0,4,16,16]],[[0,4,16,16]],[[0,4,16,16]],[[0,4,16,16]]],[[[0,0,16,4]],[[0,0,16,4]],[[0,0,16,16]],[[6,6,10,10]],[[0,0,4,16]],[[0,0,4,16]]],[[[12,0,16,16]],[[12,0,16,16]],[[12,0,16,16]],[[12,0,16,16]],[[6,6,10,10]],[[0,0,16,16]]],[[[0,12,16,16]],[[0,12,16,16]],[[6,6,10,10]],[[0,0,16,16]],[[12,0,16,16]],[[12,0,16,16]]],[[[0,0,4,16]],[[0,0,4,16]],[[0,0,4,16]],[[0,0,4,16]],[[0,0,16,16]],[[6,6,10,10]]],[[[6,6,10,10]],[[0,0,16,16]],[[0,12,16,16]],[[0,12,16,16]],[[0,12,16,16]],[[0,12,16,16]]],[[[0,0,16,16]],[[6,6,10,10]],[[0,0,16,4]],[[0,0,16,4]],[[0,0,16,4]],[[0,0,16,4]]],[[[0,0,16,8]],[[0,0,16,16]],[[0,0,16,16]],[[0,8,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,8,16],[8,8,16,16]]],[[[0,0,8,16],[8,0,16,8]],[[0,0,16,16]],[[0,0,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,16,16]],[[0,0,8,16],[8,8,16,16]]],[[[0,0,16,8],[8,8,16,16]],[[0,0,16,16]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,16,16]]],[[[0,0,8,8]],[[0,0,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,8,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,8,16,16]]],[[[8,0,16,8]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]],[[0,8,16,16]],[[0,8,16,16]],[[0,0,8,16],[8,8,16,16]]],[[[0,0,16,16]],[[0,0,16,8]],[[0,0,16,16]],[[0,0,16,8]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,8],[0,8,8,16]]],[[[0,0,16,16]],[[0,0,8,16],[8,0,16,8]],[[0,0,16,16]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,16]],[[0,0,16,8],[0,8,8,16]]],[[[0,0,16,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,16]]],[[[0,0,16,16]],[[0,0,8,8]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,8]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,8]]],[[[0,0,16,16]],[[8,0,16,8]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8]],[[0,0,16,8]],[[0,0,16,8],[0,8,8,16]]],[[[0,8,16,16]],[[0,0,16,16]],[[0,8,16,16]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]],[[8,0,16,16],[0,8,8,16]]],[[[0,8,16,16],[8,0,16,8]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]],[[0,0,16,16]]],[[[0,0,8,16],[8,8,16,16]],[[0,0,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,16,16]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]]],[[[8,8,16,16]],[[0,0,16,16]],[[0,8,16,16]],[[8,0,16,16],[0,8,8,16]],[[0,8,16,16]],[[8,0,16,16],[0,8,8,16]]],[[[0,8,8,16]],[[0,0,16,16]],[[0,8,16,16]],[[0,0,8,16],[8,8,16,16]],[[8,0,16,16],[0,8,8,16]],[[0,8,16,16]]],[[[0,0,16,16]],[[0,8,16,16]],[[0,0,16,8]],[[0,0,16,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8],[8,8,16,16]]],[[[0,0,16,16]],[[0,8,16,16],[8,0,16,8]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,16]]],[[[0,0,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,16]],[[0,0,16,16]],[[0,0,16,8],[8,8,16,16]]],[[[0,0,16,16]],[[8,8,16,16]],[[0,0,16,8]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8]],[[0,0,16,8],[8,8,16,16]]],[[[0,0,16,16]],[[0,8,8,16]],[[0,0,16,8]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8]]],[[[0,0,8,16]],[[0,0,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,8,16],[8,8,16,16]],[[0,0,16,16]],[[0,8,16,16]]],[[[0,0,16,16]],[[0,0,8,16]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,8],[0,8,8,16]],[[0,0,16,16]],[[0,0,16,8]]],[[[8,0,16,16]],[[0,0,16,16]],[[8,0,16,16],[0,8,8,16]],[[8,0,16,16],[0,8,8,16]],[[0,8,16,16]],[[0,0,16,16]]],[[[0,0,16,16]],[[8,0,16,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8],[8,8,16,16]],[[0,0,16,8]],[[0,0,16,16]]],[[],[[0,0,16,16]],[[0,8,16,16]],[[0,8,16,16]],[[0,8,16,16]],[[0,8,16,16]]],[[[0,0,16,16]],[],[[0,0,16,8]],[[0,0,16,8]],[[0,0,16,8]],[[0,0,16,8]]],[[[0,11,16,16]],[[0,11,16,16]],[],[[0,0,16,16]],[[11,0,16,4],[13,4,16,16],[11,12,13,16]],[[11,0,16,4],[13,4,16,16],[11,12,13,16]]],[[[0,0,16,5]],[[0,0,16,5]],[[0,0,16,16]],[],[[0,0,5,4],[0,4,3,16],[3,12,5,16]],[[0,0,5,4],[0,4,3,16],[3,12,5,16]]],[[[11,0,16,16]],[[11,0,16,16]],[[11,0,16,4],[13,4,16,16],[11,12,13,16]],[[11,0,16,4],[13,4,16,16],[11,12,13,16]],[],[[0,0,16,16]]],[[[0,0,5,16]],[[0,0,5,16]],[[0,0,5,4],[0,4,3,16],[3,12,5,16]],[[0,0,5,4],[0,4,3,16],[3,12,5,16]],[[0,0,16,16]],[]],[[[0,0,16,16]],[],[[0,0,16,15]],[[0,0,16,15]],[[0,0,16,15]],[[0,0,16,15]]],[[[0,0,16,16]],[],[[0,0,16,2]],[[0,0,16,2]],[[0,0,16,2]],[[0,0,16,2]]],[[[0,0,16,16]],[],[[0,0,16,4]],[[0,0,16,4]],[[0,0,16,4]],[[0,0,16,4]]],[[[0,0,16,16]],[],[[0,0,16,6]],[[0,0,16,6]],[[0,0,16,6]],[[0,0,16,6]]],[[[0,0,16,16]],[],[[0,0,16,10]],[[0,0,16,10]],[[0,0,16,10]],[[0,0,16,10]]],[[[0,0,16,16]],[],[[0,0,16,14]],[[0,0,16,14]],[[0,0,16,14]],[[0,0,16,14]]],[[[0,0,16,16]],[[0,0,16,16]],[[0,0,16,16]],[[0,0,16,16]],[[0,0,16,16]],[[0,0,16,16]]],[[[0,0,16,16]],[[4,4,12,12]],[[0,0,16,13]],[[0,0,16,13]],[[0,0,16,13]],[[0,0,16,13]]],[[[0,0,16,16]],[],[[0,0,16,13]],[[0,0,16,13]],[[0,0,16,13]],[[0,0,16,13]]],[[[0,0,16,16]],[],[[0,0,16,9]],[[0,0,16,9]],[[0,0,16,9]],[[0,0,16,9]]]],"items":{"wall_post_override":["brown_mushroom","red_mushroom","torch","oak_sign","spruce_sign","birch_sign","acacia_sign","cherry_sign","jungle_sign","dark_oak_sign","pale_oak_sign","mangrove_sign","poplar_sign","bamboo_sign","oak_wall_sign","spruce_wall_sign","birch_wall_sign","acacia_wall_sign","cherry_wall_sign","jungle_wall_sign","dark_oak_wall_sign","pale_oak_wall_sign","mangrove_wall_sign","poplar_wall_sign","bamboo_wall_sign","stone_pressure_plate","oak_pressure_plate","spruce_pressure_plate","birch_pressure_plate","jungle_pressure_plate","acacia_pressure_plate","cherry_pressure_plate","dark_oak_pressure_plate","pale_oak_pressure_plate","mangrove_pressure_plate","poplar_pressure_plate","bamboo_pressure_plate","redstone_torch","cactus_flower","soul_torch","copper_torch","tripwire","light_weighted_pressure_plate","heavy_weighted_pressure_plate","white_banner","orange_banner","magenta_banner","light_blue_banner","yellow_banner","lime_banner","pink_banner","gray_banner","light_gray_banner","cyan_banner","purple_banner","blue_banner","brown_banner","green_banner","red_banner","black_banner","white_wall_banner","orange_wall_banner","magenta_wall_banner","light_blue_wall_banner","yellow_wall_banner","lime_wall_banner","pink_wall_banner","gray_wall_banner","light_gray_wall_banner","cyan_wall_banner","purple_wall_banner","blue_wall_banner","brown_wall_banner","green_wall_banner","red_wall_banner","black_wall_banner","crimson_pressure_plate","warped_pressure_plate","crimson_sign","warped_sign","crimson_wall_sign","warped_wall_sign","polished_blackstone_pressure_plate"],"wooden_shelves":["acacia_shelf","bamboo_shelf","birch_shelf","cherry_shelf","crimson_shelf","dark_oak_shelf","jungle_shelf","mangrove_shelf","oak_shelf","pale_oak_shelf","poplar_shelf","spruce_shelf","warped_shelf"],"jukebox_containers":["chest","trapped_chest","copper_chest","exposed_copper_chest","weathered_copper_chest","oxidized_copper_chest","waxed_copper_chest","waxed_exposed_copper_chest","waxed_weathered_copper_chest","waxed_oxidized_copper_chest"],"friction":{"ice":"0.98","slime_block":"0.8","packed_ice":"0.98","frosted_ice":"0.98","brittle_ice":"0.98","blue_ice":"0.989"},"does_not_block_hoppers":["bee_nest","beehive"],"wall_side_shape_override":["honey_block"],"brewing_reagents":["stone","cobweb","redstone","slime_block","phantom_membrane","turtle_helmet","gunpowder","ice_ball","glowstone_dust","pufferfish","sugar","ghast_tear","nether_wart","spider_eye","fermented_spider_eye","blaze_powder","magma_cream","glistering_melon_slice","breeze_rod","golden_carrot","rabbit_foot","dragon_breath"],"cooking_fuel":["oak_planks","spruce_planks","birch_planks","jungle_planks","acacia_planks","cherry_planks","dark_oak_planks","pale_oak_planks","mangrove_planks","poplar_planks","bamboo_planks","bamboo_mosaic","oak_sapling","spruce_sapling","birch_sapling","jungle_sapling","acacia_sapling","cherry_sapling","dark_oak_sapling","pale_oak_sapling","mangrove_propagule","poplar_sapling","coal_block","oak_log","spruce_log","birch_log","jungle_log","acacia_log","cherry_log","pale_oak_log","dark_oak_log","mangrove_log","poplar_log","mangrove_roots","bamboo_block","stripped_oak_log","stripped_spruce_log","stripped_birch_log","stripped_jungle_log","stripped_acacia_log","stripped_cherry_log","stripped_dark_oak_log","stripped_pale_oak_log","stripped_mangrove_log","stripped_poplar_log","stripped_oak_wood","stripped_spruce_wood","stripped_birch_wood","stripped_jungle_wood","stripped_acacia_wood","stripped_cherry_wood","stripped_dark_oak_wood","stripped_pale_oak_wood","stripped_mangrove_wood","stripped_poplar_wood","stripped_bamboo_block","oak_wood","spruce_wood","birch_wood","jungle_wood","acacia_wood","cherry_wood","pale_oak_wood","dark_oak_wood","mangrove_wood","poplar_wood","azalea","flowering_azalea","dead_bush","short_dry_grass","tall_dry_grass","white_wool","orange_wool","magenta_wool","light_blue_wool","yellow_wool","lime_wool","pink_wool","gray_wool","light_gray_wool","cyan_wool","purple_wool","blue_wool","brown_wool","green_wool","red_wool","black_wool","white_wool_stairs","orange_wool_stairs","magenta_wool_stairs","light_blue_wool_stairs","yellow_wool_stairs","lime_wool_stairs","pink_wool_stairs","gray_wool_stairs","light_gray_wool_stairs","cyan_wool_stairs","purple_wool_stairs","blue_wool_stairs","brown_wool_stairs","green_wool_stairs","red_wool_stairs","black_wool_stairs","white_wool_slab","orange_wool_slab","magenta_wool_slab","light_blue_wool_slab","yellow_wool_slab","lime_wool_slab","pink_wool_slab","gray_wool_slab","light_gray_wool_slab","cyan_wool_slab","purple_wool_slab","blue_wool_slab","brown_wool_slab","green_wool_slab","red_wool_slab","black_wool_slab","leaf_litter","bamboo","oak_slab","spruce_slab","birch_slab","jungle_slab","acacia_slab","cherry_slab","dark_oak_slab","pale_oak_slab","mangrove_slab","poplar_slab","bamboo_slab","bamboo_mosaic_slab","acacia_shelf","bamboo_shelf","birch_shelf","cherry_shelf","dark_oak_shelf","jungle_shelf","mangrove_shelf","poplar_shelf","oak_shelf","pale_oak_shelf","spruce_shelf","bookshelf","chiseled_bookshelf","chest","crafting_table","ladder","jukebox","oak_fence","spruce_fence","birch_fence","jungle_fence","acacia_fence","cherry_fence","dark_oak_fence","pale_oak_fence","mangrove_fence","poplar_fence","bamboo_fence","oak_stairs","spruce_stairs","birch_stairs","jungle_stairs","acacia_stairs","cherry_stairs","dark_oak_stairs","pale_oak_stairs","mangrove_stairs","poplar_stairs","bamboo_stairs","bamboo_mosaic_stairs","white_carpet","orange_carpet","magenta_carpet","light_blue_carpet","yellow_carpet","lime_carpet","pink_carpet","gray_carpet","light_gray_carpet","cyan_carpet","purple_carpet","blue_carpet","brown_carpet","green_carpet","red_carpet","black_carpet","scaffolding","lectern","daylight_detector","trapped_chest","note_block","oak_button","spruce_button","birch_button","jungle_button","acacia_button","cherry_button","dark_oak_button","pale_oak_button","mangrove_button","poplar_button","bamboo_button","oak_pressure_plate","spruce_pressure_plate","birch_pressure_plate","jungle_pressure_plate","acacia_pressure_plate","cherry_pressure_plate","dark_oak_pressure_plate","pale_oak_pressure_plate","mangrove_pressure_plate","poplar_pressure_plate","bamboo_pressure_plate","oak_door","spruce_door","birch_door","jungle_door","acacia_door","cherry_door","dark_oak_door","pale_oak_door","mangrove_door","poplar_door","bamboo_door","oak_trapdoor","spruce_trapdoor","birch_trapdoor","jungle_trapdoor","acacia_trapdoor","cherry_trapdoor","dark_oak_trapdoor","pale_oak_trapdoor","mangrove_trapdoor","poplar_trapdoor","bamboo_trapdoor","oak_fence_gate","spruce_fence_gate","birch_fence_gate","jungle_fence_gate","acacia_fence_gate","cherry_fence_gate","dark_oak_fence_gate","pale_oak_fence_gate","mangrove_fence_gate","poplar_fence_gate","bamboo_fence_gate","oak_boat","oak_chest_boat","spruce_boat","spruce_chest_boat","birch_boat","birch_chest_boat","jungle_boat","jungle_chest_boat","acacia_boat","acacia_chest_boat","cherry_boat","cherry_chest_boat","dark_oak_boat","dark_oak_chest_boat","pale_oak_boat","pale_oak_chest_boat","mangrove_boat","mangrove_chest_boat","poplar_boat","poplar_chest_boat","bamboo_raft","bamboo_chest_raft","bowl","bow","coal","charcoal","wooden_sword","wooden_shovel","wooden_pickaxe","wooden_axe","wooden_hoe","stick","oak_sign","spruce_sign","birch_sign","jungle_sign","acacia_sign","cherry_sign","dark_oak_sign","pale_oak_sign","mangrove_sign","poplar_sign","bamboo_sign","oak_hanging_sign","spruce_hanging_sign","birch_hanging_sign","jungle_hanging_sign","acacia_hanging_sign","cherry_hanging_sign","dark_oak_hanging_sign","pale_oak_hanging_sign","mangrove_hanging_sign","poplar_hanging_sign","bamboo_hanging_sign","lava_bucket","dried_kelp_block","white_cushion","orange_cushion","magenta_cushion","light_blue_cushion","yellow_cushion","lime_cushion","pink_cushion","gray_cushion","light_gray_cushion","cyan_cushion","purple_cushion","blue_cushion","brown_cushion","green_cushion","red_cushion","black_cushion","fishing_rod","blaze_rod","white_banner","orange_banner","magenta_banner","light_blue_banner","yellow_banner","lime_banner","pink_banner","gray_banner","light_gray_banner","cyan_banner","purple_banner","blue_banner","brown_banner","green_banner","red_banner","black_banner","wooden_spear","crossbow","loom","composter","barrel","cartography_table","fletching_table","smithing_table"],"compost":{"oak_sapling":"low","spruce_sapling":"low","birch_sapling":"low","jungle_sapling":"low","acacia_sapling":"low","cherry_sapling":"low","dark_oak_sapling":"low","pale_oak_sapling":"low","mangrove_propagule":"low","poplar_sapling":"low","mangrove_roots":"low","oak_leaves":"low","spruce_leaves":"low","birch_leaves":"low","jungle_leaves":"low","acacia_leaves":"low","cherry_leaves":"low","dark_oak_leaves":"low","pale_oak_leaves":"low","mangrove_leaves":"low","red_poplar_leaves":"low","orange_poplar_leaves":"low","yellow_poplar_leaves":"low","azalea_leaves":"low","flowering_azalea_leaves":"low_medium","short_grass":"low","fern":"medium","bush":"low","red_shrub":"low","azalea":"medium","flowering_azalea":"medium_high","firefly_bush":"low","short_dry_grass":"low","tall_dry_grass":"low","seagrass":"low","sea_pickle":"medium","dandelion":"medium","open_eyeblossom":"medium","closed_eyeblossom":"medium","poppy":"medium","blue_orchid":"medium","allium":"medium","azure_bluet":"medium","red_tulip":"medium","orange_tulip":"medium","white_tulip":"medium","pink_tulip":"medium","oxeye_daisy":"medium","cornflower":"medium","lily_of_the_valley":"medium","wither_rose":"medium","torchflower":"medium_high","pitcher_plant":"medium_high","spore_blossom":"medium","brown_mushroom":"medium","red_mushroom":"medium","shelf_mushroom":"medium","crimson_fungus":"medium","warped_fungus":"medium","crimson_roots":"medium","warped_roots":"medium","nether_sprouts":"low_medium","weeping_vines":"low_medium","twisting_vines":"low_medium","sugar_cane":"low_medium","kelp":"low","pink_petals":"low","wildflowers":"low","leaf_litter":"low","moss_carpet":"low","moss_block":"medium","pale_moss_carpet":"low","pale_hanging_moss":"low","pale_moss_block":"medium","hanging_roots":"low","big_dripleaf":"medium","small_dripleaf":"low","cactus":"low_medium","cactus_flower":"low","pumpkin":"medium","carved_pumpkin":"medium","brown_mushroom_block":"medium_high","red_mushroom_block":"medium_high","mushroom_stem":"medium","melon":"medium","vine":"low_medium","glow_lichen":"low_medium","lily_pad":"medium","hay_block":"medium_high","sunflower":"medium","lilac":"medium","rose_bush":"medium","peony":"medium","tall_grass":"low_medium","large_fern":"medium","nether_wart_block":"medium_high","warped_wart_block":"medium_high","apple":"medium","wheat_seeds":"low","wheat":"medium","bread":"medium_high","dried_kelp_block":"low_medium","cocoa_beans":"medium","cake":"always_add_one","straw_bed":"medium_high","cookie":"medium_high","melon_slice":"low_medium","dried_kelp":"low","pumpkin_seeds":"low","melon_seeds":"low","nether_wart":"medium","carrot":"medium","potato":"medium","baked_potato":"medium_high","pumpkin_pie":"always_add_one","torchflower_seeds":"low","pitcher_pod":"low","beetroot":"medium","beetroot_seeds":"low","sweet_berries":"low","glow_berries":"low","shroomlight":"medium"},"fireproof":["ancient_debris","netherite_block","netherite_ingot","netherite_scrap","netherite_sword","netherite_shovel","netherite_pickaxe","netherite_axe","netherite_hoe","netherite_helmet","netherite_chestplate","netherite_leggings","netherite_boots","netherite_horse_armor","netherite_spear","netherite_nautilus_armor"],"damageable":["carrot_on_a_stick","warped_fungus_on_a_stick","elytra","turtle_helmet","wolf_armor","flint_and_steel","bow","wooden_sword","wooden_shovel","wooden_pickaxe","wooden_axe","wooden_hoe","copper_sword","copper_shovel","copper_pickaxe","copper_axe","copper_hoe","stone_sword","stone_shovel","stone_pickaxe","stone_axe","stone_hoe","golden_sword","golden_shovel","golden_pickaxe","golden_axe","golden_hoe","iron_sword","iron_shovel","iron_pickaxe","iron_axe","iron_hoe","diamond_sword","diamond_shovel","diamond_pickaxe","diamond_axe","diamond_hoe","netherite_sword","netherite_shovel","netherite_pickaxe","netherite_axe","netherite_hoe","leather_helmet","leather_chestplate","leather_leggings","leather_boots","copper_helmet","copper_chestplate","copper_leggings","copper_boots","chainmail_helmet","chainmail_chestplate","chainmail_leggings","chainmail_boots","iron_helmet","iron_chestplate","iron_leggings","iron_boots","diamond_helmet","diamond_chestplate","diamond_leggings","diamond_boots","golden_helmet","golden_chestplate","golden_leggings","golden_boots","netherite_helmet","netherite_chestplate","netherite_leggings","netherite_boots","fishing_rod","shears","mace","shield","wooden_spear","stone_spear","copper_spear","iron_spear","golden_spear","diamond_spear","netherite_spear","trident","crossbow","brush"],"furnace_fuel_bottom_takeable":["bucket","water_bucket"],"left":{"water_bucket":"bucket","lava_bucket":"bucket","milk_bucket":"bucket","dragon_breath":"glass_bottle","honey_bottle":"glass_bottle"},"bookshelf_books":["book","writable_book","written_book","enchanted_book","knowledge_book"],"potion_inputs":["glass_bottle","potion","splash_potion","lingering_potion"],"brewing_fuel":["blaze_powder"],"lectern_books":["writable_book","written_book"],"songs":{"music_disc_13":[1,3560],"music_disc_cat":[2,3700],"music_disc_blocks":[3,6900],"music_disc_bounce":[8,4680],"music_disc_chirp":[4,3700],"music_disc_creator":[12,3520],"music_disc_creator_music_box":[11,1460],"music_disc_far":[5,3480],"music_disc_flurry":[7,3080],"music_disc_lava_chicken":[9,2680],"music_disc_mall":[6,3940],"music_disc_mellohi":[7,1920],"music_disc_stal":[8,3000],"music_disc_strad":[9,3760],"music_disc_ward":[10,5020],"music_disc_11":[11,1420],"music_disc_wait":[12,4760],"music_disc_otherside":[14,3900],"music_disc_relic":[14,4360],"music_disc_5":[15,3560],"music_disc_pigstep":[13,2980],"music_disc_precipice":[13,5980],"music_disc_tears":[10,3500]},"stops_flow":[],"lets_flow":["cobweb","bamboo_sapling"],"makes":{"furnace":{"stone":["smooth_stone",1,200,0.1],"cobbled_deepslate":["deepslate",1,200,0.1],"cobblestone":["stone",1,200,0.1],"sand":["glass",1,200,0.1],"red_sand":["glass",1,200,0.1],"coal_ore":["coal",1,200,0.1],"deepslate_coal_ore":["coal",1,200,0.1],"iron_ore":["iron_ingot",1,200,0.7],"deepslate_iron_ore":["iron_ingot",1,200,0.7],"copper_ore":["copper_ingot",1,200,0.7],"deepslate_copper_ore":["copper_ingot",1,200,0.7],"gold_ore":["gold_ingot",1,200,1],"deepslate_gold_ore":["gold_ingot",1,200,1],"redstone_ore":["redstone",1,200,0.7],"deepslate_redstone_ore":["redstone",1,200,0.7],"emerald_ore":["emerald",1,200,1],"deepslate_emerald_ore":["emerald",1,200,1],"lapis_ore":["lapis_lazuli",1,200,0.2],"deepslate_lapis_ore":["lapis_lazuli",1,200,0.2],"diamond_ore":["diamond",1,200,1],"deepslate_diamond_ore":["diamond",1,200,1],"nether_gold_ore":["gold_ingot",1,200,1],"nether_quartz_ore":["quartz",1,200,0.2],"ancient_debris":["netherite_scrap",1,200,2],"oak_log":["charcoal",1,200,0.15],"spruce_log":["charcoal",1,200,0.15],"birch_log":["charcoal",1,200,0.15],"jungle_log":["charcoal",1,200,0.15],"acacia_log":["charcoal",1,200,0.15],"cherry_log":["charcoal",1,200,0.15],"pale_oak_log":["charcoal",1,200,0.15],"dark_oak_log":["charcoal",1,200,0.15],"mangrove_log":["charcoal",1,200,0.15],"poplar_log":["charcoal",1,200,0.15],"stripped_oak_log":["charcoal",1,200,0.15],"stripped_spruce_log":["charcoal",1,200,0.15],"stripped_birch_log":["charcoal",1,200,0.15],"stripped_jungle_log":["charcoal",1,200,0.15],"stripped_acacia_log":["charcoal",1,200,0.15],"stripped_cherry_log":["charcoal",1,200,0.15],"stripped_dark_oak_log":["charcoal",1,200,0.15],"stripped_pale_oak_log":["charcoal",1,200,0.15],"stripped_mangrove_log":["charcoal",1,200,0.15],"stripped_poplar_log":["charcoal",1,200,0.15],"stripped_oak_wood":["charcoal",1,200,0.15],"stripped_spruce_wood":["charcoal",1,200,0.15],"stripped_birch_wood":["charcoal",1,200,0.15],"stripped_jungle_wood":["charcoal",1,200,0.15],"stripped_acacia_wood":["charcoal",1,200,0.15],"stripped_cherry_wood":["charcoal",1,200,0.15],"stripped_dark_oak_wood":["charcoal",1,200,0.15],"stripped_pale_oak_wood":["charcoal",1,200,0.15],"stripped_mangrove_wood":["charcoal",1,200,0.15],"stripped_poplar_wood":["charcoal",1,200,0.15],"oak_wood":["charcoal",1,200,0.15],"spruce_wood":["charcoal",1,200,0.15],"birch_wood":["charcoal",1,200,0.15],"jungle_wood":["charcoal",1,200,0.15],"acacia_wood":["charcoal",1,200,0.15],"cherry_wood":["charcoal",1,200,0.15],"pale_oak_wood":["charcoal",1,200,0.15],"dark_oak_wood":["charcoal",1,200,0.15],"mangrove_wood":["charcoal",1,200,0.15],"poplar_wood":["charcoal",1,200,0.15],"oak_leaves":["leaf_litter",1,200,0.1],"spruce_leaves":["leaf_litter",1,200,0.1],"birch_leaves":["leaf_litter",1,200,0.1],"jungle_leaves":["leaf_litter",1,200,0.1],"acacia_leaves":["leaf_litter",1,200,0.1],"cherry_leaves":["leaf_litter",1,200,0.1],"dark_oak_leaves":["leaf_litter",1,200,0.1],"pale_oak_leaves":["leaf_litter",1,200,0.1],"mangrove_leaves":["leaf_litter",1,200,0.1],"red_poplar_leaves":["leaf_litter",1,200,0.1],"orange_poplar_leaves":["leaf_litter",1,200,0.1],"yellow_poplar_leaves":["leaf_litter",1,200,0.1],"azalea_leaves":["leaf_litter",1,200,0.1],"flowering_azalea_leaves":["leaf_litter",1,200,0.1],"wet_sponge":["sponge",1,200,0.15],"sandstone":["smooth_sandstone",1,200,0.1],"sea_pickle":["lime_dye",1,200,0.1],"kelp":["dried_kelp",1,200,0.1],"cactus":["green_dye",1,200,1],"clay":["terracotta",1,200,0.35],"netherrack":["nether_brick",1,200,0.1],"basalt":["smooth_basalt",1,200,0.1],"stone_bricks":["cracked_stone_bricks",1,200,0.1],"deepslate_bricks":["cracked_deepslate_bricks",1,200,0.1],"deepslate_tiles":["cracked_deepslate_tiles",1,200,0.1],"resin_clump":["resin_brick",1,200,0.1],"nether_bricks":["cracked_nether_bricks",1,200,0.1],"quartz_block":["smooth_quartz",1,200,0.1],"white_terracotta":["white_glazed_terracotta",1,200,0.1],"orange_terracotta":["orange_glazed_terracotta",1,200,0.1],"magenta_terracotta":["magenta_glazed_terracotta",1,200,0.1],"light_blue_terracotta":["light_blue_glazed_terracotta",1,200,0.1],"yellow_terracotta":["yellow_glazed_terracotta",1,200,0.1],"lime_terracotta":["lime_glazed_terracotta",1,200,0.1],"pink_terracotta":["pink_glazed_terracotta",1,200,0.1],"gray_terracotta":["gray_glazed_terracotta",1,200,0.1],"light_gray_terracotta":["light_gray_glazed_terracotta",1,200,0.1],"cyan_terracotta":["cyan_glazed_terracotta",1,200,0.1],"purple_terracotta":["purple_glazed_terracotta",1,200,0.1],"blue_terracotta":["blue_glazed_terracotta",1,200,0.1],"brown_terracotta":["brown_glazed_terracotta",1,200,0.1],"green_terracotta":["green_glazed_terracotta",1,200,0.1],"red_terracotta":["red_glazed_terracotta",1,200,0.1],"black_terracotta":["black_glazed_terracotta",1,200,0.1],"red_sandstone":["smooth_red_sandstone",1,200,0.1],"raw_iron":["iron_ingot",1,200,0.7],"raw_copper":["copper_ingot",1,200,0.7],"raw_gold":["gold_ingot",1,200,1],"copper_sword":["copper_nugget",1,200,0.1],"copper_shovel":["copper_nugget",1,200,0.1],"copper_pickaxe":["copper_nugget",1,200,0.1],"copper_axe":["copper_nugget",1,200,0.1],"copper_hoe":["copper_nugget",1,200,0.1],"golden_sword":["gold_nugget",1,200,0.1],"golden_shovel":["gold_nugget",1,200,0.1],"golden_pickaxe":["gold_nugget",1,200,0.1],"golden_axe":["gold_nugget",1,200,0.1],"golden_hoe":["gold_nugget",1,200,0.1],"iron_sword":["iron_nugget",1,200,0.1],"iron_shovel":["iron_nugget",1,200,0.1],"iron_pickaxe":["iron_nugget",1,200,0.1],"iron_axe":["iron_nugget",1,200,0.1],"iron_hoe":["iron_nugget",1,200,0.1],"copper_helmet":["copper_nugget",1,200,0.1],"copper_chestplate":["copper_nugget",1,200,0.1],"copper_leggings":["copper_nugget",1,200,0.1],"copper_boots":["copper_nugget",1,200,0.1],"chainmail_helmet":["iron_nugget",1,200,0.1],"chainmail_chestplate":["iron_nugget",1,200,0.1],"chainmail_leggings":["iron_nugget",1,200,0.1],"chainmail_boots":["iron_nugget",1,200,0.1],"iron_helmet":["iron_nugget",1,200,0.1],"iron_chestplate":["iron_nugget",1,200,0.1],"iron_leggings":["iron_nugget",1,200,0.1],"iron_boots":["iron_nugget",1,200,0.1],"golden_helmet":["gold_nugget",1,200,0.1],"golden_chestplate":["gold_nugget",1,200,0.1],"golden_leggings":["gold_nugget",1,200,0.1],"golden_boots":["gold_nugget",1,200,0.1],"porkchop":["cooked_porkchop",1,200,0.35],"clay_ball":["brick",1,200,0.3],"cod":["cooked_cod",1,200,0.35],"salmon":["cooked_salmon",1,200,0.35],"beef":["cooked_beef",1,200,0.35],"chicken":["cooked_chicken",1,200,0.35],"potato":["baked_potato",1,200,0.35],"rabbit":["cooked_rabbit",1,200,0.35],"copper_horse_armor":["copper_nugget",1,200,0.1],"iron_horse_armor":["iron_nugget",1,200,0.1],"golden_horse_armor":["gold_nugget",1,200,0.1],"mutton":["cooked_mutton",1,200,0.35],"chorus_fruit":["popped_chorus_fruit",1,200,0.1],"copper_spear":["copper_nugget",1,200,0.1],"iron_spear":["iron_nugget",1,200,0.1],"golden_spear":["gold_nugget",1,200,0.1],"iron_nautilus_armor":["iron_nugget",1,200,0.1],"golden_nautilus_armor":["gold_nugget",1,200,0.1],"copper_nautilus_armor":["copper_nugget",1,200,0.1],"polished_blackstone_bricks":["cracked_polished_blackstone_bricks",1,200,0.1]},"blast_furnace":{"coal_ore":["coal",1,200,0.1],"deepslate_coal_ore":["coal",1,200,0.1],"iron_ore":["iron_ingot",1,200,0.7],"deepslate_iron_ore":["iron_ingot",1,200,0.7],"copper_ore":["copper_ingot",1,200,0.7],"deepslate_copper_ore":["copper_ingot",1,200,0.7],"gold_ore":["gold_ingot",1,200,1],"deepslate_gold_ore":["gold_ingot",1,200,1],"redstone_ore":["redstone",1,200,0.7],"deepslate_redstone_ore":["redstone",1,200,0.7],"emerald_ore":["emerald",1,200,1],"deepslate_emerald_ore":["emerald",1,200,1],"lapis_ore":["lapis_lazuli",1,200,0.2],"deepslate_lapis_ore":["lapis_lazuli",1,200,0.2],"diamond_ore":["diamond",1,200,1],"deepslate_diamond_ore":["diamond",1,200,1],"nether_gold_ore":["gold_ingot",1,200,1],"nether_quartz_ore":["quartz",1,200,0.2],"ancient_debris":["netherite_scrap",1,200,2],"raw_iron":["iron_ingot",1,200,0.7],"raw_copper":["copper_ingot",1,200,0.7],"raw_gold":["gold_ingot",1,200,1],"copper_sword":["copper_nugget",1,200,0.1],"copper_shovel":["copper_nugget",1,200,0.1],"copper_pickaxe":["copper_nugget",1,200,0.1],"copper_axe":["copper_nugget",1,200,0.1],"copper_hoe":["copper_nugget",1,200,0.1],"golden_sword":["gold_nugget",1,200,0.1],"golden_shovel":["gold_nugget",1,200,0.1],"golden_pickaxe":["gold_nugget",1,200,0.1],"golden_axe":["gold_nugget",1,200,0.1],"golden_hoe":["gold_nugget",1,200,0.1],"iron_sword":["iron_nugget",1,200,0.1],"iron_shovel":["iron_nugget",1,200,0.1],"iron_pickaxe":["iron_nugget",1,200,0.1],"iron_axe":["iron_nugget",1,200,0.1],"iron_hoe":["iron_nugget",1,200,0.1],"copper_helmet":["copper_nugget",1,200,0.1],"copper_chestplate":["copper_nugget",1,200,0.1],"copper_leggings":["copper_nugget",1,200,0.1],"copper_boots":["copper_nugget",1,200,0.1],"chainmail_helmet":["iron_nugget",1,200,0.1],"chainmail_chestplate":["iron_nugget",1,200,0.1],"chainmail_leggings":["iron_nugget",1,200,0.1],"chainmail_boots":["iron_nugget",1,200,0.1],"iron_helmet":["iron_nugget",1,200,0.1],"iron_chestplate":["iron_nugget",1,200,0.1],"iron_leggings":["iron_nugget",1,200,0.1],"iron_boots":["iron_nugget",1,200,0.1],"golden_helmet":["gold_nugget",1,200,0.1],"golden_chestplate":["gold_nugget",1,200,0.1],"golden_leggings":["gold_nugget",1,200,0.1],"golden_boots":["gold_nugget",1,200,0.1],"copper_horse_armor":["copper_nugget",1,200,0.1],"iron_horse_armor":["iron_nugget",1,200,0.1],"golden_horse_armor":["gold_nugget",1,200,0.1],"copper_spear":["copper_nugget",1,200,0.1],"iron_spear":["iron_nugget",1,200,0.1],"golden_spear":["gold_nugget",1,200,0.1],"iron_nautilus_armor":["iron_nugget",1,200,0.1],"golden_nautilus_armor":["gold_nugget",1,200,0.1],"copper_nautilus_armor":["copper_nugget",1,200,0.1]},"smoker":{"kelp":["dried_kelp",1,200,0.1],"porkchop":["cooked_porkchop",1,200,0.35],"cod":["cooked_cod",1,200,0.35],"salmon":["cooked_salmon",1,200,0.35],"beef":["cooked_beef",1,200,0.35],"chicken":["cooked_chicken",1,200,0.35],"potato":["baked_potato",1,200,0.35],"rabbit":["cooked_rabbit",1,200,0.35],"mutton":["cooked_mutton",1,200,0.35]}},"burns":{"furnace":[[300,1,null,["oak_planks","spruce_planks","birch_planks","jungle_planks","acacia_planks","cherry_planks","dark_oak_planks","pale_oak_planks","mangrove_planks","poplar_planks","bamboo_planks","bamboo_mosaic","oak_log","spruce_log","birch_log","jungle_log","acacia_log","cherry_log","pale_oak_log","dark_oak_log","mangrove_log","poplar_log","mangrove_roots","bamboo_block","stripped_oak_log","stripped_spruce_log","stripped_birch_log","stripped_jungle_log","stripped_acacia_log","stripped_cherry_log","stripped_dark_oak_log","stripped_pale_oak_log","stripped_mangrove_log","stripped_poplar_log","stripped_oak_wood","stripped_spruce_wood","stripped_birch_wood","stripped_jungle_wood","stripped_acacia_wood","stripped_cherry_wood","stripped_dark_oak_wood","stripped_pale_oak_wood","stripped_mangrove_wood","stripped_poplar_wood","stripped_bamboo_block","oak_wood","spruce_wood","birch_wood","jungle_wood","acacia_wood","cherry_wood","pale_oak_wood","dark_oak_wood","mangrove_wood","poplar_wood","acacia_shelf","bamboo_shelf","birch_shelf","cherry_shelf","dark_oak_shelf","jungle_shelf","mangrove_shelf","poplar_shelf","oak_shelf","pale_oak_shelf","spruce_shelf","bookshelf","chiseled_bookshelf","chest","crafting_table","ladder","jukebox","oak_fence","spruce_fence","birch_fence","jungle_fence","acacia_fence","cherry_fence","dark_oak_fence","pale_oak_fence","mangrove_fence","poplar_fence","bamboo_fence","oak_stairs","spruce_stairs","birch_stairs","jungle_stairs","acacia_stairs","cherry_stairs","dark_oak_stairs","pale_oak_stairs","mangrove_stairs","poplar_stairs","bamboo_stairs","bamboo_mosaic_stairs","lectern","daylight_detector","trapped_chest","note_block","oak_pressure_plate","spruce_pressure_plate","birch_pressure_plate","jungle_pressure_plate","acacia_pressure_plate","cherry_pressure_plate","dark_oak_pressure_plate","pale_oak_pressure_plate","mangrove_pressure_plate","poplar_pressure_plate","bamboo_pressure_plate","oak_trapdoor","spruce_trapdoor","birch_trapdoor","jungle_trapdoor","acacia_trapdoor","cherry_trapdoor","dark_oak_trapdoor","pale_oak_trapdoor","mangrove_trapdoor","poplar_trapdoor","bamboo_trapdoor","oak_fence_gate","spruce_fence_gate","birch_fence_gate","jungle_fence_gate","acacia_fence_gate","cherry_fence_gate","dark_oak_fence_gate","pale_oak_fence_gate","mangrove_fence_gate","poplar_fence_gate","bamboo_fence_gate","bow","fishing_rod","white_banner","orange_banner","magenta_banner","light_blue_banner","yellow_banner","lime_banner","pink_banner","gray_banner","light_gray_banner","cyan_banner","purple_banner","blue_banner","brown_banner","green_banner","red_banner","black_banner","crossbow","loom","composter","barrel","cartography_table","fletching_table","smithing_table"]],[100,1,null,["oak_sapling","spruce_sapling","birch_sapling","jungle_sapling","acacia_sapling","cherry_sapling","dark_oak_sapling","pale_oak_sapling","mangrove_propagule","poplar_sapling","azalea","flowering_azalea","dead_bush","short_dry_grass","tall_dry_grass","white_wool","orange_wool","magenta_wool","light_blue_wool","yellow_wool","lime_wool","pink_wool","gray_wool","light_gray_wool","cyan_wool","purple_wool","blue_wool","brown_wool","green_wool","red_wool","black_wool","white_wool_stairs","orange_wool_stairs","magenta_wool_stairs","light_blue_wool_stairs","yellow_wool_stairs","lime_wool_stairs","pink_wool_stairs","gray_wool_stairs","light_gray_wool_stairs","cyan_wool_stairs","purple_wool_stairs","blue_wool_stairs","brown_wool_stairs","green_wool_stairs","red_wool_stairs","black_wool_stairs","leaf_litter","oak_button","spruce_button","birch_button","jungle_button","acacia_button","cherry_button","dark_oak_button","pale_oak_button","mangrove_button","poplar_button","bamboo_button","bowl","stick"]],[16000,1,null,["coal_block"]],[50,1,null,["white_wool_slab","orange_wool_slab","magenta_wool_slab","light_blue_wool_slab","yellow_wool_slab","lime_wool_slab","pink_wool_slab","gray_wool_slab","light_gray_wool_slab","cyan_wool_slab","purple_wool_slab","blue_wool_slab","brown_wool_slab","green_wool_slab","red_wool_slab","black_wool_slab","bamboo","scaffolding","white_cushion","orange_cushion","magenta_cushion","light_blue_cushion","yellow_cushion","lime_cushion","pink_cushion","gray_cushion","light_gray_cushion","cyan_cushion","purple_cushion","blue_cushion","brown_cushion","green_cushion","red_cushion","black_cushion"]],[150,1,null,["oak_slab","spruce_slab","birch_slab","jungle_slab","acacia_slab","cherry_slab","dark_oak_slab","pale_oak_slab","mangrove_slab","poplar_slab","bamboo_slab","bamboo_mosaic_slab"]],[67,1,null,["white_carpet","orange_carpet","magenta_carpet","light_blue_carpet","yellow_carpet","lime_carpet","pink_carpet","gray_carpet","light_gray_carpet","cyan_carpet","purple_carpet","blue_carpet","brown_carpet","green_carpet","red_carpet","black_carpet"]],[200,1,null,["oak_door","spruce_door","birch_door","jungle_door","acacia_door","cherry_door","dark_oak_door","pale_oak_door","mangrove_door","poplar_door","bamboo_door","wooden_sword","wooden_shovel","wooden_pickaxe","wooden_axe","wooden_hoe","oak_sign","spruce_sign","birch_sign","jungle_sign","acacia_sign","cherry_sign","dark_oak_sign","pale_oak_sign","mangrove_sign","poplar_sign","bamboo_sign","wooden_spear"]],[1200,1,null,["oak_boat","oak_chest_boat","spruce_boat","spruce_chest_boat","birch_boat","birch_chest_boat","jungle_boat","jungle_chest_boat","acacia_boat","acacia_chest_boat","cherry_boat","cherry_chest_boat","dark_oak_boat","dark_oak_chest_boat","pale_oak_boat","pale_oak_chest_boat","mangrove_boat","mangrove_chest_boat","poplar_boat","poplar_chest_boat","bamboo_raft","bamboo_chest_raft"]],[1600,1,null,["coal","charcoal"]],[800,1,null,["oak_hanging_sign","spruce_hanging_sign","birch_hanging_sign","jungle_hanging_sign","acacia_hanging_sign","cherry_hanging_sign","dark_oak_hanging_sign","pale_oak_hanging_sign","mangrove_hanging_sign","poplar_hanging_sign","bamboo_hanging_sign"]],[20000,1,"bucket",["lava_bucket"]],[4001,1,null,["dried_kelp_block"]],[2400,1,null,["blaze_rod"]]],"blast_furnace":[[150,2,null,["oak_planks","spruce_planks","birch_planks","jungle_planks","acacia_planks","cherry_planks","dark_oak_planks","pale_oak_planks","mangrove_planks","poplar_planks","bamboo_planks","bamboo_mosaic","oak_log","spruce_log","birch_log","jungle_log","acacia_log","cherry_log","pale_oak_log","dark_oak_log","mangrove_log","poplar_log","mangrove_roots","bamboo_block","stripped_oak_log","stripped_spruce_log","stripped_birch_log","stripped_jungle_log","stripped_acacia_log","stripped_cherry_log","stripped_dark_oak_log","stripped_pale_oak_log","stripped_mangrove_log","stripped_poplar_log","stripped_oak_wood","stripped_spruce_wood","stripped_birch_wood","stripped_jungle_wood","stripped_acacia_wood","stripped_cherry_wood","stripped_dark_oak_wood","stripped_pale_oak_wood","stripped_mangrove_wood","stripped_poplar_wood","stripped_bamboo_block","oak_wood","spruce_wood","birch_wood","jungle_wood","acacia_wood","cherry_wood","pale_oak_wood","dark_oak_wood","mangrove_wood","poplar_wood","acacia_shelf","bamboo_shelf","birch_shelf","cherry_shelf","dark_oak_shelf","jungle_shelf","mangrove_shelf","poplar_shelf","oak_shelf","pale_oak_shelf","spruce_shelf","bookshelf","chiseled_bookshelf","chest","crafting_table","ladder","jukebox","oak_fence","spruce_fence","birch_fence","jungle_fence","acacia_fence","cherry_fence","dark_oak_fence","pale_oak_fence","mangrove_fence","poplar_fence","bamboo_fence","oak_stairs","spruce_stairs","birch_stairs","jungle_stairs","acacia_stairs","cherry_stairs","dark_oak_stairs","pale_oak_stairs","mangrove_stairs","poplar_stairs","bamboo_stairs","bamboo_mosaic_stairs","lectern","daylight_detector","trapped_chest","note_block","oak_pressure_plate","spruce_pressure_plate","birch_pressure_plate","jungle_pressure_plate","acacia_pressure_plate","cherry_pressure_plate","dark_oak_pressure_plate","pale_oak_pressure_plate","mangrove_pressure_plate","poplar_pressure_plate","bamboo_pressure_plate","oak_trapdoor","spruce_trapdoor","birch_trapdoor","jungle_trapdoor","acacia_trapdoor","cherry_trapdoor","dark_oak_trapdoor","pale_oak_trapdoor","mangrove_trapdoor","poplar_trapdoor","bamboo_trapdoor","oak_fence_gate","spruce_fence_gate","birch_fence_gate","jungle_fence_gate","acacia_fence_gate","cherry_fence_gate","dark_oak_fence_gate","pale_oak_fence_gate","mangrove_fence_gate","poplar_fence_gate","bamboo_fence_gate","bow","fishing_rod","white_banner","orange_banner","magenta_banner","light_blue_banner","yellow_banner","lime_banner","pink_banner","gray_banner","light_gray_banner","cyan_banner","purple_banner","blue_banner","brown_banner","green_banner","red_banner","black_banner","crossbow","loom","composter","barrel","cartography_table","fletching_table","smithing_table"]],[50,2,null,["oak_sapling","spruce_sapling","birch_sapling","jungle_sapling","acacia_sapling","cherry_sapling","dark_oak_sapling","pale_oak_sapling","mangrove_propagule","poplar_sapling","azalea","flowering_azalea","dead_bush","short_dry_grass","tall_dry_grass","white_wool","orange_wool","magenta_wool","light_blue_wool","yellow_wool","lime_wool","pink_wool","gray_wool","light_gray_wool","cyan_wool","purple_wool","blue_wool","brown_wool","green_wool","red_wool","black_wool","white_wool_stairs","orange_wool_stairs","magenta_wool_stairs","light_blue_wool_stairs","yellow_wool_stairs","lime_wool_stairs","pink_wool_stairs","gray_wool_stairs","light_gray_wool_stairs","cyan_wool_stairs","purple_wool_stairs","blue_wool_stairs","brown_wool_stairs","green_wool_stairs","red_wool_stairs","black_wool_stairs","leaf_litter","oak_button","spruce_button","birch_button","jungle_button","acacia_button","cherry_button","dark_oak_button","pale_oak_button","mangrove_button","poplar_button","bamboo_button","bowl","stick"]],[8000,2,null,["coal_block"]],[25,2,null,["white_wool_slab","orange_wool_slab","magenta_wool_slab","light_blue_wool_slab","yellow_wool_slab","lime_wool_slab","pink_wool_slab","gray_wool_slab","light_gray_wool_slab","cyan_wool_slab","purple_wool_slab","blue_wool_slab","brown_wool_slab","green_wool_slab","red_wool_slab","black_wool_slab","bamboo","scaffolding","white_cushion","orange_cushion","magenta_cushion","light_blue_cushion","yellow_cushion","lime_cushion","pink_cushion","gray_cushion","light_gray_cushion","cyan_cushion","purple_cushion","blue_cushion","brown_cushion","green_cushion","red_cushion","black_cushion"]],[75,2,null,["oak_slab","spruce_slab","birch_slab","jungle_slab","acacia_slab","cherry_slab","dark_oak_slab","pale_oak_slab","mangrove_slab","poplar_slab","bamboo_slab","bamboo_mosaic_slab"]],[33,2,null,["white_carpet","orange_carpet","magenta_carpet","light_blue_carpet","yellow_carpet","lime_carpet","pink_carpet","gray_carpet","light_gray_carpet","cyan_carpet","purple_carpet","blue_carpet","brown_carpet","green_carpet","red_carpet","black_carpet"]],[100,2,null,["oak_door","spruce_door","birch_door","jungle_door","acacia_door","cherry_door","dark_oak_door","pale_oak_door","mangrove_door","poplar_door","bamboo_door","wooden_sword","wooden_shovel","wooden_pickaxe","wooden_axe","wooden_hoe","oak_sign","spruce_sign","birch_sign","jungle_sign","acacia_sign","cherry_sign","dark_oak_sign","pale_oak_sign","mangrove_sign","poplar_sign","bamboo_sign","wooden_spear"]],[600,2,null,["oak_boat","oak_chest_boat","spruce_boat","spruce_chest_boat","birch_boat","birch_chest_boat","jungle_boat","jungle_chest_boat","acacia_boat","acacia_chest_boat","cherry_boat","cherry_chest_boat","dark_oak_boat","dark_oak_chest_boat","pale_oak_boat","pale_oak_chest_boat","mangrove_boat","mangrove_chest_boat","poplar_boat","poplar_chest_boat","bamboo_raft","bamboo_chest_raft"]],[800,2,null,["coal","charcoal"]],[400,2,null,["oak_hanging_sign","spruce_hanging_sign","birch_hanging_sign","jungle_hanging_sign","acacia_hanging_sign","cherry_hanging_sign","dark_oak_hanging_sign","pale_oak_hanging_sign","mangrove_hanging_sign","poplar_hanging_sign","bamboo_hanging_sign"]],[10000,2,"bucket",["lava_bucket"]],[2000,2,null,["dried_kelp_block"]],[1200,2,null,["blaze_rod"]]],"smoker":[[150,2,null,["oak_planks","spruce_planks","birch_planks","jungle_planks","acacia_planks","cherry_planks","dark_oak_planks","pale_oak_planks","mangrove_planks","poplar_planks","bamboo_planks","bamboo_mosaic","oak_log","spruce_log","birch_log","jungle_log","acacia_log","cherry_log","pale_oak_log","dark_oak_log","mangrove_log","poplar_log","mangrove_roots","bamboo_block","stripped_oak_log","stripped_spruce_log","stripped_birch_log","stripped_jungle_log","stripped_acacia_log","stripped_cherry_log","stripped_dark_oak_log","stripped_pale_oak_log","stripped_mangrove_log","stripped_poplar_log","stripped_oak_wood","stripped_spruce_wood","stripped_birch_wood","stripped_jungle_wood","stripped_acacia_wood","stripped_cherry_wood","stripped_dark_oak_wood","stripped_pale_oak_wood","stripped_mangrove_wood","stripped_poplar_wood","stripped_bamboo_block","oak_wood","spruce_wood","birch_wood","jungle_wood","acacia_wood","cherry_wood","pale_oak_wood","dark_oak_wood","mangrove_wood","poplar_wood","acacia_shelf","bamboo_shelf","birch_shelf","cherry_shelf","dark_oak_shelf","jungle_shelf","mangrove_shelf","poplar_shelf","oak_shelf","pale_oak_shelf","spruce_shelf","bookshelf","chiseled_bookshelf","chest","crafting_table","ladder","jukebox","oak_fence","spruce_fence","birch_fence","jungle_fence","acacia_fence","cherry_fence","dark_oak_fence","pale_oak_fence","mangrove_fence","poplar_fence","bamboo_fence","oak_stairs","spruce_stairs","birch_stairs","jungle_stairs","acacia_stairs","cherry_stairs","dark_oak_stairs","pale_oak_stairs","mangrove_stairs","poplar_stairs","bamboo_stairs","bamboo_mosaic_stairs","lectern","daylight_detector","trapped_chest","note_block","oak_pressure_plate","spruce_pressure_plate","birch_pressure_plate","jungle_pressure_plate","acacia_pressure_plate","cherry_pressure_plate","dark_oak_pressure_plate","pale_oak_pressure_plate","mangrove_pressure_plate","poplar_pressure_plate","bamboo_pressure_plate","oak_trapdoor","spruce_trapdoor","birch_trapdoor","jungle_trapdoor","acacia_trapdoor","cherry_trapdoor","dark_oak_trapdoor","pale_oak_trapdoor","mangrove_trapdoor","poplar_trapdoor","bamboo_trapdoor","oak_fence_gate","spruce_fence_gate","birch_fence_gate","jungle_fence_gate","acacia_fence_gate","cherry_fence_gate","dark_oak_fence_gate","pale_oak_fence_gate","mangrove_fence_gate","poplar_fence_gate","bamboo_fence_gate","bow","fishing_rod","white_banner","orange_banner","magenta_banner","light_blue_banner","yellow_banner","lime_banner","pink_banner","gray_banner","light_gray_banner","cyan_banner","purple_banner","blue_banner","brown_banner","green_banner","red_banner","black_banner","crossbow","loom","composter","barrel","cartography_table","fletching_table","smithing_table"]],[50,2,null,["oak_sapling","spruce_sapling","birch_sapling","jungle_sapling","acacia_sapling","cherry_sapling","dark_oak_sapling","pale_oak_sapling","mangrove_propagule","poplar_sapling","azalea","flowering_azalea","dead_bush","short_dry_grass","tall_dry_grass","white_wool","orange_wool","magenta_wool","light_blue_wool","yellow_wool","lime_wool","pink_wool","gray_wool","light_gray_wool","cyan_wool","purple_wool","blue_wool","brown_wool","green_wool","red_wool","black_wool","white_wool_stairs","orange_wool_stairs","magenta_wool_stairs","light_blue_wool_stairs","yellow_wool_stairs","lime_wool_stairs","pink_wool_stairs","gray_wool_stairs","light_gray_wool_stairs","cyan_wool_stairs","purple_wool_stairs","blue_wool_stairs","brown_wool_stairs","green_wool_stairs","red_wool_stairs","black_wool_stairs","leaf_litter","oak_button","spruce_button","birch_button","jungle_button","acacia_button","cherry_button","dark_oak_button","pale_oak_button","mangrove_button","poplar_button","bamboo_button","bowl","stick"]],[8000,2,null,["coal_block"]],[25,2,null,["white_wool_slab","orange_wool_slab","magenta_wool_slab","light_blue_wool_slab","yellow_wool_slab","lime_wool_slab","pink_wool_slab","gray_wool_slab","light_gray_wool_slab","cyan_wool_slab","purple_wool_slab","blue_wool_slab","brown_wool_slab","green_wool_slab","red_wool_slab","black_wool_slab","bamboo","scaffolding","white_cushion","orange_cushion","magenta_cushion","light_blue_cushion","yellow_cushion","lime_cushion","pink_cushion","gray_cushion","light_gray_cushion","cyan_cushion","purple_cushion","blue_cushion","brown_cushion","green_cushion","red_cushion","black_cushion"]],[75,2,null,["oak_slab","spruce_slab","birch_slab","jungle_slab","acacia_slab","cherry_slab","dark_oak_slab","pale_oak_slab","mangrove_slab","poplar_slab","bamboo_slab","bamboo_mosaic_slab"]],[33,2,null,["white_carpet","orange_carpet","magenta_carpet","light_blue_carpet","yellow_carpet","lime_carpet","pink_carpet","gray_carpet","light_gray_carpet","cyan_carpet","purple_carpet","blue_carpet","brown_carpet","green_carpet","red_carpet","black_carpet"]],[100,2,null,["oak_door","spruce_door","birch_door","jungle_door","acacia_door","cherry_door","dark_oak_door","pale_oak_door","mangrove_door","poplar_door","bamboo_door","wooden_sword","wooden_shovel","wooden_pickaxe","wooden_axe","wooden_hoe","oak_sign","spruce_sign","birch_sign","jungle_sign","acacia_sign","cherry_sign","dark_oak_sign","pale_oak_sign","mangrove_sign","poplar_sign","bamboo_sign","wooden_spear"]],[600,2,null,["oak_boat","oak_chest_boat","spruce_boat","spruce_chest_boat","birch_boat","birch_chest_boat","jungle_boat","jungle_chest_boat","acacia_boat","acacia_chest_boat","cherry_boat","cherry_chest_boat","dark_oak_boat","dark_oak_chest_boat","pale_oak_boat","pale_oak_chest_boat","mangrove_boat","mangrove_chest_boat","poplar_boat","poplar_chest_boat","bamboo_raft","bamboo_chest_raft"]],[800,2,null,["coal","charcoal"]],[400,2,null,["oak_hanging_sign","spruce_hanging_sign","birch_hanging_sign","jungle_hanging_sign","acacia_hanging_sign","cherry_hanging_sign","dark_oak_hanging_sign","pale_oak_hanging_sign","mangrove_hanging_sign","poplar_hanging_sign","bamboo_hanging_sign"]],[10000,2,"bucket",["lava_bucket"]],[2000,2,null,["dried_kelp_block"]],[1200,2,null,["blaze_rod"]]]},"crafts":{"some":["9 i 13e 13f","1b 13g","r4 12h 2h kg a bp t6 ab 16f o5 1l 6t w6","r9 12m 2m km f bu tb ag 16k ob 1q 6y wb","2g 2p 13h 13i","5n 190 rn nb ld 1a4 mm tw hd lx av x5 3l 4w hx ye 2s","10p 19b rz nm lo 1ag mx u8 ho m8 b6 xg 3z 5a i8 z2 33","90 16s","8b 3a 87","e4 3u 55","82 6j","bo bx 13n 13o t5 te 13v 13w r3 rc 13t 13u 9 i 13e 13f 2g 2p 13h 13i kf kp 13p 13q 12g 12p 13z 140 o4 oe 13r 13s 6s 71 13j 13k w5 we 13x 13y ai 13m a9 13l 16m 142 16d 141","6s 71 13j 13k","ai 13m a9 13l","bo bx 13n 13o","18z rm na lc 1a3 ml tv hc lw au x4 3k 4v hw yd","192 rp nd lf 1a6 mo ty hf lz ax x7 3n 4y hz yg","197 ru ni lk 1ab mt u3 hk m4 b2 xc 3s 53 i4 yl","19a rx nl ln 1ae mw u6 hn m7 b5 xf 3w 57 i7 yo","19g s4 nq ls 1ak n1 ud hs mc ba xk 43 5e ic z7","19h s5 nr lt 1al n2 ue ht md bb xl 44 5f id z8","19i s6 ns lu 1am n3 uf hu me bc xm 45 5g ie z9","18z rm na lc 1a3 ml tv hc lw au x4 4v hw yd 2r","192 rp nd lf 1a6 mo ty hf lz ax x7 4y hz yg 2u","197 ru ni lk 1ab mt u3 hk m4 b2 xc 53 i4 yl 2z","19a rx nl ln 1ae mw u6 hn m7 b5 xf 57 i7 yo 32","19g s4 nq ls 1ak n1 ud hs mc ba xk 5e ic z7 37","19h s5 nr lt 1al n2 ue ht md bb xl 5f id z8 38","19i s6 ns lu 1am n3 uf hu me bc xm 5g ie z9 39","18z rm na lc 1a3 ml tv hc lw au x4 3k hw yd 2r","192 rp nd lf 1a6 mo ty hf lz ax x7 3n hz yg 2u","197 ru ni lk 1ab mt u3 hk m4 b2 xc 3s i4 yl 2z","19a rx nl ln 1ae mw u6 hn m7 b5 xf 3w i7 yo 32","19g s4 nq ls 1ak n1 ud hs mc ba xk 43 ic z7 37","19h s5 nr lt 1al n2 ue ht md bb xl 44 id z8 38","19i s6 ns lu 1am n3 uf hu me bc xm 45 ie z9 39","18z rm na lc 1a3 ml tv hc lw x4 3k 4v hw yd 2r","192 rp nd lf 1a6 mo ty hf lz x7 3n 4y hz yg 2u","197 ru ni lk 1ab mt u3 hk m4 xc 3s 53 i4 yl 2z","19a rx nl ln 1ae mw u6 hn m7 xf 3w 57 i7 yo 32","19g s4 nq ls 1ak n1 ud hs mc xk 43 5e ic z7 37","19h s5 nr lt 1al n2 ue ht md xl 44 5f id z8 38","19i s6 ns lu 1am n3 uf hu me xm 45 5g ie z9 39","18z rm na lc 1a3 ml tv lw au x4 3k 4v hw yd 2r","192 rp nd lf 1a6 mo ty lz ax x7 3n 4y hz yg 2u","197 ru ni lk 1ab mt u3 m4 b2 xc 3s 53 i4 yl 2z","19a rx nl ln 1ae mw u6 m7 b5 xf 3w 57 i7 yo 32","19g s4 nq ls 1ak n1 ud mc ba xk 43 5e ic z7 37","19h s5 nr lt 1al n2 ue md bb xl 44 5f id z8 38","19i s6 ns lu 1am n3 uf me bc xm 45 5g ie z9 39","18z rm na lc 1a3 ml tv hc lw au x4 3k 4v yd 2r","192 rp nd lf 1a6 mo ty hf lz ax x7 3n 4y yg 2u","197 ru ni lk 1ab mt u3 hk m4 b2 xc 3s 53 yl 2z","19a rx nl ln 1ae mw u6 hn m7 b5 xf 3w 57 yo 32","19g s4 nq ls 1ak n1 ud hs mc ba xk 43 5e z7 37","19h s5 nr lt 1al n2 ue ht md bb xl 44 5f z8 38","19i s6 ns lu 1am n3 uf hu me bc xm 45 5g z9 39","18z rm na 1a3 ml tv hc lw au x4 3k 4v hw yd 2r","192 rp nd 1a6 mo ty hf lz ax x7 3n 4y hz yg 2u","197 ru ni 1ab mt u3 hk m4 b2 xc 3s 53 i4 yl 2z","19a rx nl 1ae mw u6 hn m7 b5 xf 3w 57 i7 yo 32","19g s4 nq 1ak n1 ud hs mc ba xk 43 5e ic z7 37","19h s5 nr 1al n2 ue ht md bb xl 44 5f id z8 38","19i s6 ns 1am n3 uf hu me bc xm 45 5g ie z9 39","18z rm na lc 1a3 ml tv hc au x4 3k 4v hw yd 2r","192 rp nd lf 1a6 mo ty hf ax x7 3n 4y hz yg 2u","197 ru ni lk 1ab mt u3 hk b2 xc 3s 53 i4 yl 2z","19a rx nl ln 1ae mw u6 hn b5 xf 3w 57 i7 yo 32","19g s4 nq ls 1ak n1 ud hs ba xk 43 5e ic z7 37","19h s5 nr lt 1al n2 ue ht bb xl 44 5f id z8 38","19i s6 ns lu 1am n3 uf hu bc xm 45 5g ie z9 39","18z rm na lc 1a3 tv hc lw au x4 3k 4v hw yd 2r","192 rp nd lf 1a6 ty hf lz ax x7 3n 4y hz yg 2u","197 ru ni lk 1ab u3 hk m4 b2 xc 3s 53 i4 yl 2z","19a rx nl ln 1ae u6 hn m7 b5 xf 3w 57 i7 yo 32","19g s4 nq ls 1ak ud hs mc ba xk 43 5e ic z7 37","19h s5 nr lt 1al ue ht md bb xl 44 5f id z8 38","19i s6 ns lu 1am uf hu me bc xm 45 5g ie z9 39","18z rm lc 1a3 ml tv hc lw au x4 3k 4v hw yd 2r","192 rp lf 1a6 mo ty hf lz ax x7 3n 4y hz yg 2u","197 ru lk 1ab mt u3 hk m4 b2 xc 3s 53 i4 yl 2z","19a rx ln 1ae mw u6 hn m7 b5 xf 3w 57 i7 yo 32","19g s4 ls 1ak n1 ud hs mc ba xk 43 5e ic z7 37","19h s5 lt 1al n2 ue ht md bb xl 44 5f id z8 38","19i s6 lu 1am n3 uf hu me bc xm 45 5g ie z9 39","18z na lc 1a3 ml tv hc lw au x4 3k 4v hw yd 2r","192 nd lf 1a6 mo ty hf lz ax x7 3n 4y hz yg 2u","197 ni lk 1ab mt u3 hk m4 b2 xc 3s 53 i4 yl 2z","19a nl ln 1ae mw u6 hn m7 b5 xf 3w 57 i7 yo 32","19g nq ls 1ak n1 ud hs mc ba xk 43 5e ic z7 37","19h nr lt 1al n2 ue ht md bb xl 44 5f id z8 38","19i ns lu 1am n3 uf hu me bc xm 45 5g ie z9 39","18z rm na lc 1a3 ml hc lw au x4 3k 4v hw yd 2r","192 rp nd lf 1a6 mo hf lz ax x7 3n 4y hz yg 2u","197 ru ni lk 1ab mt hk m4 b2 xc 3s 53 i4 yl 2z","19a rx nl ln 1ae mw hn m7 b5 xf 3w 57 i7 yo 32","19g s4 nq ls 1ak n1 hs mc ba xk 43 5e ic z7 37","19h s5 nr lt 1al n2 ht md bb xl 44 5f id z8 38","19i s6 ns lu 1am n3 hu me bc xm 45 5g ie z9 39","18z rm na lc 1a3 ml tv hc lw au 3k 4v hw yd 2r","192 rp nd lf 1a6 mo ty hf lz ax 3n 4y hz yg 2u","197 ru ni lk 1ab mt u3 hk m4 b2 3s 53 i4 yl 2z","19a rx nl ln 1ae mw u6 hn m7 b5 3w 57 i7 yo 32","19g s4 nq ls 1ak n1 ud hs mc ba 43 5e ic z7 37","19h s5 nr lt 1al n2 ue ht md bb 44 5f id z8 38","19i s6 ns lu 1am n3 uf hu me bc 45 5g ie z9 39","18z rm na lc 1a3 ml tv hc lw au x4 3k 4v hw 2r","192 rp nd lf 1a6 mo ty hf lz ax x7 3n 4y hz 2u","197 ru ni lk 1ab mt u3 hk m4 b2 xc 3s 53 i4 2z","19a rx nl ln 1ae mw u6 hn m7 b5 xf 3w 57 i7 32","19g s4 nq ls 1ak n1 ud hs mc ba xk 43 5e ic 37","19h s5 nr lt 1al n2 ue ht md bb xl 44 5f id 38","19i s6 ns lu 1am n3 uf hu me bc xm 45 5g ie 39","rm na lc 1a3 ml tv hc lw au x4 3k 4v hw yd 2r","rp nd lf 1a6 mo ty hf lz ax x7 3n 4y hz yg 2u","ru ni lk 1ab mt u3 hk m4 b2 xc 3s 53 i4 yl 2z","rx nl ln 1ae mw u6 hn m7 b5 xf 3w 57 i7 yo 32","s4 nq ls 1ak n1 ud hs mc ba xk 43 5e ic z7 37","s5 nr lt 1al n2 ue ht md bb xl 44 5f id z8 38","s6 ns lu 1am n3 uf hu me bc xm 45 5g ie z9 39","18z rm na lc ml tv hc lw au x4 3k 4v hw yd 2r","192 rp nd lf mo ty hf lz ax x7 3n 4y hz yg 2u","197 ru ni lk mt u3 hk m4 b2 xc 3s 53 i4 yl 2z","19a rx nl ln mw u6 hn m7 b5 xf 3w 57 i7 yo 32","19g s4 nq ls n1 ud hs mc ba xk 43 5e ic z7 37","19h s5 nr lt n2 ue ht md bb xl 44 5f id z8 38","19i s6 ns lu n3 uf hu me bc xm 45 5g ie z9 39","kf kp 13p 13q","o4 oe 13r 13s","ff rf 19z 5r ki 14m d2 uj 103 11u 14q 5q 5o 5p d1 0 165","58 yp 10j","9h jw go","r3 rc 13t 13u","19g s4 nq ls 1ak n1 ud hs mc ba xk 43 5e ic z7 37","t5 te 13v 13w","w5 we 13x 13y","xn xo","7e xs xu","yx 7f","yx 7f ap","zz 7h","zz 7h ar","11x 11y","12g 12p 13z 140","zy yw","16m 142 16d 141"],"shaped":{"3a.aaaa":"a,1 1l,1n 2h,28 6t,6k bp,bg kg,k7 o5,nw jt,ol r4,qv t6,sx w6,vy 12h,128","2aaaaaa":"a,4*3 1l,1e*3 2h,2b*3 6t,6n*3 9d,96*3 ab,a4*3 bp,bj*3 jt,jo*3 kg,ka*3 o5,nz*3 r4,qy*3 t6,t0*3 w6,w1*3 12h,12b*3 16f,167*3","3abaaba":"a,12s,5*3 12s,a,6 1l,12s,1f*3 12s,1l,1g 2h,12s,2c*3 12s,2h,2d 6t,12s,6o*3 12s,6t,6p ab,12s,a5*3 12s,ab,a6 bp,12s,bk*3 12s,bp,bl kg,12s,kb*3 12s,kg,kc o5,12s,o0*3 12s,o5,o1 q6,q1,q2*6 r4,12s,qz*3 12s,r4,r0 t6,12s,t1*3 12s,t6,t2 w6,12s,w2*3 12s,w6,w3 12h,12s,12c*3 12s,12h,12d 16f,12s,168*3 12s,16f,169","3a.abbbbbb":"jm,13e,7*6 jm,13g,1h*6 jm,13h,2e*6 jm,13j,6q*6 jm,13m,a8*6 jm,13n,bm*6 jm,13p,kd*6 jm,13r,o2*6 jm,13t,r1*6 jm,13v,t3*6 jm,13x,w4*6 jm,13z,12e*6 jm,142,16c*6","2aa":"a,b 1l,1m 2h,2i 37,2u*3 43,3n*3 5e,4y*3 6t,6u ab,ac ba,ax*3 bp,bq hs,hf*3 ic,hz*3 jt,ir kg,kh ls,lf*3 mc,lz*3 gn,mf n1,mo*3 nq,nd*3 o5,o6 op,oq*3 r4,r5 s4,rp*3 sv,sw*3 t6,t7 ud,ty*3 uu,v0 w6,w7 xk,x7*3 z7,yg*3 12h,12i 12u,133 16f,16g 19g,192*3 1ak,1a6*3","3aaa...aaa":"13e,d*6 13g,1o*6 13h,2k*6 13j,6w*6 13m,ae*6 13n,bs*6 13p,kk*6 13r,o9*6 13t,r7*6 13v,t9*6 13x,w9*6 13z,12k*6 142,16i*6","3aaaaaa.b.":"a,12s,e*3 1l,12s,1p*3 2h,12s,2l*3 37,12s,2q 43,12s,3j 5e,12s,4u 6t,12s,6x*3 ab,12s,af*3 ba,12s,at bp,12s,bt*3 hs,12s,hb ic,12s,hv kg,12s,kl*3 ls,12s,lb mc,12s,lv n1,12s,mk nq,12s,n9 o5,12s,oa*3 r4,12s,r8*3 s4,12s,rl t6,12s,ta*3 ud,12s,tu w6,12s,wa*3 xk,12s,x3 z7,12s,yc 12h,12s,12l*3 16f,12s,16j*3 19g,12s,18y 1ak,12s,1a2","3aaa":"a,f*6 r,s*6 1i,1j*6 1l,1q*6 2h,2m*6 2v,2x*6 38,2z 37,38*6 3a,3b*6 3o,3q*6 44,3s 43,44*6 18w,4j 4s,4p*6 4z,51*6 5f,53 5e,5f*6 5x,5z*6 6t,6y*6 7u,7r*6 7q,7v*6 87,88*6 8b,8c*6 ab,ag*6 am,an*6 ap,aq*6 ar,as*6 ay,b0*6 bb,b2 ba,bb*6 bp,bu*6 by,bz*6 co,cl*6 d0,cx*6 dj,dk*6 ek,eh*6 f5,f6*6 h5,h6*6 hg,hi*6 ht,hk hs,ht*6 i0,i2*6 id,i4 ic,id*6 kg,km*6 lg,li*6 lt,lk ls,lt*6 m0,m2*6 md,m4 mc,md*6 mp,mr*6 n2,mt n1,n2*6 ne,ng*6 nr,ni nq,nr*6 o5,ob*6 or,os*6 oy,ov*6 p4,p1*6 q6,q3*6 r4,r9*6 rq,rs*6 s5,ru s4,s5*6 sj,sk*6 sr,so*6 t6,tb*6 146,tg*3 tz,u1*6 ue,u3 ud,ue*6 uq,ur*6 uy,uv*6 uu,v1*6 v8,v5*6 v4,v9*6 vc,vd*6 vg,vh*6 vk,vl*6 vn,vo*6 vq,vr*6 vu,vv*6 w6,wb*6 wq,wo*6 wn,wt*6 x8,xa*6 xl,xc xk,xl*6 ~3s,xp*6 ~3t,xv*6 yh,yj*6 z8,yl yu,yr*6 ~3u,yy*6 z7,z8*6 zn,zk*6 ~3w,100*6 117,118*6 11a,11b*6 11d,11e*6 11g,11h*6 11n,11m*6 11r,11o*6 12h,12m*6 12z,12w*6 12u,135*6 im,13a*4 14b,148*6 147,14e*6 15m,15j*6 15i,15n*6 16f,16k*6 171,172*6 17f,17g*6 17v,17w*6 18a,18b*6 18q,18r*6 193,195*6 19h,197 19g,19h*6 1a7,1a9*6 1al,1ab 1ak,1al*6","3a..aa.aaa":"a,g*4 r,t*4 1i,1k*4 1l,1r*4 2h,2n*4 2v,2y*4 37,39*4 3a,3c*4 3o,3r*4 43,45*4 4s,4q*4 4z,52*4 5e,5g*4 5x,60*4 6t,6z*4 7u,7s*4 7q,7w*4 87,89*4 8b,8d*4 ab,ah*4 am,ao*4 ay,b1*4 ba,bc*4 bp,bv*4 by,c0*4 co,cm*4 d0,cy*4 dj,dl*4 ek,ei*4 f5,f7*4 h5,h7*4 hg,hj*4 hs,hu*4 i0,i3*4 ic,ie*4 kg,kn*4 lg,lj*4 ls,lu*4 m0,m3*4 mc,me*4 mp,ms*4 n1,n3*4 ne,nh*4 nq,ns*4 o5,oc*4 or,ot*4 oy,ow*4 p4,p2*4 q6,q4*4 r4,ra*4 rq,rt*4 s4,s6*4 sj,sl*4 sr,sp*4 t6,tc*4 tz,u2*4 ud,uf*4 uq,us*4 uy,uw*4 uu,v2*4 v8,v6*4 v4,va*4 vc,ve*4 vg,vi*4 vk,vm*4 vn,vp*4 vq,vs*4 vu,vw*4 w6,wc*4 wq,wp*4 wn,wu*4 x8,xb*4 xk,xm*4 ~3s,xq*4 ~3t,xw*4 yh,yk*4 yu,ys*4 ~3v,yz*4 z7,z9*4 zn,zl*4 ~3x,101*4 117,119*4 11a,11c*4 11d,11f*4 11r,11p*4 12h,12n*4 12z,12x*4 12u,137*4 14b,149*4 147,14g*4 15m,15k*4 15i,15o*4 16f,16l*4 171,173*4 17f,17h*4 17v,17x*4 18a,18c*4 18q,18s*4 193,196*4 19g,19i*4 1a7,1aa*4 1ak,1am*4","3aaaaaa":"a,h*2 r,u*6 1l,1s*2 2h,2o*2 34,35*16 3a,3d*6 40,41*16 4s,4r*6 5b,5c*16 5x,61*6 6t,70*2 7u,7t*6 7q,7x*6 87,8a*6 8b,8e*6 9d,8z*16 ab,aj*2 b7,b8*16 bp,bw*2 co,cn*6 d0,cz*6 dj,dm*6 ek,ej*6 g8,ga*16 h5,h8*6 hp,hq*16 i9,ia*16 jt,jj*16 kg,ko*2 lp,lq*16 m9,ma*16 my,mz*16 nn,no*16 o5,od*2 or,ou*6 oy,ox*6 p4,p3*6 q6,q5*6 r4,rb*2 s0,s1*16 sr,sq*6 t6,td*2 u9,ua*16 uy,ux*6 uu,v3*6 v8,v7*6 v4,vb*6 vc,vf*6 vg,vj*6 vq,vt*6 vu,vx*6 w6,wd*2 wn,wv*6 xh,xi*16 yu,yt*6 yx,z0*6 z3,z4*16 zn,zm*6 zz,102*6 11r,11q*6 12h,12o*2 12z,12y*6 14b,14a*6 147,14h*6 15m,15l*6 15i,15p*6 16f,16n*2 19c,19d*16 1ah,1ai*16","2aaaa":"9,i*3 p,n 2g,2p*3 4o,4s 6s,71*3 vc,7u*4 7z,7y 9d,9o ~2,9x ai,a9*3 90,am*4 yx,ap*4 zz,ar*4 bo,bx*3 vg,co*4 co,d0*4 un,dz eg,ek*4 ev,f5*4 gj,gi iu,it iv,iw jt,k2 kf,kp*3 xz,l2 nu,nt o4,oe*3 ss,p4*4 q1,q6 r3,rc*3 s9,sj*4 sn,sr*4 t5,te*3 r,uq*4 1v,ut*4 3a,uu*4 uu,uy*4 5x,v4*4 v4,v8*4 7q,vc*4 87,vg*4 dj,vk*4 h5,vn*4 147,vq*4 15i,vu*4 w5,we*3 ws,wn wf,xn*4 xr,xs xs,xt*4 yw,yx zj,zn zy,zz 11t,11n 11n,11r*4 12g,12p*3 12u,12z*4 13e,13f*3 13h,13i*3 13j,13k*3 13m,13l*3 13n,13o*3 13p,13q*3 13r,13s*3 13t,13u*3 13v,13w*3 13x,13y*3 13z,140*3 142,141*3 vq,14b*4 14f,147 vu,15m*4 16m,16d*3 16s,171*4 175,17f*4 17l,17v*4 180,18a*4 18g,18q*4 13d,19g","3abaacaaba":"jt,12s,ze,j*6","3aaa.b.bbb":"jk,jt,w","3aaa.a.aba":"12s,11h,11","1abc":"fp,12s,fb,13*4 fb,9d,12s,5h 9h,~a,12s,9n*4 ~a,12s,~3y,11z*4 jt,12s,~2,15b*2","1aa":"1q,1i 5x,5y*2 7v,78 an,79 88,7a q3,7b so,7c v1,7d xv,7e yy,7f zk,7g 100,7h 12w,7j 14e,7k 15n,7l 15j,7m f6,eu sk,s8 xp,xo xs,xu*2 ~2,12s*4 1a,12s 172,16q 17g,174 17w,17k 18b,17z 18r,18f","3abaa.aaba":"~2,~3,1t","3aaaabaccc":"g8,qa,re,1x jt,g3,11g,3f","3aaabbbaaa":"~2,iv,22 ~2,4b,4c ~2,~3,77 al,gi,zp","3aaabbb":"37,~2,2r 43,~2,3k 5e,~2,4v ba,~2,au hs,~2,hc ic,~2,hw ls,~2,lc mc,~2,lw n1,~2,ml nq,~2,na s4,~2,rm ud,~2,tv xk,~2,x4 z7,~2,yd 19g,~2,18z 1ak,~2,1a3","3aaabcb":"l2,g8,37,32 l2,g8,43,3w l2,g8,5e,57 l2,g8,ba,b5 l2,g8,hs,hn l2,g8,ic,i7 l2,g8,ls,ln l2,g8,mc,m7 l2,g8,n1,mw l2,g8,nq,nl l2,g8,s4,rx l2,g8,ud,u6 l2,g8,xk,xf l2,g8,z7,yo l2,g8,19g,19a l2,g8,1ak,1ae","3aaaabaaaa":"g8,30,34*8 ga,30,35*8 14u,30,36*8 g8,3t,40*8 ga,3t,41*8 14u,3t,42*8 g8,54,5b*8 ga,54,5c*8 14u,54,5d*8 pz,in,8p 9d,72,94 9h,9n,9e g8,b3,b7*8 ga,b3,b8*8 14u,b3,b9*8 ws,30,by g6,11x,dw re,en,el go,oj,gb gn,x,gq go,67,gt go,be,gv g8,hl,hp*8 ga,hl,hq*8 14u,hl,hr*8 g8,i5,i9*8 ga,i5,ia*8 14u,i5,ib*8 12s,l2,k3 ~2,d4,k6 jw,152,kt g8,ll,lp*8 ga,ll,lq*8 14u,ll,lr*8 g8,m5,m9*8 ga,m5,ma*8 14u,m5,mb*8 g8,mu,my*8 ga,mu,mz*8 14u,mu,n0*8 7j,jt,n6 g8,nj,nn*8 ga,nj,no*8 14u,nj,np*8 tg,8n,of ~2,za,qu g8,rv,s0*8 ga,rv,s1*8 14u,rv,s2*8 12s,~3p,st g8,u4,u9*8 ga,u4,ua*8 14u,u4,ub*8 g8,xd,xh*8 ga,xd,xi*8 14u,xd,xj*8 e3,8n,yb g8,ym,z3*8 ga,ym,z4*8 14u,ym,z5*8 jw,11z,11w g8,198,19c*8 ga,198,19d*8 14u,198,19e*8 g8,1ac,1ah*8 ga,1ac,1ai*8 14u,1ac,1aj*8","3abaacaaaa":"d4,47,~7,47*2 d4,86,8b,86*2 d4,e2,zz,e2*2 d4,f9,eg,f9*2 d4,fr,4k,fr*2 d4,j3,14u,j3*2 d4,qs,qt,qs*2 d4,y3,14u,y3*2 d4,zq,qt,zq*2 d4,10e,8b,10e*2 d4,10f,14u,10f*2 d4,10s,87,10s*2 d4,11l,3a,11l*2 d4,124,xn,124*2 d4,14x,wn,14x*2 d4,15x,8b,15x*2 d4,163,87,163*2 d4,18e,14u,18e*2 d4,19j,or,19j*2","3aaaaaaaaa":"4a,49 82,83 9d,90 9h,9d d4,d6 dx,dy e7,e8 gn,gm go,gn jt,jk jw,jt kv,ku qk,qe y5,y6 y7,y8 y9,ya za,zb zo,zi 10z,110","3.aba.b.ab":"12s,13d,4e","3a.a.a.":"~2,4f*4 jt,5l 4o,fv g8,g9*3","3.a.bbb":"3h,~8,4n jt,12u,139","1ab":"13d,l2,5n 13d,iv,66 3h,wf,ef*4 6a,152,k4 12s,8b,l9 iq,4k,n8 za,12s,ze 10z,ug,12t ~a,12s,152*4","3aaabcbddd":"ok,145,~9,18w,5w","3.a.aba":"p,108,62 l2,jt,zu","3.a.abaccc":"12s,~a,~b,65 ze,xr,12u,8m 12s,~3y,~b,11v","2a..b":"fn,67,68 fn,16a,16b","2aabbbb":"tg,~2,69 fp,~2,fo jt,~2,114","3a.aa.aaaa":"jt,6c ~3,8o","3aaaa.aaaa":"~2,72 ~8,g3","3.a.aba.a.":"gn,za,80 jt,za,8n za,gi,zc ~b,g3,115 gj,13,121*2 za,im,14t p,g8,14y*2","2abba":"dn,ha,85*4 8b,xr,dj*2 q1,qb,yu","3aba":"18w,8g,8x*8","2aaab.b":"9d,12s,8y d4,12s,d5 gn,12s,gr jt,12s,ji ~8,12s,12v ~2,12s,19t","3a.aa.a":"9d,91 d4,d7 gn,gs jt,jl l2,l3","3.a.aba.c.":"90,3h,za,92*4 ev,3h,za,ex*4 s9,3h,za,sb*4 16s,3h,za,16t*4 175,3h,za,177*4 17l,3h,za,17n*4 180,3h,za,182*4 18g,3h,za,18i*4","1aba":"9h,9d,93 t5,zi,9y jw,jt,jm 10q,72,10p","3a.aaaaaaa":"9d,95 d4,d8 gn,gu jt,jn l2,l4","3.a.a.a.a.":"90,99*4 4o,cj ev,f2*4 s9,sg*4 16s,16y*4 175,17c*4 17l,17s*4 180,187*4 18g,18n*4","3aaaa.a":"9d,9a d4,d9 gn,gw jt,jq l2,l5 15s,15r","2aa.b.b":"9d,12s,9b d4,12s,da gn,12s,gx jt,12s,jr ~8,12s,131 ~2,12s,19u","3aaaa.aa.a":"9d,9f d4,dc gn,gz jt,ju l2,l7","3aaa.b..b.":"9d,12s,9j d4,12s,df gn,12s,h1 jt,12s,jy ~8,12s,132 ~2,12s,19v","1abb":"9d,12s,9k d4,12s,dg gn,12s,h2 jt,12s,jz p,9d,12q ~8,12s,134 ~2,12s,19w","3..a.b.b..":"9d,12s,9l d4,12s,dh gn,12s,h3 jt,12s,k0 ~8,12s,136 ~2,12s,19x","1aab":"9d,12s,9m d4,12s,di gn,12s,h4 jt,12s,k1 ~8,12s,138 ~2,12s,19y","3aaaabacdc":"jt,9x,za,e0,9w","3abacdc.a.":"12s,jt,13d,15b,ak","3aaabbbccc":"g8,xr,~3,c1","3a.aabaaca":"jt,133,za,d3*6 gn,12s,za,wm*6","3aaaabaaca":"8b,4e,za,dq g8,en,g6,ed","3aaaa.aaba":"8b,za,e0","3.a.bcbccc":"4b,d4,re,ec","3..a.aba.b":"12s,13d,fn","3abac.c":"12s,135,~2,if","3a.aaba.a.":"jt,72,ix","3a.aaaaa.a":"12s,ks*3 l2,l6","3aa.aa...a":"13d,l0*2","3aaa.b..a.":"~3,4c,l8","1aaa":"9d,mg","2aabb":"13d,~2,n7","2.ab.":"~3n,tg,py","3aaabbcaaa":"8b,za,xr,rd","3aaabcbbdb":"~2,8b,jt,za,ug","3a.aabaa.a":"jt,12s,y2*16","3abaccc":"ze,za,12u,zg","3abaa.aa.a":"1a,13d,104*6","3ababbbaba":"ws,wr,10b","2.aa.":"jt,10h","3abaaaa.a.":"~2,jt,10l","3ababababa":"ih,~40,150","3a..aaaa.a":"z,19r"},"loose":"a,2 72,1,3 ~0,a*4 dj,8b,r*2 1a,1a,1a,1a,1a,1a,1a,1a,1a,1b 1l,1c 72,1n,1d ~1,1l*2 4f,23,23,23,23,23,23,25 2h,29 72,28,2a ~4,2h*4 66,30,2t 30,zy,zy,zy,zy,ha,ha,ha,ha,2w*8 jh,30 19n,30 3h,3g*2 66,3t,3m 3t,zy,zy,zy,zy,ha,ha,ha,ha,3p*8 kv,3t 9p,3t sn,sn,sn,sn,sn,sn,sn,sn,sn,3x 48,4a*3 49,4a*9 tg,tg,tg,l2,4b tg,161,4d 66,54,4x 54,zy,zy,zy,zy,ha,ha,ha,ha,50*8 8g,54 6t,6l 72,6k,6m ~c,6t*4 72,ol,73 83,82*9 90,9d*9 16s,9d*9 9d,9h*9 tg,a1,a0 ab,a3 ~d,ab*4 66,b3,aw b3,zy,zy,zy,zy,ha,ha,ha,ha,az*8 3t,i5,b3*2 uh,b3*2 bp,bh 72,bg,bi ~e,bp*4 d6,d4*9 dy,dx*9 30,~f,2r 30,~g,2u 30,~h,2z 30,~i,32 30,~j,37 30,~k,38 30,~l,39 3t,~m,3k 3t,~n,3n 3t,~o,3s 3t,~p,3w 3t,~q,43 3t,~r,44 3t,~s,45 54,~t,4v 54,~u,4y 54,~v,53 54,~w,57 54,~x,5e 54,~y,5f 54,~z,5g b3,~10,au b3,~11,ax b3,~12,b2 b3,~13,b5 b3,~14,ba b3,~15,bb b3,~16,bc hl,~17,hc hl,~18,hf hl,~19,hk hl,~1a,hn hl,~1b,hs hl,~1c,ht hl,~1d,hu i5,~1e,hw i5,~1f,hz i5,~1g,i4 i5,~1h,i7 i5,~1i,ic i5,~1j,id i5,~1k,ie ll,~1l,lc ll,~1m,lf ll,~1n,lk ll,~1o,ln ll,~1p,ls ll,~1q,lt ll,~1r,lu m5,~1s,lw m5,~1t,lz m5,~1u,m4 m5,~1v,m7 m5,~1w,mc m5,~1x,md m5,~1y,me mu,~1z,ml mu,~20,mo mu,~21,mt mu,~22,mw mu,~23,n1 mu,~24,n2 mu,~25,n3 nj,~26,na nj,~27,nd nj,~28,ni nj,~29,nl nj,~2a,nq nj,~2b,nr nj,~2c,ns rv,~2d,rm rv,~2e,rp rv,~2f,ru rv,~2g,rx rv,~2h,s4 rv,~2i,s5 rv,~2j,s6 u4,~2k,tv u4,~2l,ty u4,~2m,u3 u4,~2n,u6 u4,~2o,ud u4,~2p,ue u4,~2q,uf xd,~2r,x4 xd,~2s,x7 xd,~2t,xc xd,~2u,xf xd,~2v,xk xd,~2w,xl xd,~2x,xm ym,~2y,yd ym,~2z,yg ym,~30,yl ym,~31,yo ym,~32,z7 ym,~33,z8 ym,~34,z9 198,~35,18z 198,~36,192 198,~37,197 198,~38,19a 198,~39,19g 198,~3a,19h 198,~3b,19i 1ac,~3c,1a3 1ac,~3d,1a6 1ac,~3e,1ab 1ac,~3f,1ae 1ac,~3g,1ak 1ac,~3h,1al 1ac,~3i,1am e8,e7*9 eo,3g,en 122,58,145,fc tg,4s,fe ih,3g,~a,fg*3 ih,tg,fl*3 jt,fp,fq tg,s7,fu g3,ol,g4 k3,ge,gf gm,gn*9 gn,go*9 dj,xr,h5 66,hl,he hl,zy,zy,zy,zy,ha,ha,ha,ha,hh*8 30,198,hl*2 81,hl 66,i5,hy i5,zy,zy,zy,zy,ha,ha,ha,ha,i1*8 18w,18w,18w,18w,18w,18w,18w,18w,18w,im it,g9,g9,g9,g9,iu*4 ix,ol,iy jk,jt*9 jt,jw*9 kg,k8 72,k7,k9 ~3j,kg*4 ku,kv*9 66,ll,le ll,zy,zy,zy,zy,ha,ha,ha,ha,lh*8 3y,ll 3t,198,ll*2 66,m5,ly m5,zy,zy,zy,zy,ha,ha,ha,ha,m1*8 18,m5 30,198,198,m5*3 hl,198,m5*2 s7,m5 19f,m5 66,mu,mn mu,zy,zy,zy,zy,ha,ha,ha,ha,mq*8 i5,198,mu*2 66,nj,nc nj,zy,zy,zy,zy,ha,ha,ha,ha,nf*8 m,nj 3t,ym,u4,nj*3 3t,ym,ym,198,nj*4 mh,nj*2 xd,u4,nj*2 3g,10z,nu o5,nx 72,nw,ny ~3k,o5*4 oj,oj,oj,oj,oj,oj,oj,oj,oj,oh oj,oi tg,eb,on 8b,op,or 8b,161,or 12z,op,oy 12z,161,oy p0,o8,p5 ~3m,~3m,4f,p8 dp,dp,dp,dp,dp,dp,dp,dp,dp,pb qb,qb,qb,qb,qb,qb,qb,qb,qb,qc qo,qo,qo,qo,gn,gn,gn,gn,qk qe,qk*9 r4,qw 72,qv,qx ~3o,r4*4 66,rv,ro rv,zy,zy,zy,zy,ha,ha,ha,ha,rr*8 rk,rv s3,rv ym,1ac,rv*2 153,rv j6,j6,j6,j6,j6,j6,j6,j6,j6,sn p0,18w,ss t6,sy 72,sx,sz ~3q,t6*4 66,u4,tx u4,zy,zy,zy,zy,ha,ha,ha,ha,u0*8 5v,u4 tk,u4*2 u7,u4 uc,u4 ym,198,u4*2 uu,uz w6,vz 72,vy,w0 ~3r,w6*4 147,147,147,147,147,147,147,147,147,wj ws,ws,ws,ws,ws,ws,ws,ws,ws,wq x0,145,~9,x1 x0,x2*4 66,xd,x6 xd,zy,zy,zy,zy,ha,ha,ha,ha,x9*8 3t,ym,xd*2 19,8v,4f,67,58,y1 19,8v,4f,67,yp,y1 19,8v,4f,67,10j,y1 y6,y5*9 y8,y7*9 ya,y9*9 66,ym,yf ym,zy,zy,zy,zy,ha,ha,ha,ha,yi*8 23,ym wg,ym zs,ym*2 z6,ym zb,za*9 zi,zo*9 tg,19o,10x 110,10z*9 12h,129 72,128,12a ~3z,12h*4 12u,130 iu,145*3 146,145 4f,~3m,~3m,m,14l 4f,~3m,~3m,18,14l 4f,~3m,~3m,3y,14l 4f,~3m,~3m,81,14l 4f,~3m,~3m,9p,14l 4f,~3m,~3m,be,14l 4f,~3m,~3m,gv,14l 4f,~3m,~3m,mi,14l 4f,~3m,~3m,rk,14l 4f,~3m,~3m,s3,14l 4f,~3m,~3m,s7,14l 4f,~3m,~3m,uc,14l 4f,~3m,~3m,wg,14l 4f,~3m,~3m,z6,14l 4f,~3m,~3m,153,14l 4f,~3m,~3m,19f,14l 4f,~3m,~3m,19n,14l 150,ol,151 72,15b,157 16f,166 ~41,16f*4 79,iv,16q 8z,iv,16r 90,iv,16s 92,iv,16t 93,iv,16u 94,iv,16v 96,iv,16w 98,iv,16x 99,iv,16y 9e,iv,16z 9o,iv,170 am,iv,171 an,iv,172 ao,iv,173 eu,iv,174 ew,iv,176 ex,iv,177 ey,iv,178 ez,iv,179 f0,iv,17a ev,iv,175 f1,iv,17b f2,iv,17c f3,iv,17d f4,iv,17e f5,iv,17f f6,iv,17g f7,iv,17h f8,iv,17i mg,iv,17j s8,iv,17k sa,iv,17m sb,iv,17n sc,iv,17o sd,iv,17p se,iv,17q s9,iv,17l sf,iv,17r sg,iv,17s sh,iv,17t si,iv,17u sj,iv,17v sk,iv,17w sl,iv,17x sm,iv,17y 18f,iv,17z 18h,iv,181 18i,iv,182 18j,iv,183 18k,iv,184 18l,iv,185 18g,iv,180 18m,iv,186 18n,iv,187 18o,iv,188 18p,iv,189 18q,iv,18a 18r,iv,18b 18s,iv,18c 18t,iv,18d im,18w*9 66,198,191 198,zy,zy,zy,zy,ha,ha,ha,ha,194*8 4a,198 mi,198 4k,19l*4 4b,jh,fb,1a0 66,1ac,1a5 1ac,zy,zy,zy,zy,ha,ha,ha,ha,1a8*8 be,1ac gv,1ac 14i,1ac*2 19k,1ac","turned":"~5,30,1,1,0,2s ~6,30,1,1,0,33 ~5,3t,1,1,0,3l ~6,3t,1,1,0,3z ~5,54,1,1,0,4w ~6,54,1,1,0,5a ~5,b3,1,1,0,av ~6,b3,1,1,0,b6 ~5,hl,1,1,0,hd ~6,hl,1,1,0,ho ~5,i5,1,1,0,hx ~6,i5,1,1,0,i8 ~5,ll,1,1,0,ld ~6,ll,1,1,0,lo ~5,m5,1,1,0,lx ~6,m5,1,1,0,m8 ~5,mu,1,1,0,mm ~6,mu,1,1,0,mx ~5,nj,1,1,0,nb ~6,nj,1,1,0,nm ~3l,of,1,8,1,= ~5,rv,1,1,0,rn ~6,rv,1,1,0,rz ~5,u4,1,1,0,tw ~6,u4,1,1,0,u8 ~5,xd,1,1,0,x5 ~6,xd,1,1,0,xg ~5,ym,1,1,0,ye ~6,ym,1,1,0,z2 ~5,198,1,1,0,190 ~6,198,1,1,0,19b ~5,1ac,1,1,0,1a4 ~6,1ac,1,1,0,1ag"}},"blocks":[["air void_air cave_air",{"f":0}],["stone",{"f":1}],["granite polished_granite diorite polished_diorite andesite polished_andesite cobblestone sandstone chiseled_sandstone cut_sandstone bricks mossy_cobblestone netherrack stone_bricks mossy_stone_bricks cracked_stone_bricks chiseled_stone_bricks mud_bricks resin_block resin_bricks chiseled_resin_bricks nether_bricks end_stone quartz_block chiseled_quartz_block white_terracotta orange_terracotta magenta_terracotta light_blue_terracotta yellow_terracotta lime_terracotta pink_terracotta gray_terracotta light_gray_terracotta cyan_terracotta purple_terracotta blue_terracotta brown_terracotta green_terracotta red_terracotta black_terracotta prismarine prismarine_bricks dark_prismarine terracotta coal_block red_sandstone chiseled_red_sandstone cut_red_sandstone smooth_stone smooth_sandstone smooth_quartz smooth_red_sandstone purpur_block end_stone_bricks magma_block red_nether_bricks white_concrete orange_concrete magenta_concrete light_blue_concrete yellow_concrete lime_concrete pink_concrete gray_concrete light_gray_concrete cyan_concrete purple_concrete blue_concrete brown_concrete green_concrete red_concrete black_concrete dead_tube_coral_block dead_brain_coral_block dead_bubble_coral_block dead_fire_coral_block dead_horn_coral_block blackstone polished_blackstone polished_blackstone_bricks cracked_polished_blackstone_bricks chiseled_polished_blackstone chiseled_nether_bricks cracked_nether_bricks quartz_bricks tuff polished_tuff chiseled_tuff tuff_bricks chiseled_tuff_bricks sulfur polished_sulfur sulfur_bricks chiseled_sulfur cinnabar polished_cinnabar cinnabar_bricks chiseled_cinnabar calcite polished_calcite polished_calcite_bricks dripstone_block cobbled_deepslate polished_deepslate deepslate_tiles deepslate_bricks chiseled_deepslate cracked_deepslate_bricks cracked_deepslate_tiles smooth_basalt raw_iron_block raw_copper_block raw_gold_block",{"f":2}],["grass_block podzol mycelium",{"p":{"snowy":["true","false"]},"d":["false"],"f":3}],["dirt coarse_dirt sponge wet_sponge lapis_block diamond_block snow_bricks soul_soil packed_mud nether_wart_block dried_kelp_block warped_wart_block shroomlight honeycomb_block netherite_block ancient_debris amethyst_block chiseled_soulshale rooted_dirt",{"f":4}],["oak_planks spruce_planks birch_planks jungle_planks acacia_planks cherry_planks dark_oak_planks pale_oak_planks mangrove_planks poplar_planks bamboo_planks bamboo_mosaic crafting_table cartography_table fletching_table smithing_table crimson_planks warped_planks",{"f":5}],["pale_oak_wood oak_log spruce_log birch_log jungle_log acacia_log cherry_log dark_oak_log pale_oak_log mangrove_log poplar_log bamboo_block stripped_spruce_log stripped_birch_log stripped_jungle_log stripped_acacia_log stripped_cherry_log stripped_dark_oak_log stripped_pale_oak_log stripped_oak_log stripped_mangrove_log stripped_poplar_log stripped_bamboo_block oak_wood spruce_wood birch_wood jungle_wood acacia_wood cherry_wood dark_oak_wood mangrove_wood poplar_wood stripped_oak_wood stripped_spruce_wood stripped_birch_wood stripped_jungle_wood stripped_acacia_wood stripped_cherry_wood stripped_dark_oak_wood stripped_pale_oak_wood stripped_mangrove_wood stripped_poplar_wood warped_stem stripped_warped_stem warped_hyphae stripped_warped_hyphae crimson_stem stripped_crimson_stem crimson_hyphae stripped_crimson_hyphae",{"p":{"axis":["x","y","z"]},"d":["y"],"f":5}],["oak_sapling spruce_sapling birch_sapling jungle_sapling acacia_sapling cherry_sapling dark_oak_sapling pale_oak_sapling poplar_sapling",{"p":{"stage":["0","1"]},"d":["0"],"f":6}],["mangrove_propagule",{"p":{"age":["0","1","2","3","4"],"hanging":["true","false"],"stage":["0","1"],"waterlogged":["true","false"]},"d":["0","false","0","false"],"by":["age","waterlogged"],"f":[7,8,7,8,7,8,7,8,9,6]}],["bedrock",{"f":10}],["water lava",{"p":{"level":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["0"],"f":11}],["sand red_sand white_concrete_powder orange_concrete_powder magenta_concrete_powder light_blue_concrete_powder yellow_concrete_powder lime_concrete_powder pink_concrete_powder gray_concrete_powder light_gray_concrete_powder cyan_concrete_powder purple_concrete_powder blue_concrete_powder brown_concrete_powder green_concrete_powder red_concrete_powder black_concrete_powder",{"f":12}],["suspicious_sand suspicious_gravel",{"p":{"dusted":["0","1","2","3"]},"d":["0"],"f":13}],["gravel",{"f":14}],["gold_ore deepslate_gold_ore",{"f":15}],["iron_ore deepslate_iron_ore",{"f":16}],["coal_ore deepslate_coal_ore",{"f":17}],["nether_gold_ore lapis_ore deepslate_lapis_ore gilded_blackstone copper_ore deepslate_copper_ore",{"f":18}],["mangrove_roots",{"p":{"waterlogged":["true","false"]},"d":["false"],"by":["waterlogged"],"f":[19,20]}],["muddy_mangrove_roots ochre_froglight verdant_froglight pearlescent_froglight",{"p":{"axis":["x","y","z"]},"d":["y"],"f":4}],["oak_leaves spruce_leaves birch_leaves jungle_leaves acacia_leaves cherry_leaves dark_oak_leaves pale_oak_leaves mangrove_leaves red_poplar_leaves orange_poplar_leaves yellow_poplar_leaves azalea_leaves flowering_azalea_leaves",{"p":{"distance":["1","2","3","4","5","6","7"],"persistent":["true","false"],"waterlogged":["true","false"]},"d":["7","false","false"],"by":["waterlogged"],"f":[21,22]}],["glass white_stained_glass orange_stained_glass magenta_stained_glass light_blue_stained_glass yellow_stained_glass lime_stained_glass pink_stained_glass gray_stained_glass light_gray_stained_glass cyan_stained_glass purple_stained_glass blue_stained_glass brown_stained_glass green_stained_glass red_stained_glass black_stained_glass",{"f":23}],["dispenser dropper",{"p":{"facing":["north","east","south","west","up","down"],"triggered":["true","false"]},"d":["north","false"],"f":24}],["note_block",{"p":{"instrument":["harp","basedrum","snare","hat","bass","flute","bell","guitar","chime","xylophone","iron_xylophone","cow_bell","didgeridoo","bit","banjo","pling","trumpet","trumpet_exposed","trumpet_oxidized","trumpet_weathered","zombie","skeleton","creeper","dragon","wither_skeleton","piglin","custom_head"],"note":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24"],"powered":["true","false"]},"d":["harp","0","false"],"f":5}],["white_bed orange_bed magenta_bed light_blue_bed yellow_bed lime_bed pink_bed gray_bed light_gray_bed cyan_bed purple_bed blue_bed brown_bed green_bed red_bed black_bed",{"p":{"facing":["north","south","west","east"],"occupied":["true","false"],"part":["head","foot"]},"d":["north","false","foot"],"by":["facing","part"],"f":[25,26,27,28,29,30,31,32]}],["straw_bed",{"p":{"facing":["north","south","west","east"],"occupied":["true","false"],"part":["head","foot"]},"d":["north","false","foot"],"by":["facing","part"],"f":[33,34,35,34,36,34,37,34]}],["powered_rail activator_rail",{"p":{"powered":["true","false"],"shape":["north_south","east_west","ascending_east","ascending_west","ascending_north","ascending_south"],"waterlogged":["true","false"]},"d":["false","north_south","false"],"by":["waterlogged"],"f":[38,39]}],["detector_rail",{"p":{"powered":["true","false"],"shape":["north_south","east_west","ascending_east","ascending_west","ascending_north","ascending_south"],"waterlogged":["true","false"]},"d":["false","north_south","false"],"by":["waterlogged"],"f":[40,41]}],["sticky_piston piston",{"p":{"extended":["true","false"],"facing":["north","east","south","west","up","down"]},"d":["false","north"],"by":["extended","facing"],"f":[42,43,44,45,46,47,48,48,48,48,48,48]}],["cobweb",{"f":49}],["short_grass fern dead_bush",{"f":50}],["bush short_dry_grass tall_dry_grass soul_fire structure_void nether_sprouts",{"f":51}],["red_shrub warped_roots crimson_roots",{"f":52}],["seagrass",{"f":11}],["tall_seagrass",{"p":{"half":["upper","lower"]},"d":["lower"],"f":11}],["piston_head",{"p":{"facing":["north","east","south","west","up","down"],"short":["true","false"],"type":["normal","sticky"]},"d":["north","false","normal"],"by":["facing","short"],"f":[53,54,55,56,57,58,59,60,61,62,63,64]}],["white_wool orange_wool magenta_wool light_blue_wool yellow_wool lime_wool pink_wool gray_wool light_gray_wool cyan_wool purple_wool blue_wool brown_wool green_wool red_wool black_wool",{"f":65}],["white_wool_stairs orange_wool_stairs magenta_wool_stairs light_blue_wool_stairs yellow_wool_stairs lime_wool_stairs pink_wool_stairs gray_wool_stairs light_gray_wool_stairs cyan_wool_stairs purple_wool_stairs blue_wool_stairs brown_wool_stairs green_wool_stairs red_wool_stairs black_wool_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,90,91,68,69,94,95,72,73,108,109,100,101,78,79,104,105,82,83,110,111,70,71,88,89,74,75,92,93,112,113,80,81,98,99,84,85,102,103]}],["white_wool_slab orange_wool_slab magenta_wool_slab light_blue_wool_slab yellow_wool_slab lime_wool_slab pink_wool_slab gray_wool_slab light_gray_wool_slab cyan_wool_slab purple_wool_slab blue_wool_slab brown_wool_slab green_wool_slab red_wool_slab black_wool_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[114,115,116,117,118,119]}],["moving_piston",{"p":{"facing":["north","east","south","west","up","down"],"type":["normal","sticky"]},"d":["north","normal"],"f":120}],["dandelion golden_dandelion torchflower poppy blue_orchid allium azure_bluet red_tulip orange_tulip white_tulip pink_tulip oxeye_daisy cornflower wither_rose lily_of_the_valley brown_mushroom red_mushroom torch cactus_flower soul_torch copper_torch warped_fungus crimson_fungus spore_blossom open_eyeblossom closed_eyeblossom firefly_bush",{"f":6}],["gold_block",{"f":121}],["iron_block",{"f":122}],["tnt",{"p":{"unstable":["true","false"]},"d":["false"],"by":["unstable"],"f":[123,124]}],["bookshelf",{"f":125}],["chiseled_bookshelf",{"p":{"facing":["north","south","west","east"],"slot_0_occupied":["true","false"],"slot_1_occupied":["true","false"],"slot_2_occupied":["true","false"],"slot_3_occupied":["true","false"],"slot_4_occupied":["true","false"],"slot_5_occupied":["true","false"]},"d":["north","false","false","false","false","false","false"],"f":126}],["acacia_shelf bamboo_shelf birch_shelf cherry_shelf crimson_shelf dark_oak_shelf jungle_shelf mangrove_shelf oak_shelf pale_oak_shelf poplar_shelf spruce_shelf warped_shelf",{"p":{"facing":["north","south","west","east"],"powered":["true","false"],"side_chain":["unconnected","right","center","left"],"waterlogged":["true","false"]},"d":["north","false","unconnected","false"],"by":["facing","waterlogged"],"f":[127,128,129,130,131,132,133,134]}],["obsidian crying_obsidian",{"f":135}],["wall_torch soul_wall_torch copper_wall_torch",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":6}],["fire",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"west":["true","false"]},"d":["0","false","false","false","false","false"],"f":51}],["spawner",{"f":136}],["creaking_heart",{"p":{"axis":["x","y","z"],"creaking_heart_state":["uprooted","dormant","awake"],"natural":["true","false"]},"d":["y","uprooted","false"],"f":137}],["oak_stairs spruce_stairs birch_stairs jungle_stairs acacia_stairs cherry_stairs dark_oak_stairs pale_oak_stairs mangrove_stairs poplar_stairs bamboo_stairs bamboo_mosaic_stairs crimson_stairs warped_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[138,139,140,141,142,143,144,145,146,147,148,149,150,151,152,153,154,155,156,157,158,159,160,161,162,163,164,165,166,167,168,169,170,171,172,173,174,175,176,177,178,179,162,163,140,141,166,167,144,145,180,181,172,173,150,151,176,177,154,155,182,183,142,143,160,161,146,147,164,165,184,185,152,153,170,171,156,157,174,175]}],["chest",{"p":{"facing":["north","south","west","east"],"type":["single","left","right"],"waterlogged":["true","false"]},"d":["north","single","false"],"by":["facing","type","waterlogged"],"f":[186,187,188,189,190,191,186,187,190,191,188,189,186,187,192,193,194,195,186,187,194,195,192,193]}],["redstone_wire",{"p":{"east":["up","side","none"],"north":["up","side","none"],"power":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"south":["up","side","none"],"west":["up","side","none"]},"d":["none","none","0","none","none"],"f":196}],["diamond_ore deepslate_diamond_ore",{"f":197}],["wheat",{"p":{"age":["0","1","2","3","4","5","6","7"]},"d":["0"],"by":["age"],"f":[198,198,198,198,198,198,198,199]}],["farmland",{"p":{"moisture":["0","1","2","3","4","5","6","7"]},"d":["0"],"f":200}],["furnace smoker blast_furnace",{"p":{"facing":["north","south","west","east"],"lit":["true","false"]},"d":["north","false"],"f":24}],["oak_sign spruce_sign birch_sign acacia_sign cherry_sign jungle_sign dark_oak_sign pale_oak_sign mangrove_sign poplar_sign bamboo_sign crimson_sign warped_sign",{"p":{"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"waterlogged":["true","false"]},"d":["8","false"],"by":["waterlogged"],"f":[201,202]}],["oak_door spruce_door birch_door jungle_door acacia_door cherry_door dark_oak_door pale_oak_door mangrove_door poplar_door bamboo_door crimson_door warped_door",{"p":{"facing":["north","south","west","east"],"half":["upper","lower"],"hinge":["left","right"],"open":["true","false"],"powered":["true","false"]},"d":["north","lower","left","false","false"],"by":["facing","half","hinge","open"],"f":[203,204,205,204,206,207,208,207,205,209,203,209,208,210,206,210,204,205,209,205,207,208,210,208,209,203,204,203,210,206,207,206]}],["ladder",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","false"],"by":["facing","waterlogged"],"f":[211,212,213,214,215,216,217,218]}],["rail",{"p":{"shape":["north_south","east_west","ascending_east","ascending_west","ascending_north","ascending_south","south_east","south_west","north_west","north_east"],"waterlogged":["true","false"]},"d":["north_south","false"],"by":["waterlogged"],"f":[38,39]}],["cobblestone_stairs brick_stairs stone_brick_stairs mud_brick_stairs resin_brick_stairs nether_brick_stairs sandstone_stairs quartz_stairs prismarine_stairs prismarine_brick_stairs dark_prismarine_stairs red_sandstone_stairs purpur_stairs white_concrete_stairs orange_concrete_stairs magenta_concrete_stairs light_blue_concrete_stairs yellow_concrete_stairs lime_concrete_stairs pink_concrete_stairs gray_concrete_stairs light_gray_concrete_stairs cyan_concrete_stairs purple_concrete_stairs blue_concrete_stairs brown_concrete_stairs green_concrete_stairs red_concrete_stairs black_concrete_stairs polished_granite_stairs smooth_red_sandstone_stairs mossy_stone_brick_stairs polished_diorite_stairs mossy_cobblestone_stairs end_stone_brick_stairs stone_stairs smooth_sandstone_stairs smooth_quartz_stairs granite_stairs andesite_stairs red_nether_brick_stairs polished_andesite_stairs diorite_stairs blackstone_stairs polished_blackstone_brick_stairs polished_blackstone_stairs tuff_stairs polished_tuff_stairs tuff_brick_stairs sulfur_stairs polished_sulfur_stairs sulfur_brick_stairs cinnabar_stairs polished_cinnabar_stairs cinnabar_brick_stairs calcite_stairs polished_calcite_stairs polished_calcite_brick_stairs cobbled_deepslate_stairs polished_deepslate_stairs deepslate_tile_stairs deepslate_brick_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[219,220,221,222,223,224,225,226,227,228,229,230,231,232,233,234,235,236,237,238,239,240,241,242,243,244,245,246,247,248,249,250,251,252,253,254,255,256,257,258,259,260,243,244,221,222,247,248,225,226,261,262,253,254,231,232,257,258,235,236,263,264,223,224,241,242,227,228,245,246,265,266,233,234,251,252,237,238,255,256]}],["oak_wall_sign spruce_wall_sign birch_wall_sign acacia_wall_sign cherry_wall_sign jungle_wall_sign dark_oak_wall_sign pale_oak_wall_sign mangrove_wall_sign poplar_wall_sign bamboo_wall_sign crimson_wall_sign warped_wall_sign",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","false"],"by":["waterlogged"],"f":[201,202]}],["oak_hanging_sign spruce_hanging_sign birch_hanging_sign acacia_hanging_sign cherry_hanging_sign jungle_hanging_sign dark_oak_hanging_sign pale_oak_hanging_sign crimson_hanging_sign warped_hanging_sign mangrove_hanging_sign poplar_hanging_sign bamboo_hanging_sign",{"p":{"attached":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"waterlogged":["true","false"]},"d":["false","8","false"],"by":["rotation","waterlogged"],"f":[267,268,269,270,269,270,269,270,267,268,269,270,269,270,269,270,267,268,269,270,269,270,269,270,267,268,269,270,269,270,269,270]}],["oak_wall_hanging_sign spruce_wall_hanging_sign birch_wall_hanging_sign acacia_wall_hanging_sign cherry_wall_hanging_sign jungle_wall_hanging_sign dark_oak_wall_hanging_sign pale_oak_wall_hanging_sign mangrove_wall_hanging_sign poplar_wall_hanging_sign crimson_wall_hanging_sign warped_wall_hanging_sign bamboo_wall_hanging_sign",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","false"],"by":["facing","waterlogged"],"f":[271,272,271,272,273,274,273,274]}],["lever stone_button oak_button spruce_button birch_button jungle_button acacia_button cherry_button dark_oak_button pale_oak_button mangrove_button poplar_button bamboo_button crimson_button warped_button polished_blackstone_button",{"p":{"face":["floor","wall","ceiling"],"facing":["north","south","west","east"],"powered":["true","false"]},"d":["wall","north","false"],"f":275}],["stone_pressure_plate polished_blackstone_pressure_plate",{"p":{"powered":["true","false"]},"d":["false"],"f":276}],["iron_door copper_door exposed_copper_door weathered_copper_door oxidized_copper_door waxed_copper_door waxed_exposed_copper_door waxed_weathered_copper_door waxed_oxidized_copper_door",{"p":{"facing":["north","south","west","east"],"half":["upper","lower"],"hinge":["left","right"],"open":["true","false"],"powered":["true","false"]},"d":["north","lower","left","false","false"],"by":["facing","half","hinge","open"],"f":[277,278,279,278,280,281,282,281,279,283,277,283,282,284,280,284,278,279,283,279,281,282,284,282,283,277,278,277,284,280,281,280]}],["oak_pressure_plate spruce_pressure_plate birch_pressure_plate jungle_pressure_plate acacia_pressure_plate cherry_pressure_plate dark_oak_pressure_plate pale_oak_pressure_plate mangrove_pressure_plate poplar_pressure_plate bamboo_pressure_plate crimson_pressure_plate warped_pressure_plate",{"p":{"powered":["true","false"]},"d":["false"],"f":285}],["redstone_ore deepslate_redstone_ore",{"p":{"lit":["true","false"]},"d":["false"],"f":18}],["redstone_torch",{"p":{"lit":["true","false"]},"d":["true"],"f":275}],["redstone_wall_torch",{"p":{"facing":["north","south","west","east"],"lit":["true","false"]},"d":["north","true"],"f":275}],["snow",{"p":{"layers":["1","2","3","4","5","6","7","8"]},"d":["1"],"by":["layers"],"f":[286,287,288,289,290,291,292,293]}],["ice",{"f":294}],["snow_block",{"f":295}],["snow_brick_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[296,297,298,299,300,301]}],["snow_brick_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[302,303,304,305,306,307,308,309,310,311,312,313,314,315,316,317,318,319,320,321,322,323,324,325,326,327,328,329,330,331,332,333,334,335,336,337,338,339,340,341,342,343,326,327,304,305,330,331,308,309,344,345,336,337,314,315,340,341,318,319,346,347,306,307,324,325,310,311,328,329,348,349,316,317,334,335,320,321,338,339]}],["snow_brick_wall",{"p":{"east":["none","low","tall"],"north":["none","low","tall"],"south":["none","low","tall"],"up":["true","false"],"waterlogged":["true","false"],"west":["none","low","tall"]},"d":["none","none","none","true","false","none"],"by":["east","north","south","up","waterlogged","west"],"f":[350,351,351,352,353,353,354,355,355,356,357,357,358,359,359,360,361,361,362,363,363,364,365,365,358,359,359,360,361,361,362,363,363,364,365,365,366,367,367,368,369,369,370,371,371,372,373,373,374,375,375,376,377,377,378,379,379,380,381,381,374,375,375,376,377,377,378,379,379,380,381,381,366,367,367,368,369,369,370,371,371,372,373,373,374,375,375,376,377,377,378,379,379,380,381,381,374,375,375,376,377,377,378,379,379,380,381,381,382,383,383,384,385,385,386,387,387,388,389,389,390,391,391,392,393,393,394,395,395,396,397,397,390,391,391,392,393,393,394,395,395,396,397,397,398,399,399,400,401,401,402,403,403,404,405,405,406,407,407,408,409,409,410,411,411,412,413,413,406,407,407,408,409,409,410,411,411,412,413,413,398,399,399,400,401,401,402,403,403,404,405,405,406,407,407,408,409,409,410,411,411,412,413,413,406,407,407,408,409,409,410,411,411,412,413,413,382,383,383,384,385,385,386,387,387,388,389,389,390,391,391,392,393,393,394,395,395,396,397,397,390,391,391,392,393,393,394,395,395,396,397,397,398,399,399,400,401,401,402,403,403,404,405,405,406,407,407,408,409,409,410,411,411,412,413,413,406,407,407,408,409,409,410,411,411,412,413,413,398,399,399,400,401,401,402,403,403,404,405,405,406,407,407,408,409,409,410,411,411,412,413,413,406,407,407,408,409,409,410,411,411,412,413,413]}],["cactus",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["0"],"f":414}],["clay",{"f":415}],["sugar_cane",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["0"],"f":6}],["jukebox",{"p":{"has_record":["true","false"],"playlist_mode":["true","false"]},"d":["false","false"],"f":416}],["oak_fence spruce_fence birch_fence jungle_fence acacia_fence cherry_fence dark_oak_fence pale_oak_fence mangrove_fence poplar_fence bamboo_fence crimson_fence warped_fence",{"p":{"east":["true","false"],"north":["true","false"],"south":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false"],"by":["east","north","south","waterlogged","west"],"f":[417,418,419,420,421,422,423,424,425,426,427,428,429,430,431,432,433,434,435,436,437,438,439,440,441,442,443,444,445,446,447,448]}],["soul_sand",{"f":449}],["basalt polished_basalt quartz_pillar purpur_pillar calcite_pillar",{"p":{"axis":["x","y","z"]},"d":["y"],"f":2}],["glowstone",{"f":450}],["nether_portal",{"p":{"axis":["x","z"]},"d":["x"],"f":451}],["carved_pumpkin jack_o_lantern",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":452}],["cake",{"p":{"bites":["0","1","2","3","4","5","6"]},"d":["0"],"by":["bites"],"f":[453,454,455,456,457,458,459]}],["repeater",{"p":{"delay":["1","2","3","4"],"facing":["north","south","west","east"],"locked":["true","false"],"powered":["true","false"]},"d":["1","north","false","false"],"f":460}],["oak_trapdoor spruce_trapdoor birch_trapdoor jungle_trapdoor acacia_trapdoor cherry_trapdoor dark_oak_trapdoor pale_oak_trapdoor mangrove_trapdoor poplar_trapdoor bamboo_trapdoor crimson_trapdoor warped_trapdoor",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"open":["true","false"],"powered":["true","false"],"waterlogged":["true","false"]},"d":["north","bottom","false","false","false"],"by":["facing","half","open","waterlogged"],"f":[461,462,463,464,461,462,465,466,467,468,463,464,467,468,465,466,469,470,463,464,469,470,465,466,471,472,463,464,471,472,465,466]}],["infested_stone infested_cobblestone infested_stone_bricks infested_mossy_stone_bricks infested_cracked_stone_bricks infested_chiseled_stone_bricks blue_ice sculk",{"f":473}],["brown_mushroom_block red_mushroom_block",{"p":{"down":["true","false"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"west":["true","false"]},"d":["true","true","true","true","true","true"],"f":474}],["mushroom_stem",{"p":{"down":["true","false"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"west":["true","false"]},"d":["true","true","true","true","true","true"],"f":475}],["iron_bars copper_bars exposed_copper_bars weathered_copper_bars oxidized_copper_bars waxed_copper_bars waxed_exposed_copper_bars waxed_weathered_copper_bars waxed_oxidized_copper_bars",{"p":{"east":["true","false"],"north":["true","false"],"south":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false"],"by":["east","north","south","waterlogged","west"],"f":[476,477,478,479,480,481,482,483,484,485,486,487,488,489,490,491,492,493,494,495,496,497,498,499,500,501,502,503,504,505,506,507]}],["iron_chain copper_chain exposed_copper_chain weathered_copper_chain oxidized_copper_chain waxed_copper_chain waxed_exposed_copper_chain waxed_weathered_copper_chain waxed_oxidized_copper_chain",{"p":{"axis":["x","y","z"],"waterlogged":["true","false"]},"d":["y","false"],"by":["axis","waterlogged"],"f":[508,509,510,511,512,513]}],["glass_pane white_stained_glass_pane orange_stained_glass_pane magenta_stained_glass_pane light_blue_stained_glass_pane yellow_stained_glass_pane lime_stained_glass_pane pink_stained_glass_pane gray_stained_glass_pane light_gray_stained_glass_pane cyan_stained_glass_pane purple_stained_glass_pane blue_stained_glass_pane brown_stained_glass_pane green_stained_glass_pane red_stained_glass_pane black_stained_glass_pane",{"p":{"east":["true","false"],"north":["true","false"],"south":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false"],"by":["east","north","south","waterlogged","west"],"f":[514,515,516,517,518,519,520,521,522,523,524,525,526,527,528,529,530,531,532,533,534,535,536,537,538,539,540,541,542,543,544,545]}],["pumpkin",{"f":546}],["melon",{"f":547}],["attached_pumpkin_stem attached_melon_stem",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":199}],["pumpkin_stem melon_stem",{"p":{"age":["0","1","2","3","4","5","6","7"]},"d":["0"],"f":199}],["vine",{"p":{"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false"],"f":51}],["glow_lichen",{"p":{"down":["true","false"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false","false","false"],"by":["waterlogged"],"f":[11,51]}],["resin_clump",{"p":{"down":["true","false"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false","false","false"],"by":["down","east","north","south","up","waterlogged","west"],"f":[548,549,550,551,549,552,551,553,549,552,551,553,552,554,553,555,549,552,551,553,552,554,553,555,552,554,553,555,554,556,555,557,549,552,551,553,552,554,553,555,552,554,553,555,554,556,555,557,552,554,553,555,554,556,555,557,554,556,555,557,556,558,557,52,549,552,551,553,552,554,553,555,552,554,553,555,554,556,555,557,552,554,553,555,554,556,555,557,554,556,555,557,556,558,557,52,552,554,553,555,554,556,555,557,554,556,555,557,556,558,557,52,554,556,555,557,556,558,557,52,556,558,557,52,558,11,52,559]}],["oak_fence_gate spruce_fence_gate birch_fence_gate jungle_fence_gate acacia_fence_gate cherry_fence_gate dark_oak_fence_gate pale_oak_fence_gate mangrove_fence_gate poplar_fence_gate bamboo_fence_gate crimson_fence_gate warped_fence_gate",{"p":{"facing":["north","south","west","east"],"in_wall":["true","false"],"open":["true","false"],"powered":["true","false"]},"d":["north","false","false","false"],"by":["facing","open"],"f":[560,561,560,561,560,562,560,562]}],["lily_pad",{"f":563}],["resin_brick_slab prismarine_slab prismarine_brick_slab dark_prismarine_slab stone_slab sandstone_slab cut_sandstone_slab petrified_oak_slab cobblestone_slab brick_slab stone_brick_slab mud_brick_slab nether_brick_slab quartz_slab red_sandstone_slab cut_red_sandstone_slab smooth_stone_slab purpur_slab white_concrete_slab orange_concrete_slab magenta_concrete_slab light_blue_concrete_slab yellow_concrete_slab lime_concrete_slab pink_concrete_slab gray_concrete_slab light_gray_concrete_slab cyan_concrete_slab purple_concrete_slab blue_concrete_slab brown_concrete_slab green_concrete_slab red_concrete_slab black_concrete_slab polished_granite_slab smooth_red_sandstone_slab mossy_stone_brick_slab polished_diorite_slab mossy_cobblestone_slab end_stone_brick_slab smooth_sandstone_slab smooth_quartz_slab granite_slab andesite_slab red_nether_brick_slab polished_andesite_slab diorite_slab blackstone_slab polished_blackstone_brick_slab polished_blackstone_slab tuff_slab polished_tuff_slab tuff_brick_slab sulfur_slab polished_sulfur_slab sulfur_brick_slab cinnabar_slab polished_cinnabar_slab cinnabar_brick_slab calcite_slab polished_calcite_slab polished_calcite_brick_slab cobbled_deepslate_slab polished_deepslate_slab deepslate_tile_slab deepslate_brick_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[564,565,566,567,568,569]}],["resin_brick_wall cobblestone_wall mossy_cobblestone_wall brick_wall prismarine_wall red_sandstone_wall mossy_stone_brick_wall granite_wall stone_brick_wall mud_brick_wall nether_brick_wall andesite_wall red_nether_brick_wall sandstone_wall end_stone_brick_wall diorite_wall blackstone_wall polished_blackstone_brick_wall polished_blackstone_wall tuff_wall polished_tuff_wall tuff_brick_wall sulfur_wall polished_sulfur_wall sulfur_brick_wall cinnabar_wall polished_cinnabar_wall cinnabar_brick_wall calcite_wall polished_calcite_wall polished_calcite_brick_wall cobbled_deepslate_wall polished_deepslate_wall deepslate_tile_wall deepslate_brick_wall",{"p":{"east":["none","low","tall"],"north":["none","low","tall"],"south":["none","low","tall"],"up":["true","false"],"waterlogged":["true","false"],"west":["none","low","tall"]},"d":["none","none","none","true","false","none"],"by":["east","north","south","up","waterlogged","west"],"f":[570,571,571,572,573,573,574,575,575,576,577,577,578,579,579,580,581,581,582,583,583,584,585,585,578,579,579,580,581,581,582,583,583,584,585,585,586,587,587,588,589,589,590,591,591,592,593,593,594,595,595,596,597,597,598,599,599,600,601,601,594,595,595,596,597,597,598,599,599,600,601,601,586,587,587,588,589,589,590,591,591,592,593,593,594,595,595,596,597,597,598,599,599,600,601,601,594,595,595,596,597,597,598,599,599,600,601,601,602,603,603,604,605,605,606,607,607,608,609,609,610,611,611,612,613,613,614,615,615,616,617,617,610,611,611,612,613,613,614,615,615,616,617,617,618,619,619,620,621,621,622,623,623,624,625,625,626,627,627,628,629,629,630,631,631,632,633,633,626,627,627,628,629,629,630,631,631,632,633,633,618,619,619,620,621,621,622,623,623,624,625,625,626,627,627,628,629,629,630,631,631,632,633,633,626,627,627,628,629,629,630,631,631,632,633,633,602,603,603,604,605,605,606,607,607,608,609,609,610,611,611,612,613,613,614,615,615,616,617,617,610,611,611,612,613,613,614,615,615,616,617,617,618,619,619,620,621,621,622,623,623,624,625,625,626,627,627,628,629,629,630,631,631,632,633,633,626,627,627,628,629,629,630,631,631,632,633,633,618,619,619,620,621,621,622,623,623,624,625,625,626,627,627,628,629,629,630,631,631,632,633,633,626,627,627,628,629,629,630,631,631,632,633,633]}],["nether_brick_fence",{"p":{"east":["true","false"],"north":["true","false"],"south":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false"],"by":["east","north","south","waterlogged","west"],"f":[634,635,636,637,638,639,640,641,642,643,644,645,646,647,648,649,650,651,652,653,654,655,656,657,658,659,660,661,662,663,664,665]}],["nether_wart",{"p":{"age":["0","1","2","3"]},"d":["0"],"by":["age"],"f":[6,6,6,199]}],["enchanting_table",{"f":666}],["brewing_stand",{"p":{"has_bottle_0":["true","false"],"has_bottle_1":["true","false"],"has_bottle_2":["true","false"]},"d":["false","false","false"],"f":667}],["cauldron",{"f":668}],["water_cauldron powder_snow_cauldron",{"p":{"level":["1","2","3"]},"d":["1"],"f":669}],["lava_cauldron",{"f":669}],["end_portal",{"f":670}],["end_portal_frame",{"p":{"eye":["true","false"],"facing":["north","south","west","east"]},"d":["false","north"],"by":["eye"],"f":[671,672]}],["dragon_egg",{"f":673}],["redstone_lamp",{"p":{"lit":["true","false"]},"d":["false"],"f":4}],["cocoa",{"p":{"age":["0","1","2"],"facing":["north","south","west","east"]},"d":["0","north"],"by":["age","facing"],"f":[674,675,676,677,678,679,680,681,682,683,684,685]}],["shelf_mushroom",{"p":{"age":["0","1"],"facing":["north","south","west","east"]},"d":["0","north"],"by":["age","facing"],"f":[686,687,688,689,690,691,692,693]}],["emerald_ore deepslate_emerald_ore",{"f":694}],["ender_chest",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","false"],"by":["waterlogged"],"f":[695,696]}],["tripwire_hook",{"p":{"attached":["true","false"],"facing":["north","south","west","east"],"powered":["true","false"]},"d":["false","north","false"],"f":275}],["tripwire",{"p":{"attached":["true","false"],"disarmed":["true","false"],"east":["true","false"],"north":["true","false"],"powered":["true","false"],"south":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false","false","false"],"f":697}],["emerald_block",{"f":698}],["command_block repeating_command_block chain_command_block",{"p":{"conditional":["true","false"],"facing":["north","east","south","west","up","down"]},"d":["false","north"],"f":699}],["beacon",{"f":700}],["flower_pot",{"f":701}],["potted_torchflower potted_oak_sapling potted_spruce_sapling potted_birch_sapling potted_jungle_sapling potted_acacia_sapling potted_cherry_sapling potted_dark_oak_sapling potted_pale_oak_sapling potted_poplar_sapling potted_mangrove_propagule potted_fern potted_dandelion potted_golden_dandelion potted_poppy potted_blue_orchid potted_allium potted_azure_bluet potted_red_tulip potted_orange_tulip potted_white_tulip potted_pink_tulip potted_oxeye_daisy potted_cornflower potted_lily_of_the_valley potted_wither_rose potted_red_mushroom potted_brown_mushroom potted_dead_bush potted_cactus potted_bamboo potted_crimson_fungus potted_warped_fungus potted_crimson_roots potted_warped_roots potted_open_eyeblossom potted_closed_eyeblossom",{"f":702}],["carrots",{"p":{"age":["0","1","2","3","4","5","6","7"]},"d":["0"],"by":["age"],"f":[703,703,703,703,703,703,703,199]}],["potatoes",{"p":{"age":["0","1","2","3","4","5","6","7"]},"d":["0"],"by":["age"],"f":[704,704,704,704,704,704,704,199]}],["skeleton_skull",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":705}],["skeleton_wall_skull wither_skeleton_wall_skull zombie_wall_head player_wall_head creeper_wall_head dragon_wall_head",{"p":{"facing":["north","south","west","east"],"powered":["true","false"]},"d":["north","false"],"by":["facing"],"f":[706,707,708,709]}],["wither_skeleton_skull",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":710}],["zombie_head",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":711}],["player_head",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":712}],["creeper_head",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":713}],["dragon_head",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":714}],["piglin_head",{"p":{"powered":["true","false"],"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":715}],["piglin_wall_head",{"p":{"facing":["north","south","west","east"],"powered":["true","false"]},"d":["north","false"],"by":["facing"],"f":[716,717,718,719]}],["anvil chipped_anvil damaged_anvil",{"p":{"facing":["north","south","west","east"]},"d":["north"],"by":["facing"],"f":[720,720,721,721]}],["trapped_chest",{"p":{"facing":["north","south","west","east"],"type":["single","left","right"],"waterlogged":["true","false"]},"d":["north","single","false"],"by":["facing","type","waterlogged"],"f":[722,723,724,725,726,727,722,723,726,727,724,725,722,723,728,729,730,731,722,723,730,731,728,729]}],["light_weighted_pressure_plate heavy_weighted_pressure_plate",{"p":{"power":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["0"],"f":732}],["comparator",{"p":{"facing":["north","south","west","east"],"mode":["compare","subtract"],"powered":["true","false"]},"d":["north","compare","false"],"f":733}],["daylight_detector",{"p":{"inverted":["true","false"],"power":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["false","0"],"f":734}],["redstone_block",{"f":735}],["nether_quartz_ore",{"f":736}],["hopper",{"p":{"enabled":["true","false"],"facing":["down","north","south","west","east"]},"d":["true","down"],"by":["facing"],"f":[737,738,739,740,741]}],["slime_block",{"f":742}],["barrier",{"p":{"waterlogged":["true","false"]},"d":["false"],"by":["waterlogged"],"f":[743,744]}],["light",{"p":{"level":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"waterlogged":["true","false"]},"d":["15","false"],"by":["waterlogged"],"f":[745,746]}],["iron_trapdoor copper_trapdoor exposed_copper_trapdoor weathered_copper_trapdoor oxidized_copper_trapdoor waxed_copper_trapdoor waxed_exposed_copper_trapdoor waxed_weathered_copper_trapdoor waxed_oxidized_copper_trapdoor",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"open":["true","false"],"powered":["true","false"],"waterlogged":["true","false"]},"d":["north","bottom","false","false","false"],"by":["facing","half","open","waterlogged"],"f":[747,748,749,750,747,748,751,752,753,754,749,750,753,754,751,752,755,756,749,750,755,756,751,752,757,758,749,750,757,758,751,752]}],["sea_lantern",{"f":759}],["hay_block",{"p":{"axis":["x","y","z"]},"d":["y"],"f":760}],["white_carpet orange_carpet magenta_carpet light_blue_carpet yellow_carpet lime_carpet pink_carpet gray_carpet light_gray_carpet cyan_carpet purple_carpet blue_carpet brown_carpet green_carpet red_carpet black_carpet",{"f":761}],["packed_ice",{"f":762}],["packed_ice_bricks chiseled_packed_ice",{"f":763}],["packed_ice_brick_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[764,765,766,767,768,769]}],["packed_ice_brick_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[770,771,772,773,774,775,776,777,778,779,780,781,782,783,784,785,786,787,788,789,790,791,792,793,794,795,796,797,798,799,800,801,802,803,804,805,806,807,808,809,810,811,794,795,772,773,798,799,776,777,812,813,804,805,782,783,808,809,786,787,814,815,774,775,792,793,778,779,796,797,816,817,784,785,802,803,788,789,806,807]}],["packed_ice_brick_wall",{"p":{"east":["none","low","tall"],"north":["none","low","tall"],"south":["none","low","tall"],"up":["true","false"],"waterlogged":["true","false"],"west":["none","low","tall"]},"d":["none","none","none","true","false","none"],"by":["east","north","south","up","waterlogged","west"],"f":[818,819,819,820,821,821,822,823,823,824,825,825,826,827,827,828,829,829,830,831,831,832,833,833,826,827,827,828,829,829,830,831,831,832,833,833,834,835,835,836,837,837,838,839,839,840,841,841,842,843,843,844,845,845,846,847,847,848,849,849,842,843,843,844,845,845,846,847,847,848,849,849,834,835,835,836,837,837,838,839,839,840,841,841,842,843,843,844,845,845,846,847,847,848,849,849,842,843,843,844,845,845,846,847,847,848,849,849,850,851,851,852,853,853,854,855,855,856,857,857,858,859,859,860,861,861,862,863,863,864,865,865,858,859,859,860,861,861,862,863,863,864,865,865,866,867,867,868,869,869,870,871,871,872,873,873,874,875,875,876,877,877,878,879,879,880,881,881,874,875,875,876,877,877,878,879,879,880,881,881,866,867,867,868,869,869,870,871,871,872,873,873,874,875,875,876,877,877,878,879,879,880,881,881,874,875,875,876,877,877,878,879,879,880,881,881,850,851,851,852,853,853,854,855,855,856,857,857,858,859,859,860,861,861,862,863,863,864,865,865,858,859,859,860,861,861,862,863,863,864,865,865,866,867,867,868,869,869,870,871,871,872,873,873,874,875,875,876,877,877,878,879,879,880,881,881,874,875,875,876,877,877,878,879,879,880,881,881,866,867,867,868,869,869,870,871,871,872,873,873,874,875,875,876,877,877,878,879,879,880,881,881,874,875,875,876,877,877,878,879,879,880,881,881]}],["sunflower lilac rose_bush peony pitcher_plant",{"p":{"half":["upper","lower"]},"d":["lower"],"by":["half"],"f":[8,6]}],["tall_grass large_fern",{"p":{"half":["upper","lower"]},"d":["lower"],"f":51}],["white_banner orange_banner magenta_banner light_blue_banner yellow_banner lime_banner pink_banner gray_banner light_gray_banner cyan_banner purple_banner blue_banner brown_banner green_banner red_banner black_banner",{"p":{"rotation":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["8"],"f":202}],["white_wall_banner orange_wall_banner magenta_wall_banner light_blue_wall_banner yellow_wall_banner lime_wall_banner pink_wall_banner gray_wall_banner light_gray_wall_banner cyan_wall_banner purple_wall_banner blue_wall_banner brown_wall_banner green_wall_banner red_wall_banner black_wall_banner",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":202}],["oak_slab spruce_slab birch_slab jungle_slab acacia_slab cherry_slab dark_oak_slab pale_oak_slab mangrove_slab poplar_slab bamboo_slab bamboo_mosaic_slab crimson_slab warped_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[882,883,884,885,886,887]}],["end_rod",{"p":{"facing":["north","east","south","west","up","down"]},"d":["up"],"by":["facing"],"f":[888,889,888,889,890,890]}],["chorus_plant",{"p":{"down":["true","false"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false","false"],"by":["down","east","north","south","up","west"],"f":[891,892,893,894,895,896,897,898,899,900,901,902,903,904,905,906,907,908,909,910,911,912,913,914,915,916,917,918,919,920,921,922,923,924,925,926,927,928,929,930,931,932,933,934,935,936,937,938,939,940,941,942,943,944,945,946,947,948,949,950,951,952,953,954]}],["chorus_flower",{"p":{"age":["0","1","2","3","4","5"]},"d":["0"],"f":955}],["torchflower_crop",{"p":{"age":["0","1"]},"d":["0"],"f":956}],["pitcher_crop",{"p":{"age":["0","1","2","3","4"],"half":["upper","lower"]},"d":["0","lower"],"by":["age","half"],"f":[8,957,8,958,8,958,8,958,8,959]}],["beetroots",{"p":{"age":["0","1","2","3"]},"d":["0"],"by":["age"],"f":[960,960,960,199]}],["dirt_path",{"f":200}],["end_gateway",{"f":961}],["frosted_ice",{"p":{"age":["0","1","2","3"]},"d":["0"],"f":294}],["brittle_ice",{"p":{"age":["0","1","2","3"]},"d":["0"],"f":962}],["bone_block",{"p":{"axis":["x","y","z"]},"d":["y"],"f":963}],["observer",{"p":{"facing":["north","east","south","west","up","down"],"powered":["true","false"]},"d":["south","false"],"f":964}],["shulker_box white_shulker_box orange_shulker_box magenta_shulker_box light_blue_shulker_box yellow_shulker_box lime_shulker_box pink_shulker_box gray_shulker_box light_gray_shulker_box cyan_shulker_box purple_shulker_box blue_shulker_box brown_shulker_box green_shulker_box red_shulker_box black_shulker_box",{"p":{"facing":["north","east","south","west","up","down"]},"d":["up"],"f":965}],["white_glazed_terracotta orange_glazed_terracotta magenta_glazed_terracotta light_blue_glazed_terracotta yellow_glazed_terracotta lime_glazed_terracotta pink_glazed_terracotta gray_glazed_terracotta light_gray_glazed_terracotta cyan_glazed_terracotta purple_glazed_terracotta blue_glazed_terracotta brown_glazed_terracotta green_glazed_terracotta red_glazed_terracotta black_glazed_terracotta",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":966}],["kelp",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25"]},"d":["0"],"f":9}],["kelp_plant",{"f":967}],["turtle_egg",{"p":{"eggs":["1","2","3","4"],"hatch":["0","1","2"]},"d":["1","0"],"by":["eggs"],"f":[968,969,969,969]}],["sniffer_egg",{"p":{"hatch":["0","1","2"]},"d":["0"],"f":970}],["dried_ghast",{"p":{"facing":["north","south","west","east"],"hydration":["0","1","2","3"],"waterlogged":["true","false"]},"d":["north","0","false"],"by":["waterlogged"],"f":[971,972]}],["tube_coral_block",{"f":973}],["brain_coral_block",{"f":974}],["bubble_coral_block",{"f":975}],["fire_coral_block",{"f":976}],["horn_coral_block",{"f":977}],["dead_tube_coral dead_brain_coral dead_bubble_coral dead_fire_coral dead_horn_coral dead_tube_coral_fan dead_brain_coral_fan dead_bubble_coral_fan dead_fire_coral_fan dead_horn_coral_fan",{"p":{"waterlogged":["true","false"]},"d":["true"],"by":["waterlogged"],"f":[978,979]}],["tube_coral brain_coral bubble_coral fire_coral horn_coral tube_coral_fan brain_coral_fan bubble_coral_fan fire_coral_fan horn_coral_fan",{"p":{"waterlogged":["true","false"]},"d":["true"],"by":["waterlogged"],"f":[7,8]}],["dead_tube_coral_wall_fan dead_brain_coral_wall_fan dead_bubble_coral_wall_fan dead_fire_coral_wall_fan dead_horn_coral_wall_fan",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","true"],"by":["waterlogged"],"f":[978,979]}],["tube_coral_wall_fan brain_coral_wall_fan bubble_coral_wall_fan fire_coral_wall_fan horn_coral_wall_fan",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","true"],"by":["waterlogged"],"f":[7,8]}],["sea_pickle",{"p":{"pickles":["1","2","3","4"],"waterlogged":["true","false"]},"d":["1","true"],"by":["pickles","waterlogged"],"f":[980,981,982,983,984,985,986,987]}],["conduit",{"p":{"waterlogged":["true","false"]},"d":["true"],"by":["waterlogged"],"f":[988,989]}],["bamboo_sapling",{"f":990}],["bamboo",{"p":{"age":["0","1"],"leaves":["none","small","large"],"stage":["0","1"]},"d":["0","none","0"],"f":991}],["bubble_column",{"p":{"drag":["true","false"]},"d":["true"],"f":11}],["scaffolding",{"p":{"bottom":["true","false"],"distance":["0","1","2","3","4","5","6","7"],"waterlogged":["true","false"]},"d":["false","7","false"],"by":["waterlogged"],"f":[992,993]}],["loom",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":5}],["barrel",{"p":{"facing":["north","east","south","west","up","down"],"open":["true","false"]},"d":["north","false"],"f":994}],["grindstone",{"p":{"face":["floor","wall","ceiling"],"facing":["north","south","west","east"]},"d":["wall","north"],"by":["face","facing"],"f":[995,995,996,996,997,998,999,1000,1001,1001,1002,1002]}],["lectern",{"p":{"facing":["north","south","west","east"],"has_book":["true","false"],"powered":["true","false"]},"d":["north","false","false"],"f":1003}],["stonecutter",{"p":{"facing":["north","south","west","east"]},"d":["north"],"f":1004}],["bell",{"p":{"attachment":["floor","ceiling","single_wall","double_wall"],"facing":["north","south","west","east"],"powered":["true","false"]},"d":["floor","north","false"],"by":["attachment","facing"],"f":[1005,1005,1006,1006,1007,1007,1007,1007,1008,1009,1010,1011,1012,1012,1013,1013]}],["lantern soul_lantern copper_lantern exposed_copper_lantern weathered_copper_lantern oxidized_copper_lantern waxed_copper_lantern waxed_exposed_copper_lantern waxed_weathered_copper_lantern waxed_oxidized_copper_lantern",{"p":{"hanging":["true","false"],"waterlogged":["true","false"]},"d":["false","false"],"by":["hanging","waterlogged"],"f":[1014,1015,1016,1017]}],["campfire",{"p":{"facing":["north","south","west","east"],"lit":["true","false"],"signal_fire":["true","false"],"waterlogged":["true","false"]},"d":["north","true","false","false"],"by":["waterlogged"],"f":[1018,1019]}],["soul_campfire",{"p":{"facing":["north","south","west","east"],"lit":["true","false"],"signal_fire":["true","false"],"waterlogged":["true","false"]},"d":["north","true","false","false"],"by":["waterlogged"],"f":[1020,1021]}],["sweet_berry_bush",{"p":{"age":["0","1","2","3"]},"d":["0"],"by":["age"],"f":[8,8,199,199]}],["warped_nylium crimson_nylium",{"f":1022}],["weeping_vines twisting_vines",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25"]},"d":["0"],"f":199}],["weeping_vines_plant twisting_vines_plant",{"f":199}],["structure_block",{"p":{"mode":["save","load","corner","data"]},"d":["load"],"f":1023}],["jigsaw",{"p":{"orientation":["down_east","down_north","down_south","down_west","up_east","up_north","up_south","up_west","west_up","east_up","north_up","south_up"]},"d":["north_up"],"f":1023}],["test_block",{"p":{"mode":["start","log","fail","accept"]},"d":["start"],"f":1023}],["test_instance_block",{"f":1024}],["composter",{"p":{"level":["0","1","2","3","4","5","6","7","8"]},"d":["0"],"by":["level"],"f":[1025,1025,1025,1025,1025,1025,1025,1025,1026]}],["target",{"p":{"power":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"]},"d":["0"],"f":1027}],["bee_nest",{"p":{"facing":["north","south","west","east"],"honey_level":["0","1","2","3","4","5"]},"d":["north","0"],"f":126}],["beehive",{"p":{"facing":["north","south","west","east"],"honey_level":["0","1","2","3","4","5"]},"d":["north","0"],"f":994}],["honey_block",{"f":1028}],["respawn_anchor",{"p":{"charges":["0","1","2","3","4"]},"d":["0"],"f":1029}],["lodestone",{"f":1030}],["candle white_candle orange_candle magenta_candle light_blue_candle yellow_candle lime_candle pink_candle gray_candle light_gray_candle cyan_candle purple_candle blue_candle brown_candle green_candle red_candle black_candle",{"p":{"candles":["1","2","3","4"],"lit":["true","false"],"waterlogged":["true","false"]},"d":["1","false","false"],"by":["candles","waterlogged"],"f":[1031,1032,1033,1034,1035,1036,1037,1038]}],["candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1039}],["white_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1040}],["orange_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1041}],["magenta_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1042}],["light_blue_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1043}],["yellow_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1044}],["lime_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1045}],["pink_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1046}],["gray_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1047}],["light_gray_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1048}],["cyan_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1049}],["purple_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1050}],["blue_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1051}],["brown_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1052}],["green_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1053}],["red_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1054}],["black_candle_cake",{"p":{"lit":["true","false"]},"d":["false"],"f":1055}],["ice_crystal",{"p":{"facing":["north","east","south","west","up","down"],"waterlogged":["true","false"]},"d":["up","false"],"by":["facing","waterlogged"],"f":[1056,1057,1058,1059,1060,1061,1062,1063,1064,1065,1066,1067]}],["budding_amethyst",{"f":1068}],["amethyst_cluster",{"p":{"facing":["north","east","south","west","up","down"],"waterlogged":["true","false"]},"d":["up","false"],"by":["facing","waterlogged"],"f":[1069,1070,1071,1072,1073,1074,1075,1076,1077,1078,1079,1080]}],["large_amethyst_bud",{"p":{"facing":["north","east","south","west","up","down"],"waterlogged":["true","false"]},"d":["up","false"],"by":["facing","waterlogged"],"f":[1081,1082,1083,1084,1085,1086,1087,1088,1089,1090,1091,1092]}],["medium_amethyst_bud",{"p":{"facing":["north","east","south","west","up","down"],"waterlogged":["true","false"]},"d":["up","false"],"by":["facing","waterlogged"],"f":[1093,1094,1095,1096,1097,1098,1099,1100,1101,1102,1103,1104]}],["small_amethyst_bud",{"p":{"facing":["north","east","south","west","up","down"],"waterlogged":["true","false"]},"d":["up","false"],"by":["facing","waterlogged"],"f":[1105,1106,1107,1108,1109,1110,1111,1112,1113,1114,1115,1116]}],["potent_sulfur",{"p":{"potent_sulfur_state":["dry","wet","dormant","erupting","continuous"]},"d":["dry"],"f":1117}],["tinted_glass",{"f":1118}],["powder_snow",{"f":1119}],["sculk_sensor",{"p":{"power":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"sculk_sensor_phase":["inactive","active","cooldown"],"waterlogged":["true","false"]},"d":["0","inactive","false"],"by":["waterlogged"],"f":[1120,1121]}],["calibrated_sculk_sensor",{"p":{"facing":["north","south","west","east"],"power":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15"],"sculk_sensor_phase":["inactive","active","cooldown"],"waterlogged":["true","false"]},"d":["north","0","inactive","false"],"by":["waterlogged"],"f":[1120,1121]}],["sculk_vein",{"p":{"down":["true","false"],"east":["true","false"],"north":["true","false"],"south":["true","false"],"up":["true","false"],"waterlogged":["true","false"],"west":["true","false"]},"d":["false","false","false","false","false","false","false"],"by":["down","east","north","south","up","waterlogged","west"],"f":[1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1123,1122,1122,1123,1124]}],["sculk_catalyst",{"p":{"bloom":["true","false"]},"d":["false"],"f":1125}],["sculk_shrieker",{"p":{"can_summon":["true","false"],"shrieking":["true","false"],"waterlogged":["true","false"]},"d":["false","false","false"],"by":["waterlogged"],"f":[1126,1127]}],["copper_block waxed_copper_block cut_copper waxed_cut_copper chiseled_copper waxed_chiseled_copper",{"f":1128}],["exposed_copper waxed_exposed_copper exposed_cut_copper waxed_exposed_cut_copper exposed_chiseled_copper waxed_exposed_chiseled_copper",{"f":1129}],["weathered_copper waxed_weathered_copper weathered_cut_copper waxed_weathered_cut_copper weathered_chiseled_copper waxed_weathered_chiseled_copper",{"f":1130}],["oxidized_copper waxed_oxidized_copper oxidized_cut_copper waxed_oxidized_cut_copper oxidized_chiseled_copper waxed_oxidized_chiseled_copper",{"f":1131}],["cut_copper_stairs waxed_cut_copper_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[1132,1133,1134,1135,1136,1137,1138,1139,1140,1141,1142,1143,1144,1145,1146,1147,1148,1149,1150,1151,1152,1153,1154,1155,1156,1157,1158,1159,1160,1161,1162,1163,1164,1165,1166,1167,1168,1169,1170,1171,1172,1173,1156,1157,1134,1135,1160,1161,1138,1139,1174,1175,1166,1167,1144,1145,1170,1171,1148,1149,1176,1177,1136,1137,1154,1155,1140,1141,1158,1159,1178,1179,1146,1147,1164,1165,1150,1151,1168,1169]}],["exposed_cut_copper_stairs waxed_exposed_cut_copper_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[1180,1181,1182,1183,1184,1185,1186,1187,1188,1189,1190,1191,1192,1193,1194,1195,1196,1197,1198,1199,1200,1201,1202,1203,1204,1205,1206,1207,1208,1209,1210,1211,1212,1213,1214,1215,1216,1217,1218,1219,1220,1221,1204,1205,1182,1183,1208,1209,1186,1187,1222,1223,1214,1215,1192,1193,1218,1219,1196,1197,1224,1225,1184,1185,1202,1203,1188,1189,1206,1207,1226,1227,1194,1195,1212,1213,1198,1199,1216,1217]}],["weathered_cut_copper_stairs waxed_weathered_cut_copper_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[1228,1229,1230,1231,1232,1233,1234,1235,1236,1237,1238,1239,1240,1241,1242,1243,1244,1245,1246,1247,1248,1249,1250,1251,1252,1253,1254,1255,1256,1257,1258,1259,1260,1261,1262,1263,1264,1265,1266,1267,1268,1269,1252,1253,1230,1231,1256,1257,1234,1235,1270,1271,1262,1263,1240,1241,1266,1267,1244,1245,1272,1273,1232,1233,1250,1251,1236,1237,1254,1255,1274,1275,1242,1243,1260,1261,1246,1247,1264,1265]}],["oxidized_cut_copper_stairs waxed_oxidized_cut_copper_stairs",{"p":{"facing":["north","south","west","east"],"half":["top","bottom"],"shape":["straight","inner_left","inner_right","outer_left","outer_right"],"waterlogged":["true","false"]},"d":["north","bottom","straight","false"],"by":["facing","half","shape","waterlogged"],"f":[1276,1277,1278,1279,1280,1281,1282,1283,1284,1285,1286,1287,1288,1289,1290,1291,1292,1293,1294,1295,1296,1297,1298,1299,1300,1301,1302,1303,1304,1305,1306,1307,1308,1309,1310,1311,1312,1313,1314,1315,1316,1317,1300,1301,1278,1279,1304,1305,1282,1283,1318,1319,1310,1311,1288,1289,1314,1315,1292,1293,1320,1321,1280,1281,1298,1299,1284,1285,1302,1303,1322,1323,1290,1291,1308,1309,1294,1295,1312,1313]}],["cut_copper_slab waxed_cut_copper_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[1324,1325,1326,1327,1328,1329]}],["exposed_cut_copper_slab waxed_exposed_cut_copper_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[1330,1331,1332,1333,1334,1335]}],["weathered_cut_copper_slab waxed_weathered_cut_copper_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[1336,1337,1338,1339,1340,1341]}],["oxidized_cut_copper_slab waxed_oxidized_cut_copper_slab",{"p":{"type":["top","bottom","double"],"waterlogged":["true","false"]},"d":["bottom","false"],"by":["type","waterlogged"],"f":[1342,1343,1344,1345,1346,1347]}],["copper_grate exposed_copper_grate weathered_copper_grate oxidized_copper_grate waxed_copper_grate waxed_exposed_copper_grate waxed_weathered_copper_grate waxed_oxidized_copper_grate",{"p":{"waterlogged":["true","false"]},"d":["false"],"by":["waterlogged"],"f":[1348,1349]}],["copper_bulb exposed_copper_bulb weathered_copper_bulb oxidized_copper_bulb waxed_copper_bulb waxed_exposed_copper_bulb waxed_weathered_copper_bulb waxed_oxidized_copper_bulb",{"p":{"lit":["true","false"],"powered":["true","false"]},"d":["false","false"],"f":1350}],["copper_chest exposed_copper_chest weathered_copper_chest oxidized_copper_chest waxed_copper_chest waxed_exposed_copper_chest waxed_weathered_copper_chest waxed_oxidized_copper_chest",{"p":{"facing":["north","south","west","east"],"type":["single","left","right"],"waterlogged":["true","false"]},"d":["north","single","false"],"by":["facing","type","waterlogged"],"f":[1351,1352,1353,1354,1355,1356,1351,1352,1355,1356,1353,1354,1351,1352,1357,1358,1359,1360,1351,1352,1359,1360,1357,1358]}],["copper_golem_statue exposed_copper_golem_statue weathered_copper_golem_statue oxidized_copper_golem_statue waxed_copper_golem_statue waxed_exposed_copper_golem_statue waxed_weathered_copper_golem_statue waxed_oxidized_copper_golem_statue",{"p":{"copper_golem_pose":["standing","sitting","running","star"],"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["standing","north","false"],"by":["waterlogged"],"f":[1361,1362]}],["lightning_rod exposed_lightning_rod weathered_lightning_rod oxidized_lightning_rod waxed_lightning_rod waxed_exposed_lightning_rod waxed_weathered_lightning_rod waxed_oxidized_lightning_rod",{"p":{"facing":["north","east","south","west","up","down"],"powered":["true","false"],"waterlogged":["true","false"]},"d":["up","false","false"],"by":["facing","waterlogged"],"f":[1363,1364,1365,1366,1363,1364,1365,1366,1367,1368,1367,1368]}],["icicle",{"p":{"attached":["true","false"],"thickness":["tip_merge","tip","frustum","middle","base"],"vertical_direction":["up","down"],"waterlogged":["true","false"]},"d":["false","tip","up","false"],"by":["thickness","vertical_direction","waterlogged"],"f":[1369,1370,1369,1370,1371,1372,1373,1374,1375,1376,1375,1376,1377,1378,1377,1378,1379,1380,1379,1380]}],["pointed_dripstone sulfur_spike",{"p":{"thickness":["tip_merge","tip","frustum","middle","base"],"vertical_direction":["up","down"],"waterlogged":["true","false"]},"d":["tip","up","false"],"by":["thickness","vertical_direction","waterlogged"],"f":[1381,1382,1381,1382,1383,1384,1385,1386,1387,1388,1387,1388,1389,1390,1389,1390,1391,1392,1391,1392]}],["cave_vines",{"p":{"age":["0","1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25"],"berries":["true","false"]},"d":["0","false"],"by":["berries"],"f":[1393,8]}],["cave_vines_plant",{"p":{"berries":["true","false"]},"d":["false"],"by":["berries"],"f":[1393,8]}],["azalea flowering_azalea",{"f":1394}],["moss_carpet",{"f":1395}],["pink_petals wildflowers",{"p":{"facing":["north","south","west","east"],"flower_amount":["1","2","3","4"]},"d":["north","1"],"by":["flower_amount"],"f":[6,1396,1397,1398]}],["leaf_litter",{"p":{"facing":["north","south","west","east"],"segment_amount":["1","2","3","4"]},"d":["north","1"],"by":["segment_amount"],"f":[52,557,555,553]}],["moss_block pale_moss_block",{"f":452}],["big_dripleaf",{"p":{"facing":["north","south","west","east"],"tilt":["none","unstable","partial","full"],"waterlogged":["true","false"]},"d":["north","none","false"],"by":["tilt","waterlogged"],"f":[1399,1400,1399,1400,1401,1402,9,6]}],["big_dripleaf_stem",{"p":{"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["north","false"],"by":["waterlogged"],"f":[1403,1404]}],["small_dripleaf",{"p":{"facing":["north","south","west","east"],"half":["upper","lower"],"waterlogged":["true","false"]},"d":["north","lower","false"],"by":["waterlogged"],"f":[7,8]}],["hanging_roots",{"p":{"waterlogged":["true","false"]},"d":["false"],"by":["waterlogged"],"f":[11,51]}],["mud",{"f":1405}],["deepslate",{"p":{"axis":["x","y","z"]},"d":["y"],"f":1406}],["infested_deepslate",{"p":{"axis":["x","y","z"]},"d":["y"],"f":473}],["potted_azalea_bush",{"f":1407}],["potted_flowering_azalea_bush",{"f":1408}],["frogspawn",{"f":8}],["reinforced_deepslate",{"f":1409}],["decorated_pot",{"p":{"cracked":["true","false"],"facing":["north","south","west","east"],"waterlogged":["true","false"]},"d":["false","north","false"],"by":["cracked","waterlogged"],"f":[1410,1411,1412,1413]}],["crafter",{"p":{"crafting":["true","false"],"orientation":["down_east","down_north","down_south","down_west","up_east","up_north","up_south","up_west","west_up","east_up","north_up","south_up"],"triggered":["true","false"]},"d":["false","north_up","false"],"f":1414}],["trial_spawner",{"p":{"ominous":["true","false"],"trial_spawner_state":["inactive","waiting_for_players","active","waiting_for_reward_ejection","ejecting_reward","cooldown"]},"d":["false","inactive"],"f":136}],["vault",{"p":{"facing":["north","south","west","east"],"ominous":["true","false"],"vault_state":["inactive","active","unlocking","ejecting"]},"d":["north","false","inactive"],"f":136}],["heavy_core",{"p":{"waterlogged":["true","false"]},"d":["false"],"by":["waterlogged"],"f":[1415,1416]}],["pale_moss_carpet",{"p":{"bottom":["true","false"],"east":["none","low","tall"],"north":["none","low","tall"],"south":["none","low","tall"],"west":["none","low","tall"]},"d":["true","none","none","none","none"],"by":["bottom"],"f":[1395,8]}],["pale_hanging_moss",{"p":{"tip":["true","false"]},"d":["true"],"f":8}]],"full":"redstone phantom_membrane turtle_scute armadillo_scute bowl apple arrow coal charcoal diamond emerald lapis_lazuli quartz amethyst_shard raw_iron iron_ingot raw_copper copper_ingot raw_gold gold_ingot netherite_ingot netherite_scrap stick string feather gunpowder wheat_seeds bread flint porkchop cooked_porkchop painting golden_apple enchanted_golden_apple leather brick clay_ball paper book slime_ball compass recovery_compass clock glowstone_dust cod salmon tropical_fish pufferfish cooked_cod cooked_salmon ink_sac glow_ink_sac cocoa_beans white_dye orange_dye magenta_dye light_blue_dye yellow_dye lime_dye pink_dye gray_dye light_gray_dye cyan_dye purple_dye blue_dye brown_dye green_dye red_dye black_dye bone_meal bone sugar cookie filled_map ocean_monument_map woodland_mansion_map buried_trial_chambers_map jungle_pyramid_map swamp_hut_map desert_village_map plains_village_map savanna_village_map snowy_village_map taiga_village_map buried_treasure_map buried_ancient_city_map buried_mineshaft_map desert_pyramid_map abandoned_camp_map warm_ocean_ruins_map melon_slice dried_kelp pumpkin_seeds melon_seeds beef cooked_beef chicken cooked_chicken rotten_flesh blaze_rod ghast_tear gold_nugget glass_bottle spider_eye fermented_spider_eye blaze_powder magma_cream ender_eye glistering_melon_slice chicken_spawn_egg cow_spawn_egg pig_spawn_egg sheep_spawn_egg camel_spawn_egg donkey_spawn_egg horse_spawn_egg mule_spawn_egg cat_spawn_egg parrot_spawn_egg wolf_spawn_egg armadillo_spawn_egg bat_spawn_egg bee_spawn_egg fox_spawn_egg goat_spawn_egg llama_spawn_egg ocelot_spawn_egg panda_spawn_egg polar_bear_spawn_egg rabbit_spawn_egg axolotl_spawn_egg cod_spawn_egg dolphin_spawn_egg frog_spawn_egg glow_squid_spawn_egg nautilus_spawn_egg pufferfish_spawn_egg salmon_spawn_egg squid_spawn_egg tadpole_spawn_egg tropical_fish_spawn_egg turtle_spawn_egg allay_spawn_egg mooshroom_spawn_egg sniffer_spawn_egg sulfur_cube_spawn_egg copper_golem_spawn_egg iron_golem_spawn_egg snow_golem_spawn_egg trader_llama_spawn_egg villager_spawn_egg wandering_trader_spawn_egg bogged_spawn_egg camel_husk_spawn_egg drowned_spawn_egg frostbite_spawn_egg husk_spawn_egg parched_spawn_egg skeleton_spawn_egg skeleton_horse_spawn_egg stray_spawn_egg wither_spawn_egg wither_skeleton_spawn_egg zombie_spawn_egg zombie_horse_spawn_egg zombie_nautilus_spawn_egg zombie_villager_spawn_egg cave_spider_spawn_egg spider_spawn_egg breeze_spawn_egg creaking_spawn_egg creeper_spawn_egg elder_guardian_spawn_egg guardian_spawn_egg phantom_spawn_egg silverfish_spawn_egg slime_spawn_egg warden_spawn_egg witch_spawn_egg evoker_spawn_egg pillager_spawn_egg ravager_spawn_egg vindicator_spawn_egg vex_spawn_egg blaze_spawn_egg ghast_spawn_egg happy_ghast_spawn_egg hoglin_spawn_egg magma_cube_spawn_egg piglin_spawn_egg piglin_brute_spawn_egg strider_spawn_egg zoglin_spawn_egg zombified_piglin_spawn_egg ender_dragon_spawn_egg enderman_spawn_egg endermite_spawn_egg shulker_spawn_egg experience_bottle fire_charge wind_charge breeze_rod item_frame glow_item_frame carrot potato baked_potato poisonous_potato map golden_carrot nether_star pumpkin_pie firework_rocket firework_star nether_brick resin_brick prismarine_shard prismarine_crystals rabbit cooked_rabbit rabbit_foot rabbit_hide lead name_tag mutton cooked_mutton end_crystal chorus_fruit popped_chorus_fruit torchflower_seeds pitcher_pod beetroot beetroot_seeds dragon_breath spectral_arrow tipped_arrow shulker_shell iron_nugget copper_nugget disc_fragment_5 nautilus_shell heart_of_the_sea sweet_berries glow_berries honeycomb echo_shard netherite_upgrade_smithing_template sentry_armor_trim_smithing_template dune_armor_trim_smithing_template coast_armor_trim_smithing_template wild_armor_trim_smithing_template ward_armor_trim_smithing_template eye_armor_trim_smithing_template vex_armor_trim_smithing_template tide_armor_trim_smithing_template snout_armor_trim_smithing_template rib_armor_trim_smithing_template spire_armor_trim_smithing_template wayfinder_armor_trim_smithing_template shaper_armor_trim_smithing_template silence_armor_trim_smithing_template raiser_armor_trim_smithing_template host_armor_trim_smithing_template flow_armor_trim_smithing_template bolt_armor_trim_smithing_template angler_pottery_sherd archer_pottery_sherd arms_up_pottery_sherd blade_pottery_sherd brewer_pottery_sherd burn_pottery_sherd danger_pottery_sherd explorer_pottery_sherd flow_pottery_sherd friend_pottery_sherd guster_pottery_sherd heart_pottery_sherd heartbreak_pottery_sherd howl_pottery_sherd miner_pottery_sherd mourner_pottery_sherd plenty_pottery_sherd prize_pottery_sherd scrape_pottery_sherd sheaf_pottery_sherd shelter_pottery_sherd skull_pottery_sherd snort_pottery_sherd trial_key ominous_trial_key ominous_bottle","blocksNoItem":"water lava tall_seagrass piston_head moving_piston wall_torch fire soul_fire redstone_wire oak_wall_sign spruce_wall_sign birch_wall_sign acacia_wall_sign cherry_wall_sign jungle_wall_sign dark_oak_wall_sign pale_oak_wall_sign mangrove_wall_sign poplar_wall_sign bamboo_wall_sign oak_wall_hanging_sign spruce_wall_hanging_sign birch_wall_hanging_sign acacia_wall_hanging_sign cherry_wall_hanging_sign jungle_wall_hanging_sign dark_oak_wall_hanging_sign pale_oak_wall_hanging_sign mangrove_wall_hanging_sign poplar_wall_hanging_sign crimson_wall_hanging_sign warped_wall_hanging_sign bamboo_wall_hanging_sign redstone_wall_torch soul_wall_torch copper_wall_torch nether_portal attached_pumpkin_stem attached_melon_stem pumpkin_stem melon_stem water_cauldron lava_cauldron powder_snow_cauldron end_portal cocoa tripwire potted_torchflower potted_oak_sapling potted_spruce_sapling potted_birch_sapling potted_jungle_sapling potted_acacia_sapling potted_cherry_sapling potted_dark_oak_sapling potted_pale_oak_sapling potted_poplar_sapling potted_mangrove_propagule potted_fern potted_dandelion potted_golden_dandelion potted_poppy potted_blue_orchid potted_allium potted_azure_bluet potted_red_tulip potted_orange_tulip potted_white_tulip potted_pink_tulip potted_oxeye_daisy potted_cornflower potted_lily_of_the_valley potted_wither_rose potted_red_mushroom potted_brown_mushroom potted_dead_bush potted_cactus carrots potatoes skeleton_wall_skull wither_skeleton_wall_skull zombie_wall_head player_wall_head creeper_wall_head dragon_wall_head piglin_wall_head white_wall_banner orange_wall_banner magenta_wall_banner light_blue_wall_banner yellow_wall_banner lime_wall_banner pink_wall_banner gray_wall_banner light_gray_wall_banner cyan_wall_banner purple_wall_banner blue_wall_banner brown_wall_banner green_wall_banner red_wall_banner black_wall_banner torchflower_crop pitcher_crop beetroots end_gateway frosted_ice kelp_plant dead_tube_coral_wall_fan dead_brain_coral_wall_fan dead_bubble_coral_wall_fan dead_fire_coral_wall_fan dead_horn_coral_wall_fan tube_coral_wall_fan brain_coral_wall_fan bubble_coral_wall_fan fire_coral_wall_fan horn_coral_wall_fan bamboo_sapling potted_bamboo void_air cave_air bubble_column sweet_berry_bush weeping_vines_plant twisting_vines_plant crimson_wall_sign warped_wall_sign potted_crimson_fungus potted_warped_fungus potted_crimson_roots potted_warped_roots candle_cake white_candle_cake orange_candle_cake magenta_candle_cake light_blue_candle_cake yellow_candle_cake lime_candle_cake pink_candle_cake gray_candle_cake light_gray_candle_cake cyan_candle_cake purple_candle_cake blue_candle_cake brown_candle_cake green_candle_cake red_candle_cake black_candle_cake powder_snow cave_vines cave_vines_plant big_dripleaf_stem potted_azalea_bush potted_flowering_azalea_bush potted_open_eyeblossom potted_closed_eyeblossom","stacks":{"1":"air shulker_box white_shulker_box orange_shulker_box magenta_shulker_box light_blue_shulker_box yellow_shulker_box lime_shulker_box pink_shulker_box gray_shulker_box light_gray_shulker_box cyan_shulker_box purple_shulker_box blue_shulker_box brown_shulker_box green_shulker_box red_shulker_box black_shulker_box saddle white_harness orange_harness magenta_harness light_blue_harness yellow_harness lime_harness pink_harness gray_harness light_gray_harness cyan_harness purple_harness blue_harness brown_harness green_harness red_harness black_harness minecart chest_minecart furnace_minecart tnt_minecart hopper_minecart carrot_on_a_stick warped_fungus_on_a_stick elytra oak_boat oak_chest_boat spruce_boat spruce_chest_boat birch_boat birch_chest_boat jungle_boat jungle_chest_boat acacia_boat acacia_chest_boat cherry_boat cherry_chest_boat dark_oak_boat dark_oak_chest_boat pale_oak_boat pale_oak_chest_boat mangrove_boat mangrove_chest_boat poplar_boat poplar_chest_boat bamboo_raft bamboo_chest_raft turtle_helmet wolf_armor flint_and_steel bow wooden_sword wooden_shovel wooden_pickaxe wooden_axe wooden_hoe copper_sword copper_shovel copper_pickaxe copper_axe copper_hoe stone_sword stone_shovel stone_pickaxe stone_axe stone_hoe golden_sword golden_shovel golden_pickaxe golden_axe golden_hoe iron_sword iron_shovel iron_pickaxe iron_axe iron_hoe diamond_sword diamond_shovel diamond_pickaxe diamond_axe diamond_hoe netherite_sword netherite_shovel netherite_pickaxe netherite_axe netherite_hoe mushroom_stew leather_helmet leather_chestplate leather_leggings leather_boots copper_helmet copper_chestplate copper_leggings copper_boots chainmail_helmet chainmail_chestplate chainmail_leggings chainmail_boots iron_helmet iron_chestplate iron_leggings iron_boots diamond_helmet diamond_chestplate diamond_leggings diamond_boots golden_helmet golden_chestplate golden_leggings golden_boots netherite_helmet netherite_chestplate netherite_leggings netherite_boots water_bucket lava_bucket powder_snow_bucket milk_bucket pufferfish_bucket salmon_bucket cod_bucket tropical_fish_bucket axolotl_bucket sulfur_cube_bucket tadpole_bucket bundle white_bundle orange_bundle magenta_bundle light_blue_bundle yellow_bundle lime_bundle pink_bundle gray_bundle light_gray_bundle cyan_bundle purple_bundle blue_bundle brown_bundle green_bundle red_bundle black_bundle fishing_rod spyglass cake white_bed orange_bed magenta_bed light_blue_bed yellow_bed lime_bed pink_bed gray_bed light_gray_bed cyan_bed purple_bed blue_bed brown_bed green_bed red_bed black_bed shears potion writable_book mace enchanted_book rabbit_stew copper_horse_armor iron_horse_armor golden_horse_armor diamond_horse_armor netherite_horse_armor leather_horse_armor command_block_minecart beetroot_soup splash_potion lingering_potion shield wooden_spear stone_spear copper_spear iron_spear golden_spear diamond_spear netherite_spear totem_of_undying knowledge_book debug_stick music_disc_13 music_disc_cat music_disc_blocks music_disc_bounce music_disc_chirp music_disc_creator music_disc_creator_music_box music_disc_far music_disc_flurry music_disc_lava_chicken music_disc_mall music_disc_mellohi music_disc_stal music_disc_strad music_disc_ward music_disc_11 music_disc_wait music_disc_otherside music_disc_relic music_disc_5 music_disc_pigstep music_disc_precipice music_disc_tears trident iron_nautilus_armor golden_nautilus_armor diamond_nautilus_armor netherite_nautilus_armor copper_nautilus_armor crossbow suspicious_stew flower_banner_pattern creeper_banner_pattern skull_banner_pattern mojang_banner_pattern globe_banner_pattern piglin_banner_pattern flow_banner_pattern guster_banner_pattern field_masoned_banner_pattern bordure_indented_banner_pattern goat_horn brush","16":"oak_sign spruce_sign birch_sign jungle_sign acacia_sign cherry_sign dark_oak_sign pale_oak_sign mangrove_sign poplar_sign bamboo_sign crimson_sign warped_sign oak_hanging_sign spruce_hanging_sign birch_hanging_sign jungle_hanging_sign acacia_hanging_sign cherry_hanging_sign dark_oak_hanging_sign pale_oak_hanging_sign mangrove_hanging_sign poplar_hanging_sign bamboo_hanging_sign crimson_hanging_sign warped_hanging_sign bucket snowball ice_ball egg blue_egg brown_egg white_cushion orange_cushion magenta_cushion light_blue_cushion yellow_cushion lime_cushion pink_cushion gray_cushion light_gray_cushion cyan_cushion purple_cushion blue_cushion brown_cushion green_cushion red_cushion black_cushion straw_bed ender_pearl written_book armor_stand white_banner orange_banner magenta_banner light_blue_banner yellow_banner lime_banner pink_banner gray_banner light_gray_banner cyan_banner purple_banner blue_banner brown_banner green_banner red_banner black_banner honey_bottle"},"dispense":{"chest":"chest","carved_pumpkin":"carved_pumpkin","glowstone":"glowstone","equipment":"white_carpet orange_carpet magenta_carpet light_blue_carpet yellow_carpet lime_carpet pink_carpet gray_carpet light_gray_carpet cyan_carpet purple_carpet blue_carpet brown_carpet green_carpet red_carpet black_carpet saddle white_harness orange_harness magenta_harness light_blue_harness yellow_harness lime_harness pink_harness gray_harness light_gray_harness cyan_harness purple_harness blue_harness brown_harness green_harness red_harness black_harness elytra turtle_helmet wolf_armor leather_helmet leather_chestplate leather_leggings leather_boots copper_helmet copper_chestplate copper_leggings copper_boots chainmail_helmet chainmail_chestplate chainmail_leggings chainmail_boots iron_helmet iron_chestplate iron_leggings iron_boots diamond_helmet diamond_chestplate diamond_leggings diamond_boots golden_helmet golden_chestplate golden_leggings golden_boots netherite_helmet netherite_chestplate netherite_leggings netherite_boots skeleton_skull player_head zombie_head creeper_head dragon_head piglin_head copper_horse_armor iron_horse_armor golden_horse_armor diamond_horse_armor netherite_horse_armor leather_horse_armor shield iron_nautilus_armor golden_nautilus_armor diamond_nautilus_armor netherite_nautilus_armor copper_nautilus_armor","shulker_box":"shulker_box white_shulker_box orange_shulker_box magenta_shulker_box light_blue_shulker_box yellow_shulker_box lime_shulker_box pink_shulker_box gray_shulker_box light_gray_shulker_box cyan_shulker_box purple_shulker_box blue_shulker_box brown_shulker_box green_shulker_box red_shulker_box black_shulker_box","tnt":"tnt","minecart":"minecart chest_minecart furnace_minecart tnt_minecart hopper_minecart command_block_minecart","boat":"oak_boat oak_chest_boat spruce_boat spruce_chest_boat birch_boat birch_chest_boat jungle_boat jungle_chest_boat acacia_boat acacia_chest_boat cherry_boat cherry_chest_boat dark_oak_boat dark_oak_chest_boat pale_oak_boat pale_oak_chest_boat mangrove_boat mangrove_chest_boat poplar_boat poplar_chest_boat bamboo_raft bamboo_chest_raft","flint_and_steel":"flint_and_steel","default_projectile":"arrow snowball ice_ball egg blue_egg brown_egg spectral_arrow tipped_arrow","empty_bucket":"bucket","filled_bucket":"water_bucket lava_bucket powder_snow_bucket pufferfish_bucket salmon_bucket cod_bucket tropical_fish_bucket axolotl_bucket sulfur_cube_bucket tadpole_bucket","bone_meal":"bone_meal","shears":"shears","glass_bottle":"glass_bottle","potion":"potion","spawn_egg":"chicken_spawn_egg cow_spawn_egg pig_spawn_egg sheep_spawn_egg camel_spawn_egg donkey_spawn_egg horse_spawn_egg mule_spawn_egg cat_spawn_egg parrot_spawn_egg wolf_spawn_egg armadillo_spawn_egg bat_spawn_egg bee_spawn_egg fox_spawn_egg goat_spawn_egg llama_spawn_egg ocelot_spawn_egg panda_spawn_egg polar_bear_spawn_egg rabbit_spawn_egg axolotl_spawn_egg cod_spawn_egg dolphin_spawn_egg frog_spawn_egg glow_squid_spawn_egg nautilus_spawn_egg pufferfish_spawn_egg salmon_spawn_egg squid_spawn_egg tadpole_spawn_egg tropical_fish_spawn_egg turtle_spawn_egg allay_spawn_egg mooshroom_spawn_egg sniffer_spawn_egg sulfur_cube_spawn_egg copper_golem_spawn_egg iron_golem_spawn_egg snow_golem_spawn_egg trader_llama_spawn_egg villager_spawn_egg wandering_trader_spawn_egg bogged_spawn_egg camel_husk_spawn_egg drowned_spawn_egg frostbite_spawn_egg husk_spawn_egg parched_spawn_egg skeleton_spawn_egg skeleton_horse_spawn_egg stray_spawn_egg wither_spawn_egg wither_skeleton_spawn_egg zombie_spawn_egg zombie_horse_spawn_egg zombie_nautilus_spawn_egg zombie_villager_spawn_egg cave_spider_spawn_egg spider_spawn_egg breeze_spawn_egg creaking_spawn_egg creeper_spawn_egg elder_guardian_spawn_egg guardian_spawn_egg phantom_spawn_egg silverfish_spawn_egg slime_spawn_egg warden_spawn_egg witch_spawn_egg evoker_spawn_egg pillager_spawn_egg ravager_spawn_egg vindicator_spawn_egg vex_spawn_egg blaze_spawn_egg ghast_spawn_egg happy_ghast_spawn_egg hoglin_spawn_egg magma_cube_spawn_egg piglin_spawn_egg piglin_brute_spawn_egg strider_spawn_egg zoglin_spawn_egg zombified_piglin_spawn_egg ender_dragon_spawn_egg enderman_spawn_egg endermite_spawn_egg shulker_spawn_egg","thrown_potion":"experience_bottle splash_potion lingering_potion","fire_charge":"fire_charge","wind_charge":"wind_charge","wither_skeleton_skull":"wither_skeleton_skull","firework_rocket":"firework_rocket","armor_stand":"armor_stand","honeycomb":"honeycomb","brush":"brush"},"noDispense":"air"}));
tester(CORE, FACTS, SERVERS);
