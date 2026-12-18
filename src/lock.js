// A click selects one instance mask at the paused frame. Track that pose
// in both directions using position, shoulder span and local clothing colors.
let poseModel,
  picking = false;
async function loadPose() {
  if (poseModel) return poseModel;
  const [url, wasmLoaderPath, wasmBinaryPath, , modelAssetBuffer] =
    await runtime();
  const { PoseLandmarker } = await import(url);
  poseModel = await PoseLandmarker.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    {
      baseOptions: { modelAssetBuffer, delegate: "CPU" },
      runningMode: "IMAGE",
      numPoses: 5,
      minPoseDetectionConfidence: 0.22,
      minPosePresenceConfidence: 0.22,
      outputSegmentationMasks: true,
    },
  );
  return poseModel;
}
function candidates(model, canvas, ctx, hit) {
  const r = model.detect(canvas);
  try {
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    return r.landmarks
      .map((landmarks, index) => {
        const mask = r.segmentationMasks[index],
          data = mask.getAsFloat32Array();
        const { width: w, height: h } = mask;
        const [head, l, rgt] = [0, 11, 12].map((k) => [
          landmarks[k].x * 960,
          landmarks[k].y * 540,
        ]);
        const x = (l[0] + rgt[0]) / 2,
          y = (l[1] + rgt[1]) / 2;
        const span = Math.max(
          40,
          Math.hypot(l[0] - rgt[0], l[1] - rgt[1]),
          Math.abs(y - head[1]) * 1.15,
        );
        if (span < 48 || y - head[1] < span * 0.22) return null;
        const points = profile(mask, x, y, head, span);
        if (!points) return null;
        const hist = Array(64).fill(0);
        let total = 0;
        for (let j = 0; j < w * h; j += 3) {
          if (data[j] < 0.55) continue;
          const dx = ((j % w) * 960) / w - x,
            dy = (Math.floor(j / w) * 540) / h - y;
          if (Math.abs(dx) > span * 0.65 || dy < -0.3 * span || dy > span)
            continue;
          hist[
            (rgba[j * 4] >> 6) * 16 +
              (rgba[j * 4 + 1] >> 6) * 4 +
              (rgba[j * 4 + 2] >> 6)
          ]++;
          total++;
        }
        const selected = hit
          ? data[
              Math.floor((hit[1] * h) / 540) * w +
                Math.floor((hit[0] * w) / 960)
            ] || 0
          : 0;
        return {
          x,
          y,
          head,
          span,
          hist: hist.map((k) => k / Math.max(1, total)),
          tilt: Math.max(
            -0.24,
            Math.min(
              0.24,
              (((landmarks[2].y - landmarks[5].y) * 540) /
                Math.max(16, (landmarks[2].x - landmarks[5].x) * 960)) *
                0.68,
            ),
          ),
          arms: armChains(landmarks, mask, x, y, span),
          selected,
          points,
        };
      })
      .filter(Boolean);
  } finally {
    r.close();
  }
}
function trackInstance(frames, anchor, point) {
  const distance = (q) =>
    Math.min(
      Math.hypot(q.x - point[0], q.y - point[1]),
      Math.hypot(q.head[0] - point[0], q.head[1] - point[1]),
    );
  const seed = frames[anchor]
    .filter((q) => q.selected > 0.32)
    .sort((a, b) => distance(a) - distance(b))[0];
  if (!seed) return null;
  const out = frames.map(() => null);
  const subjects = frames.map(() => null);
  subjects[anchor] = seed;
  out[anchor] = seed.points;
  const color = (a, b) =>
    1 - a.hist.reduce((sum, v, i) => sum + Math.min(v, b.hist[i]), 0);
  for (const direction of [1, -1]) {
    let prev = seed,
      last = anchor;
    for (
      let i = anchor + direction;
      i >= 0 && i < frames.length;
      i += direction
    ) {
      let best = null,
        score = Infinity;
      const elapsed = Math.abs(i - last);
      for (const q of frames[i]) {
        const d =
          (Math.hypot(prev.x - q.x, prev.y - q.y) +
            Math.hypot(prev.head[0] - q.head[0], prev.head[1] - q.head[1])) /
          (2 * prev.span);
        if (
          Math.abs(q.head[1] - prev.head[1]) >
          prev.span * 0.56 * Math.sqrt(elapsed)
        )
          continue;
        const change = Math.abs(Math.log(q.span / prev.span));
        const appearance = color(prev, q),
          original = color(seed, q);
        if (
          change > 0.8 ||
          d > Math.min(1.55, 0.72 + 0.17 * elapsed) ||
          appearance > 0.78 ||
          original > 0.84
        )
          continue;
        const cost =
          d / Math.sqrt(elapsed) +
          0.35 * change +
          0.8 * appearance +
          0.45 * original;
        if (cost < score && cost < 1.44) {
          score = cost;
          best = q;
        }
      }
      if (!best) continue;
      if (elapsed > 1 && elapsed <= 6)
        for (let k = 1; k < elapsed; k++)
          out[last + direction * k] = mixPoints(
            prev.points,
            best.points,
            k / elapsed,
          );
      subjects[i] = best;
      out[i] = best.points;
      last = i;
      prev = best;
    }
  }
  // Reject brief jumps to an overlapping head. Use the two stable sides
  // of the window rather than trusting the merged mask at the crossing.
  const median = (v) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const clean = out.map((q, i) => {
    if (!q) return null;
    const window = out.slice(Math.max(0, i - 8), i + 9).filter(Boolean);
    const local = out.slice(Math.max(0, i - 2), i + 3).filter(Boolean);
    const top = median(window.map((f) => f[32][1]));
    const width = median(window.map((f) => Math.abs(f[8][0] - f[56][0])));
    const spike = Math.abs(q[32][1] - top) > Math.max(18, width * 0.145);
    return q.map((pt, j) =>
      pt.map((v, k) => {
        const stable = median(local.map((f) => f[j][k]));
        if (!spike) return stable;
        // retain horizontal travel while suppressing a transient scale change
        const shift = k === 0 ? median(local.map((f) => f[32][0])) : top;
        return shift + median(window.map((f) => f[j][k] - f[32][k]));
      }),
    );
  });
  clean.tilt = subjects.map(
    (_, i) =>
      median(
        subjects
          .slice(Math.max(0, i - 3), i + 4)
          .filter(Boolean)
          .map((q) => q.tilt),
      ) || 0,
  );
  clean.arms = smoothArms(subjects);
  return clean;
}
function pickMode(value) {
  picking = value;
  $("lock").textContent = value
    ? "取消点选"
    : activeTrack(scene()) && motionOf(scene()).lock
      ? "重新点选人物"
      : "点选人物锁定";
  if (scene().parts && !value)
    $("lock").textContent = "点选人物 · AI 跟踪当前区间";
  $("lock").setAttribute("aria-pressed", String(value));
  $("pickHint").hidden = !value;
  can.style.cursor = value ? "crosshair" : editing ? "grab" : "pointer";
}
document.getElementById("lock").onclick = () => {
  stop();
  if (scene().parts && !partAt(scene())) seek(selectedPart().a);
  const startPicking = !picking;
  edit(false);
  pickMode(startPicking);
  draw();
  if (picking) can.scrollIntoView({ block: "center", behavior: "instant" });
};

