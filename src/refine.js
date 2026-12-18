// Intervals use inclusive project frames. Analysis samples retain their original timestamps when trimmed.
let chosen = 0,
  refining = false,
  stroke = null,
  focusPoint = null,
  geometry = [],
  railDrag = null,
  lastPart;
const frameNow = () => Math.min(len() - 1, Math.floor(t + 1e-6));
const partAt = (s, f = frameNow()) =>
  s.parts?.find((r) => f >= r.a && f <= r.b);
const motionOf = (s) => (s.parts ? partAt(s)?.motion : s.motion);
const selectedPart = () => scene().parts?.[chosen];
// Style belongs to the interval, independent of the replaceable AI track.
function styleOf(part = selectedPart()) {
  if (!part) return p;
  return (part.style ??= {
    tiny: scene().tiny,
    white: p.white,
    show: p.show,
    hat: p.hat,
    size: p.size,
    gap: p.gap,
    flow: p.flow,
    distance: p.distance ?? 8,
    face: "sans-serif",
    heavy: true,
    outlined: true,
    edgeColor: "#150f33",
  });
}
function syncText() {
  const style = styleOf(),
    parts = scene().parts;
  $("spanStyle").hidden = $("textOptions").hidden = !parts;
  if (parts) {
    const menu = $("whichSpan");
    menu.replaceChildren(
      ...parts.map(
        (r, i) =>
          new Option(
            "区间 " + (i + 1) + " · " + sec(r.a) + "–" + sec(r.b) + "s",
            i,
          ),
      ),
    );
    menu.value = chosen;
    for (const k of ["face", "edgeColor"]) $(k).value = style[k];
    for (const k of ["heavy", "outlined"]) $(k).checked = style[k];
  }
  $("tiny").value = parts ? style.tiny : scene().tiny;
  $("white").value = style.white;
  $("show").checked = style.show;
  $("hat").checked = !!style.hat;
  for (const [box, id, , , , unit] of ranges) {
    if (box !== "fine") continue;
    $(id).value = style[id];
    $("o" + id).value = $(id).value + unit;
  }
}
$("whichSpan").onchange = () => {
  stop();
  edit(false);
  const i = +$("whichSpan").value;
  seek(scene().parts[i].a);
  sync();
};
function updateCaption(part, i) {
  const style = styleOf(part);
  const el = $("rail").children[i];
  if (!el) return;
  const title =
    "区间 " +
    (i + 1) +
    " · " +
    (!style.show
      ? "已隐藏"
      : !validPart(scene(), part)
        ? "待跟踪"
        : style.tiny || "无文字");
  el.title = el.firstElementChild.textContent = title;
  el.style.boxShadow = "inset 0 -4px " + style.white;
}
function validPart(s, r) {
  const m = r?.motion;
  return (
    !!m &&
    m.x === s.x &&
    m.y === s.y &&
    m.z === s.z &&
    r.a >= m.first &&
    r.b <= m.last
  );
}
function keysOf(r) {
  const m = r?.motion;
  return [
    ...new Set(
      [m?.edits, ...Object.values(m?.fixes || {})].flatMap((g) =>
        Object.keys(g || {}).map(Number),
      ),
    ),
  ]
    .filter((k) => k >= r.a && k <= r.b)
    .sort((a, b) => a - b);
}
function renderRail() {
  const s = scene(),
    enabled = !!s.parts;
  for (const name of ["rail", "rangeTools", "keyTools"])
    $(name).hidden = !enabled;
  if (!enabled) return;
  const rail = $("rail"),
    r = selectedPart();
  rail.replaceChildren();
  $("bounds").textContent =
    sec(r.a) + " – " + sec(r.b) + " s · " + (r.b - r.a + 1) + " 帧";
  $("dropSpan").disabled = s.parts.length === 1;
  s.parts.forEach((q, i) => {
    const el = document.createElement("div");
    el.className = "spanBlock" + (chosen === i ? " selected" : "");
    el.style.left = (q.a / len()) * 100 + "%";
    el.style.width = ((q.b + 1 - q.a) / len()) * 100 + "%";
    el.dataset.index = i;
    const caption = document.createElement("span");

    el.append(caption);
    if (i === chosen)
      for (const side of ["a", "b"]) {
        const grip = document.createElement("i");
        grip.dataset.side = side;
        grip.title = side === "a" ? "拖动入点" : "拖动出点";
        el.append(grip);
      }
    rail.insertBefore(el, rail.querySelector("b"));
    for (const k of keysOf(q)) {
      const marker = document.createElement("b");
      marker.dataset.key = k;
      marker.style.left = (k / len()) * 100 + "%";
      marker.title = "关键帧 " + k;
      rail.append(marker);
    }
  });
  s.parts.forEach(updateCaption);
  rail.append(document.createElement("em"));
  $("keysCount").textContent = keysOf(r).length + " 关键帧";
}
function showFrame() {
  const s = scene();
  if (!s.parts) return;
  const f = frameNow(),
    part = partAt(s);
  if (part !== lastPart) {
    lastPart = part;
    if (part) chosen = s.parts.indexOf(part);
    if (refining) finishRefine();
    if (adjusting) setAdjust(false);
    if (picking) pickMode(false);
    updateTrackUI();
    syncText();
    renderRail();
  }
  $("frameNo").textContent = f + " F";
  const pin = $("rail").querySelector("em");
  if (pin) pin.style.left = (t / len()) * 100 + "%";
}
function changeEdge(side, f) {
  stop();
  edit(false);
  const r = selectedPart(),
    parts = scene().parts;
  if (side === "a")
    r.a = Math.max((parts[chosen - 1]?.b ?? -1) + 1, Math.min(f, r.b));
  else r.b = Math.min((parts[chosen + 1]?.a ?? len()) - 1, Math.max(f, r.a));
  seek(r[side]);
  sync();
}
function railFrame(e) {
  const b = $("rail").getBoundingClientRect();
  return Math.max(
    0,
    Math.min(len() - 1, Math.floor(((e.clientX - b.left) / b.width) * len())),
  );
}
$("rail").onpointerdown = (e) => {
  stop();
  const side = e.target.dataset.side;
  if (side) {
    railDrag = side;
    $("rail").setPointerCapture(e.pointerId);
    return;
  }
  seek(
    e.target.dataset.key !== undefined
      ? Number(e.target.dataset.key)
      : railFrame(e),
  );
};
$("rail").onpointermove = (e) => {
  if (railDrag && $("rail").hasPointerCapture(e.pointerId))
    changeEdge(railDrag, railFrame(e));
};
$("rail").onlostpointercapture = () => (railDrag = null);
$("markIn").onclick = () => changeEdge("a", frameNow());
$("markOut").onclick = () => changeEdge("b", frameNow());
$("addSpan").onclick = () => {
  stop();
  edit(false);
  const parts = scene().parts,
    f = frameNow();
  const gaps = parts
    .concat({ a: len() })
    .map((q, i) => ({ a: (parts[i - 1]?.b ?? -1) + 1, b: q.a - 1 }))
    .filter((g) => g.a <= g.b);
  const gap =
    gaps.find((g) => f >= g.a && f <= g.b) ||
    gaps.find((g) => g.a > f) ||
    gaps[0];
  if (!gap) return msg("先缩短一个已有区间，留出空白时间");
  const a = Math.max(gap.a, f <= gap.b ? f : gap.a);
  const item = { a, b: Math.min(a + 89, gap.b), style: { ...styleOf() } };
  parts.push(item);
  parts.sort((l, r) => l.a - r.a);
  chosen = parts.indexOf(item);
  seek(a);
  sync();
};
$("dropSpan").onclick = () => {
  const parts = scene().parts;
  if (parts.length <= 1) return;
  if (!confirm("删除这个区间及其文字、跟踪和校正数据？")) return;
  stop();
  edit(false);
  parts.splice(chosen, 1);
  chosen = Math.max(0, chosen - 1);
  seek(selectedPart().a);
  sync();
};
function jumpKey(dir) {
  const f = frameNow(),
    keys = scene().parts.flatMap(keysOf);
  const k =
    dir > 0 ? keys.find((n) => n > f) : keys.reverse().find((n) => n < f);
  if (k == null) return msg("这个方向没有更多关键帧");
  stop();
  seek(k);
}
$("backKey").onclick = () => jumpKey(-1);
$("nextKey").onclick = () => jumpKey(1);
$("backFrame").onclick = () => {
  stop();
  seek(frameNow() - 1);
};
$("nextFrame").onclick = () => {
  stop();
  seek(frameNow() + 1);
};
function panel() {
  const s = scene();
  $("polish").hidden = !(s.parts && activeTrack(s));
  if (s.parts) {
    $("lock").textContent = picking ? "取消点选" : "点选人物 · AI 跟踪当前区间";
    $("detect").textContent = "自动描框（不锁定）";
    $("toggleTrack").hidden = $("edit").hidden = true;
    if (!partAt(s))
      $("trackStatus").textContent = "当前在区间外，轮廓文字已隐藏。";
    else if (!activeTrack(s))
      $("trackStatus").textContent =
        "暂停后直接点人物胸口，或用上方按钮进入点选。";
    else
      $("trackStatus").textContent =
        "区间 " +
        (chosen + 1) +
        " 已跟踪 · 暂停后可拖动轮廓精修。" +
        (motionOf(s).missing ? " 漏检帧已隐藏。" : "");
  } else $("edit").hidden = false;
}
// Deform the moving outline with local offsets, keeping the underlying AI track intact.
const undoList = [],
  redoList = [];
