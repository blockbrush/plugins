// Puts the Redstone tester together: examples/redstone-tester/main.js from plugin.js, core.js, servers.js, facts.js and facts.json here.
//   node scripts/redstone/build.js           writes it
//   node scripts/redstone/build.js --check   says whether the one there is up to date
// A plugin is one script of at most 512 KB, so the facts go in packed: blocks that are the same in everything share an entry, and
// what most items have in common isn't written down.
const fs = require("fs"), path = require("path"), assert = require("assert");
const HERE = __dirname, OUT = path.join(HERE, "../../examples/redstone-tester/main.js"), MAX = 512 * 1024;
const text = f => fs.readFileSync(path.join(HERE, f), "utf8");

function pack(D) {
  const same = new Map();
  for (const [name, b] of Object.entries(D.blocks)) { const k = JSON.stringify(b); if (!same.has(k)) same.set(k, []); same.get(k).push(name); }
  const { blocks, stacks, dispense, ...rest } = D, few = {}, does = {};
  for (const [i, n] of Object.entries(stacks)) if (n !== 64) (few[n] || (few[n] = [])).push(i);
  for (const [i, d] of Object.entries(dispense)) if (d !== "default") (does[d] || (does[d] = [])).push(i);
  const lines = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.join(" ")]));
  return { ...rest, blocks: [...same].map(([k, names]) => [names.join(" "), JSON.parse(k)]), items: { ...rest.items },
    full: Object.keys(stacks).filter(i => stacks[i] === 64 && !blocks[i]).join(" "), blocksNoItem: Object.keys(blocks).filter(b => !(b in stacks)).join(" "),
    stacks: lines(few), dispense: lines(does), noDispense: Object.keys(stacks).filter(i => !(i in dispense)).join(" ") };
}
// (this one goes into main.js as it stands)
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
function make() {
  const D = JSON.parse(text("facts.json")), packed = JSON.stringify(pack(D));
  assert.deepStrictEqual(unpack(JSON.parse(packed)), D);
  const mod = (name, file, needs) => `// ==================== ${file} ====================\nconst ${name} = (() => { const module = { exports: {} }, require = ${needs};\n${text(file).trim()}\nreturn module.exports; })();\n`;
  return `// The Redstone tester, put together by scripts/redstone/build.js: change the files in scripts/redstone, not this one.
// First the plugin itself, then the simulator it runs (core.js), then what the game says about every block (facts.js and a table).
${text("plugin.js").trim()}

${mod("FACTS", "facts.js", "() => null")}
${mod("SERVERS", "servers.js", "() => null")}
${mod("CORE", "core.js", 'n => /servers/.test(n) ? SERVERS : FACTS')}
// ==================== facts.json, packed ====================
${unpack.toString()}
FACTS.use(unpack(${packed}));
tester(CORE, FACTS, SERVERS);
`;
}
module.exports = { make, OUT };
if (require.main === module) {
  const out = make(), size = Buffer.byteLength(out);
  if (size > MAX) { console.error(`too big: ${size} bytes of ${MAX}`); process.exit(1); }
  if (process.argv.includes("--check")) {
    const ok = fs.existsSync(OUT) && fs.readFileSync(OUT, "utf8") === out;
    console.log(ok ? `main.js is up to date, ${Math.round(size / 1024)} KB` : "main.js isn't up to date: node scripts/redstone/build.js"); process.exit(ok ? 0 : 1);
  }
  fs.writeFileSync(OUT, out); console.log(`written, ${Math.round(size / 1024)} KB of ${MAX / 1024}`);
}
