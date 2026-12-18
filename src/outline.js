// Each side is tracked independently. Keep the arm chain outside the clipped
// torso so that a bent elbow can have more than one boundary at a given y.
function armChains(landmarks, mask, x, y, span) {
  const m = mask.getAsFloat32Array(),
    w = mask.width,
    h = mask.height;
  return [0, 1].map((side) => {
    const [shoulder, elbow, wrist, finger] = [11, 13, 15, 19].map((n) => {
      const k = landmarks[n + side];
      return [k.x * 960, k.y * 540, k.visibility];
    });
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (
      elbow[2] < 0.35 ||
      wrist[2] < 0.28 ||
      dist(shoulder, elbow) > span * 1.75 ||
      dist(elbow, wrist) > span * 1.65
    )
      return null;
    const reach = Math.max(
      Math.abs(finger[0] - x),
      Math.abs(elbow[0] - x),
      Math.abs(wrist[0] - x),
    );
    if (reach < span * 0.64 && wrist[1] > y - span * 0.18) return null;
    const inside = ([px, py]) =>
      px >= 0 &&
      px < 960 &&
      py >= 0 &&
      py < 540 &&
      m[Math.floor((py * h) / 540) * w + Math.floor((px * w) / 960)] > 0.45;
    // Distant hands need agreement between the pose and the instance mask.
    if (!inside(wrist) && !inside(finger)) return null;
    if (
      reach > span * 0.94 &&
      (elbow[2] < 0.55 || wrist[2] < 0.52 || !inside(wrist))
    )
      return null;
    const dir = Math.sign(elbow[0] - x) || 1;
    const tip = finger.slice(0, 2);
    // Use nearby mask pixels to refine the outer hand, away from the elbow.
    const dx = finger[0] - elbow[0],
      dy = finger[1] - elbow[1],
      norm = Math.max(1, Math.hypot(dx, dy));
    let high = 0;
    for (
      let row = Math.max(0, Math.round(((finger[1] - 0.36 * span) * h) / 540));
      row < Math.min(h, ((finger[1] + 0.36 * span) * h) / 540);
      row++
    )
      for (
        let col = Math.max(
          0,
          Math.round(((finger[0] - 0.36 * span) * w) / 960),
        );
        col < Math.min(w, ((finger[0] + 0.36 * span) * w) / 960);
        col++
      ) {
        if (m[row * w + col] < 0.45) continue;
        const a = (col * 960) / w - finger[0],
          b = (row * 540) / h - finger[1];
        const score =
          (a * dx + b * dy - Math.abs(a * dy - b * dx) * 1.3) / norm;
        if (score > high) {
          high = score;
          tip[0] = finger[0] + a * 0.68;
          tip[1] = finger[1] + b * 0.68;
        }
      }
    return [
      dir,
      shoulder[0],
      shoulder[1],
      elbow[0],
      elbow[1],
      wrist[0],
      wrist[1],
      ...tip,
      Math.min(25, Math.max(9, span * 0.135)),
    ];
  });
}
const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
function smoothArms(subjects) {
  const sides = [-1, 1].map((dir) => {
    const raw = subjects.map(
      (q) => q?.arms.find((a) => a?.[0] === dir)?.slice(1) || null,
    );
    // Fill short gaps, but never extrapolate across extended occlusion.
    let last = -10;
    raw.forEach((a, i) => {
      if (!a) return;
      if (i - last <= 4)
        for (let j = last + 1; j < i; j++)
          raw[j] = blend(raw[last], a, (j - last) / (i - last));
      last = i;
    });
    return raw.map((a, i) => {
      if (!a) return null;
      const l = raw[i - 1],
        r = raw[i + 1];
      if (!l && !r && raw.length > 1) return null;
      const b = l || a,
        c = r || a;
      // A hand briefly assigned to a neighbour tends to reverse abruptly.
      const window = raw.slice(Math.max(0, i - 2), i + 3).filter(Boolean);
      const stable = a.map((v, j) => {
        const values = window.map((q) => q[j]).sort((x, y) => x - y);
        const med = values[Math.floor(values.length / 2)];
        return window.length >= 4 && Math.abs(v - med) > Math.max(35, 2 * a[8])
          ? med
          : v;
      });
      const speed = Math.hypot(b[6] - c[6], b[7] - c[7]);
      const k = speed > 50 ? 0.07 : 0.26;
      return stable.map((v, j) => {
        const mid = (b[j] + c[j]) / 2;
        return Math.round(
          Math.abs(mid - v) > 32 && Math.abs(b[j] - c[j]) < 30
            ? mid
            : v + 2 * k * (mid - v),
        );
      });
    });
  });
  return subjects.map((q, i) =>
    sides.map((side) => {
      const arm = side[i];
      if (!arm) return null;
      const a = side[i - 1],
        b = side[i + 1];
      if (
        a &&
        b &&
        Math.hypot(a[6] - b[6], a[7] - b[7]) < 60 &&
        Math.hypot(arm[6] - a[6], arm[7] - a[7]) > 68
      )
        return blend(a, b, 0.5);
      return arm;
    }),
  );
}
function smoothBody(frames) {
  // Symmetric time filter avoids trailing the subject.
  return frames.map((q, i) =>
    !q
      ? null
      : q.map((pt, j) => {
          let sx = 0,
            sy = 0,
            total = 0;
          for (let k = -4; k <= 4; k++) {
            const f = frames[i + k];
            if (!f) continue;
            const delta = Math.hypot(f[32][0] - q[32][0], f[32][1] - q[32][1]);
            const weight = Math.exp((-k * k) / 9 - (delta * delta) / 2500);
            sx += f[j][0] * weight;
            sy += f[j][1] * weight;
            total += weight;
          }
          return [sx / total, sy / total];
        }),
  );
}
function armAt(frames, u, k) {
  const i = Math.floor(u);
  const a = frames[i][k],
    b = frames[Math.min(i + 1, frames.length - 1)][k];
  if (a && b) return blend(a, b, u - i);
  if (!a && !b) return null;
  const v = a || b;
  // Fade a lost hand into the adjacent body rather than popping it off.
  const factor = a ? 1 - (u - i) : u - i;
  return blend([v[0], v[1], v[0], v[1], v[0], v[1], v[0], v[1], 0], v, factor);
}
let outlineContext;
function outerPath(body, arms, hat, pad) {
  if (!outlineContext) {
    const a = document.createElement("canvas");
    a.width = 500;
    a.height = 290;
    outlineContext = a.getContext("2d", { willReadFrequently: true });
  }
  const g = outlineContext;
  g.setTransform(0.5, 0, 0, 0.5, 10, 10);
  g.clearRect(-20, -20, 1000, 580);
  g.fillStyle = g.strokeStyle = "white";
  g.lineJoin = g.lineCap = "round";
  function trace(pts, rad, closed = false) {
    g.beginPath();
    pts.forEach(([x, y]) => g.lineTo(x, y));
    if (closed) {
      g.closePath();
      g.fill();
    }
    g.lineWidth = 2 * rad;
    g.stroke();
  }
  const [cx, cy] = body[32],
    width = Math.max(60, body[40][0] - body[24][0]);

  const { corners, chains } = controls(body, arms, hat);
  if (!corners) trace(body, pad, true);
  else {
    const [ax, ay, bx, by] = corners;
    const mid = (ay + by) / 2;
    trace(
      body.map(([x, y]) => [x, Math.max(y, mid + width * 0.08)]),
      pad,
      true,
    );
    const base = Math.max(cy, mid) + width * 0.43;
    trace(
      [
        [ax, ay],
        [bx, by],
        [cx + width * 0.36, base],
        [cx - width * 0.36, base],
      ],
      pad,
      true,
    );
  }
  for (const arm of chains) {
    if (!arm) continue;
    let [sx, sy, ex, ey, wx, wy, tx, ty, r] = arm;
    const outside = Math.max(Math.abs(tx - cx), Math.abs(ex - cx));
    if (!arm.custom) {
      const strength = Math.min(
        1,
        Math.max(
          0,
          (outside / width - 0.78) * 3.5,
          ((body[16][1] - ty) / width) * 3 + 0.55,
        ),
      );
      if (!strength) continue;
      ex = sx + (ex - sx) * strength;
      ey = sy + (ey - sy) * strength;
      wx = sx + (wx - sx) * strength;
      wy = sy + (wy - sy) * strength;
      tx = sx + (tx - sx) * strength;
      ty = sy + (ty - sy) * strength;
      r *= strength;
    }
    if (
      !arm.custom &&
      ty < body[24][1] &&
      Math.abs(tx - cx) > width * 1.45 &&
      Math.abs(ex - cx) < width * 0.85
    )
      continue;
    trace(
      [
        [sx, sy],
        [ex, ey],
      ],
      pad + 1.4 * r,
    );
    trace(
      [
        [ex, ey],
        [wx, wy],
        [tx, ty],
      ],
      pad + r,
    );
  }
  const cut = Math.min(body[0][1], body[64][1]);
  g.clearRect(-20, cut, 1000, 600);
  const data = g.getImageData(0, 0, 500, 290).data;
  const result = silhouette(
    { width: 500, height: 290, getAsFloat32Array: () => data, outline: true },
    { center: cx },
  );
  return result?.points || body;
}

