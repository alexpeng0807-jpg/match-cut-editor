const template = "<!doctype html>" + document.documentElement.outerHTML;
const $ = (id) => document.getElementById(id),
  can = $("screen05"),
  c = can.getContext("2d"),
  sheet = new Image(),
  icons = {
    scan: "M3 8V3H8 M16 3H21V8 M3 16V21H8 M16 21H21V16 M6 18Q12 11 18 18 M15 9A3 3 0 1 1 9 9A3 3 0 1 1 15 9",
    save: "M4 3H16L21 8V21H3V3Z M8 3V10H16V3 M7 21V14H17V21",
    down: "M12 3V15M7 10L12 15L17 10M3 15V21H21V15",
    upload: "M12 16V3M7 8L12 3L17 8M3 15V21H21V15",
    prev: "M5 5V19M19 5L8 12L19 19Z",
    next: "M19 5V19M5 5L16 12L5 19Z",
    play: "M6 4L20 12L6 20Z",
    pause: "M8 5V19 M16 5V19",
    loop: "M3 10V6H20L16 2M21 14V18H4L8 22",
    full: "M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15",
    reset: "M3 4V10H9M3 10A9 9 0 1 1 5 18",
    path: "M3 19Q4 4 19 4M2 17H6V21H2ZM17 2H21V6H17Z",
  };
const icon = (k) =>
  '<svg viewBox="0 0 24 24"><path d="' + icons[k] + '"/></svg>';
document
  .querySelectorAll("[data-icon]")
  .forEach((b) => (b.innerHTML = icon(b.dataset.icon) + b.innerHTML));
const solo = document.documentElement.dataset.effect === "follow";
if (solo) {
  $("timing").textContent = "镜头时长";
  $("instructions").textContent =
    "导入视频后，拖动黄色手柄或按 I / O 选区间，点选人物跟踪。空格播放，方向键逐帧移动。素材仅在本机处理，导出无声视频。";
  for (const id of ["mode", "tabs", "typePanel", "prev", "next", "index05"])
    $(id).hidden = true;
  $("word").parentElement.hidden = true;
  $("tiny").placeholder = "输入沿轮廓排列的文字";
}
if (location.protocol === "file:" && $("project").textContent.trim() !== "null")
  document.querySelector(".home").href =
    "https://alexpeng0807-jpg.github.io/match-cut-editor/";
const rhythms = {
  solo: [[0, 150]],
  ref: [
    [0, 98],
    [1, 5],
    [0, 4],
    [1, 6],
    [0, 22],
    [2, 35],
    [0, 17],
    [1, 64],
  ],
  even: [
    [0, 45],
    [1, 45],
    [2, 45],
  ],
  ab: [
    [0, 24],
    [1, 24],
    [0, 12],
    [1, 12],
  ],
};
const initial = () =>
  solo
    ? {
        ...baseProject(),
        mode: "solo",
        autoImport: false,
        seq: structuredClone(rhythms.solo),
        size: 32,
        gap: 8,
        flow: 80,
        scenes: [
          {
            word: "",
            tiny: "跟着节奏走 ✦ ",
            x: 0,
            y: 0,
            z: 100,
            pts: [
              [190, 550],
              [212, 445],
              [257, 354],
              [365, 313],
              [340, 254],
              [318, 202],
              [338, 114],
              [391, 61],
              [473, 45],
              [560, 66],
              [598, 119],
              [619, 208],
              [585, 298],
              [681, 346],
              [714, 433],
              [743, 550],
            ],
          },
        ],
      }
    : baseProject();
