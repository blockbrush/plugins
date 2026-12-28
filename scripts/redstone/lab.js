// The real game as a function: put a circuit in, step it, get back what changed at every tick.
//   const lab = await require("./lab").open();
//   await lab.load([[x, y, z, "lever[face=floor]"], ...]);  await lab.use(x, y, z);  const ticks = await lab.tick(20);
// A block may have a fifth part, what a container holds: [[slot, "iron_ingot", count], ...]. Cells come back the same way, a
// container's with what it holds ("{0:iron_ingot:3}", "{}" when empty), a comparator's with its output ("=7"), a moving piston's
// with the block it carries and how far it is ("~stone~eb1": extending or retracting, a block or the piston's own part, halves done).
// An item frame is listed like a block, "item_frame[facing=north,rotation=3]" with "{0:stone:1}" or "{}", beside what else is in
// its place, and as "gone" when it has fallen; use(x, y, z, "north") turns the item in the one facing north.
// Needs a folder with Mojang's server.jar, started once, and an eula.txt its owner has accepted: REDSTONE_SERVER, else
// ~/Documents/Projects/redstone-server. Nothing from it belongs in this repository.
// open({ paper: true }) runs Paper instead, from PAPER_SERVER, else ~/Documents/Projects/paper-server (paper.jar started once, so
// it has unpacked itself into versions/ and libraries/); { paper: "purpur" } Purpur, from PURPUR_SERVER, else purpur-server beside it; lab.paper({ "hopper-transfer": 8, ... }) sets its settings, see Lab.java.
const { spawn, execFileSync } = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const SERVER = process.env.REDSTONE_SERVER || path.join(os.homedir(), "Documents/Projects/redstone-server");
const JAVA = ["/opt/homebrew/opt/openjdk/bin/", ""].find(d => !d || fs.existsSync(d + "java"));

function jars(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? jars(path.join(dir, e.name)) : e.name.endsWith(".jar") ? [path.join(dir, e.name)] : []); }

// an item frame is written like a block, "item_frame[facing=north,rotation=3]", and may share its place with one
const isFrame = s => /^(minecraft:)?(glow_)?item_frame\b/.test(s);

