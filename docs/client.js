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
    if (b) for (const a of [b.xyz, b.ids]) if (ArrayBuffer.isView(a) && !out.includes(a.buffer)) out.push(a.buffer);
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
      waiting.set(id, { ok, fail, from: new Error() }); // (where it was called, for the error if it fails)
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
      else {
        const err = new BlockbrushError(m.error && m.error.code, m.error && m.error.message);
        err.stack = err.name + ": " + err.message + "\n" + frames(w.from);
        w.fail(err);
      }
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

  // What went wrong, then where: some browsers leave the message out of an error's stack.
  function frames(err) { return String((err && err.stack) || "").split("\n").filter(l => /:\d+:\d+\)?$/.test(l)).join("\n"); }
  function words(err) { return err && err.message ? (err.name || "Error") + ": " + err.message : String(err); }
  function report(err) { note("log", { level: "error", text: (words(err).slice(0, 1000) + "\n" + frames(err)).slice(0, 2000) }); }
  self.addEventListener("error", e => report(e.error || e.message));
  self.addEventListener("unhandledrejection", e => report(e.reason));

  // console lines go to Blockbrush too, which shows them under the code in "Make a plugin": 100 a second at most.
  let said = 0, saidAt = 0;
  function shown(v) {
    if (typeof v === "string") return v;
    if (v instanceof Error) return words(v);
    try { const t = JSON.stringify(v); return t === undefined ? String(v) : t; } catch (e) { return String(v); }
  }
  for (const level of ["log", "info", "warn", "error"]) {
    const was = console[level];
    console[level] = (...a) => {
      was.apply(console, a);
      if (Date.now() - saidAt > 1000) { saidAt = Date.now(); said = 0; }
      if (++said <= 100) note("log", { level: "console", text: a.map(shown).join(" ").slice(0, 2000) });
    };
  }

  // ---- Helpers for the blocks shape ----
  const AIR = new Set(["air", "cave_air", "void_air"]);
  function fullName(name) { return name.startsWith("minecraft:") ? name : "minecraft:" + name; }

  // A builder: set(x, y, z, name) as often as you like, then done() for { palette, xyz, ids }.
  // A later set() of the same spot replaces the earlier one; set(x, y, z, null) or air takes it out again.
  // erase(x, y, z) puts air there, for build.change: that spot's block goes.
  function blocks() {
    const palette = [], paletteAt = new Map(), spots = new Map();
    const at = (x, y, z) => {
      if (![x, y, z].every(Number.isInteger)) throw new TypeError("block positions must be whole numbers");
      return x + "," + y + "," + z;
    };
    const put = (x, y, z, n) => {
      let i = paletteAt.get(n);
      if (i === undefined) { i = palette.length; palette.push(n); paletteAt.set(n, i); }
      spots.set(at(x, y, z), [x, y, z, i]);
    };
    return {
      set(x, y, z, name) {
        const n = name == null ? "" : fullName(String(name));
        if (!n || AIR.has(n.slice(10))) spots.delete(at(x, y, z)); else put(x, y, z, n);
        return this;
      },
      erase(x, y, z) { put(x, y, z, "minecraft:air"); return this; },
      get count() { return spots.size; },
      done() {
        const xyz = new Int32Array(spots.size * 3), ids = new Uint16Array(spots.size);
        let j = 0;
        for (const [x, y, z, i] of spots.values()) { xyz[j * 3] = x; xyz[j * 3 + 1] = y; xyz[j * 3 + 2] = z; ids[j++] = i; }
        return { palette: palette.slice(), xyz, ids };
      }
    };
  }
  // Calls fn(x, y, z, name) for every block of a { palette, xyz, ids }.
  function eachBlock(b, fn) {
    for (let j = 0; j < b.ids.length; j++) fn(b.xyz[j * 3], b.xyz[j * 3 + 1], b.xyz[j * 3 + 2], b.palette[b.ids[j]]);
  }

  const api = {
    BlockbrushError,
    info: () => call("info"),
    selection: Object.freeze({ read: () => call("selection.read") }),
    build: Object.freeze({ read: args => call("build.read", args), change: args => call("build.change", args) }),
    pick: Object.freeze({ start: args => call("pick.start", args), stop: () => call("pick.stop") }),
    objects: Object.freeze({ add: args => call("objects.add", args), get: args => call("objects.get", args) }),
    view: Object.freeze({ mark: args => call("view.mark", args) }),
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
