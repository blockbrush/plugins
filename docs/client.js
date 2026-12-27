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

  const api = {
    BlockbrushError,
    info: () => call("info"),
    selection: Object.freeze({ read: () => call("selection.read") }),
    build: Object.freeze({ read: args => call("build.read", args), change: args => call("build.change", args) }),
    pick: Object.freeze({ start: args => call("pick.start", args), stop: () => call("pick.stop") }),
    objects: Object.freeze({ add: args => call("objects.add", args) }),
    shape,
    view: Object.freeze({ mark: args => call("view.mark", args) }),
    timeline: Object.freeze({ read: () => call("timeline.read"), change: args => call("timeline.change", args) }),
    panel: Object.freeze({
      show: spec => call("panel.show", spec),
      update: changes => call("panel.update", changes),
      close: () => call("panel.close")
    }),
    notify: (text, kind) => call("notify", { text: String(text), kind: kind || "info" }),
    close: () => note("close", {}),
    on(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    off(name, fn) { const s = listeners.get(name); if (s) s.delete(fn); },
    blocks,
    eachBlock
  };
  Object.defineProperty(self, "blockbrush", { value: Object.freeze(api), enumerable: true });
})();
