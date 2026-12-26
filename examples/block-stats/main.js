// Block stats: counts the blocks in the selection and lists them, most used first, and counts again whenever the
// selection changes ("read-selection"). Click a row and that block can be replaced with another, or a mix of several, or
// taken out ("change-blocks").

// "minecraft:oak_stairs[facing=east,half=bottom]" → "Oak stairs" (states merged) or "Oak stairs (east, bottom, straight)".
function label(name, withState) {
  const m = String(name).replace(/^minecraft:/, "").match(/^([^\[]+)(?:\[(.*)\])?$/) || [null, name, ""];
  const words = m[1].replace(/_/g, " ");
  const text = words[0].toUpperCase() + words.slice(1);
  if (!withState || !m[2]) return text;
  const full = `${text} (${m[2].split(",").map(kv => kv.split("=")[1]).join(", ")})`;
  return full.length > 80 ? full.slice(0, 79) + "…" : full;
}

// Counts as a player would gather them: 64 to a stack.
function stacks(n) {
  const s = Math.floor(n / 64), r = n % 64;
  if (!s) return n.toLocaleString("en");
  return `${n.toLocaleString("en")} · ${s} st${r ? " + " + r : ""}`;
}

let reading = false, again = false;
let keep = false;        // the count after a replace leaves what that said standing
let shown = new Map();   // the block names in the list → how many

const base = name => name.replace(/\[.*$/, "");
const many = n => n.toLocaleString("en");

// The part under the list is there only while a block is picked in it.
async function tools({ list, states }, note) {
  const on = !!list && shown.has(list);
  await blockbrush.panel.update({
    fields: [
      { id: "to", kind: "blocks", label: on ? "Replace with" : "", max: 8, hidden: !on },
      { id: "swap", kind: "note", text: note || (on ? `${many(shown.get(list))} ${label(list, states)} picked. Backspace takes them out.` : shown.size ? "Click a block to replace it or take it out." : "") }
    ],
    buttons: on ? [{ id: "replace", label: "Replace", primary: true }, { id: "remove", label: "Remove" }] : []
  });
}

// The same spot always gets the same number, 0 to 1, so a mix looks scattered.
function scatter(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

// Every block of the picked kind in the selection becomes one of `to`, or goes when there's no `to`. A new block keeps
// the way the old one faces, its half and so on where it has those too (Blockbrush leaves out what a block doesn't have).
let changing = false;
async function change({ list, states }, to) {
  if (!list || changing) return;
  changing = true;
  const values = { list, states }, tell = text => tools(values, text);
  try {
    const sel = await blockbrush.selection.read(), out = blockbrush.blocks(), names = to && to.map(base);
    // (a door's or a tall plant's two halves get the same one of a mix)
    const low = (y, state) => /half=upper/.test(state) ? y - 1 : y;
    blockbrush.eachBlock(sel.blocks, (x, y, z, old) => {
      if ((states ? old : base(old)) !== list) return;
      const state = old.slice(base(old).length);
      if (names) out.set(x, y, z, names[Math.floor(scatter(x, low(y, state), z) * names.length)] + state); else out.erase(x, y, z);
    });
    if (!out.count) return await tell("There are none of those in the selection now.");
    const most = (await blockbrush.info()).limits.maxChange;
    if (out.count > most) return await tell(`That's ${many(out.count)} blocks, and ${many(most)} at a time is the most. Select a part of it.`);
    const from = label(list, states), into = !names ? "" : names.length > 1 ? `a mix of ${names.length}` : label(names[0]);
    keep = true;
    const { changed, erased, skipped } = await blockbrush.build.change({ blocks: out.done(), say: (names ? `${from} to ${into}` : `Remove ${from}`).slice(0, 60) });
    const n = changed + erased, left = skipped ? ` ${many(skipped)} left alone (locked or cut away).` : "";
    if (!n) { keep = false; return await tell(skipped ? "Nothing changed: those blocks are locked or cut away." : "Those are the same already."); }
    await blockbrush.panel.update({ values: { list: "" } }); values.list = "";
    await tell(`${many(n)} ${from} ${names ? `replaced with ${into}` : "taken out"}.${left} Undo brings ${n === 1 ? "it" : "them"} back.`);
  } catch (err) {
    keep = false;
    if (err.code === "denied") await tell("That isn't allowed. You can change it under Plugins.");
    else if (err.code === "busy") await tell("Blockbrush is busy, try again in a moment.");
    else if (err.code !== "stopped") await tell(`That didn't work: ${err.message}`);
  } finally { changing = false; }
}

async function count() {
  // One read at a time; a change while reading counts once more afterwards.
  if (reading) { again = true; return; }
  reading = true;
  try {
    const { values } = await blockbrush.panel.update({});
    const sel = await blockbrush.selection.read();
    if (!sel.count) {
      await blockbrush.panel.update({ fields: [
        { id: "total", kind: "note", text: "Select some blocks or objects to count them." },
        { id: "list", kind: "list", pick: true, remove: true, rows: [] }
      ] });
      shown = new Map();
      if (keep) keep = false; else await tools({});
      return;
    }
    const byName = new Map();
    blockbrush.eachBlock(sel.blocks, (x, y, z, name) => {
      const key = values.states ? name : name.replace(/\[.*$/, "");
      byName.set(key, (byName.get(key) || 0) + 1);
    });
    const rows = [...byName].sort((a, b) => b[1] - a[1]).slice(0, 500)
      .map(([name, n]) => ({ id: name, block: name, text: label(name, values.states), value: stacks(n) }));
    const { min, max } = sel.bounds;
    const size = max.map((v, i) => v - min[i] + 1).join(" × ");
    const what = sel.from === "blocks" ? "selected blocks" : "blocks in the selected objects";
    await blockbrush.panel.update({ fields: [
      { id: "total", kind: "note",
        text: `${sel.count.toLocaleString("en")} ${what}, ${byName.size} kinds, ${size}` +
              (byName.size > 500 ? " (the 500 most used shown)" : "") },
      { id: "list", kind: "list", pick: true, remove: true, rows }
    ] });
    shown = byName;
    if (keep) keep = false; else await tools((await blockbrush.panel.update({})).values);
  } catch (err) {
    blockbrush.notify(`Couldn't count: ${err.message}`, "error");
  } finally {
    reading = false;
    if (again) { again = false; count(); }
  }
}

(async () => {
  await blockbrush.panel.show({
    title: "Block stats",
    fields: [
      { id: "states", kind: "toggle", label: "Count each facing and state apart", value: false },
      { id: "total", kind: "note", text: "Counting…" },
      { id: "list", kind: "list", pick: true, remove: true, rows: [] },
      { id: "to", kind: "blocks", max: 8, value: ["minecraft:stone"], hidden: true },
      { id: "swap", kind: "note", text: "" }
    ]
  });
  blockbrush.on("selection.changed", count);
  blockbrush.on("panel.change", ({ id, values }) => id === "states" ? count() : id === "list" ? tools(values) : undefined);
  blockbrush.on("panel.button", ({ id, values }) => change(values, id === "replace" ? values.to : null));
  blockbrush.on("panel.remove", ({ values }) => change(values, null));
  count();
})();