const baseProject = () => ({
  flow: 0,
  mode: "ref",
  seq: structuredClone(rhythms.ref),
  ink: "#ff52d9",
  sticker: true,
  white: "#ffffff",
  font: "sans-serif",
  w: 31,
  h: 97,
  weight: 5,
  size: 15,
  gap: 4,
  distance: 8,
  hat: false,
  autoImport: true,
  show: true,
  scenes: ["看书", "游戏", "躺了"].map((word, i) => ({
    word,
    tiny: "",
    x: 0,
    y: 0,
    z: 100,
    pts:
      i === 2
        ? [
            [224, 550],
            [273, 425],
            [308, 375],
            [315, 268],
            [305, 172],
            [464, 183],
            [620, 172],
            [613, 270],
            [624, 380],
            [667, 439],
            [696, 550],
          ]
        : [
            [247, 550],
            [267, 414],
            [321, 370],
            [400, 331],
            [377, 218],
            [403, 152],
            [480, 124],
            [564, 154],
            [590, 219],
            [563, 331],
            [647, 382],
            [682, 422],
            [699, 550],
          ],
  })),
});
let p = JSON.parse($("project").textContent) || initial(),
  media = [],
  thumb = [],
  t = 0,
  idx = 0,
  sel = 0,
  running = false,
  editing = false,
  busy = false,
  last,
  drag = -1,
  timer;
const scene = () => p.scenes[sel],
  sum = (n) => p.seq.slice(0, n).reduce((a, b) => a + b[1], 0),
  len = () => sum(p.seq.length),
  sec = (f) => (f / 30).toFixed(2);
