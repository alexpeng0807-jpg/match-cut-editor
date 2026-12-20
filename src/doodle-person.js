// Stream forward once instead of seeking back to the previous 4K keyframe at every sample.
let sourceFile;
async function streamFrames(frames, width, height) {
  if (!sourceFile || !window.VideoDecoder) return;
  let input;
  try {
    const { Input, ALL_FORMATS, BlobSource, CanvasSink } = Mediabunny;
    input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(sourceFile),
    });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw Error();
    const sink = new CanvasSink(track, {
      width,
      height,
      fit: "cover",
      poolSize: 2,
    });
    const iterator = sink.canvasesAtTimestamps(
      frames.map((f) => (f + 0.1) / 30),
    );
    return {
      async next() {
        try {
          return (await iterator.next()).value?.canvas;
        } catch {
          return null;
        }
      },
      close() {
        iterator.return().catch(() => {});
        input.dispose();
      },
    };
  } catch {
    input?.dispose();
  }
}
function smartPose(v) {
  const { head, span } = v;
  const z = clamp(span * 0.58, 30, 96);
  return [head[0], head[1] - 0.75 * span, z];
}
// Find high-contrast fine edges where a crown might cover existing titles.
function crowded(v, gray) {
  const [x, y, z] = smartPose(v);
  if (y < z * 0.5 + 11 || x < z * 0.56 || x > 360 - z * 0.56) return true;
  let edges = 0,
    total = 0;
  for (let j = Math.floor(y - z * 0.41); j < y + z * 0.28; j += 2)
    for (let i = Math.floor(x - z * 0.5); i < x + z * 0.5; i += 2) {
      const n = j * 360 + i;
      if (
        Math.abs(gray[n] - gray[n + 2]) > 45 ||
        Math.abs(gray[n] - gray[n + 720]) > 45
      )
        edges++;
      total++;
    }
  // A solid dark mass directly above the ears is usually hair in a close-up.
  let dark = 0;
  for (let i = -2; i <= 2; i++)
    if (gray[Math.floor(y) * 360 + Math.floor(x + z * i * 0.12)] < 78) dark++;
  return edges > total * 0.065 || dark >= 4;
}
function compose(l, samples, frames) {
  const keys = [],
    ranges = [],
    styles = [];
  // Keep the same design within each short shot. Ignore single-frame detections.
  let chunks = [];
  for (const f of frames) {
    const chunk = chunks.at(-1),
      last = chunk?.at(-1),
      v = samples.get(f);
    if (
      !chunk ||
      f - last > 6 ||
      different(v, samples.get(last)) ||
      Math.abs(Math.log(v.span / samples.get(last).span)) > 0.45
    )
      chunks.push([f]);
    else chunk.push(f);
  }
  for (const chunk of chunks) {
    if (chunk.length < 3 && l.b - l.a > 8) continue;
    // Isolated short detections on clothing and transitions are often false positives.
    if (
      l.b - l.a > 90 &&
      chunk.length < 5 &&
      chunk.some((k) => samples.get(k).span < 90)
    )
      continue;
    let side = samples.get(chunk[0]).head[0] > 180 ? -1 : 1;
    let stars = false,
      clear = 0;
    for (let i = 0; i < chunk.length; i++) {
      const f = chunk[i],
        v = samples.get(f);
      const nearby = chunk
        .slice(Math.max(0, i - 1), i + 2)
        .map((k) => samples.get(k));
      const mean = (fn) =>
        nearby.reduce((s, m) => s + fn(m) * (m === v ? 3 : 1), 0) /
        (nearby.length + 2);
      const x = mean((m) => m.head[0]),
        y = mean((m) => m.head[1]),
        span = mean((m) => m.span);
      const [cx, cy, z] = smartPose({ head: [x, y], span });
      if (
        chunk.slice(i, i + 3).some((k) => samples.get(k).busy) ||
        cy < z * 0.5 + 10
      ) {
        stars = true;
        clear = 0;
      } else if (++clear >= 5) stars = false;
      const angle = clamp(((x - mean((m) => m.chest[0])) / span) * 60, -13, 13);
      const mode = stars ? 2 : 0;
      if (y < 19 || y > 589) continue;
      const size = clamp(span * 0.29, 23, 48);
      if (stars && (side === 1 ? 360 - x : x) < span * 0.55 + size * 0.72 + 10)
        side = -side;
      let sx = x + side * clamp(span * 0.8, 60, 168);
      sx = clamp(sx, size * 0.65 + 6, 354 - size * 0.65);
      const sy = clamp(y - span * 0.03, size * 0.98 + 18, 565);
      if (stars && Math.abs(x - sx) < span * 0.42) continue;
      const prev = styles.at(-1);
      if (
        !i ||
        !prev ||
        prev[2] !== mode ||
        prev[3] !== side ||
        f - prev[1] > 6
      ) {
        if (prev && f - prev[1] <= 3) prev[1] = f - 1;
        styles.push([f, f, mode, side]);
      } else prev[1] = f;
      keys.push(stars ? [f, sx, sy, size, -10 * side] : [f, cx, cy, z, angle]);
    }
  }
  if (!keys.length)
    throw Error("没有找到清晰的人物，请换一个人物镜头或用高级调整指定目标。");
  for (const [a, b] of styles)
    if (b - a >= 5 || l.b - l.a < 30) ranges.push([a, b]);
  if (!ranges.length) throw Error("人物出现时间太短，请用高级调整指定目标。");
  return { keys, ranges, styles, pending: false };
}
function smartDraw(l, f) {
  const range = l.styles.find(([a, b]) => a <= f && f <= b);
  if (!range) return;
  const [a, b, kind, side] = range;
  // Hold the last design through a hard switch, never tween through the face.
  const index = l.keys.findIndex((k) => k[0] >= f);
  const key =
    index >= 0 && l.keys[index][0] > b ? l.keys[index - 1] : pose(l.keys, f);
  const [, x, y, z, r] = key;
  const drawAt = (kind, a, b, s, angle, color) =>
    sticker(
      { ...l, smart: false, kind, color, keys: [[f, a, b, s, angle]] },
      f,
    );
  drawAt(kind, x, y, z, r, l.color);
  if (kind === 2) {
    drawAt(
      2,
      x - side * z * 0.42,
      y + z * 0.86,
      z * (0.37 + 0.09 * Math.sin(f * 0.38)),
      12,
      "#fff9e2",
    );
    drawAt(2, x + side * z * 0.22, y - z * 0.8, z * 0.23, -8, "#ff80a5");
  }
}
let detector,
  detections = new Map();
