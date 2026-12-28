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
