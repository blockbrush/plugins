// Does the lab itself tell the truth? Circuits whose timing everybody knows, run in the real game.
//   node scripts/redstone/check-lab.js
const { open } = require("./lab");
(async () => {
  const t0 = Date.now(), lab = await open(); let bad = 0;
  const ok = (what, is, want) => { const good = JSON.stringify(is) === JSON.stringify(want); if (!good) bad++; console.log((good ? "PASS " : "FAIL ") + what + (good ? "" : `: ${JSON.stringify(is)}, not ${JSON.stringify(want)}`)); };
  console.log(`Minecraft ${lab.version}, up in ${Date.now() - t0} ms`);
  const Y = 64, floor = n => Array.from({ length: n }, (_, x) => [x, Y - 1, 0, "stone"]);
  const when = (ticks, x, s) => ticks.findIndex(t => t.changed.some(c => c[0] === x && c[1] === Y && c[3].includes(s))) + 1;
  const dust = "redstone_wire[east=side,west=side]";

  // lever, 16 dust: power falls by one a block, all in the moment of the click
  await lab.load([...floor(18), [0, Y, 0, "lever[face=floor]"], ...Array.from({ length: 16 }, (_, i) => [i + 1, Y, 0, dust])]);
  await lab.use(0, Y, 0);
  const wire = (await lab.all()).filter(c => c[3].startsWith("redstone_wire")).map(c => +/power=(\d+)/.exec(c[3])[1]);
  ok("dust loses one a block and ends after 15", wire, [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);

  // a repeater waits 2 game ticks for each step it's set to, on and off
  for (const d of [1, 2, 3, 4]) {
    await lab.load([...floor(4), [0, Y, 0, "lever[face=floor]"], [1, Y, 0, `repeater[facing=west,delay=${d}]`], [2, Y, 0, "redstone_lamp"]]);
    await lab.use(0, Y, 0); ok(`repeater at ${d}: lamp on after ${2 * d} ticks`, when(await lab.tick(12), 2, "lit=true"), 2 * d);
    await lab.use(0, Y, 0); ok(`repeater at ${d}: lamp off 4 later`, when(await lab.tick(14), 2, "lit=false"), 2 * d + 4);
  }
  // a torch on a powered block goes out after 2
  await lab.load([...floor(4), [0, Y, 0, "lever[face=wall,facing=west]"], [1, Y, 0, "stone"], [2, Y, 0, "redstone_wall_torch[facing=east]"]]);
  await lab.use(0, Y, 0); ok("torch out after 2 ticks", when(await lab.tick(6), 2, "lit=false"), 2);
  // buttons: stone 20 ticks, wood 30
  for (const [b, n] of [["stone_button", 20], ["oak_button", 30]]) {
    await lab.load([...floor(1), [0, Y, 0, b + "[face=floor]"]]);
    await lab.use(0, Y, 0); ok(`${b} stays in ${n} ticks`, when(await lab.tick(40), 0, "powered=false"), n);
  }
  // the same circuit, 200 times over: always the same answer, and how fast
  const ring = [...floor(3), ...floor(3).map(c => [c[0], c[1], 1, c[3]]), [1, Y, 0, "repeater[facing=west]"], [2, Y, 0, "redstone_wire[west=side,south=side]"], [2, Y, 1, "redstone_wire[west=side,north=side]"],
    [1, Y, 1, "repeater[facing=east]"], [0, Y, 1, "redstone_wire[east=side,north=side]"], [0, Y, 0, "redstone_wire[east=side,south=side]"]];
  let first = null, same = true, late = 0; const t1 = Date.now();
  for (let i = 0; i < 200; i++) { await lab.load(ring); await lab.put(-1, Y, 0, "redstone_block"); await lab.put(-1, Y, 0, "air"); const T = await lab.tick(20), s = JSON.stringify(T); late = T.slice(12).reduce((n, t) => n + t.changed.length, 0); if (first === null) first = s; else if (s !== first) same = false; }
  ok("a loop of two repeaters keeps going", late > 0, true);
  ok("200 runs of one circuit agree", same, true);
  console.log(`${Math.round((Date.now() - t1) / 200)} ms a circuit of 20 ticks`);
  await lab.close();
  console.log(bad ? `${bad} FAILED` : "All good"); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