// Sample the visible outline at equal heights. Constrain spill from adjacent
// masks by shoulder scale and the selected head, especially in crowded shots.
function profile(mask, x, y, head, span) {
  const data = mask.getAsFloat32Array(),
    w = mask.width,
    h = mask.height;
  const [hx, hy] = head;
  const at = (a, b) =>
    data[Math.floor((b * h) / 540) * w + Math.floor((a * w) / 960)] > 0.5;
  let top = hy,
    bottom = y;
  for (let row = Math.max(0, hy - 0.75 * span); row < hy; row += 2) {
    let hits = 0;
    for (let dx = -span * 0.26; dx < span * 0.26; dx += 2)
      if (at(hx + dx, row)) hits++;
    if (hits > span * 0.045) {
      top = row;
      break;
    }
  }
  top = Math.max(0, Math.min(hy - 0.44 * span, top));
  for (let row = y; row < 540; row += 2) {
    let hits = 0;
    for (let dx = -span * 0.66; dx < span * 0.66; dx += 3)
      if (at(x + dx, row)) hits++;
    if (hits > span * 0.04) bottom = row;
  }
  if (bottom < y + 0.22 * span || hy < 0 || hy >= y || y > 540) return null;
  const sides = [-1, 1].map((sign) => {
    const points = [];
    for (let i = 0; i <= 32; i++) {
      const row = top + ((bottom - top) * i) / 32;
      const k = Math.min(1, Math.max(0, (row - hy) / Math.max(1, y - hy)));
      const mid = hx * (1 - k) + x * k;
      const limit = span * (0.49 + 0.46 * k);
      let radius = 0;
      for (let dx = 0; dx < limit; dx += 2) {
        const col = mid + dx * sign;
        if (col < 0 || col >= 960) break;
        if (at(col, row)) radius = dx;
      }
      radius = Math.max(radius, span * (0.27 + 0.26 * k));
      if (row < hy)
        radius *= Math.sqrt(Math.max(0, 1 - ((hy - row) / (hy - top)) ** 2));
      points.push([mid + sign * radius, row]);
    }
    return points;
  });
  const line = sides[0].reverse().concat(sides[1].slice(1));
  return line.map((pt, i) =>
    pt.map(
      (v, d) =>
        [1, 2, 3, 2, 1].reduce(
          (s, a, j) => s + a * line[Math.max(0, Math.min(64, i + j - 2))][d],
          0,
        ) / 9,
    ),
  );
}
