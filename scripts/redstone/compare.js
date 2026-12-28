// Runs one script on two machines with the lab's interface (the core and the lab) and finds the first point they disagree.
//   const d = await compare(core, lab, script);   null when they agree everywhere, else the first difference
//   explain(script, d)                            that difference in words, then the script, ready to paste and run again
// A script: { blocks: [[x, y, z, state], ...], mode: "raw" | "wake" | "put", steps: [{ use: [x, y, z, how] } | { put: [x, y, z, state] } | { sky: [time, weather, slow] } | { drop: [x, y, z, vx, vy, vz, item, n] } | { tick: n }],
//   sky: [time, weather] at the start: noon and clear when it's left out and there's a daylight detector }
//   raw and wake: load(blocks, mode, room); put: load([], "raw", room), then put each block in the order listed.
//   room is every position a block or step names, so the space holds whatever comes later.
// What is compared: all() once loaded, all() after every use and put, and after every tick its changed list and waiting count;
// with each block what a container holds and what a comparator gives out. A block may carry a fifth part, what a container
// holds: [[slot, item, count], ...]; in "put" mode it's filled after every block is in.
// States go through facts.js first, so short forms are fine. a is the machine on trial, b the one trusted:
//   "missing": b has a block (or a change) there and a hasn't; "extra": a has one b hasn't; "state": both, different;
//   "contents": the same state, but a container holds something else or a comparator gives out another strength;
//   "noise": what a sculk sensor could hear isn't the same, or not in the same order;
//   "waiting": the number of block ticks waiting differs; "error": one side threw (both throwing the same kind of error agrees).
// Only the space the lab watches is compared, the script's places and two blocks round them: a piston can push blocks out of it.
// Command line:
//   node scripts/redstone/compare.js file.json   the script, or a list of scripts or of { name, script }, core against lab
//   node scripts/redstone/compare.js --cases [word]   every case in cases.js, or those with the word in their name
//   ... --server paper|spigot|vanilla-paper|'{json}'   the core as that server, the lab on Paper set the same way (servers.js)
const F = require("./facts");