function msg(s) {
  clearTimeout(timer);
  $("notice").hidden = false;
  $("notice").textContent = s;
  timer = setTimeout(() => ($("notice").hidden = true), 3000);
}
function photo(ctx, i, s = p.scenes[i]) {
  const m = media[i],
    a = m || sheet,
    W = a.videoWidth || a.naturalWidth,
    H = m ? a.videoHeight || a.naturalHeight : sheet.height / (solo ? 1 : 3),
    k = (Math.max(960 / W, 540 / H) * s.z) / 100;
  ctx.drawImage(
    a,
    0,
    m ? 0 : i * H,
    W,
    H,
    480 - (W * k) / 2 + s.x,
    270 - (H * k) / 2 + s.y,
    W * k,
    H * k,
  );
}
function path(pts) {
  if (!pts.length) return [];
  let arr = [pts[0]],
    d = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    let a = pts[i - 1] || pts[i],
      b = pts[i],
      e = pts[i + 1],
      f = pts[i + 2] || e;
    const steps = pts.length > 30 ? 16 : 80;
    for (let j = 1; j <= steps; j++) {
      let u = j / steps,
        q = b.map(
          (v, k) =>
            v +
            0.5 *
              u *
              (e[k] -
                a[k] +
                u *
                  (2 * a[k] -
                    5 * v +
                    4 * e[k] -
                    f[k] +
                    u * (3 * (v - e[k]) + f[k] - a[k]))),
        ),
        r = arr.at(-1);
      d += Math.hypot(q[0] - r[0], q[1] - r[1]);
      q[2] = d;
      arr.push(q);
    }
  }
  return arr;
}
function draw() {
  showFrame();
  let s = scene();
  c.setTransform(2, 0, 0, 2, 0, 0);
  c.fillStyle = "#111";
  c.fillRect(0, 0, 960, 540);
  photo(c, sel);
  let letters = Array.from(s.word.trim()),
    n = Math.ceil(letters.length / 2);
  c.font = "900 300px " + p.font;
  c.fillStyle = c.strokeStyle = p.ink;
  c.lineJoin = "round";
  c.lineWidth = p.weight;
  [letters.slice(0, n), letters.slice(n)].forEach((group, i) =>
    group.forEach((ch, j) => {
      let m = c.measureText(ch),
        a = m.actualBoundingBoxAscent,
        b = m.actualBoundingBoxDescent,
        l = m.actualBoundingBoxLeft,
        r = m.actualBoundingBoxRight;
      if (!a && !b) return;
      c.save();
      c.translate(
        i ? 960 - p.w * 4.8 : p.w * 4.8,
        (540 * (j + 0.5)) / group.length,
      );
      const edge = p.sticker ? 20 : 0;
      if (p.sticker) c.translate(i ? -6 : 6, 0);
      c.scale(
        (p.w * 9.6) / (l + r + p.weight + edge),
        (p.h * 5.4) / group.length / (a + b + p.weight + edge),
      );
      let x = (l - r) / 2,
        y = (a - b) / 2;
      if (p.sticker) {
        for (const [width, color] of [
          [20, "#56ff36"],
          [11, "#19121d"],
        ]) {
          c.lineWidth = p.weight + width;
          c.strokeStyle = color;
          c.strokeText(ch, x, y);
        }
        c.strokeStyle = p.ink;
        c.lineWidth = p.weight || 1;
      }
      c.fillText(ch, x, y);
      if (p.weight) c.strokeText(ch, x, y);
      c.restore();
    }),
  );
  const style = styleOf(),
    line = path(picking ? [] : refined(s)),
    chars = Array.from(s.parts ? style.tiny : s.tiny || s.word);
  if (style.show && chars.length) {
    c.font =
      (style.heavy === false ? "400 " : "bold ") +
      style.size +
      "px " +
      (style.face || "sans-serif");
    c.fillStyle = style.white;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.shadowColor = "#0006";
    c.shadowBlur = 4;
    // Offset a full phrase, keeping the same letter spacing at the loop seam.
    const pitch = style.size + style.gap * 0.25,
      span = pitch * chars.length + style.gap * 0.75;
    const origin =
      activeTrack(s) && motionOf(s).arms && line.length
        ? line[(line.length - 1) / 2][2]
        : 0;
    let j = 0,
      at =
        ((((((t - (selectedPart()?.a ?? 0)) / 30) * style.flow + origin) %
          span) +
          span) %
          span) -
        span;
    while (at < 0) {
      j++;
      at += j % chars.length ? pitch : style.size + style.gap;
    }
    const placed = [];
    for (let i = 1; i < line.length; i++) {
      let [x, y, d] = line[i];
      if (d < at) continue;
      let prev = line[Math.max(0, i - (origin ? 19 : 5))],
        next = line[Math.min(line.length - 1, i + (origin ? 19 : 5))];
      c.save();
      // Fade collisions at narrow bends without moving the remaining letters.
      if (origin) {
        for (const [a, b] of placed) {
          const distance = Math.hypot(a - x, b - y) / style.size;
          c.globalAlpha = Math.min(
            c.globalAlpha,
            Math.max(0, (distance - 0.8) * 5),
          );
        }
        if (c.globalAlpha > 0.45) placed.push([x, y]);
      }
      c.translate(x, y);
      c.rotate(Math.atan2(next[1] - prev[1], next[0] - prev[0]));
      if (solo && style.outlined !== false) {
        c.strokeStyle = style.edgeColor || "#150f33";
        c.lineWidth = style.size * 0.14;
        c.strokeText(chars[j % chars.length], 0, 0);
      }
      c.fillText(chars[j % chars.length], 0, 0);
      c.restore();
      j++;
      at += style.size + (j % chars.length ? style.gap * 0.25 : style.gap);
    }
    c.textAlign = "start";
    c.textBaseline = "alphabetic";
    c.shadowBlur = 0;
  }
  if (editing) {
    c.strokeStyle = "#663aff";
    c.lineWidth = 2;
    c.beginPath();
    line.forEach(([x, y]) => c.lineTo(x, y));
    c.stroke();
    for (let [x, y] of s.pts) {
      c.beginPath();
      c.arc(x, Math.min(y, 534), 6, 0, 7);
      c.fillStyle = "white";
      c.fill();
      c.stroke();
    }
  }
  drawGuide(line);
  if (adjusting && line.length) showHandles();
  $("now").textContent = sec(t) + "s";
  $("needle").style.left = (100 * t) / len() + "%";
}
const ranges = [
  ["offset", "z", "缩放", 100, 240, "%"],
  ["offset", "x", "水平", -480, 480, ""],
  ["offset", "y", "垂直", -270, 270, ""],
  ["big", "w", "宽度", 10, 48, "%"],
  ["big", "h", "高度", 30, 105, "%"],
  ["big", "weight", "加粗", 0, 18, ""],
  ["fine", "distance", "边距", 0, 42, "px"],
  ["fine", "size", "字号", 8, 38, "px"],
  ["fine", "flow", "滚动速度", -180, 180, ""],
  ["fine", "gap", "间距", 0, 24, "px"],
];
for (let [box, id, title, min, max, unit] of ranges) {
  $(box).insertAdjacentHTML(
    "beforeend",
    "<label>" +
      title +
      '<input type="range" id="' +
      id +
      '" min="' +
      min +
      '" max="' +
      max +
      '"><output id="o' +
      id +
      '"></output></label>',
  );
  $(id).oninput = () => {
    if (box === "offset" || scene().parts) stop();
    (box === "offset" ? scene() : box === "fine" ? styleOf() : p)[id] =
      +$(id).value;
    $("o" + id).value = $(id).value + unit;
    if (box === "offset") updateTrackUI();
    draw();
  };
}
$("style05").onclick = () => {
  p.sticker = !p.sticker;
  if (p.ink === (p.sticker ? "#bb0085" : "#ff52d9"))
    p.ink = p.sticker ? "#ff52d9" : "#bb0085";
  sync();
  draw();
};
function sync() {
  renderRail();
  updateTrackUI();
  syncText();
  $("autoImport").checked = p.autoImport;
  $("style05").setAttribute("aria-pressed", String(p.sticker));
  for (let [box, id, , , , unit] of ranges) {
    if (box === "fine") continue;
    $(id).value = (box === "offset" ? scene() : p)[id];
    $("o" + id).value = $(id).value + unit;
  }
  for (let k of ["font", "ink", "mode"]) $(k).value = p[k];
  $("word").value = scene().word;
  $("index05").textContent = "第 " + (idx + 1) + " 段";
  $("duration").value = +sec(p.seq[idx][1]);
  $("duration").readOnly = !!scene().parts;
  Array.from($("tabs").children).forEach((b, i) =>
    b.classList.toggle("active", i === sel),
  );
  document
    .querySelectorAll(".clip")
    .forEach((b, i) => b.classList.toggle("on", i === idx));
}
function timeline() {
  $("total").textContent = sec(len()) + "s";
  $("ticks").replaceChildren();
  for (let i = 0; i <= 5; i++) {
    let a = document.createElement("span");
    a.textContent = +((len() * i) / 150).toFixed(2) + "s";
    $("ticks").append(a);
  }
  $("track").replaceChildren();
  p.seq.forEach(([k, f], i) => {
    let b = document.createElement("div");
    b.className = "clip";
    b.style.width = (100 * f) / len() + "%";
    b.style.backgroundImage = "url(" + thumb[k] + ")";
    let title = solo
      ? "人体轮廓跟踪"
      : String.fromCharCode(65 + k) + " " + p.scenes[k].word;
    b.title = title + " · " + sec(f) + "s";
    if (f / len() > 0.11) {
      let a = document.createElement("span");
      a.textContent = title;
      b.append(a);
    }
    $("track").append(b);
  });
  let n = document.createElement("div");
  n.id = "needle";
  $("track").append(n);
  sync();
}
function tabs() {
  $("tabs").replaceChildren();
  p.scenes.forEach((s, i) => {
    let b = document.createElement("button"),
      img = new Image();
    img.src = thumb[i];
    b.append(img, String.fromCharCode(65 + i) + " " + s.word);
    b.onclick = () => {
      stop();
      let j = p.seq.findIndex((x) => x[0] === i);
      if (j < 0) {
        msg("双镜交替仅使用 A 和 B，请切换节奏后编辑 C");
        return;
      }
      seek(sum(j));
    };
    $("tabs").append(b);
  });
  timeline();
}
function edit(v) {
  if (refining) finishRefine();
  if (adjusting) setAdjust(false);
  if (picking) pickMode(false);
  editing = v;
  $("edit").classList.toggle("active", v);
  $("edit").innerHTML = icon("path") + (v ? "完成调整" : "编辑轮廓");
  can.style.cursor = v ? "crosshair" : "pointer";
}
let raf;
function stop() {
  cancelAnimationFrame(raf);
  running = false;
  media.forEach((m) => m?.pause?.());
  $("play").innerHTML = icon("play");
}
function seek(v, force = true) {
  if (!running && scene().parts) v = Math.min(len() - 1, Math.floor(v));
  if (Math.floor(v) !== frameNow()) focusPoint = null;
  t = Math.max(0, Math.min(len() - 0.001, v));
  let j = 0;
  while (sum(j + 1) <= t) j++;
  if (j !== idx || sel !== p.seq[j][0]) {
    if (editing || picking || adjusting) edit(false);
    media[sel]?.pause?.();
    idx = j;
    sel = p.seq[j][0];
    sync();
    force = true;
  }
  let m = media[sel];
  if (m?.play && force) {
    let pos = t - sum(idx);
    for (let i = 0; i < idx; i++) if (p.seq[i][0] === sel) pos += p.seq[i][1];
    m.currentTime = (pos / 30) % m.duration;
    m.playbackRate = busy ? 1 : parseFloat($("speed").value);
    if (running) m.play().catch(() => {});
  }
  draw();
}
function tick(ts) {
  if (!running) return;
  let v =
    t +
    Math.max(0, ts - last) * 0.03 * (busy ? 1 : parseFloat($("speed").value));
  last = ts;
  if (v >= len()) {
    if (busy || !$("loop").classList.contains("active")) {
      stop();
      if (busy) rec.stop();
      else seek(len() - 1);
      return;
    }
    seek(v % len());
  } else seek(v, false);
  raf = requestAnimationFrame(tick);
}
function start() {
  cancelAnimationFrame(raf);
  edit(false);
  running = true;
  $("play").innerHTML = icon("pause");
  seek(t >= len() - 1 ? 0 : t);
  last = performance.now();
  raf = requestAnimationFrame(tick);
}
$("play").onclick = () => (running ? stop() : start());
$("prev").onclick = () => {
  stop();
  seek(sum((idx + p.seq.length - 1) % p.seq.length));
};
$("next").onclick = () => {
  stop();
  seek(sum((idx + 1) % p.seq.length));
};
$("loop").onclick = () => $("loop").classList.toggle("active");
$("speed").onchange = () => seek(t);
$("full").onclick = () => can.requestFullscreen?.();
$("mode").onchange = (e) => {
  stop();
  p.mode = e.target.value;
  p.seq = structuredClone(rhythms[p.mode]);
  timeline();
  seek(0);
};
$("duration").onchange = (e) => {
  stop();
  if (scene().parts) {
    $("duration").value = +sec(len());
    return;
  }
  p.seq[idx][1] = Math.round(
    30 * Math.max(0.1, Math.min(60, +e.target.value || 0.1)),
  );
  timeline();
  seek(sum(idx));
};
for (let k of [
  "word",
  "tiny",
  "ink",
  "white",
  "font",
  "show",
  "heavy",
  "outlined",
  "edgeColor",
  "face",
]) {
  $(k).oninput = (e) => {
    stop();
    const local = scene().parts && !["word", "ink", "font"].includes(k);
    const target = local
      ? styleOf()
      : k === "word" || k === "tiny"
        ? scene()
        : p;
    target[k] =
      e.target.type === "checkbox" ? e.target.checked : e.target.value;
    if (local) updateCaption(selectedPart(), chosen);
    if (k === "word") tabs();
    draw();
  };
  $(k).onfocus = stop;
}
$("autoImport").onchange = (e) => (p.autoImport = e.target.checked);
$("hat").onchange = () => {
  stop();
  styleOf().hat = $("hat").checked;
  draw();
  if (!scene().parts && (!activeTrack(scene()) || !motionOf(scene()).arms))
    msg("点击「点选人物锁定」后生效");
};
$("detect").onclick = () => analyze();
$("toggleTrack").onclick = () => {
  stop();
  edit(false);
  scene().auto = !scene().auto;
  if (scene().auto && !activeTrack(scene())) {
    scene().auto = false;
    return analyze();
  }
  sync();
  draw();
};
$("edit").onclick = () => {
  const switched = !editing && scene().auto;
  if (switched) {
    const points = followPoints(scene());
    if (activeTrack(scene()) && points.length)
      scene().pts = points.filter((_, i) => i % 4 === 0);
    scene().auto = false;
    updateTrackUI();
  }
  stop();
  edit(!editing);
  draw();
  if (editing)
    msg(
      switched
        ? "已切为手动，可拖动白点或恢复自动跟踪"
        : "拖动画面上的白点，让小字贴合主体",
    );
};
function scrub(e) {
  let b = $("track").getBoundingClientRect();
  seek(((e.clientX - b.left) / b.width) * len());
}
$("track").onpointerdown = (e) => {
  stop();
  $("track").setPointerCapture(e.pointerId);
  scrub(e);
};
$("track").onpointermove = (e) => {
  if ($("track").hasPointerCapture(e.pointerId)) scrub(e);
};
function xy(e) {
  let b = can.getBoundingClientRect();
  return [
    Math.max(0, Math.min(960, ((e.clientX - b.left) * 960) / b.width)),
    Math.max(0, Math.min(540, ((e.clientY - b.top) * 540) / b.height)),
  ];
}
can.onpointerdown = (e) => {
  if (busy) return;
  if (refining) return startStroke(e);
  if (picking || (!running && partAt(scene()) && !activeTrack(scene()))) {
    const point = xy(e);
    pickMode(false);
    analyze({
      point,
      time: scene().parts ? t / 30 : media[sel]?.currentTime || 0,
    });
    return;
  }
  if (adjusting) {
    const [x, y] = xy(e);
    const d = (h) =>
      Math.hypot(x - h.coords[h.i], y - Math.min(530, h.coords[h.i + 1]));
    selectedHandle = handles
      .slice()
      .sort((a, b) => d(a) - d(b))
      .find((h) => d(h) < 27);
    can.setPointerCapture(e.pointerId);
    return;
  }
  if (!editing) return $("play").click();
  let [x, y] = xy(e);
  drag = scene().pts.findIndex(
    ([a, b]) => Math.hypot(x - a, y - Math.min(b, 534)) < 25,
  );
  can.setPointerCapture(e.pointerId);
};
can.onpointermove = (e) => {
  if (refining && can.hasPointerCapture(e.pointerId)) return moveStroke(e);
  if (adjusting && can.hasPointerCapture(e.pointerId)) moveHandle(xy(e));
  if (editing && drag >= 0 && can.hasPointerCapture(e.pointerId)) {
    scene().pts[drag] = xy(e);
    draw();
  }
};
can.onlostpointercapture = () => {
  stroke = null;
  drag = -1;
};
document.onkeydown = (e) => {
  if (e.key === "Escape" && adjusting) {
    setAdjust(false);
    draw();
  }
  if (e.key === "Escape" && picking) {
    pickMode(false);
    draw();
  }
  if (
    analyzing ||
    busy ||
    /SELECT|TEXTAREA/.test(e.target.tagName) ||
    (e.target.tagName === "INPUT" &&
      !["checkbox", "range"].includes(e.target.type))
  )
    return;
  if (e.target.type === "range" && ["ArrowLeft", "ArrowRight"].includes(e.code))
    return;
  if (scene().parts) {
    if (refining && e.key === "Escape") {
      finishRefine();
      draw();
      return;
    }
    if (refining && (e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
      e.preventDefault();
      $(e.shiftKey ? "redo" : "undo").click();
      return;
    }
    if (refining && ["Delete", "Backspace"].includes(e.key)) {
      e.preventDefault();
      erasePin();
      return;
    }
    if (
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      ["KeyI", "KeyO"].includes(e.code)
    ) {
      e.preventDefault();
      changeEdge(e.code === "KeyI" ? "a" : "b", frameNow());
      return;
    }
  }
  if (e.code === "Space") {
    e.preventDefault();
    $("play").click();
  }
  if (["ArrowRight", "ArrowLeft"].includes(e.code)) {
    e.preventDefault();
    stop();
    seek(Math.floor(t) + (e.code === "ArrowRight" ? 1 : -1));
  }
};
async function loadMedia(i, s) {
  let m;
  if (s.src) {
    m = s.video ? document.createElement("video") : new Image();
    m.muted = true;
    m.playsInline = true;
    m.loop = true;
    await new Promise((ok, no) => {
      m.onerror = no;
      m[s.video ? "onloadeddata" : "onload"] = ok;
      m.src = s.src;
    });
    m.onseeked = () => {
      if (!analyzing && !running && sel === i && $("needle")) draw();
    };
  }
  media[i]?.pause?.();
  media[i] = m;
  let a = document.createElement("canvas");
  a.width = 240;
  a.height = 135;
  let g = a.getContext("2d");
  g.scale(0.25, 0.25);
  photo(g, i, s);
  thumb[i] = a.toDataURL("image/jpeg", 0.88);
}
$("upload").onclick = () => {
  stop();
  pickMode(false);
  $("file05").click();
};
$("file05").onchange = (e) => {
  let f = e.target.files[0];
  if (!f) return;
  e.target.value = "";
  let i = sel,
    r = new FileReader();
  r.onload = async () => {
    let s = {
      ...p.scenes[i],
      src: r.result,
      motion: null,
      parts: null,
      auto: false,
      video: f.type.startsWith("video"),
      z: 100,
      x: 0,
      y: 0,
    };
    try {
      await loadMedia(i, s);
      edit(false);
      chosen = 0;
      lastPart = null;
      undoList.length = redoList.length = 0;
      p.scenes[i] = s;
      if (solo && s.video)
        p.seq[0][1] = Math.max(
          3,
          Math.min(1800, Math.round(media[i].duration * 30)),
        );
      if (solo && s.video) {
        s.parts = [{ a: 0, b: len() - 1 }];
        t = 0;
      }
      tabs();
      seek(t);
      if (solo) filmstrip(s);
      if (sel === i && p.autoImport && !busy && !analyzing) await analyze();
    } catch {
      msg("素材读取失败，请换用 JPG、PNG 或 H.264 视频");
    }
  };
  r.readAsDataURL(f);
};
$("reset").onclick = async () => {
  if (!confirm("恢复示例和默认样式？当前修改将被替换。")) return;
  stop();
  edit(false);
  chosen = 0;
  lastPart = null;
  undoList.length = redoList.length = 0;
  p = initial();
  await init();
};
function download(blob, name) {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
$("save").onclick = () => {
  stop();
  let html = template.replace(
    /(<script id="project"[^>]*>)[\s\S]*?(<\/script>)/,
    (_, a, b) => a + JSON.stringify(p).replaceAll("<", "\\u003c") + b,
  );
  download(
    new Blob([html], { type: "text/html" }),
    document.title.split(" · ")[0] + "-我的模板.html",
  );
};
let rec;
function unlock() {
  busy = false;
  document.querySelector("main").inert = document.querySelector(
    "header",
  ).inert = false;
  $("notice").hidden = true;
  seek(0);
}
$("exporter").onclick = () => {
  stop();
  edit(false);
  const r = scene().parts?.find(
    (r) => styleOf(r).show && styleOf(r).tiny && !validPart(scene(), r),
  );
  if (r) {
    seek(r.a);
    msg("请先跟踪这个区间，或删除不需要的区间");
    return;
  }
  const stale = p.seq.findIndex(
    ([i]) =>
      !p.scenes[i].parts && p.scenes[i].auto && !activeTrack(p.scenes[i], i),
  );
  if (p.show && stale >= 0) {
    seek(sum(stale));
    msg(
      "镜头 " +
        String.fromCharCode(65 + sel) +
        " 已改变，请重新识别或切回手动后导出",
    );
    return;
  }
  seek(0);
  try {
    let mimeType = [
      "video/mp4;codecs=avc1.420028",
      "video/mp4",
      "video/webm;codecs=vp9",
      "video/webm",
    ].find((x) => MediaRecorder.isTypeSupported(x));
    if (!mimeType) throw Error();
    let chunks = [],
      stream = can.captureStream(30);
    rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 14000000 });
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((a) => a.stop());
      unlock();
      download(
        new Blob(chunks, { type: mimeType }),
        document.title.split(" · ")[0] +
          "." +
          (mimeType.includes("mp4") ? "mp4" : "webm"),
      );
    };
    busy = true;
    document.querySelector("main").inert = document.querySelector(
      "header",
    ).inert = true;
    clearTimeout(timer);
    $("notice").hidden = false;
    $("notice").textContent = "正在导出，请保持页面在前台";
    rec.start();
    start();
  } catch {
    unlock();
    msg("此浏览器无法录制，请使用新版 Chrome");
  }
};
async function init() {
  await Promise.all(p.scenes.map((s, i) => loadMedia(i, s)));
  tabs();
  stop();
  seek(0);
  if (solo) filmstrip(scene());
}
sheet.onload = init;
sheet.src = "__SCENES__";
