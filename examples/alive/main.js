// Alive: small movements that go on and on in Video mode. Each is a row of ordinary motions that ends where it began, in
// whole rounds, so a looping video has no jump. One object can have several: a ship that bobs and rocks.
(async () => {
  const round = v => Math.round(v * 100) / 100;
  const KINDS = { bob: "move", rock: "swing", hang: "swing", turn: "spin", breathe: "scale" };
  const NAMES = { bob: "Bob up and down", rock: "Rock", hang: "Swing", turn: "Turn round", breathe: "Grow and shrink" };

  const { limits } = await blockbrush.info(), first = await blockbrush.timeline.read();
  let { values } = await blockbrush.panel.show({
    title: "Alive",
    fields: [
      { id: "said", kind: "note", text: "Pick an object or a layer in the Scene panel." },
      { id: "how", kind: "choice", label: "It", value: "bob", options: [
        { value: "bob", label: "Bobs up and down" }, { value: "rock", label: "Rocks, like a ship" }, { value: "hang", label: "Swings, hanging" }, { value: "turn", label: "Turns round" }, { value: "breathe", label: "Grows and shrinks" }] },
      { id: "who", kind: "choice", label: "What moves", value: "picked", options: [{ value: "picked", label: "What's picked in Scene" }, { value: "all", label: "Everything, each in its time" }] },
      { id: "blocks", kind: "slider", label: "How high (blocks)", min: 0.5, max: 10, step: 0.5, value: 1 },
      { id: "degrees", kind: "slider", label: "How far (°)", min: 1, max: 45, step: 1, value: 5, hidden: true },
      { id: "percent", kind: "slider", label: "How much (%)", min: 1, max: 50, step: 1, value: 5, hidden: true },
      { id: "way", kind: "choice", label: "Tips to the", value: "z", hidden: true, options: [{ value: "z", label: "East and west" }, { value: "x", label: "North and south" }] },
      { id: "axis", kind: "choice", label: "Turns like", value: "y", hidden: true, options: [{ value: "y", label: "A carousel" }, { value: "z", label: "A windmill facing north or south" }, { value: "x", label: "A windmill facing east or west" }] },
      { id: "flip", kind: "toggle", label: "The other way", value: false, hidden: true },
      { id: "every", kind: "slider", label: "One round takes (s)", min: 1, max: 20, step: 0.5, value: 4 },
      { id: "start", kind: "number", label: "Starts at (s)", min: 0, max: 590, step: 0.5, value: 0 },
      { id: "lasts", kind: "number", label: "Goes on for (s)", min: 1, max: limits.maxLength, step: 0.5, value: Math.max(1, Math.floor(first.length * 2) / 2) }
    ],
    buttons: [{ id: "make", label: "Move it", primary: true }, { id: "undo", label: "Take it out" }]
  });
  const say = text => blockbrush.panel.update({ fields: [{ id: "said", text }] });

  // One object's motions from `start` on: n whole rounds in `lasts` seconds.
  function moves(o, start, lasts, v) {
    const n = Math.max(1, Math.round(lasts / v.every)), one = lasts / n, object = o.uid, mid = o.box[0].map((x, a) => (x + o.box[1][a] + 1) / 2), list = [];
    const put = (from, to, m) => list.push(Object.assign({ object, kind: KINDS[v.how], start: round(start + from), end: round(start + to), ease: "smooth" }, m));
    if (v.how === "turn") put(0, lasts, { axis: v.axis, degrees: 360 * n * (v.flip ? -1 : 1), ease: "steady" });
    else if (v.how === "bob") for (let i = 0; i < 2 * n; i++) put(i * one / 2, (i + 1) * one / 2, { direction: i % 2 ? "down" : "up", blocks: v.blocks });
    else if (v.how === "breathe") { const big = 100 + v.percent; for (let i = 0; i < 2 * n; i++) put(i * one / 2, (i + 1) * one / 2, { from: 100, to: i % 2 ? 1e4 / big : big }); } // (sizes multiply: back is one over it)
    else { // out to one side, then from side to side, and back to the middle. A ship tips about its foot, a sign about what it hangs from
      const pivot = [mid[0], v.how === "hang" ? o.box[1][1] + 1 : o.box[0][1], mid[2]], swing = (from, to, degrees) => put(from, to, { axis: v.way, degrees, pivot });
      swing(0, one / 4, v.degrees);
      for (let i = 0; i < 2 * n - 1; i++) swing(one / 4 + i * one / 2, one / 4 + (i + 1) * one / 2, v.degrees * (i % 2 ? 2 : -2));
      swing(lasts - one / 4, lasts, v.degrees);
    }
    return list;
  }

  // The picked objects: the ones attached to another of them come along with it.
  const pickedOf = now => { const ids = new Set(now.picked ? now.picked.uids : []); return now.objects.filter(o => o.box && ids.has(o.uid) && !ids.has(o.attachedTo)); };
  const targets = now => values.who === "picked" ? pickedOf(now) : now.objects.filter(o => o.box && !o.hidden && !o.actor && o.attachedTo === null);
  async function make() {
    const now = await blockbrush.timeline.read(), v = values;
    if (!now.open) return say("Open Video mode first.");
    let who = targets(now);
    if (!who.length) return say(v.who === "picked" ? "Pick an object or a layer in the Scene panel first." : "There's nothing to move: the build is empty or hidden.");
    if (v.start + v.lasts > limits.maxLength) return say(`A video is ${limits.maxLength / 60} minutes at most: start it earlier.`);
    // the same movement made again takes the place of the one before; another one is added to it
    const ids = new Set(who.map(o => o.uid)), remove = now.motions.filter(m => m.mine && ids.has(m.object) && m.kind === KINDS[v.how]).map(m => m.id), all = who.length;
    let room = limits.maxMotions - now.motions.length + remove.length;
    const size = o => o.box[0].reduce((n, x, a) => n * (o.box[1][a] - x + 1), 1), motions = [];
    who = who.sort((a, b) => size(b) - size(a)).filter((o, i) => { // (each a different part of a round later, or everything would go up at once)
      const late = all > 1 ? Math.min(v.every, v.lasts / 2) * (i * 0.618 % 1) : 0, list = moves(o, v.start + late, v.lasts - late, v);
      if (list.length > room) return false;
      room -= list.length; motions.push(...list); return true;
    });
    if (!who.length) return say("That's more motions than the timeline has room for. Let a round take longer, or go on for less.");
    await blockbrush.timeline.change({ remove, motions, say: NAMES[v.how] });
    await say(who.length < all ? `The ${who.length} biggest of ${all} objects: a timeline has no room for more.` : all > 1 ? `${all} objects move. Space plays it.` : `Added to ${who[0].name}. Space plays it, and it can have another movement too.`);
  }

  async function takeOut() {
    const now = await blockbrush.timeline.read(), ids = new Set(targets(now).map(o => o.uid)), mine = now.motions.filter(m => m.mine && ids.has(m.object)).map(m => m.id);
    if (!ids.size) return say("Pick an object or a layer in the Scene panel first.");
    if (!mine.length) return say("There's nothing of it there that you haven't changed yourself.");
    await blockbrush.timeline.change({ remove: mine, say: "Take it out" });
    await say("It's out. What you changed yourself stayed.");
  }

  // which settings matter for the movement chosen
  function show() {
    const h = values.how, only = (id, ...hows) => ({ id, hidden: !hows.includes(h) });
    blockbrush.panel.update({ fields: [only("blocks", "bob"), only("degrees", "rock", "hang"), only("percent", "breathe"), only("way", "rock", "hang"), only("axis", "turn"), only("flip", "turn")] });
  }
  let busy = false;
  async function go(what) {
    if (busy) return;
    busy = true;
    try { await what(); }
    catch (err) {
      if (err.code === "busy") await say("Blockbrush is busy, try again in a moment.");
      else if (err.code !== "stopped") await say(`That didn't work: ${err.message}`);
    } finally { busy = false; }
  }
  blockbrush.on("panel.changed", e => { values = e.values; if (e.id === "how") show(); });
  blockbrush.on("panel.pressed", e => { values = e.values; go(e.id === "make" ? make : takeOut); });
})();