// Corrections live in source time (30 fps), never in the shared template.
let adjusting = false,
  handles = [],
  selectedHandle = null;
function setAdjust(on) {
  adjusting = on;
  selectedHandle = null;
  $("adjust").textContent = on ? "完成校正" : "校正帽檐和手臂";
  $("removeFix").hidden = !on;
  $("fixHelp").hidden = !on;
}
function corrected(key, base, frame) {
  const keys = motionOf(scene()).fixes?.[key];
  if (!keys) return base;
  const times = Object.keys(keys)
    .map(Number)
    .sort((a, b) => a - b);
  const l = times.filter((k) => k <= frame).at(-1),
    r = times.find((k) => k >= frame);
  if (l === r) return keys[l] || base;
  if (l != null && r != null && r - l <= 45)
    return blend(keys[l], keys[r], (frame - l) / (r - l));
  const k = l ?? r;
  const nearest = r != null && r - frame < frame - k ? r : k;
  return blend(
    base,
    keys[nearest],
    Math.max(0, 1 - Math.abs(frame - nearest) / 8),
  );
}
function controls(body, arms, hat) {
  const frame = scene().parts ? t : (media[sel]?.currentTime || 0) * 30;
  const [cx, cy] = body[32],
    width = Math.max(60, body[40][0] - body[24][0]);
  const motion = motionOf(scene());
  const u = Math.min(
    motion.frames.length - 1,
    Math.max(0, frame - (motion.first || 0)) / 30 / motion.step,
  );
  const i = Math.floor(u);
  const slope = motion.tilt
    ? motion.tilt[i] + (motion.tilt[Math.ceil(u)] - motion.tilt[i]) * (u - i)
    : 0;
  const brim = [
    cx - width * 0.68,
    cy - width * (0.21 + slope),
    cx + width * 0.68,
    cy - width * (0.21 - slope),
  ];
  handles = [];
  function group(key, base, color) {
    const coords = corrected(key, base, frame);
    for (let i = 0; i < coords.length; i += 2)
      handles.push({ key, coords, i, color });
    return coords;
  }
  const corners = hat ? group("brim", brim, "#ffee22") : null;
  const chains = arms.map((arm, k) => {
    const sign = k ? 1 : -1;
    const [x, y] = body[k ? 45 : 19];
    const fallback = [
      x,
      y,
      x + sign * 6,
      y + width * 0.55,
      x,
      y + width,
      x,
      y + width * 1.2,
      10,
    ];
    const original = arm || fallback;
    const coords = group(
      "arm" + k,
      original.slice(2, 8),
      k ? "#81ff29" : "#fe6bb9",
    );

    const changed = coords.some((v, i) => v !== original[i + 2]);
    if (!changed) return arm;
    const result = [x, y, ...coords, Math.min(23, width * 0.16)];
    result.custom = true;
    return result;
  });
  return { chains, corners };
}
function showHandles() {
  c.save();
  for (const { coords, i, color } of handles) {
    const x = coords[i],
      y = Math.min(530, coords[i + 1]);
    c.fillStyle = color;
    c.strokeStyle = "#151228";
    c.lineWidth = 2;
    if (i) {
      c.beginPath();
      c.moveTo(coords[i - 2], coords[i - 1]);
      c.lineTo(x, y);
      c.stroke();
    }
    c.beginPath();
    c.arc(x, y, 8, 0, 2 * Math.PI);
    c.fill();
    c.stroke();
  }
  c.restore();
}
function moveHandle(point) {
  if (!selectedHandle || !motionOf(scene())) return;
  const { key, coords, i } = selectedHandle;
  const keys = (motionOf(scene()).fixes ??= {});
  const group = (keys[key] ??= {});
  const frame = Math.round(
    scene().parts ? t : (media[sel]?.currentTime || 0) * 30,
  );
  const values = (group[frame] ??= coords.slice());
  if (scene().parts) renderRail();
  values[i] = point[0];
  values[i + 1] = point[1];
  draw();
}
document.getElementById("adjust").onclick = () => {
  stop();
  const on = !adjusting;
  edit(false);
  if (on && scene().parts) seek(frameNow());
  setAdjust(on);
  draw();
};
document.getElementById("removeFix").onclick = () => {
  const frame = Math.round(
    scene().parts ? t : (media[sel]?.currentTime || 0) * 30,
  );
  for (const keys of Object.values(motionOf(scene()).fixes || {}))
    delete keys[frame];
  draw();
  renderRail();
  msg("已清除当前帧的校正");
};
