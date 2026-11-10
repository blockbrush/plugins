// Block stats: a read-only plugin. It counts the blocks in the selection and lists them, most used first, and
// counts again whenever the selection changes. It only asks for "read-selection" and changes nothing.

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
        { id: "list", kind: "list", rows: [] }
      ] });
      return;
    }
    const byName = new Map();
    blockbrush.eachBlock(sel.blocks, (x, y, z, name) => {
      const key = values.states ? name : name.replace(/\[.*$/, "");
      byName.set(key, (byName.get(key) || 0) + 1);
    });
    const rows = [...byName].sort((a, b) => b[1] - a[1]).slice(0, 500)
      .map(([name, n]) => ({ block: name, text: label(name, values.states), value: stacks(n) }));
    const { min, max } = sel.bounds;
    const size = max.map((v, i) => v - min[i] + 1).join(" × ");
    const what = sel.from === "blocks" ? "selected blocks" : "blocks in the selected objects";
    await blockbrush.panel.update({ fields: [
      { id: "total", kind: "note",
        text: `${sel.count.toLocaleString("en")} ${what}, ${byName.size} kinds, ${size}` +
              (byName.size > 500 ? " (the 500 most used shown)" : "") },
      { id: "list", kind: "list", rows }
    ] });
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
      { id: "list", kind: "list", rows: [] }
    ]
  });
  blockbrush.on("selection.changed", count);
  blockbrush.on("panel.change", count);
  count();
})();
