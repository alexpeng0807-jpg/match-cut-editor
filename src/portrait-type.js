// The original editor owns the frame, title glyphs, caption path, tracking and timeline.
/* EYES */
/* SUBJECT */
async function faceAPI() {
  if (faceModel) return;
  const [url, wasmLoaderPath, wasmBinaryPath] = await runtime();
  const { FaceLandmarker } = await import(url);
  const stream = new Blob([
    Uint8Array.from(atob(__FACE_MODEL__), (x) => x.charCodeAt(0)),
  ])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const modelAssetBuffer = new Uint8Array(
    await new Response(stream).arrayBuffer(),
  );
  faceModel = await FaceLandmarker.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    {
      baseOptions: { modelAssetBuffer, delegate: "CPU" },
      runningMode: "IMAGE",
      numFaces: 5,
    },
  );
}
const canvas = (w, h) =>
  Object.assign(document.createElement("canvas"), { width: w, height: h });
// Segment the uncropped frame so the model sees the whole person even on portrait videos.
function fullFrame(g, i, s) {
  const v = media[i],
    a = s.placement;
  const z = 540 / Math.max(v.videoWidth, v.videoHeight);
  const frame = canvas(
    Math.round(v.videoWidth * z),
    Math.round(v.videoHeight * z),
  );
  frame.getContext("2d").drawImage(v, 0, 0, frame.width, frame.height);
  const res = segmenter.segment(frame);
  try {
    const m = res.confidenceMasks[0],
      values = m.getAsFloat32Array(),
      buf = canvas(m.width, m.height),
      ctx = buf.getContext("2d");
    const data = ctx.createImageData(m.width, m.height);
    for (let j = 0; j < values.length; j++)
      data.data[4 * j + 3] = values[j] * 255;
    ctx.putImageData(data, 0, 0);
    g.save();
    g.translate(480 + s.x, a.ay + s.y);
    g.rotate(a.angle);
    g.scale((a.scale * s.z) / 100, (a.scale * s.z) / 100);
    g.drawImage(buf, -a.x, -a.y, v.videoWidth, v.videoHeight);
    g.restore();
  } finally {
    res.close();
  }
}
const originalPhoto = photo;
photo = function (g, i, s = p.scenes[i]) {
  const a = s.placement;
  if (!a) return originalPhoto(g, i, s);
  const source = media[i],
    w = source.videoWidth || source.width,
    h = source.videoHeight || source.height;
  g.save();
  g.fillStyle = a.white ? "#fff" : "#17131e";
  g.fillRect(0, 0, 960, 540);
  if (!a.white) {
    const cover = Math.max(1040 / w, 620 / h);
    g.filter = "blur(" + Math.max(4, 18 * g.getTransform().a) + "px)";
    g.drawImage(
      source,
      480 - (w * cover) / 2,
      270 - (h * cover) / 2,
      w * cover,
      h * cover,
    );
    g.filter = "none";
  }
  g.translate(480 + s.x, a.ay + s.y);
  g.rotate(a.angle);
  const k = (a.scale * s.z) / 100;
  g.scale(k, k);
  g.drawImage(source, -a.x, -a.y);
  g.restore();
};
// Map the dominant connected region back to the caption canvas, before adding the type margin.
function outlineFor(obj, a, w, h) {
  const { labels, id } = obj.region;
  const bitmap = canvas(320, 320),
    bg = bitmap.getContext("2d"),
    data = bg.createImageData(320, 320);
  for (let i = 0; i < labels.length; i++)
    if (labels[i] === id) data.data[4 * i + 3] = 255;
  bg.putImageData(data, 0, 0);
  const out = canvas(480, 270),
    g = out.getContext("2d");
  g.drawImage(
    bitmap,
    (480 - a.x * a.scale) / 2,
    (270 - a.y * a.scale) / 2,
    (w * a.scale) / 2,
    (h * a.scale) / 2,
  );
  const rgba = g.getImageData(0, 0, 480, 270).data;
  return silhouette({
    width: 480,
    height: 270,
    getAsFloat32Array: () =>
      Float32Array.from({ length: 480 * 270 }, (_, i) => rgba[4 * i + 3] / 255),
  })?.points;
}
// Back views need a shoulder anchor. Prefer the largest confident upper body.
async function bodyAnchor(img) {
  const pose = await loadPose(),
    res = pose.detect(img);
  try {
    const bodies = [];
    for (const landmarks of res.landmarks) {
      const [nose, l, r] = [0, 11, 12].map((i) => landmarks[i]);
      if (Math.min(l.visibility, r.visibility) < 0.52) continue;
      const w = img.width,
        h = img.height,
        span = Math.hypot((r.x - l.x) * w, (r.y - l.y) * h);
      if (span < 0.05 * w || nose.y >= (l.y + r.y) / 2) continue;
      bodies.push({ x: ((l.x + r.x) * w) / 2, y: ((l.y + r.y) * h) / 2, span });
    }
    const body = bodies.sort((a, b) => b.span - a.span)[0];
    if (body)
      return {
        x: body.x,
        y: body.y,
        angle: 0,
        ay: 315,
        scale: Math.min(175 / body.span, 960 / img.height),
      };
  } finally {
    res.close();
  }
}
async function backView(img) {
  const z = 640 / Math.max(img.width, img.height),
    buf = canvas(Math.round(img.width * z), Math.round(img.height * z));
  buf.getContext("2d").drawImage(img, 0, 0, buf.width, buf.height);
  const res = (await loadSegmenter()).segment(buf);
  try {
    const m = res.confidenceMasks[0],
      values = m.getAsFloat32Array();
    const region = mainRegion(values, m.width);
    if (!region) return;
    const { l, t, r, b } = region,
      x = ((r + l + 1) * img.width) / (2 * m.width),
      y = (t * img.height) / m.height;
    const scale = Math.min(
      (244 * m.width) / ((r - l + 1) * img.width),
      (710 * m.height) / ((b - t + 1) * img.height),
    );
    return { x, y, angle: 0, ay: 92, scale };
  } finally {
    res.close();
  }
}
async function alignShot(i, s) {
  const source = media[i],
    w = source.videoWidth || source.width,
    h = source.videoHeight || source.height;
  if (s.video)
    await seekSample(
      source,
      Math.min(
        0.4,
        source.duration * 0.2,
        p.seq.filter(([k]) => k === i).reduce((a, b) => a + b[1], 0) / 60,
      ),
      new AbortController().signal,
    );
  const img = canvas(w, h);
  img.getContext("2d").drawImage(source, 0, 0);
  let face;
  try {
    await faceAPI();
    face = locateEyes(img);
  } catch (e) {
    console.warn(e);
  }
  let points;
  if (!face?.eyes)
    try {
      s.placement = await bodyAnchor(img);
    } catch (e) {
      console.warn(e);
    }
  if (s.video && !face?.eyes && !s.placement) s.placement = await backView(img);
  if (face?.eyes || s.placement) {
    s.kind = "人物";
    if (face?.eyes) {
      const [x, y, r, b] = face.eyes,
        entry = { img, eyes: face.eyes, auto: true };
      calibrate(entry);
      const scale = (58 * entry.factor) / Math.hypot(r - x, b - y);
      s.placement = {
        x: (x + r) / 2,
        y: (y + b) / 2,
        angle: -Math.atan2(b - y, r - x),
        scale,
        ay: 237,
      };
      s.warning = face.reason;
    }
    if (!s.video) {
      const api = await loadSegmenter(),
        out = canvas(320, 180),
        g = out.getContext("2d");
      g.scale(1 / 3, 1 / 3);
      photo(g, i, s);
      const result = api.segment(out);
      try {
        points = silhouette(result.confidenceMasks[0])?.points;
      } finally {
        result.close();
      }
    }
  } else if (!s.video) {
    const obj = await locateObject(img);
    if (obj) {
      const [l, t, r, b] = obj.box;
      const a = (s.placement = {
        x: (l + r) / 2,
        y: (t + b) / 2,
        scale: Math.min(280 / (r - l), 394 / (b - t)),
        angle: 0,
        ay: 270,
        white: !!obj.mask,
      });
      s.kind = "物品";
      s.warning = obj.reason;
      points = outlineFor(obj, a, w, h);
      if (obj.mask) {
        const mask = new Image();
        mask.src = obj.mask;
        await mask.decode();
        const g = img.getContext("2d");
        g.globalCompositeOperation = "destination-in";
        g.drawImage(mask, 0, 0, w, h);
        g.globalCompositeOperation = "destination-over";
        g.fillStyle = "white";
        g.fillRect(0, 0, w, h);
        s.src = img.toDataURL("image/jpeg", 0.96);
      }
    }
  }
  if (!s.video && points) {
    s.pts = points.filter((_, j) => j % 4 === 0);
    s.motion = { frames: [points], step: 1, duration: 0, x: 0, y: 0, z: 100 };
    s.auto = true;
  } else if (!s.video) s.warning = "未找到完整轮廓，沿用手动路径";
}
const tiny = $("tiny").parentElement;
tiny.firstChild.textContent = "轮廓字幕";
$("word").parentElement.after(tiny);
$("upload").insertAdjacentHTML(
  "afterend",
  '<p id="typeHelp">选一张替换当前镜头，选多张自动排成一组。大字和字幕可逐镜头修改。</p>',
);
$("instructions").innerHTML =
  '选入照片后自动对齐。视频沿用人体跟踪。黄色边框表示建议检查轮廓。素材只在本机处理。<br><a id="plain" href="aligned-photos.html">只对齐照片，不加文字 ↗</a>';