async function people(f, stream) {
  const frame = await stream?.next();
  if (!frame) await seekVideo(f);
  const gray = pixels(f, frame);
  return { list: await detectPeople(f), gray };
}
async function detectPeople(f) {
  if (detections.has(f)) return detections.get(f);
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
  return people;
}
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function bodyPoint(person, kind) {
  const { head, chest, span, feet } = person;
  if (kind === 9) return chest;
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
  delete l.styles;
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
    const stride = l.smart || l.strokes ? 3 : 2,
      edge = direction > 0 ? l.b : l.a;
    const indices = [];
    for (let i = start; i !== edge; i = clamp(i + direction * stride, l.a, l.b))
      indices.push(i);
    indices.push(edge);
    const stream = direction > 0 ? await streamFrames(indices, 360, 640) : null;
    try {
      for (let f = start; ; ) {
        if (abort) return;
        const { list, gray } = await people(f, stream);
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
        if (l.smart && samples.has(f)) {
          const v = samples.get(f);
          v.busy = crowded(v, gray);
          const [x, y, z] = smartPose(v);
          const kind = v.busy ? 2 : 0;
          const key = kind
            ? [
                f,
                clamp(x + (x > 180 ? -1 : 1) * v.span * 0.62, 40, 320),
                Math.max(60, v.head[1]),
                34,
                0,
              ]
            : [f, x, y, z, 0];
          sticker({ ...l, smart: false, keys: [key], kind, ranges: null }, f);
        } else if (samples.has(f)) {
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

        if (f === edge) break;
        f = clamp(f + direction * stride, l.a, l.b);
        if (samples.size % 4 === 0 || f % 6 === 0) {
          $("msg").textContent =
            "正在识别人物 " + seconds(f) + " / " + seconds(l.b);
          statusText(
            "正在添加涂鸦 · " +
              Math.round((100 * Math.abs(f - start)) / Math.max(1, l.b - l.a)) +
              "%",
          );
          await new Promise((resolve) => setTimeout(resolve, 1));
        }
      }
    } finally {
      stream?.close();
    }
    if (start === l.a) break;
  }
  const frames = [...samples.keys()].sort((a, b) => a - b);
  if (!frames.length && l.strokes)
    throw Error("未识别到人物，可以切回固定在画面。");
  if (!frames.length)
    throw Error("没有识别到人物。可框选有纹理的目标跟踪，或切换到手动模式。");
  if (l.smart) return compose(l, samples, frames);
  if (l.strokes && frames.length > 12) {
    // Drop momentary pose detections on detail shots.
    const good = frames.filter((f, i) => {
      const v = samples.get(f);
      const neighbors = frames
        .slice(Math.max(0, i - 4), i + 5)
        .filter((j) => Math.abs(j - f) <= 12 && !different(v, samples.get(j)));
      return neighbors.length >= (v.span < 92 ? 5 : 3) && v.head[1] > 12;
    });
    if (good.length) frames.splice(0, frames.length, ...good);
  }
  const base =
    samples.get(start) ||
    samples.get(
      frames.reduce((a, b) =>
        Math.abs(a - start) < Math.abs(b - start) ? a : b,
      ),
    );
  const origin = bodyPoint(base, l.kind);
  const relative =
    seed &&
    l.placed &&
    (l.strokes || distance(seed.slice(1, 3), origin) < base.span * 1.8);
  const dx = relative ? (seed[1] - origin[0]) / base.span : 0,
    dy = relative ? (seed[2] - origin[1]) / base.span : 0;
  const factor =
    l.kind === 9
      ? 2.3
      : l.kind === 0
        ? 0.68
        : l.kind === 1
          ? 0.77
          : l.kind === 6
            ? 1.2
            : 0.6;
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
    // A stroke at the frame edge should not stay pinned to that edge in follow mode.
    const reach = l.strokes
      ? Math.min(
          base.span,
          Math.max(74, 0.95 * span) / Math.max(0.01, Math.hypot(dx, dy)),
        )
      : span;
    const x = smooth((v) => bodyPoint(v, l.kind)[0], 0.17) + dx * reach;
    const vertical =
      l.strokes && Math.abs(dx) > 1.45 ? clamp(dy, -0.22, 0.22) : dy;
    const y = smooth((v) => bodyPoint(v, l.kind)[1], 0.17) + vertical * reach;
    const scale = $("scaleTrack").checked ? span / base.span : 1;
    const angle = (v) =>
      Math.atan2(v.head[0] - v.chest[0], v.chest[1] - v.head[1]);
    const tilt = $("rotTrack").checked
      ? clamp(smooth(angle, 0.25) - (seed ? angle(base) : 0), -0.36, 0.36)
      : 0;
    keys.push([
      f,
      l.strokes ? clamp(x, l.margin[0], 360 - l.margin[0]) : x,
      l.strokes ? clamp(y, l.margin[1], 640 - l.margin[1]) : y,
      l.strokes ? 100 : clamp(size * scale, 10, 600),
      l.strokes
        ? 0
        : clamp((seed?.[4] || 0) + (tilt * 180) / Math.PI, -180, 180),
    ]);
    prev = person;
    prevFrame = f;
  }
  if (l.strokes && l.b - l.a > 30) {
    const long = ranges.filter(([a, b]) => b - a >= 9);
    if (long.length) return { keys, ranges: long, pending: false };
  }
  return { keys, ranges, pending: false };
}
async function prepareMotion() {
  if (selecting && box && !$("run").disabled) {
    await $("run").onclick();
    if (abort || !layer().ranges) return false;
  }
  const todo = (p.pen ? [p.ink] : p.layers).filter((l) => l.auto && l.pending);
  if (!video || !todo.length) return true;
  const main = document.querySelector("main"),
    from = p.f;
  main.inert = true;
  abort = false;
  $("cancelTrack").hidden = false;
  if (todo[0].object) {
    $("msg").textContent = "正在跟踪物体…";
    statusText("正在跟踪物体…");
  } else {
    $("msg").textContent = "正在识别人物…";
    statusText("正在为人物添加涂鸦…");
  }
  let ok = false,
    report = "";
  try {
    const updates = [];
    for (const l of todo) {
      const result = l.object ? await solveObject(l) : await solve(l);
      if (abort) {
        report = "已取消跟随计算";
        return false;
      }
      updates.push(result);
    }
    todo.forEach((l, i) => Object.assign(l, updates[i]));
    ok = true;
    if (todo[0].object) {
      report = todo[0].tracks.map((t) => t.keys.length + " 帧").join(" / ");
      return true;
    }
    const missing = todo.reduce(
      (sum, l) =>
        sum + l.b - l.a + 1 - l.ranges.reduce((s, [a, b]) => s + b - a + 1, 0),
      0,
    );
    report = todo.every((l) => l.smart)
      ? "涂鸦会在没有合适位置时自动退场。"
      : missing
        ? "人物跟随已生成。未匹配的 " +
          missing +
          " 个图层帧已隐藏，可框选校正。"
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
      statusText(ok ? "已生成，播放查看效果" : report);
    }
  }
}
