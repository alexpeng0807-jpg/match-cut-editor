// Keep original pen samples in 360 × 640 frame coordinates. Every redraw
// comes from those samples, so the centre never accumulates motion.
let activePen = null,
  inkTick = 0;
const inkCache = new WeakMap();
const blankInk = () => ({
  strokes: [],
  object: true,
  kind: 1,
  keys: [[0, 180, 320, 100, 0]],
  a: 0,
  b: p.n - 1,
});
function inkPoints(raw) {
  const path = [raw[0]];
  let carry = 0;
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1],
      b = raw[i],
      len = distance(a, b);
    if (!len) continue;
    for (let s = 2 - carry; s <= len; s += 2)
      path.push([
        a[0] + ((b[0] - a[0]) * s) / len,
        a[1] + ((b[1] - a[1]) * s) / len,
      ]);
    carry = (carry + len) % 2;
  }
  if (distance(path.at(-1), raw.at(-1)) > 0.25) path.push(raw.at(-1));
  return path.map(([x, y], i) =>
    i === 0 || i === path.length - 1
      ? [x, y]
      : [
          (path[i - 1][0] + 4 * x + path[i + 1][0]) / 6,
          (path[i - 1][1] + 4 * y + path[i + 1][1]) / 6,
        ],
  );
}
function bounds(points) {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity;
  for (const pt of points) {
    x = Math.min(x, pt[0]);
    y = Math.min(y, pt[1]);
    r = Math.max(r, pt[0]);
    b = Math.max(b, pt[1]);
  }
  return [x, y, r - x, b - y];
}
function redrawStroke(stroke, t) {
  let variants = inkCache.get(stroke);
  if (!variants) {
    variants = [];
    inkCache.set(stroke, variants);
  }
  if (variants[t]) return variants[t];
  const path = inkPoints(stroke.points),
    rect = bounds(path),
    w = stroke.width;
  let seed = stroke.seed + 7919 * t;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
  const phase = rand() * 6.28,
    offset = rand() * 6.28;
  // Apply a varying normal displacement along the curve, not a rigid shake.
  const changed = path.map(([x, y], i) => {
    const a = path[Math.max(i - 1, 0)],
      b = path[Math.min(i + 1, path.length - 1)];
    const n = Math.max(0.1, distance(a, b));
    const d =
      (Math.sin(i * 0.31 + phase) +
        0.53 * Math.sin(i * 0.84 + offset) +
        0.7 * rand()) *
      Math.min(1.65, w * 0.32);
    return [x - (d * (b[1] - a[1])) / n, y + (d * (b[0] - a[0])) / n];
  });
  const box = bounds(changed);
  for (const pt of changed)
    for (let axis = 0; axis < 2; axis++) {
      const size = axis + 2;
      if (box[size] > 0.1 && rect[size] > 4)
        pt[axis] =
          rect[axis] + ((pt[axis] - box[axis]) * rect[size]) / box[size];
      else
        pt[axis] += rect[axis] + rect[size] * 0.5 - box[axis] - box[size] * 0.5;
    }
  const commands = [];
  for (let pass = 0; pass < 4; pass++) {
    let prev;
    for (let i = 0; i < changed.length; i++) {
      const [x, y] = changed[i],
        noise = pass === 0 ? 0.2 : w * 0.28;
      const q = [
        x + noise * (rand() + Math.sin(i * 0.23 + pass + offset)),
        y + noise * (rand() + Math.cos(i * 0.29 + pass + phase)),
      ];
      const weight = w * (1 + 0.17 * Math.sin(i * 0.41 + phase) + 0.2 * rand());
      if (i || changed.length === 1) {
        const [a, b] = prev || q;
        commands.push([
          a,
          b,
          q[0] + 0.001,
          q[1],
          weight * [0.78, 0.42, 0.2, 0.1][pass],
          [0.94, 0.74, 0.52, 0.36][pass],
        ]);
      }
      prev = q;
    }
  }
  return (variants[t] = commands);
}
function paintInk(ink, f, tick) {
  if (!ink || !visibleAt(ink, f)) return;
  c.save();
  if (ink.auto && ink.anchor && !ink.pending) {
    const [, x, y, z, r] = pose(ink.keys, f);
    c.translate(x, y);
    c.rotate((r * Math.PI) / 180);
    c.scale(z / 100, z / 100);
    c.translate(-ink.anchor[1], -ink.anchor[2]);
  }
  c.lineCap = c.lineJoin = "round";
  for (const stroke of ink.strokes) {
    c.strokeStyle = stroke.color;
    for (const [x, y, u, v, w, a] of redrawStroke(stroke, tick % 9)) {
      c.globalAlpha = a;
      c.lineWidth = w;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(u, v);
      c.stroke();
    }
  }
  c.restore();
}
// Group marks in source-frame coordinates. Start with the largest outlines,
// then assign details to their nearest outline, independent of pen colour.
function groupInk(ink) {
  const groups = [];
  const marks = ink.strokes
    .map(({ points, frame }, i) => {
      const [x, y, w, h] = bounds(points);
      return {
        i,
        frame: clamp(frame ?? ink.anchor?.[0] ?? p.f, 0, ink.b),
        x: x + w / 2,
        y: y + h / 2,
        w,
        h,
        size: Math.max(w, h),
      };
    })
    .sort((a, b) => b.size - a.size || a.x - b.x || a.y - b.y);
  for (const m of marks) {
    let nearest,
      score = Infinity;
    for (const g of groups) {
      if (g.frame !== m.frame) continue;
      const dx = Math.abs(m.x - g.x),
        dy = Math.abs(m.y - g.y);
      const gap = Math.hypot(
        Math.max(0, dx - (m.w + g.w) / 2),
        Math.max(0, dy - (m.h + g.h) / 2),
      );
      const d = Math.hypot(dx, dy);
      const reach = Math.max(
        16,
        g.size * 0.56 + (m.size < g.size * 0.4 ? 10 : 2),
      );
      if (d > reach || gap > clamp(g.size * 0.38, 12, 27)) continue;
      const cost = d + gap;
      if (cost < score) {
        nearest = g;
        score = cost;
      }
    }
    if (nearest) nearest.ids.push(m.i);
    else groups.push({ ...m, ids: [m.i] });
  }
  const prior = new Map((ink.tracks || []).map((t) => [t.ids.join(), t]));
  ink.tracks = groups.map(({ ids, frame }) => {
    ids.sort((a, b) => a - b);
    const old = prior.get(ids.join());
    if (old) return old;
    const [x, y, w, h] = bounds(ids.flatMap((i) => ink.strokes[i].points));
    const anchor = [frame, x + w / 2, y + h / 2, 100, 0];
    return {
      ids,
      anchor,
      w,
      h,
      auto: true,
      pending: true,
      a: frame,
      b: ink.b,
      keys: [anchor],
      ranges: [[frame, frame]],
      estimated: [],
    };
  });
  ink.auto = true;
  ink.pending = ink.tracks.some((t) => t.pending);
}
function paintTracks(ink, f, tick) {
  const tracks = ink.tracks;
  if (!ink.object || !tracks) return paintInk(ink, f, tick);
  const owners = [];
  for (const t of tracks) for (const i of t.ids) owners[i] = t;
  ink.strokes.forEach((stroke, i) => {
    const t = owners[i];
    if (t) paintInk({ ...t, strokes: [stroke] }, f, tick);
    else if (stroke.frame === f)
      paintInk({ a: f, b: f, strokes: [stroke] }, f, tick);
  });
}
function trackMessage(ink, f) {
  if (ink.pending) return "点播放，自动跟踪不同物体";
  const count = ink.tracks.filter((t) => visibleAt(t, f)).length;
  if (count) return "跟随中 · " + count + " / " + ink.tracks.length + " 个目标";
  return ink.tracks.every((t) => f < t.a)
    ? "还没到落笔帧"
    : "当前没有匹配的目标";
}

