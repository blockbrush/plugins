// Orbit, a motion for Video mode: rings round the point set in the view (the red dot), or round one beside the object.
const RAD = Math.PI / 180;
blockbrush.motion({
  seconds: 6,
  fields: [
    { id: "said", kind: "note", text: "It circles the point set in the view. With no point set, one that far to its side:" },
    { id: "radius", kind: "slider", label: "Side point (blocks away)", min: 1, max: 60, step: 1, value: 10 },
    { id: "rounds", kind: "slider", label: "Rounds", min: 0.25, max: 12, step: 0.25, value: 2 },
    { id: "way", kind: "choice", label: "Way round", value: "left", options: [{ value: "left", label: "Anticlockwise, from above" }, { value: "right", label: "Clockwise, from above" }] },
    { id: "tilt", kind: "slider", label: "Ring tilted (°)", min: -80, max: 80, step: 5, value: 20 },
    { id: "oval", kind: "slider", label: "Ring's width (%)", min: 20, max: 100, step: 5, value: 100 },
    { id: "ends", kind: "slider", label: "Ring's size at the end (%)", min: 0, max: 300, step: 10, value: 100 },
    { id: "climbs", kind: "slider", label: "Climbs each round (blocks)", min: -20, max: 20, step: 0.5, value: 0 },
    { id: "faces", kind: "toggle", label: "Turns to where it's going", value: false },
    { id: "eases", kind: "toggle", label: "Starts and stops gently", value: false }
  ],
  make({ radius, rounds, way, tilt, oval, ends, climbs, faces, eases }, { seconds, point }) {
    // From the middle of the ring to where the object stands: how far, and at which angle.
    const to = point || [radius, 0, 0], far = Math.hypot(to[0], to[2]), angle0 = Math.atan2(-to[2], -to[0]), sign = way === "left" ? -1 : 1;
    if (far < 0.05) throw new Error("The point is in its own middle. Set it beside the object.");
    const slope = Math.tan(tilt * RAD), cos0 = Math.cos(angle0), sin0 = Math.sin(angle0);
    return {
      whole(t) {
        let f = t / seconds; if (eases) f = f * f * (3 - 2 * f);
        const a = sign * f * rounds * 2 * Math.PI, big = far * (1 + (ends / 100 - 1) * f);
        // along the line it starts on, and across it; the ring is tilted across that line, so it starts and ends level
        const along = Math.cos(a) * big, across = Math.sin(a) * big * oval / 100, lean = across * Math.cos(tilt * RAD);
        const x = along * cos0 - lean * sin0, z = along * sin0 + lean * cos0, up = lean * slope + climbs * rounds * f;
        const turn = faces ? -a / RAD : 0, c = Math.cos(turn * RAD), s = Math.sin(turn * RAD);
        // Turning goes about the point when there is one, which moves the object too: that part is taken off here.
        const own = point ? [to[0] - (to[0] * c + to[2] * s), to[2] - (to[2] * c - to[0] * s)] : [0, 0];
        return { move: [to[0] + x - own[0], up, to[2] + z - own[1]], turn: [0, turn, 0] };
      },
      note: point ? "" : "Set a point in the view to have it circle something."
    };
  }
});