const canon = s => { try { return F.canon(s); } catch { return s; } };
// item frames share a place with a block, so what stands there decides too
const byPos = (p, q) => p[1] - q[1] || p[2] - q[2] || p[0] - q[0] || isFrame(p[3]) - isFrame(q[3]) || (isFrame(p[3]) && (p[3] < q[3] ? -1 : p[3] > q[3] ? 1 : 0));
const isFrame = s => /^(glow_)?item_frame\b/.test(s) ? 1 : s[0] === "*" ? 2 : 0;
// a block in the air, listed with the changes at every tick: "*sand 0.5,3.94,0.5 0,-0.0392,0", where it is and how fast it goes
const fine = v => (Math.round(v * 1e4) / 1e4 || 0);
// an item the same way: "*2 stick 0.5,3.94,0.5 0,-0.0392,0"
const lying = i => [...i.slice(0, 3).map(v => Math.floor(fine(v))), `*${i[4]} ${i[3]} ${i.slice(0, 3).map(fine)} ${i.slice(5, 8).map(fine)}`];
const inAir = f => [...f.slice(0, 3).map(v => Math.floor(fine(v))), `*${canon(f[3])} ${f.slice(0, 3).map(fine)} ${f.slice(4, 7).map(fine)}`];
// what a moving piston carries is a block state too
const more = m => typeof m === "string" && m[0] === "~" ? m.replace(/^~([^~]*)~/, (_, s) => "~" + canon(s) + "~") : m;
const tidyAll = cells => cells.map(c => c.length > 4 ? [c[0], c[1], c[2], canon(c[3]), more(c[4])] : [c[0], c[1], c[2], canon(c[3])]).sort(byPos);
const shown = c => c[3] + (c[4] === undefined ? "" : " " + c[4]);
function errKind(e) {
  const m = String(e && e.message || e);
  if (/can'?t use|cannot use/i.test(m)) return "use";
  if (/unknown|can'?t read|parse|invalid|no property|can'?t be/i.test(m)) return "state";
  return "other";
}
function room(script) {
  const r = script.blocks.map(b => b.slice(0, 3));
  for (const s of script.steps || []) if (s.use) r.push(s.use.slice(0, 3)); else if (s.put) r.push(s.put.slice(0, 3)); else if (s.drop) r.push(s.drop.slice(0, 3).map(Math.floor));
  return r;
}

// one machine through the script: a list of observations, ending at the first error
async function trace(m, script) {
  // (a shelf tells what it holds of how it's joined, which can be older than what stands there: that much is left out)
  const rm = room(script), mode = script.mode || "raw";
  const lo = [0, 1, 2].map(i => rm.reduce((m, p) => Math.min(m, p[i]), Infinity) - 2), hi = [0, 1, 2].map(i => rm.reduce((m, p) => Math.max(m, p[i]), -Infinity) + 2);
  // (the lab only listens inside the space it watches)
  const inside = e => [1, 2, 3].every(i => Math.floor(e[i]) >= lo[i - 1] && Math.floor(e[i]) <= hi[i - 1]);
  const noise = l => l.filter(inside).map(e => `${e[0]} ${e.slice(1, 4).map(fine)} ${e[4] === "-" ? "-" : canon(e[4]).replace(/,side_chain=\w+/, "")}`);
  const tidy = cells => tidyAll(cells.filter(c => c[0] >= lo[0] && c[0] <= hi[0] && c[1] >= lo[1] && c[1] <= hi[1] && c[2] >= lo[2] && c[2] <= hi[2]));
  const out = [];
  let step = -1, tick = null;
  m.seed = script.rand || 1; m.noise();
  try {
    if (mode === "put") {
      await m.load([], "raw", rm);
      for (const b of script.blocks) await m.put(...b.slice(0, 3), b[3], b[4]);
      for (const b of script.blocks) if (b[4] && !isFrame(b[3])) await m.fill(...b.slice(0, 3), b[4]);
    }
    else await m.load(script.blocks, mode, rm);
    if (script.sky || script.blocks.some(b => /daylight_detector/.test(b[3]))) await m.sky(...(script.sky || [6000, "clear"]));
    out.push({ step, tick, all: tidy(await m.all()), noise: noise(m.noise()) });
    for (step = 0; step < (script.steps || []).length; step++) {
      const s = script.steps[step]; tick = null;
      if (s.use) { await m.use(...s.use); out.push({ step, tick, all: tidy(await m.all()), noise: noise(m.noise()) }); }
      else if (s.sky) await m.sky(...s.sky);
      else if (s.drop) { await m.drop(...s.drop); out.push({ step, tick, all: tidy(await m.all()), noise: noise(m.noise()) }); }
      else if (s.put) { await m.put(...s.put); out.push({ step, tick, all: tidy(await m.all()), noise: noise(m.noise()) }); }
      else if (s.tick) {
        const T = await m.tick(s.tick);
        if (!Array.isArray(T) || T.length !== s.tick) throw new Error(`tick(${s.tick}) gave ${Array.isArray(T) ? T.length : typeof T} ticks`);
        T.forEach((t, i) => out.push({ step, tick: i + 1, waiting: t.waiting, noise: noise(t.noise), changed: tidy(t.changed.concat((t.falling || []).map(inAir), (t.items || []).map(lying))) }));
      } else throw new Error("unknown step " + JSON.stringify(s));
    }
  } catch (e) { out.push({ step, tick, error: String(e && e.message || e), kind: errKind(e) }); }
  return out;
}

// the first position where two sorted cell lists differ
function cellDiff(A, B, base) {
  let i = 0, j = 0;
  while (i < A.length || j < B.length) {
    const a = A[i], b = B[j], c = !a ? 1 : !b ? -1 : byPos(a, b);
    if (c < 0) return { ...base, kind: "extra", pos: a.slice(0, 3), a: shown(a), b: null };
    if (c > 0) return { ...base, kind: "missing", pos: b.slice(0, 3), a: null, b: shown(b) };
    if (a[3] !== b[3] || a[4] !== b[4]) return { ...base, kind: a[3] !== b[3] ? "state" : "contents", pos: a.slice(0, 3), a: shown(a), b: shown(b) };
    i++; j++;
  }
  return null;
}

async function compare(a, b, script) {
  const A = await trace(a, script), B = await trace(b, script);
  for (let k = 0; k < Math.max(A.length, B.length); k++) {
    const x = A[k], y = B[k];
    const at = (x || y), base = { step: at.step, action: at.step < 0 ? "load" : script.steps[at.step], tick: at.tick, what: x && x.all || y && y.all ? "all" : "changed" };
    if (!x || !y || x.error || y.error) {
      if (x && y && x.error && y.error && x.kind === y.kind) return null;
      return { ...base, kind: "error", pos: null, a: x ? x.error || "(went on)" : "(stopped)", b: y ? y.error || "(went on)" : "(stopped)" };
    }
    const d = cellDiff(x.all || x.changed, y.all || y.changed, base); if (d) return d;
    const n = x.noise.findIndex((e, i) => e !== y.noise[i]);
    if (n >= 0 || x.noise.length !== y.noise.length) return { ...base, kind: "noise", pos: null, a: x.noise.join("; ") || null, b: y.noise.join("; ") || null };
    if (x.waiting !== y.waiting) return { ...base, kind: "waiting", pos: null, a: x.waiting, b: y.waiting };
  }
  return null;
}

function literal(script) {
  const j = v => JSON.stringify(v), steps = script.steps || [];
  return `{\n  mode: ${j(script.mode || "raw")},\n  blocks: [\n${script.blocks.map(b => "    " + j(b)).join(",\n")}\n  ],\n  steps: [${steps.map(j).join(", ")}],\n}`;
}
function explain(script, d, names = ["core", "lab"]) {
  if (!d) return "They agree.";
  const where = d.step < 0 ? "once loaded" : `at step ${d.step} ${JSON.stringify(d.action)}` + (d.tick ? `, tick ${d.tick}` : "");
  const pos = d.pos ? ` at ${d.pos.join(" ")}` : "";
  const ch = d.what === "changed";
  const what = { state: "a different state", contents: "a different content or output", missing: ch ? `no change where ${names[1]} has one` : `nothing where ${names[1]} has a block`,
    extra: ch ? `a change ${names[1]} hasn't` : `a block where ${names[1]} has none`,
    noise: "other noises", waiting: "a different number of block ticks waiting", error: "an error on one side" }[d.kind];
  const head = `${names[0]} and ${names[1]} differ ${where}${pos} (${d.what === "all" ? "all blocks" : "what changed"}): ${names[0]} has ${what}.\n` +
    `  ${names[0]}: ${d.a === null ? "(nothing)" : d.a}\n  ${names[1]}: ${d.b === null ? "(nothing)" : d.b}\n`;
  return head + "\nscript:\n" + literal(script) + "\n";
}

module.exports = { compare, explain, literal, trace, room };

if (require.main === module) (async () => {
  const srv = require("./servers").fromArgs(process.argv.slice(2)), argv = ["", "", ...srv.rest];
  const arg = argv[2];
  if (!arg) { console.log("node compare.js file.json | --cases"); process.exit(2); }
  let list;
  if (arg === "--cases") list = require("./cases").cases.filter(c => !argv[3] || c.name.includes(argv[3]));
  else {
    const j = JSON.parse(require("fs").readFileSync(arg, "utf8")), l = Array.isArray(j) ? j : [j];
    list = l.map((s, i) => s.script ? s : { name: `${arg} #${i + 1}`, script: s });
  }
  let core;
  try { core = await require("./core").open({ server: srv.server }); } catch (e) { console.error("No core to compare: " + e.message); process.exit(2); }
  const lab = await require("./servers").openLab(srv); let bad = 0; const t0 = Date.now();
  try {
    for (const { name, script } of list) {
      const d = await compare(core, lab, script);
      console.log((d ? "FAIL " : "PASS ") + name);
      if (d) { bad++; console.log(explain(script, d)); }
    }
  } finally { await lab.close(); }
  console.log(`${list.length - bad} of ${list.length} agree, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
