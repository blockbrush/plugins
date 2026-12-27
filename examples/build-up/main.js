// Build-up: the objects of a build appear one after another on Video mode's timeline, with a camera going round them.
// It reads the timeline, works out who comes when, and hands over motions and camera keys. From then on they're the
// player's: they play, change and save without this plugin.
(async () => {
  const DROP = 24, LIFT = 0.3; // how far above its place an object starts falling, and the moment it takes to lift it there, unseen
  const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const round = v => Math.round(v * 100) / 100;

  let { values } = await blockbrush.panel.show({
    title: "Build-up",
    fields: [
      { id: "what", kind: "choice", label: "What comes", value: "all", options: [{ value: "all", label: "The whole build" }, { value: "picked", label: "What's picked in Scene" }] },
      { id: "how", kind: "choice", label: "Each object", value: "scale", options: [
        { value: "scale", label: "Grows" }, { value: "drop", label: "Drops in" }, { value: "fade", label: "Fades in" }] },
      { id: "order", kind: "choice", label: "Order", value: "up", options: [
        { value: "up", label: "Bottom to top" }, { value: "out", label: "Middle to outside" }, { value: "west", label: "West to east" }, { value: "list", label: "As in Layers, last first" }] },
      { id: "start", kind: "number", label: "Starts at, in seconds", min: 0, max: 500, step: 0.5, value: 0.5 },
      { id: "takes", kind: "slider", label: "Takes in all, in seconds", min: 1, max: 60, step: 0.5, value: 6 },
      { id: "each", kind: "slider", label: "Each object, when there are several", min: 0.2, max: 5, step: 0.1, value: 0.8 },
      { id: "camera", kind: "toggle", label: "Camera goes round it", value: true },
      { id: "said", kind: "note", text: "" }
    ],
    buttons: [{ id: "make", label: "Make it", primary: true }, { id: "undo", label: "Take it out" }]
  });
  const say = text => blockbrush.panel.update({ fields: [{ id: "said", text }] });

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

  // The picked objects: the ones attached to another of them come along with it.
  const pickedOf = now => { const ids = new Set(now.picked ? now.picked.uids : []); return now.objects.filter(o => o.box && ids.has(o.uid) && !ids.has(o.attachedTo)); };
  let whole = false; // whether what's on the timeline was made for the whole build
  async function make() {
    const now = await blockbrush.timeline.read();
    if (!now.open) return say("Open Video mode first: Photo and Video are under the view.");
    const picked = values.what === "picked";
    // attached objects come with the one they hang from
    let objects = picked ? pickedOf(now) : now.objects.filter(o => o.box && !o.hidden && !o.actor && o.attachedTo === null);
    if (!objects.length) return say(picked ? "Pick an object or a layer in the Scene panel first." : "There's nothing to show: the build is empty or hidden.");
    // one pick after another adds up: only what these had goes, unless the whole build was made to come
    const these = new Set(objects.map(o => o.uid)), stays = picked && !whole ? now.motions.filter(m => m.mine && !these.has(m.object)) : [], kept = new Set(stays.map(m => m.id)), also = new Set(stays.map(m => m.object));
    const box = around(objects.concat(now.objects.filter(o => o.box && also.has(o.uid)))), all = objects.length, { limits } = await blockbrush.info();
    const mine = now.motions.concat(now.keys).filter(x => x.mine && !kept.has(x.id)).map(x => x.id), theirs = now.keys.filter(k => !k.mine);
    const each = values.how === "drop" ? 3 : 1, room = Math.floor((limits.maxMotions - now.motions.filter(m => !m.mine || kept.has(m.id)).length) / each);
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
    const end = Math.ceil((last + 1) * 10) / 10, camera = values.camera && !theirs.length;
    const did = await blockbrush.timeline.change({ remove: mine, motions, keys: camera ? orbit(box, now, 0, end) : [], say: picked ? `Bring in ${now.picked.name}`.slice(0, 60) : mine.length ? "Bring them in another way" : "Bring the objects in one by one" });
    whole = !picked;
    await say([
      objects.length < all ? `The ${objects.length} biggest of ${all} objects: a timeline has no room for more.` : picked ? `${now.picked.name}: ${all === 1 ? "" : all + " objects, one after another, "}from ${start} s, over ${values.takes} s. Pick another and make it too.` : all === 1 ? "Your build is one object, so it comes as a whole. Split it up for more." : `${many(all, "object")}, one after another.`,
      values.camera && !camera ? "The camera is left to your own keys." : "",
      did.removed.length < mine.length ? "What's on a locked lane stayed." : "Space plays it."
    ].filter(Boolean).join(" "));
  }

  async function takeOut() {
    const now = await blockbrush.timeline.read(), mine = now.motions.concat(now.keys).filter(x => x.mine).map(x => x.id);
    if (!mine.length) return say("There's nothing of it on the timeline that you haven't changed yourself.");
    await blockbrush.timeline.change({ remove: mine, say: "Take it out" });
    await say("It's out. What you changed yourself stayed.");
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
  blockbrush.on("panel.changed", e => { values = e.values; });
  blockbrush.on("panel.pressed", e => { values = e.values; go(e.id === "make" ? make : takeOut); });
})();
