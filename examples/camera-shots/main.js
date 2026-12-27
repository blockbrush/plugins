// Camera shots: ready-made camera moves for Video mode, one after another. Every shot is a few ordinary camera keys, worked
// out from the box round what it films and from the side the player looks from, put after the last key there is.
(async () => {
  const RAD = Math.PI / 180, STEP = 0.1; // (keys stand on tenths of a second)
  const tenth = v => Math.round(v * 10) / 10;
  const smooth = u => u * u * (3 - 2 * u);
  const between = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const SHOTS = [
    { value: "circle", label: "Circle round it" }, { value: "rise", label: "Rise up over it" }, { value: "past", label: "Fly past" },
    { value: "in", label: "Push in slowly" }, { value: "out", label: "Pull back from the top" }, { value: "down", label: "End up looking straight down" },
    { value: "zoom", label: "Zoom while moving back" }];

  let { values } = await blockbrush.panel.show({
    title: "Camera shots",
    fields: [
      { id: "said", kind: "note", text: "Turn the view to the side you want it filmed from." },
      { id: "shot", kind: "choice", label: "Shot", value: "circle", options: SHOTS },
      { id: "round", kind: "choice", label: "How far round", value: "180", options: [{ value: "90", label: "A quarter" }, { value: "180", label: "Half" }, { value: "360", label: "All the way" }] },
      { id: "flip", kind: "toggle", label: "The other way", value: false },
      { id: "what", kind: "choice", label: "Of", value: "all", options: [{ value: "all", label: "The whole build" }, { value: "picked", label: "What's picked in Scene" }] },
      { id: "takes", kind: "slider", label: "Takes (s)", min: 1, max: 30, step: 0.5, value: 5 },
      { id: "far", kind: "slider", label: "Distance (%)", min: 40, max: 200, step: 5, value: 100 },
      { id: "join", kind: "choice", label: "From the shot before", value: "cut", options: [{ value: "cut", label: "Cut" }, { value: "glide", label: "Glide over (2 s)" }] }
    ],
    buttons: [{ id: "add", label: "Add the shot", primary: true }, { id: "undo", label: "Take out last" }]
  });
  const say = text => blockbrush.panel.update({ fields: [{ id: "said", text }] });
  const shots = []; // the ids of each shot added, the last one last

  // The box round the objects: its middle, its size, and how far off all of it fits in the frame from any side.
  function frameOf(objects, view, percent) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const o of objects) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], o.box[0][a]); hi[a] = Math.max(hi[a], o.box[1][a] + 1); }
    const half = view.frame.fov * RAD / 2, narrow = Math.min(half, Math.atan(Math.tan(half) * view.frame.aspect)), size = hi.map((v, a) => v - lo[a]);
    return { lo, hi, size, middle: lo.map((v, a) => (v + hi[a]) / 2), far: Math.hypot(...size) / 2 / Math.sin(narrow) * 1.05 * percent / 100 };
  }
  // A camera looking at a spot, from `turn` round it and `up` over it, `far` away.
  const seen = (look, turn, up, far, lens) => ({ look, eye: [look[0] + far * Math.cos(up) * Math.sin(turn), look[1] + far * Math.sin(up), look[2] + far * Math.cos(up) * Math.cos(turn)], lens, roll: 0 });

  // A shot: its views, each with the part of the shot it stands at (0 to 1), and the pace between them.
  function film(v, view, box) {
    const { eye, look, lens } = view.camera, d = eye.map((e, a) => e - look[a]);
    const turn = Math.atan2(d[0], d[2]), up = between(Math.atan2(d[1], Math.hypot(d[0], d[2])), 10 * RAD, 40 * RAD), way = v.flip ? -1 : 1, { middle, far } = box;
    const two = (a, b, ease = "smooth") => ({ ease, views: v.flip ? [[0, b], [1, a]] : [[0, a], [1, b]] });
    switch (v.shot) {
      case "circle": { // (no more than a quarter between two keys: the camera takes the short way round)
        const all = +v.round, n = all / 90, views = [];
        for (let i = 0; i <= n; i++) views.push([i / n, seen(middle, turn + way * all * RAD * i / n, up, far, lens)]);
        return { ease: n === 1 ? "smooth" : "steady", views };
      }
      case "rise": return two(seen([middle[0], box.lo[1] + box.size[1] * 0.25, middle[2]], turn, 4 * RAD, far * 0.75, lens), seen(middle, turn, 42 * RAD, far, lens));
      case "past": { // sideways, as from a train
        const wide = Math.abs(Math.cos(turn)) * box.size[0] + Math.abs(Math.sin(turn)) * box.size[2], by = s => [middle[0] + Math.cos(turn) * wide * s, middle[1], middle[2] - Math.sin(turn) * wide * s];
        return two(seen(by(-0.55), turn, 12 * RAD, far * 0.6, lens), seen(by(0.55), turn, 12 * RAD, far * 0.6, lens), "steady");
      }
      case "in": return { ease: "smooth", views: [[0, seen(middle, turn, up, far * 1.1, lens)], [1, seen(middle, turn, up, far * 0.55, lens)]] };
      case "out": return { ease: "smooth", views: [[0, seen([middle[0], box.lo[1] + box.size[1] * 0.8, middle[2]], turn, up, far * 0.3, lens)], [1, seen(middle, turn, up, far, lens)]] };
      case "down": return two(seen(middle, turn, 30 * RAD, far, lens), seen(middle, turn + 40 * RAD, 88 * RAD, far * 0.95, lens));
      default: { // what's in the middle keeps its size while the lens gets longer: worked out at several moments in between
        const wide = Math.min(90, lens * 2), n = Math.max(2, Math.min(8, Math.floor(v.takes * 4))), views = [];
        for (let i = 0; i <= n; i++) { const L = wide + (lens - wide) * smooth(i / n); views.push([i / n, seen(middle, turn, up, far * Math.tan(lens * RAD / 2) / Math.tan(L * RAD / 2), L)]); }
        return { ease: "steady", views };
      }
    }
  }

  async function add() {
    const now = await blockbrush.timeline.read(), { limits } = await blockbrush.info();
    if (!now.open) return say("Open Video mode first.");
    const v = values, only = v.what === "picked" ? now.objects.filter(o => now.picked && now.picked.uids.includes(o.uid)) : now.objects.filter(o => !o.hidden && !o.actor), objects = only.filter(o => o.box);
    if (!objects.length) return say(v.what === "picked" ? "Pick an object or a layer in the Scene panel first." : "There's nothing to film: the build is empty or hidden.");
    const keys = [], remove = [], last = now.keys[now.keys.length - 1];
    let start = 0;
    if (last) { // the key before says how the camera gets here: cut, or glide
      const end = tenth(last.time + last.hold), ease = v.join === "cut" ? "cut" : "smooth";
      let from = end;
      if (last.mine && last.ease !== ease) { remove.push(last.id); keys.push({ time: last.time, camera: last.camera, ease, hold: last.hold }); }
      else if (last.ease !== ease) { from = tenth(end + STEP); keys.push({ time: from, camera: last.camera, ease }); } // (the player's own key stays as it is: the same view once more, a moment later)
      start = tenth(from + (v.join === "cut" ? STEP : 2));
    }
    const joined = keys.length, { ease, views } = film(v, now, frameOf(objects, now, v.far));
    for (const [part, camera] of views) keys.push({ time: tenth(start + part * v.takes), camera, ease });
    if (start + v.takes > limits.maxLength) return say(`A video is ${limits.maxLength / 60} minutes at most, and this shot would go past it.`);
    if (now.keys.length - remove.length + keys.length > limits.maxKeys) return say(`A timeline holds ${limits.maxKeys} camera keys, and this shot would be too many.`);
    const name = SHOTS.find(s => s.value === v.shot).label, did = await blockbrush.timeline.change({ remove, keys, say: name });
    // (the key made again for the cut belongs to the shot it was in)
    for (const s of shots) { const i = s.indexOf(remove[0]); if (i >= 0) s[i] = did.keys[0]; }
    shots.push(did.keys.slice(remove.length ? joined : 0));
    await say(`${name}: ${start} to ${tenth(start + v.takes)} s. ${shots.length > 1 ? `${shots.length} shots so far. ` : ""}The next one comes after it.`);
  }

  async function takeOut() {
    const now = await blockbrush.timeline.read(), there = new Set(now.keys.filter(k => k.mine).map(k => k.id));
    let ids = [];
    while (shots.length && !ids.length) ids = shots.pop().filter(id => there.has(id));
    if (!ids.length) return say("There's no shot of it left that you haven't changed yourself.");
    await blockbrush.timeline.change({ remove: ids, say: "Take out the last shot" });
    await say(shots.length ? "It's out. The next one goes in its place." : "It's out.");
  }

  // which settings matter for the shot chosen
  function show() {
    blockbrush.panel.update({ fields: [{ id: "round", hidden: values.shot !== "circle" }, { id: "flip", hidden: !["circle", "rise", "past", "down"].includes(values.shot) }] });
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
  blockbrush.on("panel.changed", e => { values = e.values; if (e.id === "shot") show(); });
  blockbrush.on("panel.pressed", e => { values = e.values; go(e.id === "add" ? add : takeOut); });
})();
