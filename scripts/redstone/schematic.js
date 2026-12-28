// Reads a .litematic, a .schem (WorldEdit's, versions 1 to 3) or a structure .nbt into the blocks the core and the lab take:
//   require("./schematic").read(file) →
//   { name, version, blocks: [[x, y, z, state, items?], ...], entities: [id, ...] }
// (the old .schematic with numbers for blocks isn't read). Every region is laid out as Litematica places it. What a container holds comes along, item frames as blocks of their own;
// `entities` names the other things that stand in it, which nothing here runs.
const fs = require("fs"), zlib = require("zlib");

function nbt(b) {
  let o = 0;
  const str = () => { const n = b.readUInt16BE(o); o += 2 + n; return b.toString("utf8", o - n, o); };
  const list = (n, f) => { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = f(); return a; };
  const int = () => { o += 4; return b.readInt32BE(o - 4); };
  const of = {
    1: () => b.readInt8(o++), 2: () => { o += 2; return b.readInt16BE(o - 2); }, 3: int, 4: () => { o += 8; return b.readBigInt64BE(o - 8); },
    5: () => { o += 4; return b.readFloatBE(o - 4); }, 6: () => { o += 8; return b.readDoubleBE(o - 8); },
    7: () => list(int(), of[1]), 8: str, 9: () => { const t = b.readUInt8(o++), n = int(); return n > 0 ? list(n, of[t]) : []; },
    10: () => { const r = {}; for (;;) { const t = b.readUInt8(o++); if (!t) return r; const k = str(); r[k] = of[t](); } },
    11: () => list(int(), int), 12: () => list(int(), of[4]),
  };
  const t = b.readUInt8(o++); str();
  return of[t]();
}
// (blocks and items the game has renamed since go by their name now)
const OLD = { grass: "short_grass", grass_path: "dirt_path", chain: "iron_chain" };
const bare = s => { const n = String(s).replace(/^minecraft:/, ""), k = n.split("[")[0]; return Object.hasOwn(OLD, k) ? OLD[k] + n.slice(k.length) : n; };
// (an item with a name, enchantments or the like: "stick#2", the same number for equal ones)
const kinds = [], more = i => { const c = i.components || i.tag, t = c && Object.keys(c).length ? JSON.stringify(c, (k, v) => typeof v === "bigint" ? String(v) : v) : ""; if (!t) return ""; let n = kinds.indexOf(t); if (n < 0) n = kinds.push(t) - 1; return "#" + (n + 1); };
const stackIn = i => [Number(i.Slot || 0), bare(i.id) + more(i), Number(i.count ?? i.Count ?? 1)];
const FACE = ["down", "up", "north", "south", "west", "east"];

const held1 = t => {
  const items = (t.Items || []).map(stackIn);
  for (const k of ["RecordItem", "Book", "item"]) if (t[k] && t[k].id) items.push([0, bare(t[k].id) + (k === "item" ? more(t[k]) : ""), Number(t[k].count ?? t[k].Count ?? 1)]);
  return items;
};
const stateOf = e => bare(e.Name) + (e.Properties ? `[${Object.entries(e.Properties).map(([k, v]) => k + "=" + v).join(",")}]` : "");
const isAir = n => /^(cave_|void_)?air$/.test(n);
const frameAt = (p, e) => [...p, `${bare(e.id || e.Id)}[facing=${FACE[e.Facing]},rotation=${e.ItemRotation || 0}]`, ...(e.Item && e.Item.id ? [[[0, bare(e.Item.id), 1]]] : [])];
const isFrame = id => /^(glow_)?item_frame$/.test(id);

