let sequence = [],
  original = false,
  live = -1;
const guides = $("guides");
async function examples() {
  const sheet = new Image();
  sheet.src = "__SCENES__";
  await sheet.decode();
  const c = document.createElement("canvas");
  c.width = sheet.width;
  c.height = sheet.height / 3;
  // Pre-calibrated demo only. The cushion in the third shot hides the face.
  return [
    [0, 0, 965, 452, 301, 516, 302],
    [0, 0, 965, 446, 261, 508, 259],
    [0, 0, 965, 437, 275, 497, 275],
  ].map(([left, top, width, ...points], i) => {
    const height = (width * c.height) / c.width;
    c.getContext("2d").drawImage(
      sheet,
      left,
      i * c.height + top,
      width,
      height,
      0,
      0,
      c.width,
      c.height,
    );
    return {
      url: c.toDataURL("image/jpeg", 0.96),
      eyes: points.map(
        (v, j) => ((v - (j % 2 ? top : left)) * c.width) / width,
      ),
      confirmed: true,
      example: true,
    };
  });
}
function timing() {
  const n = photos.length;
  const tall =
    $("ratio").value === "auto"
      ? photos.filter((p) => p.img.height > p.img.width).length > n / 2
      : $("ratio").value === "tall";
  guides.width = view.width = tall ? 1080 : 1920;
  guides.height = view.height = tall ? 1920 : 1080;
  const mode = $("mode").value;
  // Preserve A-B-A-B-A in the reference, including its 5/4/6 frame burst.
  let shots = [];
  if (mode === "ref") {
    shots = [
      [0, 98],
      [1, 5],
      [0, 4],
      [1, 6],
      [0, 22],
    ];
    for (let i = 2; i < n; i++) shots.push([i, 35], [0, 17]);
    shots.push([1, 64]);
  } else if (mode === "even") {
    photos.forEach((_, i) => shots.push([i, 18]));
  } else {
    shots = [
      [0, 24],
      [1, 5],
      [0, 4],
      [1, 6],
      [0, 16],
    ];
    for (let i = 2; i < n; i++) shots.push([i, 16], [i - 1, 5], [i, 6]);
    shots.push([0, 5], [1, 19]);
  }
  sequence = shots.map(([i]) => i);
  cuts = [0];
  for (const [, duration] of shots) cuts.push(cuts.at(-1) + duration);
  $("seek").max = cuts.at(-1) - 1;
  $("size").nextElementSibling.value = $("size").value + "%";
  live = -1;
  draw(Math.min(frame, cuts.at(-1) - 1));
}
// A second pass over a level close-up estimates how much of the face is
// foreshortened. Blend the face dimensions to avoid enlarging turned heads.
function calibrate(p) {
  p.factor = 1;
  if (!p.auto) return;
  const [x, y, u, v] = p.eyes;
  const crop = document.createElement("canvas");
  crop.width = crop.height = 512;
  const g = crop.getContext("2d"),
    scale = 98 / Math.hypot(u - x, v - y);
  g.translate(256, 210);
  g.rotate(-Math.atan2(v - y, u - x));
  g.scale(scale, scale);
  g.drawImage(p.img, -(x + u) / 2, -(y + v) / 2);
  let faces;
  try {
    faces = faceModel.detect(crop).faceLandmarks;
  } catch {
    return;
  }
  const near = faces.find(
    (l) =>
      Math.hypot(
        (l[468].x + l[473].x) * 256 - 256,
        (l[468].y + l[473].y) * 256 - 210,
      ) < 40,
  );
  if (!near) return;
  const span = (i, j) =>
    512 * Math.hypot(near[i].x - near[j].x, near[i].y - near[j].y);
  const ratio = (0.55 * span(10, 152)) / 240 + (0.45 * span(234, 454)) / 204;
  p.factor = Math.max(0.76, Math.min(1.26, 1 / ratio));
}
// Extend the edge pixels of this same transformed photo under the frame.
// The outside is defocused, with a gradual fade into the sharp foreground.
function extend(img, x, y, ax, ay, scale, angle) {
  const w = view.width,
    h = view.height;
  const edge = document.createElement("canvas");
  edge.width = w / 6 + 64;
  edge.height = h / 6 + 64;
  const g = edge.getContext("2d");
  g.translate(ax / 6 + 32, ay / 6 + 32);
  g.rotate(angle);
  g.scale(scale / 6, scale / 6);
  g.translate(-x, -y);
  const extra = (w + h + 600) / scale;
  const parts = (n) => [
    [0, 2, -extra, extra],
    [0, n, 0, n],
    [n - 2, 2, n, extra],
  ];
  for (const [a, sw, dx, dw] of parts(img.width))
    for (const [b, sh, dy, dh] of parts(img.height))
      g.drawImage(img, a, b, sw, sh, dx, dy, dw, dh);
  const blur = document.createElement("canvas");
  blur.width = w / 6;
  blur.height = h / 6;
  const bg = blur.getContext("2d");
  bg.filter = "blur(9px)";
  bg.drawImage(edge, -32, -32);
  ctx.drawImage(blur, 0, 0, w, h);
}
const layer = document.createElement("canvas");
function feather(img, x, y, ax, ay, scale, angle, fadePixels) {
  layer.width = view.width;
  layer.height = view.height;
  const g = layer.getContext("2d");
  g.translate(ax, ay);
  g.rotate(angle);
  g.scale(scale, scale);
  g.translate(-x, -y);
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = "destination-in";
  for (const [w, h] of [
    [img.width, 0],
    [0, img.height],
  ]) {
    const fade = Math.min(0.2, fadePixels / scale / (w + h));
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "transparent");
    grad.addColorStop(fade, "black");
    grad.addColorStop(1 - fade, "black");
    grad.addColorStop(1, "transparent");
    g.fillStyle = grad;
    g.fillRect(0, 0, img.width, img.height);
  }
  ctx.drawImage(layer, 0, 0);
}

