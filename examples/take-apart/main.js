// Take apart: the objects of a build slide away from each other on Video mode's timeline, wait, and come back together.
// Each object goes the way it already lies from the middle, as in a drawing of a machine's parts, so nothing crosses.
(async () => {
  const round = v => Math.round(v * 100) / 100, tenth = v => Math.round(v * 10) / 10;
  const FASTEST = 90; // blocks a second (Blockbrush takes up to 100)

  let { values } = await blockbrush.panel.show({
    title: "Take apart",
    fields: [
      { id: "said", kind: "note", text: "" },
      { id: "what", kind: "choice", label: "What comes apart", value: "all", options: [{ value: "all", label: "The whole build" }, { value: "picked", label: "What's picked in Scene" }] },
      { id: "how", kind: "choice", label: "Goes apart", value: "out", options: [{ value: "out", label: "Every way" }, { value: "up", label: "Upwards" }, { value: "side", label: "Sideways" }] },
      { id: "far", kind: "slider", label: "How far (%)", min: 20, max: 300, step: 10, value: 100 },
      { id: "start", kind: "number", label: "Starts at (s)", min: 0, max: 500, step: 0.5, value: 1 },
      { id: "takes", kind: "slider", label: "Takes (s)", min: 0.5, max: 10, step: 0.5, value: 2 },
      { id: "stays", kind: "slider", label: "Stays apart (s)", min: 0, max: 20, step: 0.5, value: 2 },
      { id: "turns", kind: "toggle", label: "One after another", value: false },
      { id: "back", kind: "toggle", label: "Comes back together", value: true },
      { id: "camera", kind: "toggle", label: "Camera steps back for it", value: true }
    ],
    buttons: [{ id: "make", label: "Take it apart", primary: true }, { id: "undo", label: "Take it out" }]
  });
  const say = text => blockbrush.panel.update({ fields: [{ id: "said", text }] });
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
  function camera(objects, by, view, turn) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    objects.forEach((o, i) => { for (let a = 0; a < 3; a++) for (const d of [0, by ? by[i][a] : 0]) { lo[a] = Math.min(lo[a], o.box[0][a] + d); hi[a] = Math.max(hi[a], o.box[1][a] + 1 + d); } });
    const half = view.frame.fov * Math.PI / 360, narrow = Math.min(half, Math.atan(Math.tan(half) * view.frame.aspect)), far = Math.hypot(...hi.map((v, a) => v - lo[a])) / 2 / Math.sin(narrow) * 1.05;
    const { eye, look: at } = view.camera, side = Math.atan2(eye[0] - at[0], eye[2] - at[2]) + turn, up = 25 * Math.PI / 180, look = lo.map((v, a) => (v + hi[a]) / 2);
    return { look, eye: [look[0] + far * Math.cos(up) * Math.sin(side), look[1] + far * Math.sin(up), look[2] + far * Math.cos(up) * Math.cos(side)] };
  }

  // The picked objects: the ones attached to another of them come along with it.
  const pickedOf = now => { const ids = new Set(now.picked ? now.picked.uids : []); return now.objects.filter(o => o.box && ids.has(o.uid) && !ids.has(o.attachedTo)); };
  async function make() {
    const now = await blockbrush.timeline.read(), { limits } = await blockbrush.info(), v = values;
    if (!now.open) return say("Open Video mode first.");
    // attached objects come with the one they hang from
    const picked = v.what === "picked", objects = picked ? pickedOf(now) : now.objects.filter(o => o.box && !o.hidden && !o.actor && o.attachedTo === null);
    if (picked && objects.length < 2) return say(objects.length ? `${now.picked.name} is one object, so there's nothing to take apart. Pick a layer with several.` : "Pick a layer in the Scene panel first.");
    if (objects.length < 2) return say(objects.length ? "Your build is one object, so there's nothing to take apart. Build it from several, or split it up." : "The build is empty or hidden.");
    const by = ways(objects, v), mine = now.motions.concat(now.keys).filter(x => x.mine).map(x => x.id), theirs = now.keys.some(k => !k.mine);
    // the ones that go, the farthest first when they take turns; the biggest ones when a timeline can't hold them all
    const size = o => o.box[0].reduce((n, x, a) => n * (o.box[1][a] - x + 1), 1), legs = v.back ? 2 : 1;
    let room = limits.maxMotions - now.motions.filter(m => !m.mine).length, left = 0;
    const go = objects.map((o, i) => ({ o, way: by[i], far: Math.hypot(...by[i]) })).filter(g => g.far > 0).sort((a, b) => size(b.o) - size(a.o))
      .filter(g => { const n = g.way.filter(Boolean).length * legs; if (n > room) { left++; return false; } room -= n; return true; }).sort((a, b) => b.far - a.far);
    if (!go.length) return say(left ? "The timeline is full of motions already." : v.how === "up" ? "Everything stands at the same height, so nothing can go up. Try Every way." : v.how === "side" ? "Everything stands on the same spot. Try Upwards." : "Everything has the same middle, so nothing knows which way to go.");
    const step = v.turns && go.length > 1 ? v.takes / 2 / (go.length - 1) : 0, each = v.takes - step * (go.length - 1); // (each still takes half the time)
    const apart = v.start + v.takes, home = apart + v.stays, end = v.back ? home + v.takes : home;
    if (end > limits.maxLength) return say(`A video is ${limits.maxLength / 60} minutes at most: start it earlier.`);
    const motions = go.flatMap((g, i) => moves(g.o.uid, g.way, v.start + i * step, v.start + i * step + each)
      .concat(v.back ? moves(g.o.uid, g.way.map(d => -d), home + (go.length - 1 - i) * step, home + (go.length - 1 - i) * step + each) : [])); // (back in the other order)
    const keys = [], moved = objects.map(o => (go.find(g => g.o === o) || { way: [0, 0, 0] }).way);
    if (v.camera && !theirs) {
      const near = camera(objects, null, now, 0), turned = v.stays > 0 ? 0.35 : 0;
      keys.push({ time: tenth(v.start), camera: near, ease: "smooth" }, { time: tenth(apart), camera: camera(objects, moved, now, 0), ease: turned ? "steady" : "smooth" });
      if (turned) keys.push({ time: tenth(home), camera: camera(objects, moved, now, turned), ease: "smooth" });
      if (v.back) keys.push({ time: tenth(end), camera: near });
    }
    const did = await blockbrush.timeline.change({ remove: mine, motions, keys, say: mine.length ? "Take it apart another way" : picked ? `Take ${now.picked.name} apart`.slice(0, 60) : "Take the build apart" });
    await say([
      left ? `The ${go.length} biggest objects: a timeline has no room for more.` : `${go.length} of ${objects.length} objects move.`,
      v.camera && theirs ? "The camera is left to your own keys." : "",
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
