// Inference is local, including when opened from file://.
let segmenter;
let resources;
async function runtime() {
  if (resources) return resources;
  const packed = __VISION_ASSETS__;
  const assets = await Promise.all(
    packed.map(async (encoded, i) => {
      const raw = Uint8Array.from(atob(encoded), (x) => x.charCodeAt(0));
      const stream = new Blob([raw])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));
      const bytes = await new Response(stream).arrayBuffer();
      return i >= 3
        ? new Uint8Array(bytes)
        : URL.createObjectURL(
            new Blob([bytes], {
              type: i === 2 ? "application/wasm" : "text/javascript",
            }),
          );
    }),
  );
  return (resources = assets);
}
async function loadSegmenter() {
  if (segmenter) return segmenter;
  const [moduleUrl, wasmLoaderPath, wasmBinaryPath, modelAssetBuffer] =
    await runtime();
  const { ImageSegmenter } = await import(moduleUrl);
  segmenter = await ImageSegmenter.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    {
      baseOptions: { modelAssetBuffer, delegate: "CPU" },
      runningMode: "IMAGE",
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    },
  );
  return segmenter;
}

// Trace clockwise pixel boundaries. Outside loops have positive signed area.
// Keep the principal silhouette and prefer continuity when two people overlap.
function silhouette(mask, previous) {
  const w = mask.width,
    h = mask.height,
    stride = w + 1,
    pixels = mask.getAsFloat32Array();
  let data = pixels;
  if (mask.outline) {
    data = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) data[i] = pixels[i * 4 + 3] > 127 ? 1 : 0;
  }
  const edges = new Map();
  // Four-connected foreground: keep both outgoing edges at a diagonal junction.
  const link = (a, b) => {
    const old = edges.get(a);
    edges.set(a, old === undefined ? b : [old, b]);
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const j = y * w + x,
        a = y * stride + x;
      if (data[j] < 0.55) continue;
      if (!y || data[j - w] < 0.55) link(a, a + 1);
      if (x === w - 1 || data[j + 1] < 0.55) link(a + 1, a + 1 + stride);
      if (y === h - 1 || data[j + w] < 0.55) link(a + stride + 1, a + stride);
      if (!x || data[j - 1] < 0.55) link(a + stride, a);
    }
  let outline,
    score = 0;
  while (edges.size) {
    let k = edges.keys().next().value,
      loop = [],
      area = 0;
    const first = k;
    let incoming = 0;
    do {
      let next = edges.get(k);
      if (next === undefined) break;
      if (Array.isArray(next)) {
        const turn =
          incoming === 1
            ? stride
            : incoming === stride
              ? -1
              : incoming === -1
                ? -stride
                : 1;
        const pick = next[1] - k === turn ? 1 : 0;
        edges.set(k, next[1 - pick]);
        next = next[pick];
      } else edges.delete(k);
      incoming = next - k;
      const x = k % stride,
        y = Math.floor(k / stride);
      area += x * Math.floor(next / stride) - y * (next % stride);
      loop.push(
        mask.outline
          ? [2 * x - 20, 2 * y - 20]
          : [(960 * x) / w, (540 * y) / h],
      );
      k = next;
    } while (k !== first);
    if (k !== first || area < 0.018 * w * h) continue;
    const center = loop.reduce((s, q) => s + q[0], 0) / loop.length;
    const rank =
      area /
      (1 +
        Math.abs(center - (previous?.center ?? 480)) / (previous ? 180 : 550));
    if (rank > score) {
      score = rank;
      outline = { loop, center };
    }
  }
  if (!outline) return null;
  const { loop, center } = outline;
  // Start at the lower left, follow shoulders and head, end at the lower right.
  const bottom = Math.max(...loop.map((q) => q[1]));
  let left = -1,
    right = -1;
  loop.forEach(([x, y], i) => {
    if (y < bottom - 6) return;
    if (left < 0 || x < loop[left][0]) left = i;
    if (right < 0 || x > loop[right][0]) right = i;
  });
  const n = loop.length,
    count = (right - left + n) % n;
  if (count < n * 0.45) return null;
  // Keep the midpoint on the crown even if only one shoulder moves.
  let apex = 0,
    top = Infinity;
  for (let j = 0; j <= count; j++) {
    const [x, y] = loop[(left + j) % n];
    const cost =
      y +
      (mask.outline ? 2.5 : 0.05) *
        Math.abs(x - (mask.outline ? previous.center : center));
    if (cost < top) {
      top = cost;
      apex = j;
    }
  }
  const half = mask.outline ? 64 : 32;
  const points = Array.from({ length: half * 2 + 1 }, (_, i) => {
    const mid = Math.round(
        i <= half
          ? (i * apex) / half
          : apex + ((i - half) * (count - apex)) / half,
      ),
      r = Math.min(9, Math.ceil(count / 110));
    let x = 0,
      y = 0,
      total = 0;
    for (let j = -r; j <= r; j++) {
      const a = loop[(left + Math.min(count, Math.max(0, mid + j))) % n],
        weight = r + 1 - Math.abs(j);
      x += a[0] * weight;
      y += a[1] * weight;
      total += weight;
    }
    return [x / total, y / total];
  });
  return { center, points };
}
function mixPoints(a, b, k) {
  if (!a || !b) return k < 0.5 ? a : b;
  return a.map(([x, y], j) => [x + (b[j][0] - x) * k, y + (b[j][1] - y) * k]);
}
function stabilize(samples) {
  // Bridge only brief dropouts. Never leave a silhouette on an empty shot.
  for (let i = 1; i < samples.length - 1; i++) {
    if (!samples[i] && samples[i - 1] && samples[i + 1])
      samples[i] = mixPoints(samples[i - 1], samples[i + 1], 0.5);
  }
  return samples.map(
    (q, i) =>
      q?.map(([x, y], j) => {
        let sx = x,
          sy = y,
          total = 1;
        for (let k of [i - 1, i + 1]) {
          const v = samples[k]?.[j];
          if (!v) continue;
          const weight = 0.65 / (1 + ((v[0] - x) ** 2 + (v[1] - y) ** 2) / 400);
          sx += v[0] * weight;
          sy += v[1] * weight;
          total += weight;
        }
        return [Math.round(sx / total), Math.round(sy / total)];
      }) || null,
  );
}
function clipLength(i) {
  if (!media[i]?.videoWidth) return 0;
  return Math.min(
    media[i].duration,
    p.seq.reduce((sum, [k, f]) => sum + (i === k ? f : 0), 0) / 30,
  );
}
function activeTrack(s, index = sel) {
  if (s.parts) return validPart(s, partAt(s));
  const a = motionOf(s);
  return (
    s.auto &&
    a &&
    a.x === s.x &&
    a.y === s.y &&
    a.z === s.z &&
    a.duration + 0.001 >= clipLength(index)
  );
}
function followPoints(s) {
  if (!activeTrack(s)) return s.pts;
  const { frames, step } = motionOf(s);
  const time = s.parts
      ? Math.max(0, (t - motionOf(s).first) / 30)
      : media[sel]?.currentTime || 0,
    u = Math.min(frames.length - 1, time / step),
    i = Math.floor(u);
  const raw = mixPoints(
    frames[i],
    frames[Math.min(frames.length - 1, i + 1)],
    u - i,
  );
  if (!raw) return [];
  const style = styleOf(),
    pad = style.size / 2 + (style.distance ?? 8);
  if (motionOf(s).arms) {
    const frames = motionOf(s).arms;
    const arms = [armAt(frames, u, 0), armAt(frames, u, 1)];
    return outerPath(raw, arms, style.hat, pad);
  }
  return raw.map(([x, y], j) => {
    const a = raw[Math.max(0, j - 1)],
      b = raw[Math.min(raw.length - 1, j + 1)];
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      d = Math.max(1, Math.hypot(dx, dy));
    return [x + (dy * pad) / d, y - (dx * pad) / d];
  });
}
function updateTrackUI() {
  const s = scene(),
    active = activeTrack(s);
  if (refining && !active) finishRefine();
  $("fixBar").hidden = !(active && motionOf(s).arms);
  if ($("fixBar").hidden && adjusting) setAdjust(false);
  pickMode(picking);
  $("toggleTrack").hidden = !motionOf(s);
  $("toggleTrack").textContent = s.auto ? "切回手动" : "恢复自动";
  $("detect").innerHTML =
    icon("scan") +
    (s.video
      ? active
        ? "重新跟踪"
        : "识别并跟踪人体"
      : active
        ? "重新识别"
        : "自动识别人体");
  if (active && motionOf(s).lock)
    $("detect").textContent = "取消锁定并自动识别";
  $("trackStatus").textContent = active
    ? (s.video
        ? "跟踪中 · 已分析 " + motionOf(s).duration.toFixed(2) + " 秒"
        : "已沿人物轮廓排字") +
      (motionOf(s).missing ? " · 未识别到人的帧会隐藏文字" : "")
    : s.auto
      ? "构图或时长已改变，请重新识别。当前使用手动轮廓。"
      : s.video
        ? "按当前镜头用到的时长分析，素材留在本机。"
        : "自动贴合主体，换成视频后可动态跟踪。";
  if (active && motionOf(s).lock) {
    const misses = motionOf(s).frames.filter((q) => !q).length;
    $("trackStatus").textContent =
      "已锁定单人 · " +
      (misses
        ? misses + " 个采样点未匹配，已隐藏对应文字"
        : "已覆盖全部采样点") +
      "。可在其他帧重新点选。";
  }
  $("distance").parentElement.hidden = !active;
  panel();
}
function seekSample(video, seconds, signal) {
  if (!video.seeking && Math.abs(video.currentTime - seconds) < 0.0001)
    return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = (err) => {
      clearTimeout(timer);
      video.removeEventListener("seeked", ready);
      signal.removeEventListener("abort", cancel);
      err ? reject(err) : resolve();
    };
    const ready = () => done(),
      cancel = () => done(new Error("cancelled"));
    const timer = setTimeout(() => done(new Error("seek")), 8000);
    video.addEventListener("seeked", ready);
    signal.addEventListener("abort", cancel);
    video.currentTime = seconds;
  });
}
let analyzing = false;
async function analyze(lock = null) {
  if (busy || analyzing) return;
  const part = partAt(scene());
  if (scene().parts && !part) return msg("请先在跟踪区间内定位");
  if (
    part?.motion &&
    [part.motion.edits, ...Object.values(part.motion.fixes || {})].some(
      (g) => Object.keys(g || {}).length,
    ) &&
    !confirm("重新分析将替换当前区间的跟踪和精修，继续吗？")
  )
    return;
  pickMode(false);
  stop();
  edit(false);
  draw();
  analyzing = true;
  const i = sel,
    s = scene(),
    video = s.video ? media[i] : null,
    startTime = part ? part.a / 30 : 0,
    duration = part ? (part.b - part.a) / 30 : clipLength(i);
  const dialog = $("analysisBox"),
    controller = new AbortController(),
    signal = controller.signal;
  const abort = () => controller.abort();
  $("cancelAnalysis").onclick = abort;
  dialog.oncancel = (e) => {
    e.preventDefault();
    abort();
  };
  $("analysisTitle").textContent = lock
    ? "正在锁定选中人物"
    : video
      ? "正在跟踪人体"
      : "正在识别人体";
  $("analysisProgress").value = 0;
  $("analysisInfo").textContent = "正在加载本地模型…";
  dialog.showModal();
  let result;
  try {
    const api = lock ? await loadPose() : await loadSegmenter();
    const a = document.createElement("canvas");
    a.width = lock ? 480 : 320;
    a.height = lock ? 270 : 180;
    const g = a.getContext("2d", { willReadFrequently: true });
    g.scale(a.width / 960, a.height / 540);
    const frames = [],
      intervals = Math.ceil(duration * 12),
      step = intervals ? duration / intervals : 1;
    const anchor = lock
      ? Math.min(
          intervals,
          Math.max(0, Math.round((lock.time - startTime) / step)),
        )
      : 0;
    let prev,
      lastPaint = 0;
    for (let k = 0; k <= intervals; k++) {
      if (signal.aborted) return;
      if (video)
        await seekSample(
          video,
          Math.min(startTime + k * step, Math.max(0, video.duration - 0.001)),
          signal,
        );
      g.fillStyle = "#111";
      g.fillRect(0, 0, 960, 540);
      photo(g, i);
      if (lock)
        frames.push(
          candidates(api, a, g, Math.abs(k - anchor) <= 2 ? lock.point : null),
        );
      else {
        const r = api.segment(a);
        try {
          prev = silhouette(r.confidenceMasks[0], prev);
          frames.push(prev?.points || null);
        } finally {
          r.close();
        }
      }
      if (performance.now() - lastPaint > 60 || k === intervals) {
        $("analysisProgress").value = (k + 1) / (intervals + 1);
        $("analysisInfo").textContent = video
          ? (k * step).toFixed(1) + " / " + duration.toFixed(1) + " 秒"
          : "正在提取轮廓…";
        await new Promise((resolve) => setTimeout(resolve, 10));
        lastPaint = performance.now();
      }
    }
    if (signal.aborted) return;
    let arms, tilt;
    if (lock) {
      // A single pose detection can fail even on a clear frame.
      let selected;
      for (const offset of [0, -1, 1, -2, 2]) {
        const k = anchor + offset;
        if (!frames[k]) continue;
        selected = trackInstance(frames, k, lock.point);
        if (selected) break;
      }
      if (!selected) {
        result = "该位置没有分辨出人物，请选清晰帧点击胸口重试";
        return;
      }
      tilt = selected.tilt;
      arms = selected.arms;
      frames.splice(0, frames.length, ...selected);
    }
    if (!frames.some(Boolean)) {
      result = "未识别到人体，请换清晰的单人素材或手动调整";
      return;
    }
    const smooth = stabilize(frames);
    const motion = {
      first: part?.a,
      last: part?.b,
      frames: arms ? smoothBody(smooth) : smooth,
      arms,
      tilt,
      lock,
      step,
      duration,
      x: s.x,
      y: s.y,
      z: s.z,
      missing: smooth.includes(null),
    };
    if (part) part.motion = motion;
    else s.motion = motion;
    s.auto = true;
    if (!part) p.show = true;
    result = lock
      ? "已锁定选中人物，请播放检查"
      : video
        ? "跟踪完成，点击播放查看效果"
        : "已识别人体轮廓";
  } catch (e) {
    console.warn(e);
    result =
      e.message === "seek"
        ? "视频定位失败，请换用 H.264 视频"
        : "无法识别，请使用支持 WebGL 2 的新版 Chrome 或手动编辑";
  } finally {
    analyzing = false;
    dialog.close();
    sync();
    seek(t);
    msg(signal.aborted ? "已取消，保留原轮廓" : result);
  }
}
