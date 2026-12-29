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
