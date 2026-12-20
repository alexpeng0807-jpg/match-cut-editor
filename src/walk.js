import { PoseLandmarker, ImageSegmenter } from "../vendor/vision_bundle.mjs";
const $ = (id) => document.getElementById(id),
  video = document.querySelector("video"),
  canvas = document.querySelector("canvas"),
  ctx = canvas.getContext("2d", { willReadFrequently: true });
const {
  Input,
  ALL_FORMATS,
  BlobSource,
  CanvasSink,
  Output,
  Mp4OutputFormat,
  BufferTarget,
  CanvasSource,
} = Mediabunny;
const status = (t) => ($("status").textContent = t),
  clamp = (x, l, h) => Math.min(h, Math.max(x, l)),
  median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
let matte,
  multi,
  model,
  file,
  result,
  busy = false,
  frames,
  meta,
  timer;
async function load() {
  if (!matte)
    matte = await ImageSegmenter.createFromOptions(
      {
        wasmLoaderPath: "vendor/vision_wasm_internal.js",
        wasmBinaryPath: "vendor/vision_wasm_internal.wasm",
      },
      {
        baseOptions: { modelAssetPath: "vendor/person.tflite" },
        runningMode: "IMAGE",
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      },
    );
  if (canvas.height > canvas.width * 1.3 && !multi)
    multi = await ImageSegmenter.createFromOptions(
      {
        wasmLoaderPath: "vendor/vision_wasm_internal.js",
        wasmBinaryPath: "vendor/vision_wasm_internal.wasm",
      },
      {
        baseOptions: { modelAssetPath: "vendor/walk-multi.tflite" },
        runningMode: "IMAGE",
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      },
    );
  if (!model)
    model = await PoseLandmarker.createFromOptions(
      {
        wasmLoaderPath: "vendor/vision_wasm_internal.js",
        wasmBinaryPath: "vendor/vision_wasm_internal.wasm",
      },
      {
        baseOptions: { modelAssetPath: "vendor/pose.task" },
        numPoses: 3,
        minPoseDetectionConfidence: 0.23,
        minPosePresenceConfidence: 0.25,
        runningMode: "IMAGE",
        outputSegmentationMasks: true,
      },
    );
}
function people(frame) {
  const r = model.detect(frame),
    a = [];
  try {
    r.landmarks.forEach((p, i) => {
      const mid = (j, k, key) => (p[j][key] + p[k][key]) / 2;
      const x = mid(11, 12, "x"),
        y = mid(11, 12, "y"),
        h = mid(23, 24, "y") - y;
      if (h < 0.065 || x < -0.07 || x > 1.07 || y < -0.3 || y > 1) return;
      const m = r.segmentationMasks[i],
        data = m.getAsFloat32Array(),
        mask = new Uint8ClampedArray(data.length);
      for (let j = 0; j < data.length; j++) mask[j] = data[j] * 255;
      a.push({
        x: clamp(0.78 * x + 0.22 * mid(23, 24, "x"), 0, 1),
        y,
        h,
        mask,
        w: m.width,
        rows: m.height,
      });
    });
  } finally {
    r.segmentationMasks?.forEach((m) => m.close());
  }
  return a;
}
const small = document.createElement("canvas");
small.width = 192;
small.height = 108;
const sc = small.getContext("2d", { willReadFrequently: true });
function camera(f, prev, persons) {
  sc.drawImage(f, 0, 0, 192, 108);
  const now = sc.getImageData(0, 0, 192, 108).data,
    shifts = [],
    near = [];
  if (prev)
    for (let y = 9; y < 102; y += 14)
      for (let x = 17; x < 179; x += 16) {
        if (
          persons.some(
            (p) => Math.abs(p.x - x / 192) < clamp(p.h * 0.48, 0.08, 0.29),
          )
        )
          continue;
        let best = 1e9,
          dx = 0,
          contrast = 0;
        for (let j = -4; j < 4; j++)
          contrast += Math.abs(
            now[(y * 192 + x + j) * 4 + 1] - now[(y * 192 + x + j + 1) * 4 + 1],
          );
        if (contrast < 18) continue;
        for (let u = -10; u <= 10; u++)
          for (let v = -2; v <= 2; v++) {
            let error = Math.abs(u) * 2;
            for (let j = -4; j <= 4; j += 2)
              for (let k = -4; k <= 4; k += 2) {
                const b = ((y + j) * 192 + x + k) * 4 + 1;
                error += Math.abs(now[b] - prev[b - (v * 192 + u) * 4]);
              }
            if (error < best) {
              dx = u;
              best = error;
            }
          }
        if (best < 550) {
          shifts.push(dx);
          if (y > 74) near.push(dx);
        }
      }
  return {
    now,
    dx:
      near.length >= 3
        ? median(near) / 192
        : shifts.length >= 3
          ? median(shifts) / 192
          : 0,
  };
}
function paths(rows) {
  const tracks = [];
  rows.forEach(({ persons }, i) => {
    const pairs = [];
    for (const tr of tracks) {
      const last = tr.at(-1),
        gap = i - last.i;
      if (gap > 12) continue;
      for (const p of persons) {
        const cost =
          Math.hypot(p.x - last.x, p.y - last.y) +
          0.12 * Math.abs(Math.log(p.h / last.h));
        if (cost < 0.095 + gap * 0.025) pairs.push({ tr, p, cost });
      }
    }
    const used = new Set();
    for (const { tr, p } of pairs.sort((a, b) => a.cost - b.cost))
      if (!used.has(p) && tr.at(-1).i !== i) {
        tr.push({ ...p, i });
        used.add(p);
      }
    for (const p of persons) if (!used.has(p)) tracks.push([{ ...p, i }]);
  });
  const score = (t) =>
    t.length * median(t.map((p) => p.h)) * (1 + Math.abs(t.at(-1).x - t[0].x));
  const tr = tracks.sort((a, b) => score(b) - score(a))[0];
  if (!tr || tr.length < rows.length * 0.36)
    throw Error("没有持续识别到主角，请换一段人物更清楚的视频");
  const smooth = (a, d) =>
    a.map((_, i) => median(a.slice(Math.max(0, i - d), i + d + 1)));
  const xs = rows.map((row, i) => {
    const b = tr.find((p) => p.i >= i) || tr.at(-1),
      a = tr.findLast((p) => p.i <= i) || tr[0];
    row.person = i - a.i <= b.i - i ? a : b;
    if (Math.abs(row.person.i - i) > 4) row.person = null;
    // Other nearby people can occlude the title, never advance the colour.
    if (row.person)
      for (const q of row.persons) {
        const p = row.person;
        if (p.i !== i || q.mask === p.mask || q.h < p.h * 0.68) continue;
        for (let k = 0; k < p.mask.length; k++)
          if (q.mask[k] > p.mask[k]) p.mask[k] = q.mask[k];
      }
    return a === b ? a.x : a.x + ((b.x - a.x) * (i - a.i)) / (b.i - a.i);
  });
  const x = smooth(xs, 2),
    bg = smooth(
      rows.map((r) => r.bg),
      2,
    ),
    span = Math.max(...bg) - Math.min(...bg);
  const rel = x.map(
    (v, i) =>
      v -
      bg[i] *
        (span < 0.04 || (span < 0.2 && Math.abs(x.at(-1) - x[0]) > 0.5)
          ? 0
          : Math.min(1, 0.72 / span)),
  );
  const start = rel[0],
    end = rel.at(-1),
    dir = Math.sign(end - start),
    travel = Math.abs(end - start);
  if (travel < 0.18)
    throw Error("横向位移太小，试试从画面一侧走向另一侧的镜头");
  let edge = start;
  rows.forEach((r, i) => {
    r.shift = x[i] - rel[i];
    edge = dir * Math.max(dir * edge, dir * rel[i]);
    r.edge = edge;
  });
  return {
    close: median(tr.map((p) => p.h)) > 0.38,
    start,
    end,
    travel,
    dir,
    y: clamp(
      median(tr.map((p) => p.y + (p.h > 0.48 ? -0.025 : 0.34) * p.h)),
      0.17,
      0.8,
    ),
  };
}
const fps = 24;
async function read(clip, analyse) {
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(clip),
  });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode()))
      throw Error("无法解码，请换 H.264 MP4");
    const duration = await track.computeDuration();
    if (duration > 12.05 || duration < 0.4)
      throw Error("请使用 0.4 到 12 秒的单镜头");
    const scale = Math.min(
      1,
      1280 / Math.max(track.displayWidth, track.displayHeight),
    );
    const W = (canvas.width = 2 * Math.round((track.displayWidth * scale) / 2)),
      H = (canvas.height = 2 * Math.round((track.displayHeight * scale) / 2));
    const sink = new CanvasSink(track, {
        width: W,
        height: H,
        fit: "contain",
        poolSize: 2,
      }),
      count = Math.round(duration * fps);
    let i = 0,
      prev,
      bg = 0,
      out,
      source;
    if (analyse) {
      frames = [];
      await load();
    } else {
      out = new Output({
        format: new Mp4OutputFormat(),
        target: new BufferTarget(),
      });
      source = new CanvasSource(canvas, { codec: "avc", bitrate: 5500000 });
      out.addVideoTrack(source, { frameRate: fps });
      await out.start();
    }
    const first = await track.getFirstTimestamp();
    for await (const item of sink.canvasesAtTimestamps(
      Array.from({ length: count }, (_, j) => first + j / fps),
    )) {
      if (!item) throw Error("视频缺帧，请换用连续片段");
      const f = item.canvas;
      ctx.drawImage(f, 0, 0);
      if (analyse) {
        const persons = people(f),
          cam = camera(f, prev, persons);
        prev = cam.now;
        bg += cam.dx;
        frames.push({ persons, bg });
      } else {
        paint(frames[i], W, H);
        await source.add(i / fps, 1 / fps);
      }
      status(
        (analyse ? "识别人物和运镜 " : "生成花字 ") +
          Math.round((++i / count) * 100) +
          "%",
      );
    }
    if (analyse) {
      meta = paths(frames);
      frames.forEach((r, i) => {
        delete r.persons;
        r.prev = frames[i - 1]?.person;
        r.next = frames[i + 1]?.person;
      });
    } else {
      await out.finalize();
      if (result) URL.revokeObjectURL(result);
      result = URL.createObjectURL(
        new Blob([out.target.buffer], { type: "video/mp4" }),
      );
      video.src = $("save").href = result;
      video.hidden = false;
      canvas.hidden = true;
      video.play().catch(() => {});
      $("save").hidden = false;
      status("已生成 · 改字后自动更新");
    }
  } finally {
    input.dispose();
  }
}
const roi = document.createElement("canvas");
roi.width = roi.height = 384;
const roiCtx = roi.getContext("2d");
const layer = document.createElement("canvas"),
  g = layer.getContext("2d", { willReadFrequently: true });
