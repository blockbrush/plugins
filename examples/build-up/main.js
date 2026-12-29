// Build up and take apart: the objects of a build come in one after another on Video mode's timeline, or slide away from each
// other, wait and come back. It reads the timeline, works out who goes when and where, and hands over motions and camera
// keys. From then on they're the player's: they play, change and save without this plugin.
(async () => {
  const DROP = 24, LIFT = 0.3; // how far above its place an object starts falling, and the moment it takes to lift it there, unseen
  const FASTEST = 90;          // blocks a second when they slide apart (Blockbrush takes up to 100)
  const START = 1;             // where taking apart starts, unless something is built up first
  const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const round = v => Math.round(v * 100) / 100, tenth = v => Math.round(v * 10) / 10;

  // The settings each of the two has to itself, and what its button says.
  const OWN = { up: ["how", "order", "start", "takes", "each"], apart: ["goes", "far", "from", "time", "stays", "turns", "back"] };
  const buttons = mode => [{ id: "make", label: mode === "up" ? "Build it up" : "Take it apart", primary: true }, { id: "undo", label: "Take it out" }];
  let { values } = await blockbrush.panel.show({
    title: "Build up, take apart",
    fields: [
      { id: "mode", kind: "choice", label: "What to do", value: "up", options: [{ value: "up", label: "Build up" }, { value: "apart", label: "Take apart" }] },
      { id: "what", kind: "choice", label: "With", value: "all", options: [{ value: "all", label: "The whole build" }, { value: "picked", label: "What's picked in Scene" }] },
      { id: "how", kind: "choice", label: "Each object", value: "scale", options: [
        { value: "scale", label: "Grows" }, { value: "drop", label: "Drops in" }, { value: "fade", label: "Fades in" }] },
      { id: "order", kind: "choice", label: "Order", value: "up", options: [
        { value: "up", label: "Bottom to top" }, { value: "out", label: "Middle to outside" }, { value: "west", label: "West to east" }, { value: "list", label: "As in Layers, last first" }] },
      { id: "start", kind: "number", label: "Starts at, in seconds", min: 0, max: 500, step: 0.5, value: 0.5 },
      { id: "takes", kind: "slider", label: "Takes in all, in seconds", min: 1, max: 60, step: 0.5, value: 6 },
      { id: "each", kind: "slider", label: "Each object, when there are several", min: 0.2, max: 5, step: 0.1, value: 0.8 },
      { id: "goes", kind: "choice", label: "Goes apart", value: "out", options: [{ value: "out", label: "Every way" }, { value: "up", label: "Upwards" }, { value: "side", label: "Sideways" }] },
      { id: "far", kind: "slider", label: "How far, in percent", min: 20, max: 300, step: 10, value: 100 },
      { id: "from", kind: "number", label: "Starts at, in seconds", min: 0, max: 500, step: 0.5, value: START },
      { id: "time", kind: "slider", label: "Takes, in seconds", min: 0.5, max: 10, step: 0.5, value: 2 },
      { id: "stays", kind: "slider", label: "Stays apart, in seconds", min: 0, max: 20, step: 0.5, value: 2 },
      { id: "turns", kind: "toggle", label: "One after another", value: false },
      { id: "back", kind: "toggle", label: "Comes back together", value: true },
      { id: "camera", kind: "toggle", label: "The camera moves with it", value: true },
      { id: "said", kind: "note", text: "" }
    ].map(f => OWN.apart.includes(f.id) ? { ...f, hidden: true } : f),
    buttons: buttons("up")
  });
  const say = text => blockbrush.panel.update({ fields: [{ id: "said", text }] });

  // Which of the two put what on the timeline: made again, each takes away only its own, so a video can have both.
  const made = { up: new Set(), apart: new Set() };
  const ofMode = mode => x => x.mine && made[mode].has(x.id);
  const note = (mode, did) => { for (const id of [...did.motions, ...did.keys]) made[mode].add(id); };
  // Is the camera free from one moment to another? Not with a key of the player's own, nor where the other half has it.
  const free = (now, own, from, to) => now.keys.every(k => own(k) || (k.mine && (k.time < from || k.time > to)));

  // The picked objects: the ones attached to another of them come along with it.
  const pickedOf = now => { const ids = new Set(now.picked ? now.picked.uids : []); return now.objects.filter(o => o.box && ids.has(o.uid) && !ids.has(o.attachedTo)); };

  // ---- building up ----
  // The box round all of them.
  function around(objects) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const o of objects) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], o.box[0][a]); hi[a] = Math.max(hi[a], o.box[1][a] + 1); }
    return { lo, hi, middle: lo.map((v, a) => (v + hi[a]) / 2) };
  }

  function inOrder(objects, order, { middle }) {
    const mid = o => o.box[0].map((v, a) => (v + o.box[1][a] + 1) / 2);
    const by = {
      up: o => o.box[0][1] * 1000 + mid(o)[1],
      out: o => Math.hypot(mid(o)[0] - middle[0], mid(o)[2] - middle[2]),
      west: o => mid(o)[0],
      list: o => -objects.indexOf(o)
    }[order];
    return objects.map(o => [by(o), o]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
  }

  // One object's motions, from the moment t it comes.
  function comes(object, t, v) {
    const end = round(t + v.each);
    if (v.how === "scale") return [{ object, kind: "scale", from: 0, to: 100, start: t, end, ease: "out" }];
    if (v.how === "fade") return [{ object, kind: "fade", from: 0, to: 100, start: t, end }];
    return [ // moves add up: lifted while it can't be seen yet, then down by as much
      { object, kind: "move", direction: "up", blocks: DROP, start: 0, end: LIFT, ease: "steady" },
      { object, kind: "fade", from: 0, to: 100, start: t, end: round(t + Math.min(0.2, v.each)) },
      { object, kind: "move", direction: "down", blocks: DROP, start: t, end, ease: "in" }
    ];
  }

  // A quarter turn round the build, far enough away for all of it to fit in the frame, from the side the player looks from.
  function orbit(box, view, from, to) {
    const { fov, aspect } = view.frame, half = fov * Math.PI / 360, narrow = Math.min(half, Math.atan(Math.tan(half) * aspect));
    const far = Math.hypot(...box.hi.map((v, a) => v - box.lo[a])) / 2 / Math.sin(narrow) * 1.05;
    const { eye, look } = view.camera, turn = Math.atan2(eye[0] - look[0], eye[2] - look[2]), up = 25 * Math.PI / 180;
    const at = a => ({ look: box.middle, eye: [box.middle[0] + far * Math.cos(up) * Math.sin(a), box.middle[1] + far * Math.sin(up), box.middle[2] + far * Math.cos(up) * Math.cos(a)] });
    return [{ time: from, camera: at(turn - Math.PI / 4), ease: "smooth" }, { time: to, camera: at(turn + Math.PI / 4) }];
  }

  let whole = false; // whether what's on the timeline was made for the whole build
  async function build() {
    const now = await blockbrush.timeline.read(), own = ofMode("up");
    if (!now.open) return say("Open Video mode first, with Video at the top.");
    const picked = values.what === "picked";
    // attached objects come with the one they hang from
    let objects = picked ? pickedOf(now) : now.objects.filter(o => o.box && !o.hidden && !o.actor && o.attachedTo === null);
    if (!objects.length) return say(picked ? "Pick an object or a layer in the Scene panel first." : "There's nothing to show: the build is empty or hidden.");
    // one pick after another adds up: only what these had goes, unless the whole build was made to come
    const these = new Set(objects.map(o => o.uid)), stays = picked && !whole ? now.motions.filter(m => own(m) && !these.has(m.object)) : [], kept = new Set(stays.map(m => m.id)), also = new Set(stays.map(m => m.object));
    const box = around(objects.concat(now.objects.filter(o => o.box && also.has(o.uid)))), all = objects.length, { limits } = await blockbrush.info();
    const mine = now.motions.concat(now.keys).filter(x => own(x) && !kept.has(x.id)).map(x => x.id);
    const each = values.how === "drop" ? 3 : 1, room = Math.floor((limits.maxMotions - now.motions.filter(m => !own(m) || kept.has(m.id)).length) / each);
    objects = inOrder(objects, values.order, box).slice(0, 1e4);
    if (objects.length > room) { // the biggest ones, then, still in their order
      const size = o => o.box[0].reduce((n, v, a) => n * (o.box[1][a] - v + 1), 1), keep = new Set(objects.slice().sort((a, b) => size(b) - size(a)).slice(0, Math.max(0, room)));
      objects = objects.filter(o => keep.has(o));
    }
    if (!objects.length) return say("The timeline is full of motions already.");
    const one = objects.length === 1 ? values.takes : Math.min(values.each, values.takes); // a single object has all of the time
    const start = Math.max(values.start, values.how === "drop" ? LIFT : 0), gap = objects.length > 1 ? (values.takes - one) / (objects.length - 1) : 0;
    const motions = objects.flatMap((o, i) => comes(o.uid, round(start + i * gap), { ...values, each: one }));
    const last = Math.max(start + values.takes, ...stays.map(m => m.end));
    const end = Math.ceil((last + 1) * 10) / 10, camera = values.camera && free(now, own, 0, end);
    const did = await blockbrush.timeline.change({ remove: mine, motions, keys: camera ? orbit(box, now, 0, end) : [], say: picked ? `Bring in ${now.picked.name}`.slice(0, 60) : mine.length ? "Bring them in another way" : "Bring the objects in one by one" });
    note("up", did);
    whole = !picked;
    await say([
      objects.length < all ? `The ${objects.length} biggest of ${all} objects: a timeline has no room for more.` : picked ? `${now.picked.name}: ${all === 1 ? "" : all + " objects, one after another, "}from ${start} s, over ${values.takes} s. Pick another and make it too.` : all === 1 ? "Your build is one object, so it comes as a whole. Split it up for more." : `${many(all, "object")}, one after another.`,
      values.camera && !camera ? "The camera stays with the keys that are there." : "",
      did.removed.length < mine.length ? "What's on a locked lane stayed." : "Space plays it."
    ].filter(Boolean).join(" "));
  }

  // ---- taking apart: each object goes the way it already lies from the middle, as in a drawing of a machine's parts, so nothing crosses ----
  const middle = o => o.box[0].map((v, a) => (v + o.box[1][a] + 1) / 2);
  // How far each object goes, [east, up, south]: as far again as it lies from the middle; up counts from the lowest one.
  function ways(objects, v) {
    const mids = objects.map(middle), lo = [0, 1, 2].map(a => Math.min(...mids.map(m => m[a]))), hi = [0, 1, 2].map(a => Math.max(...mids.map(m => m[a])));
    const from = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2], k = v.far / 100, use = { out: [1, 1, 1], up: [0, 1.5, 0], side: [1, 0, 1] }[v.how];
    return mids.map(m => m.map((x, a) => { const d = round((x - from[a]) * k * use[a]), most = FASTEST * v.takes / 2; return Math.abs(d) < 0.5 ? 0 : Math.max(-most, Math.min(most, d)); }));
  }
  const SIDES = [["west", "east"], ["down", "up"], ["north", "south"]];
  const moves = (object, way, start, end) => way.flatMap((d, a) => d ? [{ object, kind: "move", direction: SIDES[a][d > 0 ? 1 : 0], blocks: Math.abs(d), start: round(start), end: round(end), ease: "smooth" }] : []);

  // The box round the objects, each moved by its way (none: as they stand), and a camera all of it fits in.
  function fit(objects, by, view, turn) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    objects.forEach((o, i) => { for (let a = 0; a < 3; a++) for (const d of [0, by ? by[i][a] : 0]) { lo[a] = Math.min(lo[a], o.box[0][a] + d); hi[a] = Math.max(hi[a], o.box[1][a] + 1 + d); } });
    const half = view.frame.fov * Math.PI / 360, narrow = Math.min(half, Math.atan(Math.tan(half) * view.frame.aspect)), far = Math.hypot(...hi.map((v, a) => v - lo[a])) / 2 / Math.sin(narrow) * 1.05;
    const { eye, look: at } = view.camera, side = Math.atan2(eye[0] - at[0], eye[2] - at[2]) + turn, up = 25 * Math.PI / 180, look = lo.map((v, a) => (v + hi[a]) / 2);
    return { look, eye: [look[0] + far * Math.cos(up) * Math.sin(side), look[1] + far * Math.sin(up), look[2] + far * Math.cos(up) * Math.cos(side)] };
  }

  async function apart() {
    const now = await blockbrush.timeline.read(), { limits } = await blockbrush.info(), own = ofMode("apart"), v = { ...values, how: values.goes, start: values.from, takes: values.time };
    if (!now.open) return say("Open Video mode first.");
    // attached objects come with the one they hang from
    const picked = v.what === "picked", objects = picked ? pickedOf(now) : now.objects.filter(o => o.box && !o.hidden && !o.actor && o.attachedTo === null);
    if (picked && objects.length < 2) return say(objects.length ? `${now.picked.name} is one object, so there's nothing to take apart. Pick a layer with several.` : "Pick a layer in the Scene panel first.");
    if (objects.length < 2) return say(objects.length ? "Your build is one object, so there's nothing to take apart. Build it from several, or split it up." : "The build is empty or hidden.");
    const by = ways(objects, v), mine = now.motions.concat(now.keys).filter(own).map(x => x.id);
    // the ones that go, the farthest first when they take turns; the biggest ones when a timeline can't hold them all
    const size = o => o.box[0].reduce((n, x, a) => n * (o.box[1][a] - x + 1), 1), legs = v.back ? 2 : 1;
    let room = limits.maxMotions - now.motions.filter(m => !own(m)).length, left = 0;
    const go = objects.map((o, i) => ({ o, way: by[i], far: Math.hypot(...by[i]) })).filter(g => g.far > 0).sort((a, b) => size(b.o) - size(a.o))
      .filter(g => { const n = g.way.filter(Boolean).length * legs; if (n > room) { left++; return false; } room -= n; return true; }).sort((a, b) => b.far - a.far);
    if (!go.length) return say(left ? "The timeline is full of motions already." : v.how === "up" ? "Everything stands at the same height, so nothing can go up. Try Every way." : v.how === "side" ? "Everything stands on the same spot. Try Upwards." : "Everything has the same middle, so nothing knows which way to go.");
    const step = v.turns && go.length > 1 ? v.takes / 2 / (go.length - 1) : 0, each = v.takes - step * (go.length - 1); // (each still takes half the time)
    const open = v.start + v.takes, home = open + v.stays, end = v.back ? home + v.takes : home;
    if (end > limits.maxLength) return say(`A video is ${limits.maxLength / 60} minutes at most: start it earlier.`);
    const motions = go.flatMap((g, i) => moves(g.o.uid, g.way, v.start + i * step, v.start + i * step + each)
      .concat(v.back ? moves(g.o.uid, g.way.map(d => -d), home + (go.length - 1 - i) * step, home + (go.length - 1 - i) * step + each) : [])); // (back in the other order)
    const keys = [], moved = objects.map(o => (go.find(g => g.o === o) || { way: [0, 0, 0] }).way);
    const follows = v.camera && free(now, own, tenth(v.start), tenth(end));
    if (follows) {
      const near = fit(objects, null, now, 0), turned = v.stays > 0 ? 0.35 : 0;
      keys.push({ time: tenth(v.start), camera: near, ease: "smooth" }, { time: tenth(open), camera: fit(objects, moved, now, 0), ease: turned ? "steady" : "smooth" });
      if (turned) keys.push({ time: tenth(home), camera: fit(objects, moved, now, turned), ease: "smooth" });
      if (v.back) keys.push({ time: tenth(end), camera: near });
    }
    const did = await blockbrush.timeline.change({ remove: mine, motions, keys, say: mine.length ? "Take it apart another way" : picked ? `Take ${now.picked.name} apart`.slice(0, 60) : "Take the build apart" });
    note("apart", did);
    await say([
      left ? `The ${go.length} biggest objects: a timeline has no room for more.` : `${go.length} of ${objects.length} objects move.`,
      v.camera && !follows ? "The camera stays with the keys that are there." : "",
      did.removed.length < mine.length ? "What's on a locked lane stayed." : "Space plays it."
    ].filter(Boolean).join(" "));
  }

  async function takeOut() {
    const now = await blockbrush.timeline.read(), mine = now.motions.concat(now.keys).filter(ofMode(values.mode)).map(x => x.id);
    if (!mine.length) return say("There's nothing of it on the timeline that you haven't changed yourself.");
    await blockbrush.timeline.change({ remove: mine, say: "Take it out" });
    await say("It's out. What you changed yourself stayed.");
  }

  // The other half's settings. Taking apart starts once what's built up stands, unless another start was typed in.
  async function turnTo(mode) {
    const fields = Object.entries(OWN).flatMap(([m, ids]) => ids.map(id => ({ id, hidden: m !== mode })));
    fields.push({ id: "said", text: "" });
    if (mode === "apart" && values.from === START) {
      const up = (await blockbrush.timeline.read()).motions.filter(ofMode("up"));
      if (up.length) values.from = fields.find(f => f.id === "from").value = Math.ceil(Math.max(...up.map(m => m.end)) * 2 + 3) / 2;
    }
    await blockbrush.panel.update({ fields, buttons: buttons(mode) });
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
  let shown = "up";
  const follow = () => { if (values.mode !== shown) { shown = values.mode; turnTo(shown).catch(() => {}); } };
  blockbrush.on("panel.changed", e => { values = e.values; follow(); });
  blockbrush.on("panel.pressed", e => { values = e.values; go(e.id !== "make" ? takeOut : values.mode === "up" ? build : apart); });
  follow(); // (Blockbrush remembers the settings from the last time)
})();