function inkUI() {
  const pen = !!p.pen,
    ink = p.ink;
  $("penMode").setAttribute("aria-pressed", String(pen));
  $("templateMode").setAttribute("aria-pressed", String(!pen));
  $("penTools").hidden = !pen;
  $("advanced").hidden = pen;
  $("actions").hidden = pen || !video;
  $("actions").style.display = pen || !video ? "none" : "flex";
  $("steps").style.display = video ? "flex" : "none";
  $("objectInk").setAttribute("aria-pressed", String(!!ink?.object));
  $("fixedInk").setAttribute(
    "aria-pressed",
    String(!ink?.auto && !ink?.object),
  );
  $("followInk").setAttribute(
    "aria-pressed",
    String(!!ink?.auto && !ink?.object),
  );
  $("followInk").disabled = !video || !ink?.strokes.length;
  $("undoInk").disabled = !ink?.strokes.length;
  $("penColor").value = p.penColor || "#f82554";
  $("penWidth").value = p.penWidth || 4;
  $("smartNote").textContent = pen
    ? ink?.object
      ? "在不同物体上画，点播放。图案会各自跟随。"
      : "在画面上直接画，松手后线条持续变化。"
    : "自动搭配皇冠和闪星，也可以在画面上直接画。";
  $("load").textContent = video
    ? "更换视频"
    : pen
      ? "选择视频"
      : "选择视频，自动生成";
  $("save").textContent = "保存可编辑网页";
}
function setMode(pen) {
  pause();
  if (selecting) choose(false);
  p.pen = pen;
  if (!p.ink) p.ink = blankInk();
  sync();
  draw();
}
$("penMode").onclick = () => setMode(true);
$("templateMode").onclick = async () => {
  setMode(false);
  jump(0);
  await $("play").onclick();
};
$("penColor").oninput = (e) => (p.penColor = e.target.value);
$("penWidth").oninput = (e) => (p.penWidth = +e.target.value);
function fixInk() {
  const ink = p.ink;
  delete ink.tracks;
  ink.object = false;
  ink.auto = false;
  ink.pending = false;
  ink.keys = [[0, 180, 320, 100, 0]];
  delete ink.anchor;
  delete ink.ranges;
}
function anchorInk(frame = p.f) {
  const ink = p.ink;
  const [x, y, w, h] = bounds(ink.strokes.flatMap((s) => s.points));
  ink.margin = [Math.min(w / 2 + 5, 180), Math.min(h / 2 + 5, 320)];
  ink.anchor = [frame, x + w / 2, y + h / 2, 100, 0];
  ink.keys = [ink.anchor];
  ink.auto = ink.pending = ink.placed = ink.customSize = true;
  delete ink.ranges;
}
$("prevInk").onclick = () => jump(p.f - 1);
$("nextInk").onclick = () => jump(p.f + 1);
$("objectInk").onclick = () => {
  pause();
  if (p.ink.object) return;
  fixInk();
  p.ink.object = true;
  if (video && p.ink.strokes.length) groupInk(p.ink);
  inkUI();
  draw();
};
$("fixedInk").onclick = () => {
  pause();
  fixInk();
  inkUI();
  draw();
};
$("followInk").onclick = async () => {
  pause();
  if (!p.ink.strokes.length || (p.ink.auto && !p.ink.object && !p.ink.pending))
    return;
  delete p.ink.tracks;
  p.ink.object = false;
  if (p.f === p.n - 1) jump(0);
  anchorInk();
  inkUI();
  await $("play").onclick();
};
$("undoInk").onclick = () => {
  pause();
  p.ink.strokes.pop();
  if (!p.ink.strokes.length) {
    const object = p.ink.object;
    fixInk();
    p.ink.object = object;
  } else if (p.ink.object && video) groupInk(p.ink);
  inkUI();
  draw();
};
function penDown(e) {
  if (!e.isPrimary || e.button !== 0 || activePen) return;
  pause();
  if (!p.pen) setMode(true);
  if (p.ink.example) p.ink = { ...blankInk(), object: p.ink.object };
  if (
    !p.ink.object &&
    p.ink.auto &&
    !p.ink.pending &&
    p.ink.ranges &&
    !visibleAt(p.ink, p.f)
  )
    fixInk();
  activePen = {
    id: e.pointerId,
    stroke: {
      frame: p.f,
      points: [],
      color: $("penColor").value,
      width: +$("penWidth").value,
      seed: 31 + p.ink.strokes.length * 313,
    },
  };
  view.setPointerCapture(e.pointerId);
  p.ink.strokes.push(activePen.stroke);
  penMove(e);
}
function penMove(e) {
  if (activePen?.id !== e.pointerId) return;
  const ink = p.ink,
    stroke = activePen.stroke;
  for (const sample of e.getCoalescedEvents?.().length
    ? e.getCoalescedEvents()
    : [e]) {
    let [x, y] = pointer(sample);
    if (!ink.object && ink.auto && ink.anchor && !ink.pending) {
      const [, a, b, z, r] = pose(ink.keys, p.f),
        theta = (r * Math.PI) / 180;
      const u = ((x - a) * 100) / z,
        v = ((y - b) * 100) / z;
      x = ink.anchor[1] + u * Math.cos(theta) + v * Math.sin(theta);
      y = ink.anchor[2] - u * Math.sin(theta) + v * Math.cos(theta);
    }
    if (!stroke.points.length || distance([x, y], stroke.points.at(-1)) > 0.65)
      stroke.points.push([x, y]);
  }
  inkCache.delete(stroke);
  draw();
}
function penEnd(e) {
  if (activePen?.id !== e.pointerId) return;
  if (e.type === "pointerup") penMove(e);
  activePen = null;
  if (video && p.ink.object) groupInk(p.ink);
  inkUI();
  draw();
}
view.addEventListener("pointerup", penEnd);
view.addEventListener("pointercancel", penEnd);
view.addEventListener("lostpointercapture", penEnd);
// Let ink boil on a paused frame, but never paint over an export or a seek.
setInterval(() => {
  if (
    !p.pen ||
    !p.ink?.strokes.length ||
    raf ||
    activePen ||
    document.hidden ||
    document.querySelector("main").inert ||
    video?.seeking
  )
    return;
  inkTick++;
  draw();
}, 100);

