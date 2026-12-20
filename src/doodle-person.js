let detector,
  detections = new Map();
async function people(f) {
  await seekVideo(f);
  const gray = pixels(f);
  if (detections.has(f)) return { list: detections.get(f), gray };
  if (!detector) {
    const [url, wasmLoaderPath, wasmBinaryPath, modelAssetBuffer] =
      await runtime();
    const { PoseLandmarker } = await import(url);
    detector = await PoseLandmarker.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      {
        baseOptions: { modelAssetBuffer, delegate: "CPU" },
        runningMode: "IMAGE",
        numPoses: 4,
        minPoseDetectionConfidence: 0.28,
        minPosePresenceConfidence: 0.28,
      },
    );
  }

  const result = detector.detect(buffer);
  const people = result.landmarks.map((l) => {
    const pt = (i) => [l[i].x * 360, l[i].y * 640, l[i].visibility];
    const mid = (a, b) => pt(a).map((v, i) => (v + pt(b)[i]) / 2);
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const head = mid(7, 8),
      chest = mid(11, 12),
      span = Math.max(dist(pt(11), pt(12)), dist(head, chest) * 1.42);
    return { head, chest, span, feet: mid(27, 28) };
  });
  result.close();
  detections.set(f, people);
  return { list: people, gray };
}
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function bodyPoint(person, kind) {
  const { head, chest, span, feet } = person;
  if (kind === 6) return feet;
  if (kind === 0) return [head[0], head[1] - span * 0.76];
  if (kind === 1) return head;
  return [chest[0] + span * 0.72, chest[1] - 0.52 * span];
}
function primary(list, kind, point, last) {
  let best = null,
    score = Infinity;
  for (const v of list) {
    const { head, chest, span } = v;
    if (
      head[2] < 0.38 ||
      span < 26 ||
      span > 450 ||
      chest[1] <= head[1] + span * 0.12 ||
      head[0] < -5 ||
      head[0] > 365 ||
      head[1] < 0 ||
      head[1] > 640
    )
      continue;
    if (kind === 6 && v.feet[2] < 0.33) continue;
    const d = point
      ? distance(bodyPoint(v, kind), point)
      : last
        ? distance(head, last.head) +
          0.45 * distance(chest, last.chest) +
          0.45 * Math.abs(span - last.span)
        : Math.abs(head[0] - 180) * 0.45 +
          Math.abs(head[1] - 250) * 0.14 -
          span;
    if (d < score) {
      best = v;
      score = d;
    }
  }
  return best;
}
function different(a, b) {
  return (
    distance(a.head, b.head) > Math.max(56, 0.92 * Math.max(a.span, b.span))
  );
}
function automaticLayer(l) {
  l.auto = true;
  l.pending = true;
  delete l.customSize;
  delete l.placed;
  delete l.anchor;
  delete l.ranges;
  return l;
}
function visibleAt(l, f) {
  return (
    f >= l.a &&
    f <= l.b &&
    (!l.ranges || l.ranges.some(([a, b]) => a <= f && f <= b))
  );
}
async function solve(l) {
  const seed = l.anchor,
    start = clamp(seed?.[0] ?? l.a, l.a, l.b);
  const samples = new Map();
  // Work away from the user's chosen frame in both directions.
  for (const direction of [1, -1]) {
    let last = null,
      previousFrame = start,
      prior,
      patch;
    for (let f = start; ; ) {
      if (abort) return;
      const { list, gray } = await people(f);
      // A new person at a distance is only eligible after a cut.
      let delta = 0;
      if (prior)
        for (let i = 0; i < gray.length; i += 137)
          delta += Math.abs(gray[i] - prior[i]);
      if ((delta * 137) / gray.length > 36) {
        last = null;
        patch = null;
      }
      prior = gray;
      const v = primary(
        list,
        l.kind,
        f === start && seed ? seed.slice(1, 3) : null,
        last,
      );
      if (v && (!last || !different(last, v))) {
        samples.set(f, v);
        last = v;
        previousFrame = f;
        const w = clamp(v.span * 0.58, 20, 104);
        try {
          patch = matcher(
            { x: v.head[0] - w / 2, y: v.head[1] - w / 2, w, h: w },
            gray,
          );
        } catch {
          patch = null;
        }
      } else if (
        last &&
        patch &&
        l.kind !== 6 &&
        Math.abs(f - previousFrame) <= 12
      ) {
        const m = patch(gray);
        if (m && distance([m.x, m.y], last.head) < last.span) {
          samples.set(f, {
            ...last,
            head: [m.x, m.y],
            chest: [
              last.chest[0] + m.x - last.head[0],
              last.chest[1] + m.y - last.head[1],
            ],
            span: last.span * clamp(m.z, 0.85, 1.15),
          });
        } else patch = null;
      }
      if (samples.has(f)) {
        const person = samples.get(f),
          [x, y] = bodyPoint(person, l.kind);
        c.save();
        c.setTransform(2, 0, 0, 2, 0, 0);
        c.strokeStyle = "#87ff55";
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(x, y, 6, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }
      const edge = direction > 0 ? l.b : l.a;
      if (f === edge) break;
      f = clamp(f + direction * 2, l.a, l.b);
      if (samples.size % 4 === 0 || f % 6 === 0) {
        $("msg").textContent =
          "正在识别人物 " + seconds(f) + " / " + seconds(l.b);
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
    }
    if (start === l.a) break;
  }
  const frames = [...samples.keys()].sort((a, b) => a - b);
  if (!frames.length)
    throw Error("没有识别到人物。可框选有纹理的目标跟踪，或切换到手动模式。");
  const base =
    samples.get(start) ||
    samples.get(
      frames.reduce((a, b) =>
        Math.abs(a - start) < Math.abs(b - start) ? a : b,
      ),
    );
  const origin = bodyPoint(base, l.kind);
  const relative =
    seed && l.placed && distance(seed.slice(1, 3), origin) < base.span * 1.8;
  const dx = relative ? (seed[1] - origin[0]) / base.span : 0,
    dy = relative ? (seed[2] - origin[1]) / base.span : 0;
  const factor =
    l.kind === 0 ? 0.68 : l.kind === 1 ? 0.77 : l.kind === 6 ? 1.2 : 0.6;
  const size =
    l.customSize && seed ? seed[3] : clamp(factor * base.span, 26, 260);
  const keys = [],
    ranges = [];
  let prev, prevFrame;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i],
      person = samples.get(f);
    const cut = !prev || f - prevFrame > 6 || different(person, prev);
    if (cut) ranges.push([f, f]);
    else ranges.at(-1)[1] = f;
    // Smooth neighbouring measurements without averaging across cuts.
    const after = samples.get(frames[i + 1]);
    const smoothing =
      !cut && after && !different(person, after) && frames[i + 1] - f <= 4;
    const smooth = (fn, weight) =>
      smoothing
        ? (1 - 2 * weight) * fn(person) + weight * (fn(prev) + fn(after))
        : fn(person);
    const span = smooth((v) => v.span, 0.3);
    const x = smooth((v) => bodyPoint(v, l.kind)[0], 0.17) + dx * span;
    const y = smooth((v) => bodyPoint(v, l.kind)[1], 0.17) + dy * span;
    const scale = $("scaleTrack").checked ? span / base.span : 1;
    const angle = (v) =>
      Math.atan2(v.head[0] - v.chest[0], v.chest[1] - v.head[1]);
    const tilt = $("rotTrack").checked
      ? clamp(smooth(angle, 0.25) - (seed ? angle(base) : 0), -0.36, 0.36)
      : 0;
    keys.push([
      f,
      x,
      y,
      clamp(size * scale, 10, 600),
      clamp((seed?.[4] || 0) + (tilt * 180) / Math.PI, -180, 180),
    ]);
    prev = person;
    prevFrame = f;
  }
  return { keys, ranges, pending: false };
}
async function prepareMotion() {
  if (selecting && box && !$("run").disabled) {
    await $("run").onclick();
    if (abort || !layer().ranges) return false;
  }
  const todo = p.layers.filter((l) => l.auto && l.pending);
  if (!video || !todo.length) return true;
  const main = document.querySelector("main"),
    from = p.f;
  main.inert = true;
  abort = false;
  $("cancelTrack").hidden = false;
  $("msg").textContent = "正在识别人物…";
  let ok = false,
    report = "";
  try {
    const updates = [];
    for (const l of todo) {
      const result = await solve(l);
      if (abort) {
        report = "已取消跟随计算";
        return false;
      }
      updates.push(result);
    }
    todo.forEach((l, i) => Object.assign(l, updates[i]));
    ok = true;
    const missing = todo.reduce(
      (sum, l) =>
        sum + l.b - l.a + 1 - l.ranges.reduce((s, [a, b]) => s + b - a + 1, 0),
      0,
    );
    report = missing
      ? "人物跟随已生成。未匹配的 " + missing + " 个图层帧已隐藏，可框选校正。"
      : "人物跟随已生成。";
    return true;
  } catch (e) {
    report = e.message;
    return false;
  } finally {
    $("cancelTrack").hidden = true;
    try {
      await seekVideo(from);
    } finally {
      main.inert = false;
      sync();
      draw(from);
      $("result").textContent = report;
      if (!ok) $("msg").textContent = report;
    }
  }
}
