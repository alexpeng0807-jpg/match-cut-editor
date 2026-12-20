// U²-Net small, shared between imports. The WASM and weights stay in the saved project.
let subjectModel;
async function loadSubjectModel() {
  if (subjectModel) return subjectModel;
  const [script, wasm, weights] = await Promise.all(
    __SUBJECT_ASSETS__.map(async (s, i) => {
      const bytes = new Uint8Array(
        await new Response(
          new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))])
            .stream()
            .pipeThrough(new DecompressionStream("gzip")),
        ).arrayBuffer(),
      );
      return i === 2
        ? bytes
        : URL.createObjectURL(
            new Blob([bytes], {
              type: i ? "application/wasm" : "text/javascript",
            }),
          );
    }),
  );
  try {
    if (!window.ort)
      await new Promise((resolve, reject) => {
        let el = document.createElement("script");
        el.onload = resolve;
        el.onerror = reject;
        el.src = script;
        document.head.append(el);
      });
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = { "ort-wasm-simd.wasm": wasm };
    subjectModel = await ort.InferenceSession.create(weights, {
      executionProviders: ["wasm"],
    });
    return subjectModel;
  } finally {
    URL.revokeObjectURL(script);
    URL.revokeObjectURL(wasm);
  }
}
// Discard detached labels and background fragments. Use the largest connected foreground.
function mainRegion(prob, n) {
  const labels = new Int32Array(prob.length),
    queue = new Int32Array(prob.length);
  let best,
    second = 0,
    id = 0;
  for (let k = 0; k < prob.length; k++) {
    if (labels[k] || prob[k] < 0.45) continue;
    let l = n,
      t = prob.length / n,
      r = 0,
      b = 0,
      count = 1;
    queue[0] = k;
    labels[k] = ++id;
    for (let i = 0; i < count; i++) {
      const a = queue[i],
        x = a % n,
        y = Math.floor(a / n);
      l = Math.min(l, x);
      t = Math.min(t, y);
      r = Math.max(r, x);
      b = Math.max(b, y);
      for (const j of [a - 1, a + 1, a - n, a + n]) {
        if (
          j < 0 ||
          j >= prob.length ||
          labels[j] ||
          prob[j] < 0.45 ||
          Math.abs((j % n) - x) > 1
        )
          continue;
        labels[j] = id;
        queue[count++] = j;
      }
    }
    if (!best || count > best.count) {
      second = best?.count || 0;
      best = { l, t, r, b, count, id };
    } else second = Math.max(count, second);
  }
  if (
    !best ||
    best.count < prob.length * 0.006 ||
    best.count > prob.length * 0.96
  )
    return null;
  return { ...best, labels, multiple: second > best.count * 0.32 };
}
async function locateObject(img) {
  const model = await loadSubjectModel(),
    n = 320,
    m = n * n;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d");
  g.drawImage(img, 0, 0, n, n);
  const pixels = g.getImageData(0, 0, n, n),
    rgba = pixels.data,
    input = new Float32Array(m * 3);
  let min = 255,
    max = 0;
  for (let i = 0; i < m; i++) {
    const r = rgba[4 * i],
      g = rgba[4 * i + 1],
      b = rgba[4 * i + 2];
    min = Math.min(min, r, g, b);
    max = Math.max(max, r, g, b);

    input[i] = (r / 255 - 0.485) / 0.229;
    input[i + m] = (g / 255 - 0.456) / 0.224;
    input[i + 2 * m] = (b / 255 - 0.406) / 0.225;
  }
  if (max - min < 12) return null;
  const name = model.outputNames[0];
  const prob = (
    await model.run(
      { [model.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, n, n]) },
      [name],
    )
  )[name].data;
  const best = mainRegion(prob, n);
  if (!best) return null;
  const { l, t, r, b, labels, id, multiple } = best;
  const box = [
    (l * img.width) / n,
    (t * img.height) / n,
    ((r + 1) * img.width) / n,
    ((b + 1) * img.height) / n,
  ];
  let mask;
  let brightBackground = 0;
  for (let i = 0; i < m; i++)
    if (
      labels[i] !== id &&
      Math.min(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) > 224
    )
      brightBackground++;
  if (brightBackground > (m - best.count) * 0.74 && !multiple) {
    // Isolate products on light backdrops without bringing along text outside the subject.
    for (let i = 0; i < m; i++) {
      const near =
        labels[i] === id ||
        (!labels[i] &&
          [i - 1, i + 1, i - n, i + n].some((j) => labels[j] === id));
      rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = 255;
      rgba[4 * i + 3] = near ? 255 * Math.min(1, prob[i] * 1.3) : 0;
    }
    g.putImageData(pixels, 0, 0);
    mask = c.toDataURL();
  }
  return {
    region: best,
    box,
    mask,
    reason: multiple
      ? "多个主体，已选最大轮廓"
      : l < 2 || t < 2 || r >= n - 2 || b >= n - 2
        ? "主体靠近边缘"
        : "",
  };
}
async function identify(group) {
  for (const p of group)
    Object.assign(p, {
      auto: false,
      manual: false,
      confirmed: false,
      box: null,
      mask: null,
      baseBox: null,
      matte: null,
      example: false,
    });
  await analyze(group);
  for (const [i, p] of group.entries()) {
    if (p.auto) {
      calibrate(p);
      continue;
    }
    msg("正在识别主体 · " + (i + 1) + " / " + group.length);
    await new Promise((r) => setTimeout(r, 0));
    try {
      const result = await locateObject(p.img);
      if (result) Object.assign(p, result, { auto: true, baseBox: result.box });
      else p.reason = "未找到清晰主体";
    } catch (e) {
      console.warn(e);
      p.reason = "主体识别失败";
    }
  }
  await prepareMasks(group);
}
async function prepareMasks(group) {
  for (const p of group)
    if (p.mask) {
      p.matte = new Image();
      p.matte.src = p.mask;
      await p.matte.decode();
    }
}