async function open(opts = {}) {
  const DIR = opts.paper === "purpur" ? process.env.PURPUR_SERVER || path.join(os.homedir(), "Documents/Projects/purpur-server") : opts.paper ? process.env.PAPER_SERVER || path.join(os.homedir(), "Documents/Projects/paper-server") : SERVER;
  if (!/^eula=true/m.test(fs.existsSync(DIR + "/eula.txt") ? fs.readFileSync(DIR + "/eula.txt", "utf8") : "")) throw new Error("No server with an accepted EULA in " + DIR);
  const cp = [...jars(DIR + "/versions"), ...jars(DIR + "/libraries")].join(":"), src = path.join(__dirname, "Lab.java");
  // compiled once for each Lab.java there is: several checkouts share the server, each with its own
  const cls = path.join(DIR, "lab-classes", require("crypto").createHash("sha256").update(fs.readFileSync(src)).digest("hex").slice(0, 12));
  const agent = path.join(DIR, "lab-agent.jar");   // (says no more than that Lab.class is to look at the server's classes as they load)
  if (!fs.existsSync(agent)) { fs.writeFileSync(DIR + "/lab-agent.txt", "Premain-Class: Lab\n"); execFileSync(JAVA + "jar", ["--create", "--file", agent, "--manifest", DIR + "/lab-agent.txt"]); }
  if (!fs.existsSync(cls + "/Lab.class")) execFileSync(JAVA + "javac", ["-nowarn", "-d", cls, "-cp", cp, src], { stdio: "inherit" });
  // A new, empty world every time: what the last run left standing (a clock still running, say) would be in this one's way.
  const world = (/^level-name=(.*)$/m.exec(fs.readFileSync(DIR + "/server.properties", "utf8")) || [])[1];
  if (world !== "lab") throw new Error(`The server's world must be called "lab" (level-name in server.properties), as it's deleted at every start`);
  fs.rmSync(path.join(DIR, "lab"), { recursive: true, force: true });
  const log = fs.openSync(DIR + "/lab.log", "w");
  const p = spawn(JAVA + "java", ["-Xmx1G", "-javaagent:" + agent, "--add-opens", "java.base/java.lang=ALL-UNNAMED", "--enable-native-access=ALL-UNNAMED", "-cp", cls + ":" + cp, "Lab"], { cwd: DIR, env: { ...process.env, LAB_ANSWERS: "/dev/fd/3" }, stdio: ["pipe", log, log, "pipe"] });
  let rest = "", lines = [], ready, dead = null; const waits = [], started = new Promise((a, b) => { ready = a; p.on("exit", c => { dead = new Error(`The server stopped (${c}), see ${DIR}/lab.log`); b(dead); for (const w of waits.splice(0)) w.no(dead); }); });
  p.stdio[3].setEncoding("utf8").on("data", d => {
    const all = (rest + d).split("\n"); rest = all.pop();
    for (const l of all) {
      if (l.startsWith("ready ")) ready(l.slice(6));
      else if (l.startsWith("g ") && !/^tick/.test(waits[0].s)) { const a = heard(l); noise.push(a); }
      else if (l === "ok") { waits.shift().yes(lines); lines = []; }
      else if (l.startsWith("err ")) { waits.shift().no(new Error(l.slice(4))); lines = []; }
      else lines.push(l);
    }
  });
  // [event, x, y, z, state or "-", what made it]
  const heard = l => { const a = l.split(" "); return [a[1], a[2] / 1e4, a[3] / 1e4, a[4] / 1e4, a[5].replace(/^minecraft:/, ""), a[6]]; };
  let noise = [];
  const say = s => dead ? Promise.reject(dead) : new Promise((yes, no) => { waits.push({ yes, no, s }); p.stdin.write(s + "\n"); });
  const cell = l => { const a = l.split(" "), c = [+a[1], +a[2], +a[3], a[4].replace(/^minecraft:/, "")]; if (a[5] !== undefined) c.push(a[5].replace(/minecraft:/g, "")); return c; };
  const held = items => items && items.length ? items.map(([slot, id, n]) => `${slot}:${String(id).replace(/^minecraft:/, "")}:${n}`).join(",") : "-";
  const version = await started;
  return {
    version, say,
    // what a sculk sensor could have heard from uses and puts since this was last asked; a tick has its own in `noise`
    // Paper's settings, as { name: value }; gives back all of them as they are now
    async paper(set = {}) {
      for (const [k, v] of Object.entries(set)) await say(`paper ${k} ${v}`);
      const a = (await say("paper"))[0].split(" ").slice(1), out = {};
      for (let i = 0; i < a.length; i += 2) out[a[i]] = /^\d+$/.test(a[i + 1]) ? +a[i + 1] : a[i + 1] === "true" ? true : a[i + 1] === "false" ? false : a[i + 1];
      return out;
    },
    noise: () => { const n = noise; noise = []; return n; },
    // an emptied space with room round the circuit; mode "raw" leaves it as it is, "wake" has every block look round once;
    // room: more positions [x, y, z] the space must also hold (for blocks put there later)
    async load(blocks, mode = "raw", room = []) {
      const pts = [...blocks, ...room];
      if (!pts.length) throw new Error("load needs at least one block or room position");
      const lo = [0, 1, 2].map(i => pts.reduce((m, b) => Math.min(m, b[i]), Infinity) - 2), hi = [0, 1, 2].map(i => pts.reduce((m, b) => Math.max(m, b[i]), -Infinity) + 2);
      const real = blocks.filter(b => !isFrame(b[3]));
      const jobs = [say(["box", ...lo, ...hi].join(" ")), say("seed " + this.seed), ...real.map(b => say(["raw", ...b.slice(0, 4)].join(" "))),
        ...blocks.filter(b => isFrame(b[3])).map(b => say(["frame", ...b.slice(0, 4), held(b[4])].join(" "))),
        ...real.filter(b => b[4]).map(b => say(["fill", ...b.slice(0, 3), held(b[4])].join(" ")))];
      if (mode === "wake") jobs.push(say("wake"));
      await Promise.all(jobs); return this.all();
    },
    // the first tick after a load starts the level's random numbers from seed, the next from seed + 1...: the core does the same
    seed: 1,
    // the time of day (0 to 23999) and "clear", "rain" or "thunder", from the next tick on; slow: the weather takes its five seconds
    sky: (time, weather = "clear", slow) => say(`sky ${time} ${weather}` + (slow ? " slow" : "")),
    use: (x, y, z, how) => say(`use ${x} ${y} ${z}` + (how === undefined ? "" : " " + how)),
    put: (x, y, z, s, items) => say(isFrame(s) ? `frame ${x} ${y} ${z} ${s} ${held(items)}` : `put ${x} ${y} ${z} ${s}`),
    // an item in the air at x y z, moving so far a tick
    drop: (x, y, z, vx, vy, vz, item, n = 1) => say(["drop", x, y, z, vx, vy, vz, item, n].join(" ")),
    fill: (x, y, z, items) => say(`fill ${x} ${y} ${z} ${held(items)}`),
    all: async () => (await say("all")).map(cell),
    async tick(n = 1) {
      const out = [];
      for (const l of await say("tick " + n)) if (l[0] === "t") out.push({ waiting: +l.split(" ")[2], changed: [], falling: [], items: [], noise: [] }); else if (l[0] === "g") out[out.length - 1].noise.push(heard(l)); else if (l[0] === "i") { const a = l.split(" "), n = a.slice(3).map(v => v / 1e4); out[out.length - 1].items.push([...n.slice(0, 3), a[1], +a[2], ...n.slice(3)]); } else if (l[0] === "f") { const a = l.split(" "), n = a.slice(2).map(v => v / 1e4); out[out.length - 1].falling.push([...n.slice(0, 3), a[1].replace(/^minecraft:/, ""), ...n.slice(3)]); } else out[out.length - 1].changed.push(cell(l));
      return out;
    },
    // every block of the game with its properties, default and facts per state, as Lab.java's "facts" prints them
    async facts() {
      const out = []; let b;
      for (const l of await say("facts")) {
        const a = l.split(" ");
        if (a[0] === "b") out.push(b = { name: a[1], props: [], def: null, states: [] });
        else if (a[0] === "p") b.props.push([a[1], a[2].split(",")]);
        else if (a[0] === "d") b.def = a[1] === "-" ? [] : a[1].split(",");
        else if (a[0] === "s") b.states.push([a[1] === "-" ? [] : a[1].split(","), a.slice(2).map(x => isNaN(x) ? x : Number(x))]);
        else if (a[0] === "c") (out.crafts || (out.crafts = [])).push(a.slice(1));
        else if (a[0] === "x") { const m = out.items || (out.items = {}), k = a[1] === "is" ? a[3] : a[1]; if (a[1] === "is") (m[k] || (m[k] = [])).push(a[2]); else (m[k] || (m[k] = {}))[a[2]] = /^[\d,]+$/.test(a[3]) ? a[3].split(",").map(Number) : a[3]; }
        else if (a[0] === "v") (out.veils || (out.veils = [null]))[+a[1]] = a[2].split(";").map(f => f ? f.split("|").map(r => r.split(",").map(Number)) : []);
        else if (a[0] === "h") (out.shapes || (out.shapes = []))[+a[1]] = a[2] === "-" ? [] : a[2].split(";").map(b => b.split(",").map(Number));
        else if (a[0] === "l") (out.lists || (out.lists = {}))[a[1]] = a[2].split(",");
        else if (a[0] === "i") { (out.stacks || (out.stacks = {}))[a[1]] = +a[2]; if (a[3] && a[3] !== "-") (out.dispense || (out.dispense = {}))[a[1]] = a[3]; }
      }
      return out;
    },
    close: () => new Promise(r => { p.on("exit", r); p.stdin.end(); }),
  };
}
module.exports = { open };