// Shared sketch paths for the optional hand-drawn motifs.
const sketchPaths = [
  [
    [
      [-2, 41],
      [-12, 29],
      [-30, 10],
      [-39, -4],
      [-41, -18],
      [-36, -29],
      [-28, -33],
      [-19, -32],
      [-12, -28],
      [-5, -21],
      [0, -11],
      [4, -24],
      [12, -34],
      [19, -38],
      [27, -38],
      [34, -34],
      [38, -26],
      [39, -15],
      [36, -3],
      [27, 11],
      [16, 24],
      [5, 36],
      [-4, 44],
    ],
    [
      [-30, -11],
      [-30, -17],
      [-26, -22],
      [-21, -23],
    ],
    [
      [42, -34],
      [49, -42],
    ],
    [
      [45, -23],
      [56, -26],
    ],
  ],
  [
    [
      [0, 17],
      [-2, -6],
      [0, -15],
      [3, -6],
      [1, 18],
    ],
    [
      [-1, -6],
      [-9, -22],
      [-23, -34],
      [-40, -41],
      [-47, -40],
      [-48, -29],
      [-43, -14],
      [-36, -4],
      [-23, 1],
      [-34, 7],
      [-39, 17],
      [-38, 28],
      [-31, 34],
      [-20, 32],
      [-9, 23],
      [-1, 12],
    ],
    [
      [-9, -4],
      [-26, -18],
      [-36, -24],
    ],
    [
      [-7, 8],
      [-26, 19],
    ],
    [
      [0, -15],
      [-5, -28],
      [-11, -31],
    ],
  ],
  [
    [
      [-8, 26],
      [-10, 11],
      [-21, -2],
      [-34, -8],
      [-46, -21],
      [-50, -29],
      [-50, -13],
      [-47, -1],
      [-36, 8],
      [-45, 4],
      [-41, 14],
      [-34, 19],
      [-22, 20],
      [-33, 21],
      [-25, 29],
      [-17, 30],
      [-10, 27],
    ],
    [
      [-36, -8],
      [-27, 2],
      [-19, 7],
    ],
  ],
  [
    [
      [10, -48],
      [-30, 5],
      [-6, 3],
      [-19, 48],
      [32, -12],
      [6, -8],
      [13, -50],
    ],
    [
      [23, -39],
      [35, -46],
    ],
    [
      [-34, 20],
      [-43, 29],
    ],
  ],
];
const motifs = sketchPaths.map((paths, i) => {
  const all =
    i === 1 || i === 2
      ? [
          ...paths,
          ...paths
            .slice(i === 1 ? 1 : 0)
            .map((line) => line.map(([x, y]) => [-x, y])),
        ]
      : paths;
  return all.map((points, j) => ({
    points,
    seed: 37 + j * 11,
    width: i === 2 ? 2.7 : 3.5,
  }));
});
function motif(l, f) {
  const [, x, y, s, r] = pose(l.keys, f);
  c.save();
  c.translate(x, y);
  c.rotate((r * Math.PI) / 180);
  c.scale(s / 100, s / 100);
  c.strokeStyle = l.color;
  for (const stroke of motifs[l.kind - 7]) {
    for (const [a, b, u, v, w, alpha] of redrawStroke(
      stroke,
      l.jitter ? Math.floor(f / 3) % 9 : 0,
    )) {
      c.lineWidth = w;
      c.globalAlpha = alpha;
      c.beginPath();
      c.moveTo(a, b);
      c.lineTo(u, v);
      c.stroke();
    }
  }
  c.restore();
}
