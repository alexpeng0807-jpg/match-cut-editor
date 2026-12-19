// Local MediaPipe Face Landmarker. Keep images and inference in this document.
let faceModel;
async function loadFaceModel() {
  if (faceModel) return faceModel;
  const assets = __FACE_ASSETS__;
  const [url, wasmLoaderPath, wasmBinaryPath, modelAssetBuffer] =
    await Promise.all(
      assets.map(async (encoded, i) => {
        const raw = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
        const stream = new Blob([raw])
          .stream()
          .pipeThrough(new DecompressionStream("gzip"));
        const bytes = await new Response(stream).arrayBuffer();
        return i === 3
          ? new Uint8Array(bytes)
          : URL.createObjectURL(
              new Blob([bytes], {
                type: i === 2 ? "application/wasm" : "text/javascript",
              }),
            );
      }),
    );
  const { FaceLandmarker } = await import(url);
  faceModel = await FaceLandmarker.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    {
      baseOptions: { modelAssetBuffer, delegate: "CPU" },
      runningMode: "IMAGE",
      numFaces: 5,
    },
  );
  return faceModel;
}
function locateEyes(img) {
  const w = img.width,
    h = img.height;
  const c = document.createElement("canvas");
  c.width = c.height = 720;
  const g = c.getContext("2d");
  // Full image, padded close-up, then upper and central crops for distant faces.
  const attempts = [[img, 1, 0, 0]];
  for (const [zoom, cx, cy] of [
    [0.6, 0.5, 0.62],
    [2.4, 0.5, 0.3],
    [4, 0.5, 0.26],
    [2.4, 0.5, 0.58],
  ]) {
    const s = (720 * zoom) / Math.max(w, h);
    attempts.push([c, s, 360 - w * cx * s, 360 - h * cy * s]);
  }
  const choices = [];
  // Check both sides even after detecting one face in the full frame.
  const sides =
    w > h
      ? [0.25, 0.75].map((cx) => {
          const s = 1440 / w;
          return [c, s, 360 - w * cx * s, 360 - h * 0.42 * s];
        })
      : [];
  for (const attempt of [...attempts, ...sides]) {
    if (choices.length && !sides.includes(attempt)) continue;
    const [input, s, x, y] = attempt;
    if (input === c) {
      g.fillStyle = "#888";
      g.fillRect(0, 0, 720, 720);
      g.drawImage(img, x, y, w * s, h * s);
    }
    const faces = faceModel.detect(input).faceLandmarks;

    for (const f of faces) {
      const point = (i) => [
        (f[i].x * input.width - x) / s,
        (f[i].y * input.height - y) / s,
      ];
      const [a, b] = point(468),
        [u, v] = point(473);
      const gap = Math.hypot(u - a, v - b);
      if (
        !(
          a >= 0 &&
          u < w &&
          b >= 0 &&
          b < h &&
          v >= 0 &&
          v < h &&
          u - a > 6 &&
          gap < w * 0.86
        )
      )
        continue;
      const distance = (i, j) => {
        let [l, t] = point(i),
          [r, b] = point(j);
        return Math.hypot(l - r, t - b);
      };
      const ratio = distance(33, 133) / distance(362, 263);
      const nose = point(1);
      const offset = Math.abs(
        ((nose[0] - a) * (u - a) + (nose[1] - b) * (v - b)) / (gap * gap) - 0.5,
      );
      let reason = "";
      if (ratio < 0.58 || ratio > 1.72 || offset > 0.39) reason = "侧脸";
      else if (Math.min(distance(159, 145), distance(386, 374)) / gap < 0.065)
        reason = "眼睛可能被遮挡";
      else if (gap < 24 || gap < w * 0.04) reason = "人脸较小";
      else if (Math.abs(v - b) > 0.65 * gap) reason = "倾角较大";
      else if (sides.includes(attempt)) reason = "仅在局部检测到人脸";
      const same = choices.some(
        ({ eyes: [l, t, r, d], gap: size }) =>
          Math.hypot(l + r - a - u, t + d - b - v) < Math.max(gap, size),
      );
      if (!same) choices.push({ eyes: [a, b, u, v], gap, reason });
    }
  }
  if (choices.length) {
    const best = choices.sort((a, b) => b.gap - a.gap)[0];
    return {
      eyes: best.eyes,
      reason: choices.length > 1 ? "多人，已选最大脸" : best.reason,
    };
  }
  return { reason: "未定位双眼" };
}
async function analyze(group) {
  msg("正在启动本地人脸识别…");
  await new Promise((resolve) => setTimeout(resolve, 30));
  try {
    await loadFaceModel();
  } catch (err) {
    console.warn(err);
    for (const p of group) p.reason = "模型加载失败";
    return;
  }
  for (const [i, p] of group.entries()) {
    msg("正在对齐双眼 · " + (i + 1) + " / " + group.length);
    await new Promise((resolve) => setTimeout(resolve, 0));
    try {
      const { eyes, reason } = locateEyes(p.img);
      p.reason = reason;
      if (eyes) {
        p.eyes = p.base = eyes;
        p.auto = true;
        p.manual = false;
        p.confirmed = false;
      }
    } catch (err) {
      console.warn(err);
      p.reason = "识别失败";
    }
  }
}