function snapshot(m) {
  return structuredClone({ edits: m.edits, fixes: m.fixes });
}
function remember() {
  const m = motionOf(scene());
  if (!m) return;
  undoList.push({ m, f: frameNow(), state: snapshot(m) });
  if (undoList.length > 50) undoList.shift();
  redoList.length = 0;
}
function restore(from, to) {
  const m = motionOf(scene()),
    index = from.findLastIndex((v) => v.m === m);
  if (index < 0) return msg("当前区间没有更多操作");
  const [v] = from.splice(index, 1);
  to.push({ ...v, state: snapshot(m) });
  Object.assign(m, v.state);
  focusPoint = null;
  renderRail();
  seek(Math.max(selectedPart().a, Math.min(selectedPart().b, v.f)));
}
$("undo").onclick = () => restore(undoList, redoList);
$("redo").onclick = () => restore(redoList, undoList);
// Interpolate sparse controls. Other pins keep their brush width when a new key is inserted.
function pinsAt(m, f) {
  const edits = m.edits || {},
    keys = Object.keys(edits)
      .map(Number)
      .sort((a, b) => a - b);
  const l = keys.filter((k) => k <= f).at(-1),
    r = keys.find((k) => k >= f);
  if (l === r) return edits[l] || {};
  const fade = m.fade || 12;
  const mix = l != null && r != null && r - l <= Math.max(45, fade * 2);
  const weight = (k) =>
    k == null ? 0 : Math.max(0, 1 - Math.abs(f - k) / fade);
  const a = mix ? (r - f) / (r - l) : weight(l),
    b = mix ? 1 - a : weight(r);
  const pins = {};
  for (const [k, w] of [
    [l, a],
    [r, b],
  ]) {
    if (!w) continue;
    for (const [id, [dx, dy, width]] of Object.entries(edits[k])) {
      const q = (pins[id] ??= [0, 0, width]);
      q[0] += dx * w;
      q[1] += dy * w;
    }
  }
  return pins;
}
function offsets(m, f, n) {
  const pins = pinsAt(m, f);
  return Array.from({ length: n }, (_, j) => {
    let x = 0,
      y = 0;
    for (const [id, [dx, dy, width]] of Object.entries(pins)) {
      const a = Math.abs(id - j) / width;
      if (a >= 1) continue;
      const w = (1 + Math.cos(Math.PI * a)) / 2;
      x += dx * w;
      y += dy * w;
    }
    return [x, y];
  });
}
function refined(s) {
  if (!s.parts) return followPoints(s);
  geometry = [];
  if (!activeTrack(s)) return [];
  const pts = followPoints(s),
    m = motionOf(s);
  if (!pts.length) return [];
  const ds = m.edits ? offsets(m, running ? t : frameNow(), pts.length) : null;
  geometry = ds ? pts.map(([x, y], i) => [x + ds[i][0], y + ds[i][1]]) : pts;
  return geometry;
}
function drawGuide(line) {
  if (!refining || !$("guides").checked || !line.length) return;
  c.save();
  c.beginPath();
  line.forEach(([x, y]) => c.lineTo(x, y));
  c.lineWidth = 4;
  c.strokeStyle = "#20152a";
  c.stroke();
  c.lineWidth = 2;
  c.strokeStyle = "#94ff3e";
  c.stroke();
  const pins = motionOf(scene())?.edits?.[frameNow()] || {};
  geometry.forEach(([x, y], i) => {
    if (i % 6 && !pins[i] && i !== focusPoint) return;
    c.beginPath();
    c.arc(x, y, i === focusPoint ? 7 : pins[i] ? 6 : 4, 0, Math.PI * 2);
    c.fillStyle = i === focusPoint ? "#ff60d7" : pins[i] ? "#ffdc16" : "white";
    c.fill();
    c.strokeStyle = "#21172e";
    c.stroke();
  });
  c.restore();
}
function finishRefine() {
  refining = false;
  stroke = null;
  focusPoint = null;
  $("brush").hidden = true;
  $("refine").textContent = "精修轮廓";
  $("refine").classList.remove("active");
  $("magnify").value = "1";
  can.style.width = "";
  can.style.cursor = "pointer";
}
$("refine").onclick = () => {
  stop();
  const on = !refining;
  edit(false);
  if (on) {
    seek(frameNow());
    refining = true;
    $("brush").hidden = false;
    $("guides").checked = true;
    $("refine").textContent = "完成精修";
    $("refine").classList.add("active");
    can.style.cursor = "crosshair";
    $("fade").value = motionOf(scene()).fade || 12;
    $("fadeVal").textContent = $("fade").value + " 帧";
  }
  draw();
};
$("radius").oninput = () => ($("radiusVal").textContent = $("radius").value);
$("fade").oninput = () => {
  motionOf(scene()).fade = +$("fade").value;
  $("fadeVal").textContent = $("fade").value + " 帧";
  draw();
};
$("guides").onchange = draw;
$("magnify").onchange = () => {
  const box = $("viewport"),
    old = can.clientWidth,
    center = [
      box.scrollLeft + box.clientWidth / 2,
      box.scrollTop + box.clientHeight / 2,
    ];
  can.style.width = +$("magnify").value * 100 + "%";
  const k = can.clientWidth / old;
  box.scrollLeft = center[0] * k - box.clientWidth / 2;
  box.scrollTop = center[1] * k - box.clientHeight / 2;
};
function startStroke(e, capture = true) {
  if (!geometry.length) return msg("这一帧没有轮廓，请切换到相邻帧");
  const [x, y] = xy(e),
    m = motionOf(scene()),
    f = frameNow();
  const dist = (i) => Math.hypot(geometry[i][0] - x, geometry[i][1] - y);
  let i = geometry.reduce((best, _, j) => (dist(j) < dist(best) ? j : best), 0);
  const existing = Object.keys(m.edits?.[f] || {})
    .map(Number)
    .sort((a, b) => dist(a) - dist(b))[0];
  if (existing != null && dist(existing) < 10) i = existing;
  if (dist(i) > Math.max(18, 16000 / can.clientWidth))
    return msg("请在轮廓线上拖动");
  focusPoint = i;
  stroke = { x, y, i, f, m };
  if (capture) can.setPointerCapture(e.pointerId);
  draw();
}
function moveStroke(e, add = false) {
  if (!stroke) return;
  const { x, y, i, f, m } = stroke,
    [a, b] = xy(e);
  if (!stroke.pin) {
    if (!add && Math.hypot(a - x, b - y) < 1) return;
    remember();
    const edits = (m.edits ??= {});
    if (!edits[f]) edits[f] = pinsAt(m, f);
    const pin = (edits[f][i] ??= [0, 0, +$("radius").value]);
    stroke.pin = pin;
    stroke.dx = pin[0];
    stroke.dy = pin[1];
    renderRail();
  }
  stroke.pin[0] = stroke.dx + a - x;
  stroke.pin[1] = stroke.dy + b - y;
  draw();
}
function erasePin() {
  const pins = motionOf(scene())?.edits?.[frameNow()];
  if (!pins?.[focusPoint]) return msg("先选中当前帧的校正点");
  remember();
  delete pins[focusPoint];
  if (!Object.keys(pins).length) delete motionOf(scene()).edits[frameNow()];
  focusPoint = null;
  renderRail();
  draw();
}
$("erasePoint").onclick = erasePin;
$("eraseKey").onclick = () => {
  const m = motionOf(scene());
  remember();
  delete (m.edits || {})[frameNow()];
  for (const keys of Object.values(m.fixes || {})) delete keys[frameNow()];
  focusPoint = null;
  renderRail();
  draw();
};
can.ondblclick = (e) => {
  if (refining) {
    startStroke(e, false);
    moveStroke(e, true);
    stroke = null;
  }
};

// Decode a small, independent filmstrip. The playing video and analysis never seek for thumbnails.
let stripController;
async function filmstrip(s) {
  stripController?.abort();
  if (!s.parts) return;
  const controller = (stripController = new AbortController()),
    signal = controller.signal;
  const v = document.createElement("video"),
    strip = document.createElement("canvas");
  const g = strip.getContext("2d");
  strip.width = 1280;
  strip.height = 90;
  v.muted = true;
  v.playsInline = true;
  try {
    await new Promise((ok, no) => {
      v.onloadeddata = ok;
      v.onerror = no;
      v.src = s.src;
    });
    for (let i = 0; i < 8; i++) {
      if (signal.aborted || scene() !== s) return;
      await seekSample(v, ((i + 0.5) * len()) / 240, signal);
      g.drawImage(v, i * 160, 0, 160, 90);
    }
    if (!signal.aborted && scene() === s) {
      thumb[0] = strip.toDataURL("image/jpeg", 0.8);
      const tile = $("track").firstElementChild;
      tile.style.backgroundImage = "url(" + thumb[0] + ")";
      tile.style.backgroundSize = "100% 100%";
    }
  } catch {
  } finally {
    v.removeAttribute("src");
    v.load();
  }
}
