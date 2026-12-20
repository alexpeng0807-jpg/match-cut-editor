// Test for a compact, roughly circular boundary around the user's strokes.
// Sample radial gradients with a consistent polarity. This preserves the
// silhouette when the interior is uniform and template correlation is weak.
function roundTarget(initial, x, y, guess) {
  const cos = [],
    sin = [],
    n = 28;
  for (let i = 0; i < n; i++) {
    cos.push(Math.cos((i * 2 * Math.PI) / n));
    sin.push(Math.sin((i * 2 * Math.PI) / n));
  }
  function fit(frame, px, py, r, polarity) {
    if (px < r + 2 || py < r + 2 || px >= 357 - r || py >= 637 - r) return -1;
    let score = 0,
      spokes = 0;
    for (let i = 0; i < n; i++) {
      const u = cos[i],
        v = sin[i];
      const at = (t) =>
        frame[Math.round(py + t * v) * 360 + Math.round(px + t * u)];
      const core = at(r * 0.55),
        near = at(r - 2),
        edge = at(r + 1),
        far = at(r + 3);
      const grad =
        polarity > 0 ? Math.max(edge, far) - near : near - Math.min(edge, far);
      const contrast =
        polarity > 0 ? Math.max(edge, far) - core : core - Math.min(edge, far);
      if (grad > 17) spokes++;
      score +=
        clamp(grad / 50, -0.36, 1) * 0.69 +
        clamp(contrast / 55, -0.3, 1) * 0.31;
    }
    return (score * 0.83 + spokes * 0.17) / n;
  }
  function search(
    frame,
    px,
    py,
    r,
    sign,
    extent,
    first,
    penalty = 0.24,
    launch = false,
  ) {
    let best = -Infinity,
      win;
    const test = (cx, cy, s) => {
      const quality = fit(frame, cx, cy, s, sign);
      const score =
        quality -
        (first ? 0.16 : launch ? 0.13 : 0.42) * Math.abs(Math.log(s / r)) -
        ((first ? 0.22 : penalty) * Math.hypot(cx - px, cy - py)) / extent;
      if (score > best) {
        best = score;
        win = { x: cx, y: cy, radius: s, score: quality, sign };
      }
    };
    const step = Math.max(2, Math.round(r * 0.14));
    for (let j = -extent; j <= extent; j += step)
      for (let i = -extent; i <= extent; i += step) {
        for (
          let k = first ? 0.6 : 0.8;
          k <= (first ? 1.65 : launch ? 1.48 : 1.16);
          k += 0.12
        )
          test(Math.round(px + i), Math.round(py + j), Math.round(r * k));
      }
    const m = win;
    for (let i = -step; i <= step; i++)
      for (let j = -step; j <= step; j++)
        for (let k = -2; k <= 2; k++)
          if (m.radius + k >= 5) test(m.x + i, m.y + j, m.radius + k);
    return win;
  }
  const start = [1, -1]
    .map((sign) =>
      search(initial, x, y, guess, sign, Math.ceil(guess * 0.55), true),
    )
    .sort((a, b) => b.score - a.score)[0];
  if (start.score < 0.58) return;
  let prev = initial,
    m = start,
    vx = 0,
    vy = 0,
    count = 0,
    miss = 0;
  return {
    seed: start,
    next(frame) {
      let diff = 0,
        global = 0;
      for (let k = 0; k < frame.length; k += 137)
        global += Math.abs(prev[k] - frame[k]);
      for (let j = -9; j <= 9; j += 2)
        for (let i = -9; i <= 9; i += 2) {
          const k = (m.y + j) * 360 + m.x + i;
          diff += Math.abs(prev[k] - frame[k]);
        }
      prev = frame;
      if ((global * 137) / frame.length > 38) return;
      if (diff < 160 && (global * 137) / frame.length < 1.2) return m;
      const r = m.radius;
      let win = search(
        frame,
        m.x + vx,
        m.y + vy,
        r,
        m.sign,
        Math.ceil(count ? Math.max(11, r * 1.15) : Math.max(48, r * 2.7)),
        false,
        count > 2 ? 0.68 : count ? 0.22 : 0.12,
        !count,
      );
      if (
        win.score < 0.57 ||
        (win.score < 0.76 &&
          (win.x - m.x) * vx + (win.y - m.y) * vy < 0 &&
          Math.hypot(vx, vy) > 2)
      ) {
        const x = m.x + vx,
          y = m.y + vy;
        if (
          !count ||
          ++miss > 2 ||
          x < r ||
          y < r ||
          x >= 360 - r ||
          y >= 640 - r
        )
          return;
        let mean = 0;
        for (let j = -3; j <= 3; j++)
          for (let i = -3; i <= 3; i++) mean += frame[(y + j) * 360 + x + i];
        if (Math.abs(mean / 49 - initial[start.y * 360 + start.x]) > 105) return;
        win = { ...m, x, y, estimated: true };
      } else miss = 0;
      const damping = win.estimated
        ? 1
        : win.score < 0.68 && Math.hypot(vx, vy) >= r
          ? 0.65
          : 1;
      vx = Math.round((win.x - m.x) * damping);
      vy = Math.round((win.y - m.y) * damping);
      m = win;
      count++;
      return m;
    },
  };
}

async function solveObject(l) {
  const [start, x, y] = l.anchor;
  const [, , w, h] = bounds(l.strokes.flatMap((s) => s.points));
  const indices = Array.from({ length: l.b - start + 1 }, (_, i) => start + i);
  const stream = await streamFrames(indices, 360, 640);
  const keys = [l.anchor],
    estimated = [];
  let round, follow;
  try {
    for (const f of indices) {
      if (abort) return;
      const frame = await stream?.next();
      if (!frame) await seekVideo(f);
      const gray = pixels(f, frame);
      if (f === start) {
        round = roundTarget(gray, x, y, clamp(Math.max(w, h) * 0.78, 9, 60));
        if (!round) {
          const width = Math.max(22, w + 12),
            height = Math.max(22, h + 12);
          follow = matcher(
            { x: x - width / 2, y: y - height / 2, w: width, h: height },
            gray,
          );
        }
        continue;
      }
      if (round) {
        const m = round.next(gray);
        if (!m) break;
        const origin = round.seed,
          z = m.radius / origin.radius;
        if (m.estimated) estimated.push(f);
        keys.push([
          f,
          m.x + (x - origin.x) * z,
          m.y + (y - origin.y) * z,
          z * 100,
          0,
        ]);
      } else {
        const m = follow(gray);
        if (!m) break;
        keys.push([f, m.x, m.y, m.z * 100, (m.a * 180) / Math.PI]);
      }
      if ((f - start) % 6 === 0) {
        paintInk({ ...l, keys, pending: false, ranges: null }, f, f);
        statusText("正在跟踪物体 · " + seconds(f));
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  } finally {
    stream?.close();
  }
  if (keys.length === 1 && start < l.b)
    throw Error("没有跟上物体，请在轮廓清楚时重新画。");
  return { keys, estimated, ranges: [[start, keys.at(-1)[0]]], pending: false };
}
