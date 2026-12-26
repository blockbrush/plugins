// Block stats: counts the blocks in the selection and lists them, most used first, and counts again whenever the
// selection changes ("read-selection"). Click a row and it swaps that block for another ("change-blocks").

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
const say = text => blockbrush.panel.update({ fields: [{ id: "swap", kind: "note", text }] });

// What the button would do, under the list.
function hint({ list, to, states }) {
  if (!shown.size) return say("");
  if (!list) return say("Click a block in the list to replace it.");
  return say(`${many(shown.get(list) || 0)} ${label(list, states)} → ${label(base(to))}`);
}

// Every block of the picked kind in the selection becomes the other one. It keeps the way it faces, its half and so on
// where the new block has those too (Blockbrush leaves out what a block doesn't have).
async function replace({ list, to, states }) {
  if (!list) return say("Click a block in the list first.");
  try {
    const sel = await blockbrush.selection.read(), out = blockbrush.blocks(), name = base(to);
    blockbrush.eachBlock(sel.blocks, (x, y, z, old) => {
      if ((states ? old : base(old)) === list) out.set(x, y, z, name + old.slice(base(old).length));
    });
    if (!out.count) return say("There are none of those in the selection now.");
    const most = (await blockbrush.info()).limits.maxChange;
    if (out.count > most) return say(`That's ${many(out.count)} blocks, and ${many(most)} at a time is the most. Select a part of it.`);
    const from = label(list, states), into = label(name);
    keep = true;
    const { changed, skipped } = await blockbrush.build.change({ blocks: out.done(), say: `${from} to ${into}`.slice(0, 60) });
    if (!changed) keep = false;
    await blockbrush.panel.update({ values: { list: "" } });
    await say(changed ? `${many(changed)} ${from} replaced with ${into}${skipped ? `, ${many(skipped)} left alone (locked or cut away)` : ""}. Undo takes it back.`
      : skipped ? "Nothing changed: those blocks are locked or cut away." : "Those are the same already.");
  } catch (err) {
    keep = false;
    if (err.code === "denied") await say("That isn't allowed. You can change it under Plugins.");
    else if (err.code === "busy") await say("Blockbrush is busy, try again in a moment.");
    else if (err.code !== "stopped") await say(`That didn't work: ${err.message}`);
  }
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
        { id: "list", kind: "list", pick: true, rows: [] }
      ] });
      shown = new Map(); await say("");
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
      { id: "list", kind: "list", pick: true, rows }
    ] });
    shown = byName;
    if (keep) keep = false; else await hint((await blockbrush.panel.update({})).values);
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
      { id: "list", kind: "list", pick: true, rows: [] },
      { id: "to", kind: "block", label: "Replace with", value: "minecraft:stone" },
      { id: "swap", kind: "note", text: "" }
    ],
    buttons: [{ id: "replace", label: "Replace" }]
  });
  blockbrush.on("selection.changed", count);
  blockbrush.on("panel.change", async ({ id, values }) => { if (id === "states") await count(); await hint(values); });
  blockbrush.on("panel.button", ({ values }) => replace(values));
  count();
})();
