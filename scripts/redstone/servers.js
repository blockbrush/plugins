// The servers the tester can run as, and what each sets. The simulator (core.js) takes one of these as `server`, the lab sets a
// Paper server the same way (lab.paper), so compare.js and random.js can hold one against the other: --server <name>.
//   vanilla  Minecraft as Mojang makes it, singleplayer and its own server alike
//   spigot   Spigot's defaults: its hopper settings are Minecraft's own numbers, so it runs as vanilla until they're changed.
//            Checked on Paper set the way Spigot is (Paper took those settings over), not on Spigot itself
//   paper    Paper's defaults (docs.papermc.io): hoppers wait when what they push into or pull from has no room for the item, no piston
//            duplication, no headless pistons
//   purpur   Purpur, which is Paper with settings of its own on top. Read off a new Purpur 26.4.1 server: Paper's settings have Paper's defaults
//            there, and its own that touch redstone (observer.disable-clock, piston.block-push-limit, powered-rail.activation-range)
//            are Minecraft's numbers until they're changed
//   vanilla-paper  Paper set back to Minecraft's own rules: for checking that the lab on Paper agrees where nothing differs
// Every setting, with Minecraft's own value:
//   hopperTransfer 8   ticks a hopper waits after moving something (tick-rates.hopper-transfer)
//   hopperCheck 1      ticks it waits after a try that moved nothing (tick-rates.hopper-check); 1 is every tick
//   hopperAmount 1     items moved at once (hopper.amount)
//   hangingCheck 100   ticks between an item frame's looks at what holds it (tick-rates.hanging-entity-check). On Paper the first look comes
//                      sooner, by the frame's number, so frames don't all look in the same tick
//   whenFull false     wait hopperTransfer when the other side has no room for what it holds (hopper.cooldown-when-full)
//   dupe true          what a piston moves is what stood there when it began, so a block taken away meanwhile goes as well (unsupported-settings.allow-piston-duplication)
//   headless true      pistons may lose their heads (unsupported-settings.allow-headless-pistons); only explosions do that, and they aren't run
//   redstone "VANILLA" the order dust works in (misc.redstone-implementation): VANILLA, EIGENCRAFT or ALTERNATE_CURRENT
//   acOrder "HORIZONTAL_FIRST_OUTWARD"  with Alternate Current, the order it tells the blocks round a wire (misc.alternate-current-update-order):
//                      HORIZONTAL_FIRST_OUTWARD, HORIZONTAL_FIRST_INWARD, VERTICAL_FIRST_OUTWARD or VERTICAL_FIRST_INWARD
//   eigFirst 0         with EIGENCRAFT, the order the blocks right beside the first wire of a change are told in. Paper draws it at random
//                      each time (ThreadLocalRandom.nextInt(0, 4)), so it isn't a setting on the server and the lab can't set it; here it
//                      picks one of the four. After the two below and the two above, the four sides are told:
//                        0  west, north, east, south (as if the change went north)
//                        1  north, east, south, west (east)
//                        2  east, south, west, north (south)
//                        3  south, west, north, east (west)
//                      Wires further on take their order from the way the change reached them, the same on every run. Paper draws
//                      again for every change, so a build where dust changes more than once can end in more ways than these four:
//                      the core takes the same one each time.
//                        "mixed"  the core draws one of the four anew every time Paper would, from a generator of its own started
//                                 from eigSeed with the world, so a run with the same seed is the same run; several seeds show the
//                                 ways a build with more than one dust change can end
//   eigSeed 0          with eigFirst "mixed", where its draws start: any whole number
"use strict";
const VANILLA = { hopperTransfer: 8, hopperCheck: 1, hopperAmount: 1, hangingCheck: 100, whenFull: false, dupe: true, headless: true, redstone: "VANILLA", acOrder: "HORIZONTAL_FIRST_OUTWARD", eigFirst: 0, eigSeed: 0 };
const REDSTONE = ["VANILLA", "EIGENCRAFT", "ALTERNATE_CURRENT"], AC_ORDERS = ["HORIZONTAL_FIRST_OUTWARD", "HORIZONTAL_FIRST_INWARD", "VERTICAL_FIRST_OUTWARD", "VERTICAL_FIRST_INWARD"];
const SERVERS = {
  vanilla: { ...VANILLA },
  spigot: { ...VANILLA },
  paper: { ...VANILLA, whenFull: true, dupe: false, headless: false },
  purpur: { ...VANILLA, whenFull: true, dupe: false, headless: false },
  "vanilla-paper": { ...VANILLA },
};
// a server by name, or settings over Minecraft's own; checked, so a plugin's panel or a file can't hand the core anything odd
function server(s) {
  const o = typeof s === "string" ? SERVERS[s] : { ...VANILLA, ...(s || {}) };
  if (!o) throw new Error("No server called " + s);
  const n = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+v) || lo));
  return { hopperTransfer: n(o.hopperTransfer, 1, 1000), hopperCheck: n(o.hopperCheck, 1, 1000), hopperAmount: n(o.hopperAmount, 1, 64), hangingCheck: n(o.hangingCheck, 1, 1000), whenFull: !!o.whenFull, dupe: o.dupe !== false,
    headless: o.headless !== false, onPaper: typeof s === "string" ? !!o.onPaper : (s || {}).onPaper !== false, redstone: REDSTONE.includes(o.redstone) ? o.redstone : "VANILLA",
    acOrder: AC_ORDERS.includes(o.acOrder) ? o.acOrder : AC_ORDERS[0], eigFirst: o.eigFirst === "mixed" ? "mixed" : Math.max(0, Math.min(3, Math.round(+o.eigFirst) || 0)),
    eigSeed: Math.max(-2147483648, Math.min(2147483647, Math.round(+o.eigSeed) || 0)) };
}
// all but Minecraft's own run as Paper does: there every entity throws one set of dice (only how things fly changes, by chance either way)
for (const [k, v] of Object.entries(SERVERS)) v.onPaper = k !== "vanilla";
const same = (a, b) => Object.keys(VANILLA).every(k => a[k] === b[k]);
// how the lab sets a Paper server for these
const paperSettings = o => ({ "hopper-transfer": o.hopperTransfer, "hopper-check": o.hopperCheck, "hanging-check": o.hangingCheck, "hopper-amount": o.hopperAmount, "cooldown-when-full": o.whenFull,
  "piston-duplication": o.dupe, "headless-pistons": o.headless, redstone: o.redstone, "update-order": o.acOrder });
// for the command lines: { server, lab } from --server <name or JSON>; no --server or --server vanilla: Mojang's own server
function fromArgs(argv) {
  const i = argv.indexOf("--server");
  if (i < 0) return { server: server("vanilla"), paper: false, rest: argv };
  const v = argv[i + 1], o = server(/^\{/.test(v) ? JSON.parse(v) : v);
  return { server: o, paper: v === "purpur" ? "purpur" : v !== "vanilla", name: v, rest: argv.filter((_, j) => j !== i && j !== i + 1) };
}
// a lab for these settings: Mojang's server, or Paper set this way (Purpur itself for purpur)
async function openLab(a) {
  const lab = await require("./lab").open({ paper: a.paper });
  if (a.paper) await lab.paper(paperSettings(a.server));
  return lab;
}
module.exports = { VANILLA, SERVERS, REDSTONE, AC_ORDERS, server, same, paperSettings, fromArgs, openLab };