function paint(r, W, H) {
  const chars = Array.from($("title").value.trim()),
    n = chars.length;
  const { start, end, travel, dir, y } = meta;
  const size = Math.floor(
      Math.min((0.84 * W) / n, 0.16 * H, (0.78 * travel * W) / n),
    ),
    width = size * n;
  const left = clamp(
    ((start + end) * W - width) / 2,
    0.04 * W - frames[0].shift * W,
    0.96 * W - width - frames[0].shift * W,
  );
  const L = Math.round(left + r.shift * W),
    T = Math.round(y * H - size * 0.56);
  layer.width = width;
  layer.height = size;
  g.font = "1000 " + Math.round(size * 0.87) + 'px "PingFang SC",sans-serif';
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = "rgba(26,14,12,.43)";
  g.shadowBlur = 0.045 * size;
  g.shadowOffsetY = 0.025 * size;
  g.lineWidth = 0.036 * size;
  g.lineJoin = "round";
  function draw(color) {
    g.fillStyle = g.strokeStyle = color;
    chars.forEach((ch, i) => {
      g.save();
      g.translate(size * (i + 0.5), size * 0.54);
      g.rotate([-0.05, 0.035, -0.022, 0.045][i % 4]);
      g.strokeText(ch, 0, 0);
      g.fillText(ch, 0, 0);
      g.restore();
    });
  }
  draw("#fff8c7");
  g.save();
  g.beginPath();
  let x = clamp(r.edge * W - left, 0, width);
  g.rect(dir > 0 ? 0 : x, 0, dir > 0 ? x : width - x, size);
  g.clip();
  draw("#ffb605");
  g.restore();
  const ink = g.getImageData(0, 0, width, size),
    p = r.person;
  let seed = 81,
    aux,
    side = 0,
    rx = 0,
    ry = 0;
  if (meta.close || (H > W * 1.3 && p)) {
    const crop = !meta.close;
    if (crop) {
      side = Math.min(W, Math.max(0.55 * W, p.h * H * 3.4));
      rx = clamp(p.x * W - side / 2, 0, W - side);
      ry = clamp(p.y * H - side * 0.44, 0, H - side);
      roiCtx.drawImage(canvas, rx, ry, side, side, 0, 0, 384, 384);
    }
    const result = (crop ? multi : matte).segment(crop ? roi : canvas);
    try {
      aux = result.confidenceMasks[0].getAsFloat32Array().slice();
      if (crop) for (let k = 0; k < aux.length; k++) aux[k] = 1 - aux[k];
    } finally {
      result.close();
    }
  }
  for (let j = 0; j < size; j++)
    for (let i = 0; i < width; i++) {
      const k = (j * width + i) * 4 + 3;
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      if (!ink.data[k]) continue;
      if (seed < 78000000) ink.data[k] *= 0.22;
      if (aux && i + L >= 0 && i + L < W) {
        const mask = side
          ? aux[
              Math.floor(((T + j - ry) * 384) / side) * 384 +
                Math.floor(((L + i - rx) * 384) / side)
            ]
          : aux[(T + j) * W + i + L];
        if (
          mask != null &&
          (!side || Math.abs(L + i - rx - side / 2) < side / 2)
        )
          ink.data[k] *= clamp((0.65 - mask) * 3.3, 0, 1);
      }
      if (!p) continue;
      const a = Math.round(((i + L) * p.w) / W),
        b = Math.round(((j + T) * p.rows) / H);
      const index = b * p.w + a;
      let confidence = p.mask[index] / 255;
      // Sample neighbours in the moving subject's coordinates.
      if (r.prev && r.next) {
        const vote = (q) =>
          q.mask[
            index +
              Math.round((q.x - p.x) * q.w) +
              Math.round((q.y - p.y) * q.rows) * q.w
          ] / 255 || 0;
        const a = vote(r.prev),
          z = vote(r.next);
        if (a > 0.74 && z > 0.74) confidence = Math.max(confidence, 0.8);
        else if (a < 0.1 && z < 0.1 && confidence < 0.66) confidence *= 0.4;
      }
      ink.data[k] *= clamp((0.58 - confidence) * 2.7, 0, 1);
    }
  g.putImageData(ink, 0, 0);
  ctx.drawImage(layer, L, T);
}
async function generate(next) {
  if (busy) return;
  clearTimeout(timer);
  if (next) {
    file = next;
    frames = null;
    meta = null;
  }
  if (!file || !$("title").value.trim()) {
    status("请选择视频并输入短句");
    $("save").hidden = true;
    return;
  }
  busy = true;
  $("pick").disabled = $("title").disabled = true;
  $("save").hidden = true;
  video.pause();
  video.hidden = true;
  canvas.hidden = false;
  status("准备识别人物…");
  try {
    if (!meta) await read(file, true);
    await read(file, false);
  } catch (e) {
    console.error(e);
    status(e.message || "生成失败，请更换视频重试");
  } finally {
    busy = false;
    $("pick").disabled = $("title").disabled = false;
  }
}
$("pick").onclick = () => $("file").click();
$("file").onchange = (e) => {
  generate(e.target.files[0]);
  e.target.value = "";
};
$("title").oninput = () => {
  clearTimeout(timer);
  $("save").hidden = true;
  if (!file) status("选择视频后将使用你的文案");
  if (file) timer = setTimeout(() => generate(), 800);
};
document.ondragover = (e) => e.preventDefault();
document.ondrop = (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length) generate(e.dataTransfer.files[0]);
};