function placement(p) {
  if (p.box) {
    const [l, t, r, b] = p.box,
      gap =
        (Math.min(view.width, view.height) * 0.76 * Number($("size").value)) /
        100;
    return {
      x: (l + r) / 2,
      y: (t + b) / 2,
      angle: 0,
      scale: gap / Math.max(r - l, b - t),
      gap,
    };
  }
  const [x, y, u, v] = p.eyes;
  const gap =
    (view.height *
      (p.manual ? 1 : p.example ? 1.24 : (p.factor ?? 1)) *
      0.111 *
      Number($("size").value)) /
    100;
  return {
    x: (x + u) / 2,
    y: (y + v) / 2,
    angle: -Math.atan2(v - y, u - x),
    scale: gap / Math.hypot(u - x, v - y),
    gap,
  };
}
function paint(p) {
  const w = view.width,
    h = view.height,
    { img } = p;
  const ax = w / 2,
    ay = p.box ? h / 2 : h * (h > w ? 0.385 : 0.46);
  const { x, y, angle, scale, gap } = placement(p);
  // Only fill behind the picture when an inverse-mapped corner is outside it.
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const uncovered = [
    [0, 0],
    [w, 0],
    [0, h],
    [w, h],
  ].some(([a, b]) => {
    const i = x + ((a - ax) * cos + (b - ay) * sin) / scale,
      j = y + ((b - ay) * cos - (a - ax) * sin) / scale;
    return i < 1 || i > img.width - 1 || j < 1 || j > img.height - 1;
  });
  ctx.fillStyle = "#191924";
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.imageSmoothingQuality = "high";
  if (original || (!p.auto && !p.manual && !p.example)) {
    const z = Math.min(w / img.width, h / img.height);
    ctx.drawImage(
      img,
      (w - img.width * z) / 2,
      (h - img.height * z) / 2,
      img.width * z,
      img.height * z,
    );
  } else if (p.matte && !p.manual) {
    layer.width = w;
    layer.height = h;
    const g = layer.getContext("2d");
    g.translate(ax, ay);
    g.scale(scale, scale);
    g.drawImage(img, -x, -y);
    g.globalCompositeOperation = "destination-in";
    g.drawImage(p.matte, -x, -y, img.width, img.height);
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(layer, 0, 0);
  } else if (uncovered) {
    extend(img, x, y, ax, ay, scale, angle);
    feather(img, x, y, ax, ay, scale, angle, p.box ? 28 : 150);
  } else {
    ctx.translate(ax, ay);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.drawImage(img, -x, -y);
  }
  ctx.restore();
  guides.hidden =
    !$("show").checked || original || (!p.auto && !p.manual && !p.example);
  if (!guides.hidden) {
    const g = guides.getContext("2d");
    g.clearRect(0, 0, w, h);
    g.beginPath();
    g.moveTo(0, ay);
    g.lineTo(w, ay);
    for (const a of [ax - gap / 2, ax + gap / 2]) {
      g.moveTo(a, ay - 48);
      g.lineTo(a, ay + 48);
    }
    g.lineWidth = 6;
    g.strokeStyle = "#20152ebb";
    g.stroke();
    g.lineWidth = 3;
    g.strokeStyle = "#ffed27";
    g.stroke();
  }
}
function draw(f) {
  frame = f;
  const k = cuts.findIndex((x) => x > f) - 1;
  const i = sequence[k];
  if (live !== i || !raf) {
    paint(photos[i]);
    live = i;
    Array.from($("strip").children).forEach((el, j) =>
      el.classList.toggle("live", i === j),
    );
  }
  $("seek").value = f;
  $("clock").textContent =
    (f / fps).toFixed(2) + " / " + (cuts.at(-1) / fps).toFixed(2) + " s";
  $("raw").setAttribute("aria-pressed", String(original));
  $("aligned").setAttribute("aria-pressed", String(!original));
}
for (const id of ["raw", "aligned"])
  $(id).onclick = () => {
    original = id === "raw";
    live = -1;
    draw(frame);
  };
