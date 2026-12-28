// The Blockbrush plugin client, API version 1.
//
// Blockbrush runs this in the plugin's Worker just before the plugin's own code. Plugins don't include it
// themselves: it's here so authors can see exactly what the `blockbrush` global does, and so the protocol in
// api.md has a reference to check against. Blockbrush's copy must stay the same as this one.
(() => {
  "use strict";
  const API = 1;
  let port = null, hello = null, nextId = 0;
  const waiting = new Map();   // id → { ok, fail }
  const held = [];             // messages sent before the handshake, with their transfer lists
  const listeners = new Map(); // event name → Set of functions

  class BlockbrushError extends Error {
    constructor(code, message) { super(message || code); this.name = "BlockbrushError"; this.code = code; }
  }

  // Typed arrays in the blocks shape (marks have it too) are handed over rather than copied (the plugin can't use them afterwards).
  function transferables(args) {
    const b = args && (args.blocks || args.marks), out = [];
    if (b && typeof b === "object") for (const a of [b.xyz, b.ids]) if (ArrayBuffer.isView(a) && !out.includes(a.buffer)) out.push(a.buffer);
    return out;
  }
  function send(msg, transfer) {
    if (hello) port.postMessage(msg, transfer || []);
    else held.push([msg, transfer || []]);
  }
  function call(name, args) {
    return new Promise((ok, fail) => {
      if (nextId >= 0x7fffffff) nextId = 0;
      const id = ++nextId;
      waiting.set(id, { ok, fail });
      send({ bb: 1, id, call: name, args: args || {} }, transferables(args));
    });
  }
  function note(name, args) { send({ bb: 1, call: name, args }); }

  function onMessage(e) {
    const m = e.data;
    if (!m || m.bb !== 1) return;
    if (m.id != null) {
      const w = waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      if (m.ok) w.ok(m.result);
      else w.fail(new BlockbrushError(m.error && m.error.code, m.error && m.error.message));
      return;
    }
    if (m.event === "hello") {
      if (hello) return;
      hello = m.data;
      port.postMessage({ bb: 1, call: "ready", args: { api: API } });
      for (const [msg, transfer] of held.splice(0)) port.postMessage(msg, transfer);
      return;
    }
    if (m.event === "ping") { port.postMessage({ bb: 1, call: "pong", args: { n: m.data && m.data.n } }); return; }
    if (m.event === "shape.make") { if (maker) make(m.data); return; }
    if (m.event === "brush.make") { if (dabber) makeBrush(m.data); return; }
    if (m.event === "motion.make") { if (movers.size) makeMotion(m.data); return; }
    if (typeof m.event === "string") {
      for (const fn of [...(listeners.get(m.event) || [])]) {
        try { const r = fn(m.data); if (r && typeof r.catch === "function") r.catch(report); }
        catch (err) { report(err); }
      }
    }
  }

  // Blockbrush hands over the port as the Worker's first message.
  self.addEventListener("message", function takePort(e) {
    if (port || !e.ports || !e.ports[0]) return;
    port = e.ports[0];
    port.onmessage = onMessage;
    self.removeEventListener("message", takePort);
  });

  function report(err, level) {
    // (some browsers leave the message out of an error's stack)
    const what = err && err.message ? (err.name || "Error") + ": " + err.message : String(err), stack = String((err && err.stack) || "");
    const text = (stack.includes(what) ? stack : what + "\n" + stack).slice(0, 2000);
    note("log", { level: level === "note" ? "note" : "error", text });
  }
  self.addEventListener("error", e => report(e.error || e.message));
  self.addEventListener("unhandledrejection", e => report(e.reason));

  // ---- Helpers for the blocks shape ----
  const AIR = new Set(["air", "cave_air", "void_air"]);
  function fullName(name) { return name.startsWith("minecraft:") ? name : "minecraft:" + name; }

  // A builder: call these as often as you like, a later call for the same spot replacing the earlier one, then done()
  // for { palette, xyz, ids }.
  //   set(x, y, z, name)         a block there; null or air takes the spot out again
  //   setIfEmpty(x, y, z, name)  a block there, but only where nothing stands already
  //   erase(x, y, z)             clears the spot: a block of the build standing there goes
  function blocks() {
    const palette = [], paletteAt = new Map(), spots = new Map(); // (spots: a number for the place → the palette's index)
    const at = (x, y, z) => {
      if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) throw new TypeError("block positions must be whole numbers");
      if (x < -262143 || x > 262143 || z < -262143 || z > 262143 || y < -4095 || y > 4095) throw new RangeError("a block position is too far away");
      return ((x + 262144) * 524288 + z + 262144) * 8192 + y + 4096;
    };
    const put = (x, y, z, id, entry) => {
      let i = paletteAt.get(id);
      if (i === undefined) { i = palette.length; palette.push(entry); paletteAt.set(id, i); }
      spots.set(at(x, y, z), i);
    };
    const named = name => { const n = name == null ? "" : fullName(String(name)); return !n || AIR.has(n.slice(10)) ? "" : n; };
    return {
      set(x, y, z, name) { const n = named(name); if (n) put(x, y, z, n, n); else spots.delete(at(x, y, z)); return this; },
      setIfEmpty(x, y, z, name) { const n = named(name); if (n) put(x, y, z, "?" + n, { name: n, ifEmpty: true }); else spots.delete(at(x, y, z)); return this; },
      erase(x, y, z) { put(x, y, z, "minecraft:air", "minecraft:air"); return this; },
      get count() { return spots.size; },
      done() {
        const xyz = new Int32Array(spots.size * 3), ids = new Uint16Array(spots.size);
        let j = 0;
        for (const [k, i] of spots) {
          const xz = Math.floor(k / 8192);
          xyz[j * 3] = Math.floor(xz / 524288) - 262144; xyz[j * 3 + 1] = k % 8192 - 4096; xyz[j * 3 + 2] = xz % 524288 - 262144; ids[j++] = i;
        }
        return { palette: palette.slice(), xyz, ids };
      }
    };
  }
  blocks.list = () => call("blocks.list"); // (every block and what Blockbrush knows of it)
  Object.freeze(blocks);
  // Calls fn(x, y, z, name) for every block of a { palette, xyz, ids }.
  function eachBlock(b, fn) {
    const names = b.palette.map(p => p && typeof p === "object" ? p.name : p);
    for (let j = 0; j < b.ids.length; j++) fn(b.xyz[j * 3], b.xyz[j * 3 + 1], b.xyz[j * 3 + 2], names[b.ids[j]]);
  }

  // ---- A plugin that is a shape ("kind": "shape" in plugin.json) ----
  // shape({ fields, make }): the settings, and the function from settings to blocks. Blockbrush asks for them with
  // "shape.make", one question at a time, and is answered with "shape.made".
  // What make gives back: a builder, { palette, xyz, ids }, or { blocks: either of those, name, note }.
  let maker = null;
  function shape(spec) {
    if (!spec || typeof spec.make !== "function") throw new TypeError("shape() needs { fields, make }, make being a function");
    if (maker) throw new Error("shape() can only be called once");
    maker = spec.make;
    return call("shape.define", { fields: spec.fields || [] });
  }
  async function make({ n, values, face }) {
    try {
      let out = await maker(values, { face });
      if (!out || typeof out !== "object") throw new Error("make() gave back no blocks");
      if (!out.blocks) out = { blocks: out };
      const b = typeof out.blocks.done === "function" ? out.blocks.done() : out.blocks, args = { n, blocks: b };
      for (const k of ["name", "note"]) if (out[k] !== undefined) args[k] = String(out[k]);
      send({ bb: 1, call: "shape.made", args }, transferables(args));
    } catch (err) {
      // the message is shown to the player beside the settings; the rest goes to the log
      report(err, "note");
      send({ bb: 1, call: "shape.made", args: { n, error: String((err && err.message) || err).slice(0, 500) } });
    }
  }

  // ---- A plugin that is a brush ("kind": "brush" in plugin.json) ----
  // brush({ fields, make }): the settings, and the function from settings to the brush's blocks round 0, 0, 0. Blockbrush asks
  // with "brush.make" when the settings, the brush size or the tool change, never during a stroke, and is answered with "brush.made".
  // What make gives back: a builder, { palette, xyz, ids }, or { blocks: either of those, or variants: a list of them, spacing, note }.
  let dabber = null;
  function brush(spec) {
    if (!spec || typeof spec.make !== "function") throw new TypeError("brush() needs { fields, make }, make being a function");
    if (dabber) throw new Error("brush() can only be called once");
    dabber = spec.make;
    return call("brush.define", { fields: spec.fields || [] });
  }
  async function makeBrush({ n, values, size, tool }) {
    try {
      let out = await dabber(values, { size, tool });
      if (!out || typeof out !== "object") throw new Error("make() gave back no blocks");
      if (!out.blocks && !out.variants) out = { blocks: out };
      const args = { n, variants: Array.from(out.variants || [out.blocks], b => b && typeof b.done === "function" ? b.done() : b) };
      if (out.spacing !== undefined) args.spacing = out.spacing;
      if (out.note !== undefined) args.note = String(out.note);
      send({ bb: 1, call: "brush.made", args });
    } catch (err) {
      report(err, "note");
      send({ bb: 1, call: "brush.made", args: { n, error: String((err && err.message) || err).slice(0, 500) } });
    }
  }

  // ---- A plugin that is a motion ("kind": "motion" in plugin.json) ----
  // motion({ id, fields, seconds, about, make }): the settings, and the function from settings to movement. Blockbrush asks with
  // "motion.make", one question at a time, and is answered with "motion.made". A pack calls motion() once for each it lists in
  // plugin.json, with its id there.
  // What make gives back: { whole, block, note }. whole is one track for the object; block(b) gives a track for each block
  // (or nothing: it stays). A track is a function of time, or a list of moments { at, move, turn, size, show, pace }.
  // Either way it's sent as moments of twelve numbers: at, move x y z, turn x y z, size x y z, show, pace.
  const PACES = ["steady", "in", "out", "smooth", "hold"], WIDE = 12, NEAR = [0, 0.01, 0.01, 0.01, 0.4, 0.4, 0.4, 0.004, 0.004, 0.004, 0.008];
  const movers = new Map(); // id ("" when the plugin is one motion) -> make
  function motion(spec) {
    if (!spec || typeof spec.make !== "function") throw new TypeError("motion() needs { fields, make }, make being a function");
    const id = spec.id === undefined ? "" : spec.id;
    if (movers.has(id)) throw new Error(id ? `motion() was called twice for "${id}"` : "motion() can only be called once, unless each has an id");
    movers.set(id, spec.make);
    const args = { fields: spec.fields || [] };
    for (const k of ["id", "seconds", "about"]) if (spec[k] !== undefined) args[k] = spec[k];
    return call("motion.define", args);
  }
  function moment(p, at) {
    if (p == null) p = {};
    if (typeof p !== "object") throw new TypeError("a moment must be an object: { move, turn, size, show }");
    const k = [at];
    for (const [name, rest] of [["move", 0], ["turn", 0], ["size", 1]]) {
      let v = p[name];
      if (v == null) v = [rest, rest, rest]; else if (name === "size" && typeof v === "number") v = [v, v, v];
      if (!Array.isArray(v) || v.length !== 3) throw new TypeError(name + " must be [x, y, z]");
      k.push(+v[0], +v[1], +v[2]);
    }
    k.push(p.show == null ? 1 : +p.show, 0);
    for (const v of k) if (!Number.isFinite(v)) throw new TypeError("a moment holds something that isn't a number");
    return k;
  }
  // the moments of a sampled track that matter: the rest lie on the lines between them
  function thin(S, most) {
    for (let loose = 1; ; loose *= 2) {
      const keep = new Uint8Array(S.length), todo = [[0, S.length - 1]];
      let n = 2;
      keep[0] = keep[S.length - 1] = 1;
      while (todo.length && n <= most) {
        const [a, b] = todo.pop(), A = S[a], B = S[b];
        let far = 1, at = -1;
        for (let i = a + 1; i < b; i++) {
          const f = (S[i][0] - A[0]) / (B[0] - A[0]);
          for (let c = 1; c < 11; c++) { const d = Math.abs(S[i][c] - A[c] - (B[c] - A[c]) * f) / (NEAR[c] * loose); if (d > far) { far = d; at = i; } }
        }
        if (at > 0) { keep[at] = 1; n++; todo.push([a, at], [at, b]); }
      }
      if (n <= most) return S.filter((k, i) => keep[i]);
    }
  }
  function track(t, seconds, perSecond, samples, most) {
    if (t == null) return [];
    if (typeof t === "function") {
      const n = Math.max(1, Math.min(samples, Math.ceil(seconds * perSecond))), S = [];
      for (let i = 0; i <= n; i++) { const at = seconds * i / n; S.push(moment(t(at), at)); }
      return thin(S, most);
    }
    if (!Array.isArray(t)) throw new TypeError("a track must be a function of time or a list of moments");
    if (t.length > most) throw new RangeError("a track holds at most " + most + " moments");
    const out = t.map(p => {
      const k = moment(p, p && p.at != null ? +p.at : 0), pace = p && p.pace != null ? PACES.indexOf(p.pace) : 0;
      if (pace < 0) throw new TypeError("pace must be one of: " + PACES.join(", "));
      k[11] = pace;
      return k;
    });
    return out.sort((a, b) => a[0] - b[0]);
  }
  const still = T => T.every(k => k.every((v, c) => c === 0 || c === 11 || v === (c > 6 ? 1 : 0)));
  const flat = L => { const out = new Float32Array(L.length * WIDE); L.forEach((k, i) => out.set(k, i * WIDE)); return out; };
  async function makeMotion({ n, motion: id, values, seconds, object, point, blocks: B, limits }) {
    try {
      const out = await movers.get(id || "")(values, { seconds, object, point });
      if (!out || typeof out !== "object" || (out.whole == null && out.block == null)) throw new Error("make() gave back no movement: it needs whole, block or both");
      const args = { n, whole: flat(track(out.whole, seconds, 30, 1800, limits.whole)), blocks: null }, give = [args.whole.buffer];
      if (out.block != null) {
        if (typeof out.block !== "function") throw new TypeError("block must be a function");
        if (!B) throw new Error(object.noBlocks || "This has no blocks to move one by one.");
        const counts = new Uint16Array(B.kinds.length), all = [];
        for (let i = 0; i < counts.length; i++) {
          const T = track(out.block({ i, x: B.xyz[i * 3], y: B.xyz[i * 3 + 1], z: B.xyz[i * 3 + 2], size: B.size, name: B.palette[B.kinds[i]] }), seconds, 20, 240, limits.each);
          if (still(T)) continue;
          counts[i] = T.length;
          for (const k of T) all.push(k);
          if (all.length > limits.blocks) throw new Error("That's too much movement to keep. Try simpler settings or a smaller object.");
        }
        args.blocks = { counts, keys: flat(all) };
        give.push(counts.buffer, args.blocks.keys.buffer);
      }
      if (out.note !== undefined) args.note = String(out.note);
      send({ bb: 1, call: "motion.made", args }, give);
    } catch (err) {
      report(err, "note");
      send({ bb: 1, call: "motion.made", args: { n, error: String((err && err.message) || err).slice(0, 500) } });
    }
  }

  const api = {
    BlockbrushError,
    info: () => call("info"),
    selection: Object.freeze({ read: args => call("selection.read", args) }),
    build: Object.freeze({ read: args => call("build.read", args), change: args => call("build.change", args) }),
    pick: Object.freeze({ start: args => call("pick.start", args), stop: () => call("pick.stop") }),
    objects: Object.freeze({ add: args => call("objects.add", args), change: args => call("objects.change", args), list: () => call("objects.list") }),
    shape,
    brush,
    motion,
    view: Object.freeze({ mark: args => call("view.mark", args), look: args => call("view.look", args) }),
    timeline: Object.freeze({ read: () => call("timeline.read"), change: args => call("timeline.change", args) }),
    store: Object.freeze({ get: () => call("store.get").then(r => r.data), set: data => call("store.set", { data }) }),
    panel: Object.freeze({
      show: spec => call("panel.show", spec),
      update: changes => call("panel.update", changes),
      close: () => call("panel.close")
    }),
    download: args => call("download", args),
    notify: (text, kind) => call("notify", { text: String(text), kind: kind || "info" }),
    close: () => note("close", {}),
    on(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    off(name, fn) { const s = listeners.get(name); if (s) s.delete(fn); },
    blocks,
    eachBlock
  };
  Object.defineProperty(self, "blockbrush", { value: Object.freeze(api), enumerable: true });
})();
