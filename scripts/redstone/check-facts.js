// Does facts.js write state strings exactly as the game does, and are its facts the game's?
//   node scripts/redstone/check-facts.js [seed]
const F = require("./facts");
function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
(async () => {
  let bad = 0; const ok = (what, good, more = "") => { if (!good) bad++; console.log((good ? "PASS " : "FAIL ") + what + (good ? "" : " " + more)); };
  // spot checks, no lab needed
  const f = s => F.facts(F.parse(s));
  ok("stone: conductor, every face sturdy", f("stone").conductor === 1 && f("stone").sturdy === 63);
  ok("glass: sturdy, not a conductor", f("glass").conductor === 0 && f("glass").sturdy === 63);
  ok("bottom slab: top not sturdy, bottom sturdy", (f("stone_slab[type=bottom]").sturdy & 2) === 0 && (f("stone_slab[type=bottom]").sturdy & 1) === 1);
  ok("top slab: top sturdy", (f("stone_slab[type=top]").sturdy & 2) === 2);
  ok("redstone_block: a source, not a conductor", f("redstone_block").source === 1 && f("redstone_block").conductor === 0);
  ok("repeater: a source", f("repeater").source === 1);
  ok("air is air", f("air").air === 1 && f("stone").air === 0);
  ok("water has a fluid", f("water").fluid === 1 && f("oak_stairs[waterlogged=true]").fluid === 1 && f("oak_stairs").fluid === 0);
  ok("short forms read", F.canon("minecraft:lever") === "lever[face=wall,facing=north,powered=false]");
  let threw = 0; for (const s of ["nope", "stone[x=1]", "lever[face=sky]"]) try { F.parse(s); } catch { threw++; }
  ok("unknown block, property and value throw", threw === 3);
  // 300 random states into the game, read back
  const R = rng(+(process.argv[2] || 7)), names = F.names().filter(n => !F.facts(n).air), pick = a => a[Math.floor(R() * a.length)];
  const want = [];
  for (let i = 0; i < 300; i++) {
    const name = pick(names), p = {}; for (const [k, vs] of Object.entries(F.props(name))) if (R() < 0.7) p[k] = pick(vs);
    const short = Object.keys(p).length ? `${name}[${Object.entries(p).map(([k, v]) => k + "=" + v).join(",")}]` : name;
    want.push([(i % 20) * 3, 64, Math.floor(i / 20) * 3, short]);
  }
  const lab = await require("./lab").open();
  try {
    await lab.load(want, "raw");
    const got = new Map((await lab.all()).map(c => [c.slice(0, 3).join(" "), c[3]]));
    let wrong = 0;
    for (const [x, y, z, s] of want) { const g = got.get([x, y, z].join(" ")), mine = F.str(F.parse(s)); if (g !== mine) { if (wrong++ < 5) console.log(`  ${s}: game ${g}, facts.js ${mine}`); } }
    ok(`300 random states read back as facts.js writes them (${wrong} wrong)`, wrong === 0);
  } finally { await lab.close(); }
  console.log(bad ? `${bad} FAILED` : "All good"); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
