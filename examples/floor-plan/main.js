// Floor plan: a text file, one letter a block, becomes walls you can go on changing. It shows how these go together: a "file"
// field, objects.add and then objects.change while a slider is dragged, objects.list to find room, blocks.list to look
// names up, remember and the store to be the same next time, and download.

const SAMPLE = `Lines like the next two say what a letter is. Then the plan: # wall, D doorway, o window, . floor.
b = bookshelf
f = furnace

###o###o###
#b...#...f#
o....D....o
#b...#....#
###D###o###
`;
const MOST = 200; // letters across and lines down

let plan = null;     // { name, text, rows, legend }
let mine = 0;        // the object it stands in, while the plugin runs
let names = null;    // every block's name
let busy = false, again = null;

const say = text => blockbrush.panel.update({ fields: [{ id: "said", text }] });

async function known(name) {
  if (!names) names = new Set((await blockbrush.blocks.list()).blocks.map(b => b.name));
  return names.has("minecraft:" + name.replace(/^minecraft:/, ""));
}

// The text as rows of letters, and what the letters of its own mean.
async function read(name, text) {
  const legend = new Map(), rows = [];
  for (const line of text.replace(/\r/g, "").split("\n")) {
    const m = line.match(/^\s*(\S)\s*=\s*([a-z0-9_:]+)\s*$/);
    if (m) {
      if ("#Do.".includes(m[1])) throw new Error(`${m[1]} has a meaning of its own already: pick another letter for ${m[2]}.`);
      if (!await known(m[2])) throw new Error(`There's no block called ${m[2]}.`);
      legend.set(m[1], m[2]);
    } else if (rows.length || /^\s*[#Do]/.test(line)) rows.push(line.trimEnd());
  }
  while (rows.length && !rows[rows.length - 1]) rows.pop();
  if (!rows.length) throw new Error("There's no plan in that file. Save the example to see how one looks.");
  if (rows.length > MOST || rows.some(r => r.length > MOST)) throw new Error(`A plan can be ${MOST} letters across and ${MOST} lines down.`);
  const odd = [...new Set(rows.join("").replace(/[#Do. ]/g, ""))].find(c => !legend.has(c));
  if (odd) throw new Error(`What is ${odd}? Add a line like "${odd} = bookshelf" at the top of the file.`);
  return { name: name.replace(/\.[^.]*$/, "").slice(0, 40) || "Floor plan", text, rows, legend };
}

function build({ rows, legend }, { wall, floor, glass, high }) {
  const b = blockbrush.blocks();
  rows.forEach((row, z) => [...row].forEach((c, x) => {
    if (c === " ") return;
    b.set(x, 0, z, floor);
    if (legend.has(c)) b.set(x, 1, z, legend.get(c));
    for (let y = 1; y <= high && "#Do".includes(c); y++) {
      if (c === "D" && y <= 2) continue; // the way through
      b.set(x, y, z, c === "o" && y > 1 && y < Math.max(3, high) ? glass : wall);
    }
  }));
  return b.done();
}

// Clear of everything else, on the ground the build stands on.
async function room() {
  const spots = (await blockbrush.objects.list()).objects.filter(o => o.bounds).map(o => o.bounds);
  if (!spots.length) return undefined;
  const least = i => Math.min(...spots.map(b => b.min[i]));
  return [Math.max(...spots.map(b => b.max[0])) + 3, least(1), least(2)];
}

// Only the newest settings matter: what comes while one is being put up waits, and only the last of it.
async function put(values) {
  if (!plan) return;
  if (busy) { again = values; return; }
  busy = true;
  try {
    const blocks = build(plan, values);
    let r = null;
    if (mine) {
      try { r = await blockbrush.objects.change({ uid: mine, blocks, name: plan.name }); }
      catch (e) { if (e.code !== "changed") throw e; mine = 0; say(`${e.message} Press Build it for a new one.`); }
    } else r = await blockbrush.objects.add({ name: plan.name, blocks, at: await room() });
    if (r) { mine = r.uid; say(`${plan.name}: ${r.count.toLocaleString("en")} blocks.`); }
  } catch (e) { say(e.message); }
  busy = false;
  if (again) { const v = again; again = null; if (mine) put(v); }
}

blockbrush.on("panel.file", async ({ name, bytes, values }) => {
  try {
    const text = new TextDecoder().decode(bytes);
    plan = await read(name, text);
    mine = 0;
    await put(values);
    // (kept for next time, if it's small enough)
    await blockbrush.store.set({ name, text }).catch(() => {});
  } catch (e) { say(e.message); }
});
blockbrush.on("panel.changed", ({ values }) => { if (mine) put(values); });
blockbrush.on("panel.pressed", async ({ id, values }) => {
  if (id === "example") {
    try { await blockbrush.download({ name: "floor-plan.txt", data: SAMPLE }); say("Change it in any text editor, then pick it here."); }
    catch (e) { if (e.code !== "denied") say(e.message); }
  } else if (!plan) say("Pick a plan first, or save the example and start from that.");
  else { mine = 0; put(values); }
});

(async () => {
  await blockbrush.panel.show({
    title: "Floor plan",
    remember: true,
    fields: [
      { id: "file", kind: "file", label: "Plan", accept: [".txt"] },
      { id: "high", kind: "slider", label: "Wall height", min: 2, max: 12, value: 4, live: true },
      { id: "wall", kind: "block", label: "Walls", value: "oak_planks", only: "full" },
      { id: "floor", kind: "block", label: "Floor", value: "spruce_planks", only: "full" },
      { id: "glass", kind: "block", label: "Windows", value: "glass" },
      { id: "said", kind: "note", text: "A plan is a text file, a letter for each block. The example shows how." }
    ],
    buttons: [{ id: "build", label: "Build it", primary: true }, { id: "example", label: "Save the example" }]
  });
  const last = await blockbrush.store.get();
  if (last) { try { plan = await read(last.name, last.text); say(`Your last plan, ${plan.name}, is still here. Press Build it.`); } catch (e) {} }
})();