function readSchem(d) {
  const r = d.Schematic || d, box = r.Blocks && r.Blocks.Data ? r.Blocks : { Palette: r.Palette, Data: r.BlockData, BlockEntities: r.BlockEntities || r.TileEntities };
  const W = r.Width & 0xffff, L = r.Length & 0xffff, pal = [], held = new Map(), blocks = [], entities = [], D = box.Data;
  for (const [k, v] of Object.entries(box.Palette)) pal[v] = bare(k);
  for (const t of box.BlockEntities || []) { const items = held1(t.Data || t); if (items.length) held.set([...t.Pos].join(), items); }
  for (let o = 0, i = 0; o < D.length; i++) {
    let v = 0, sh = 0, b; do { b = D[o++]; v |= (b & 127) << sh; sh += 7; } while (b & 128);
    const name = pal[v]; if (isAir(name)) continue;
    const at = [i % W, Math.floor(i / (W * L)), Math.floor(i / W) % L], it = held.get(at.join());
    blocks.push([...at, name, ...(it ? [it] : [])]);
  }
  for (const e of r.Entities || []) {
    const id = bare(e.Id || e.id), off = d.Schematic ? [0, 0, 0] : r.Offset || [0, 0, 0];
    if (isFrame(id)) blocks.push(frameAt(e.Pos.map((v, i) => Math.floor(v - (e.Pos.every((p, j) => p >= off[j] && off.some(Boolean)) ? off[i] : 0))), { ...(e.Data || e), id })); else entities.push(id);
  }
  return { name: r.Metadata && r.Metadata.Name || "", version: r.DataVersion, blocks, entities };
}
function readStructure(d) {
  const pal = (d.palette || d.palettes[0]).map(stateOf), blocks = [], entities = [];
  for (const b of d.blocks) if (!isAir(pal[b.state]) && pal[b.state] !== "structure_void") { const it = b.nbt ? held1(b.nbt) : []; blocks.push([...b.pos, pal[b.state], ...(it.length ? [it] : [])]); }
  for (const e of d.entities || []) { const id = bare(e.nbt.id); if (isFrame(id)) blocks.push(frameAt([...e.blockPos], e.nbt)); else entities.push(id); }
  return { name: "", version: d.DataVersion, blocks, entities };
}

function read(file) {
  const raw = fs.readFileSync(file), d = nbt(raw[0] === 0x1f ? zlib.gunzipSync(raw) : raw), blocks = [], entities = [];
  if (d.Schematic || d.Palette && d.BlockData) return readSchem(d);
  if (d.blocks && (d.palette || d.palettes)) return readStructure(d);
  if (!d.Regions) throw new Error(d.Blocks && d.Data ? "an old .schematic, with numbers for blocks" : "not a build this reads");
  for (const r of Object.values(d.Regions)) {
    const S = [r.Size.x, r.Size.y, r.Size.z], P = [r.Position.x, r.Position.y, r.Position.z], n = S.map(Math.abs);
    const low = P.map((p, i) => S[i] < 0 ? p + S[i] + 1 : p), pal = r.BlockStatePalette.map(e => bare(e.Name) + (e.Properties ? `[${Object.entries(e.Properties).map(([k, v]) => k + "=" + v).join(",")}]` : ""));
    const bits = BigInt(Math.max(2, 32 - Math.clz32(pal.length - 1))), mask = (1n << bits) - 1n, L = r.BlockStates.map(v => BigInt.asUintN(64, v)), held = new Map();
    for (const t of r.TileEntities || []) {
      const items = (t.Items || []).map(stackIn); if (t.RecordItem) items.push([0, bare(t.RecordItem.id), 1]); if (t.Book) items.push([0, bare(t.Book.id), 1]); if (t.item && t.item.id) items.push(stackIn(t.item));
      if (items.length) held.set([t.x, t.y, t.z].join(), items);
    }
    for (let i = 0; i < n[0] * n[1] * n[2]; i++) {
      const at = BigInt(i) * bits, w = Number(at >> 6n), s = at & 63n;
      let v = L[w] >> s; if (s + bits > 64n) v |= L[w + 1] << (64n - s);
      const name = pal[Number(v & mask)]; if (/^(cave_|void_)?air$/.test(name)) continue;
      const x = i % n[0], z = Math.floor(i / n[0]) % n[2], y = Math.floor(i / (n[0] * n[2])), it = held.get([x, y, z].join());
      blocks.push([low[0] + x, low[1] + y, low[2] + z, name, ...(it ? [it] : [])]);
    }
    for (const e of r.Entities || []) {
      const id = bare(e.id);
      if (!/^(glow_)?item_frame$/.test(id)) { entities.push(id); continue; }
      const p = e.Pos.map((v, i) => Math.floor(v) + low[i]);
      blocks.push([...p, `${id}[facing=${FACE[e.Facing]},rotation=${e.ItemRotation || 0}]`, ...(e.Item && e.Item.id ? [[[0, bare(e.Item.id), 1]]] : [])]);
    }
  }
  return { name: d.Metadata && d.Metadata.Name || "", version: d.MinecraftDataVersion, blocks, entities };
}
module.exports = { read };