if (location.protocol === "file:" && $("project").textContent.trim() !== "null")
  $("plain").href =
    "https://alexpeng0807-jpg.github.io/match-cut-editor/aligned-photos.html";
const originalTabs = tabs;
tabs = function () {
  originalTabs();
  Array.from($("tabs").children).forEach((b, i) => {
    const s = p.scenes[i];
    b.title = s.warning || s.kind || s.word;
    b.classList.toggle("warn", !!s.warning);
  });
};
// Keep the connected arc around the crown when sleeves extend under the side titles.
const getPath = refined;
refined = function (s) {
  const pts = getPath(s);
  if (!s.placement || !s.auto || !s.word.trim() || pts.length < 4) return pts;
  const inset = Math.min(365, 9.6 * p.w + 18);
  const safe = ([x, y]) => x >= inset && x <= 960 - inset && y > 10 && y < 530;
  let best = [],
    current = [];
  for (const point of pts) {
    if (safe(point)) {
      current.push(point);
      if (current.length > best.length) best = current;
    } else current = [];
  }
  return best.length >= 6 ? best : pts;
};
const originalSync = sync;
sync = function () {
  originalSync();
  const b = $("tabs").children[sel],
    el = $("tabs");
  if (b)
    el.scrollLeft +=
      b.getBoundingClientRect().left -
      el.getBoundingClientRect().left -
      el.clientWidth / 2 +
      b.clientWidth / 2;
  if (scene().kind === "物品") {
    $("trackStatus").textContent = scene().warning || "已沿物品轮廓排字";
    $("detect").hidden = true;
  } else $("detect").hidden = false;
};
const baseRef = structuredClone(rhythms.ref);
function sequenceFor(n) {
  rhythms.ref = baseRef.slice(0, 5);
  for (let i = 2; i < n; i++) rhythms.ref.push([i, 35], [0, 17]);
  rhythms.ref.push([1, 64]);
  rhythms.even = Array.from({ length: n }, (_, i) => [i, 45]);
}
sequenceFor(p.scenes.length);
const changeRhythm = $("mode").onchange;
$("mode").onchange = (e) => {
  const mode = e.target.value;
  stop();
  seek(0);
  e.target.value = mode;
  changeRhythm(e);
};
const originalReset = $("reset").onclick;
$("reset").onclick = async () => {
  stop();
  seek(0);
  await originalReset();
  sequenceFor(p.scenes.length);
};
async function read(file, limit) {
  if (file.type.startsWith("video/"))
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  const img = await createImageBitmap(file);
  const z = Math.min(1, limit / Math.max(img.width, img.height)),
    buf = canvas(Math.max(1, img.width * z), Math.max(1, img.height * z));
  const g = buf.getContext("2d");
  g.fillStyle = "white";
  g.fillRect(0, 0, buf.width, buf.height);
  g.drawImage(img, 0, 0, buf.width, buf.height);
  img.close();
  return buf.toDataURL("image/jpeg", 0.96);
}
async function replaceFiles(files) {
  if (!files.length || busy || analyzing) return;
  if (files.length > 40) return msg("一次最多选 40 张照片");
  if (files.length > 1 && files.some((f) => f.type.startsWith("video/")))
    return msg("视频请逐镜头替换，照片可以一次多选");
  stop();
  edit(false);
  pickMode(false);
  const batch = files.length > 1,
    first = batch ? 0 : sel,
    prior = { p, media, thumb, sel, idx, t };
  const defaults = baseProject().scenes;
  busy = true;
  document.querySelector("main").inert = document.querySelector(
    "header",
  ).inert = true;
  try {
    const limit = Math.min(
      2400,
      Math.floor(Math.sqrt(54000000 / files.length)),
    );
    media = batch ? [] : media.slice();
    thumb = batch ? [] : thumb.slice();
    const scenes = batch ? [] : p.scenes.slice();
    for (const [j, file] of files.entries()) {
      const i = first + j,
        old = p.scenes[i] || defaults[i % 3];
      msg("正在对齐主体和字幕 · " + (j + 1) + " / " + files.length);
      const s = {
        ...defaults[i % 3],
        word: old.word,
        tiny: old.tiny,
        video: file.type.startsWith("video/"),
        src: await read(file, limit),
      };
      await loadMedia(i, s);
      if (p.autoImport) {
        try {
          await alignShot(i, s);
        } catch (err) {
          console.warn(err);
          s.warning = "自动识别失败，请检查字幕路径";
        }
        if (!s.video) await loadMedia(i, s);
        else if (s.placement) {
          const th = canvas(240, 135),
            g = th.getContext("2d");
          g.scale(0.25, 0.25);
          photo(g, i, s);
          thumb[i] = th.toDataURL("image/jpeg");
        }
      }
      scenes[i] = s;
    }
    p = { ...p, scenes };
    if (batch) {
      sequenceFor(scenes.length);
      if (p.mode === "ab" && scenes.length > 2) p.mode = "ref";
      p.seq = structuredClone(rhythms[p.mode]);
      idx = sel = t = 0;
    }
    chosen = 0;
    lastPart = null;
    undoList.length = redoList.length = 0;
    tabs();
    seek(batch ? 0 : sum(idx));
  } catch (e) {
    console.warn(e);
    p = prior.p;
    media = prior.media;
    thumb = prior.thumb;
    sel = prior.sel;
    idx = prior.idx;
    t = prior.t;
    sequenceFor(p.scenes.length);
    tabs();
    seek(t);
    msg("素材读取失败，已保留原镜头");
    return;
  } finally {
    busy = false;
    document.querySelector("main").inert = document.querySelector(
      "header",
    ).inert = false;
  }
  if (scene().video && p.autoImport) {
    await analyze();
    if (!scene().auto) return;
  } else
    msg(
      p.scenes.filter((s) => s.warning).length
        ? "黄色镜头请检查轮廓"
        : "已换入素材，保留大字和轮廓字幕",
    );
  start();
}
$("file05").onchange = (e) => {
  const files = Array.from(e.target.files);
  e.target.value = "";
  replaceFiles(files);
};
window.ondragover = (e) => e.preventDefault();
window.ondrop = (e) => {
  e.preventDefault();
  replaceFiles(Array.from(e.dataTransfer.files));
};
// Render both original lettering layers through draw() at each exact source frame.
const record = $("exporter").onclick;
$("exporter").onclick = async () => {
  if (
    !window.VideoEncoder ||
    p.seq.some(([i]) => p.scenes[i].auto && !activeTrack(p.scenes[i], i))
  )
    return record();
  stop();
  edit(false);
  pickMode(false);
  setAdjust(false);
  busy = true;
  document.querySelector("main").inert = document.querySelector(
    "header",
  ).inert = true;
  try {
    const { Output, Mp4OutputFormat, BufferTarget, CanvasSource } = Mediabunny;
    const output = new Output({
      format: new Mp4OutputFormat(),
      target: new BufferTarget(),
    });
    const source = new CanvasSource(can, { codec: "avc", bitrate: 12000000 });
    output.addVideoTrack(source, { frameRate: 30 });
    await output.start();
    const signal = new AbortController().signal;
    for (let f = 0; f < len(); f++) {
      if (f % 20 === 0)
        msg("正在导出 · " + Math.round((100 * f) / len()) + "%");
      if (f === 0 || f === sum(idx + 1) || scene().video || styleOf().flow) {
        seek(f);
        if (scene().video) {
          const v = media[sel];
          await seekSample(v, v.currentTime, signal);
          draw();
        }
      }
      await source.add(f / 30, 1 / 30);
    }
    await output.finalize();
    download(
      new Blob([output.target.buffer], { type: "video/mp4" }),
      document.title.split(" · ")[0] + ".mp4",
    );
  } catch (e) {
    console.warn(e);
    unlock();
    return record();
  } finally {
    if (!running) unlock();
  }
};
return function alignedFrameMask(g, a, i, s) {
  g.clearRect(0, 0, 960, 540);
  fullFrame(g, i, s);
  const data = g.getImageData(0, 0, a.width, a.height).data;
  const values = Float32Array.from(
    { length: a.width * a.height },
    (_, i) => data[i * 4 + 3] / 255,
  );
  return {
    confidenceMasks: [
      { width: a.width, height: a.height, getAsFloat32Array: () => values },
    ],
    close() {},
  };
};
