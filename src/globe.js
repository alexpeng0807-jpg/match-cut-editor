const hand = $("#hand"),
  sprite = hand.querySelector("img");
let lean = 0,
  handX,
  handY,
  handReady = false;
function positionHand(cx, cy) {
  const mirrored = cx > innerWidth - hand.offsetWidth * 0.74;
  hand.style.transform =
    "translate(" +
    cx +
    "px," +
    cy +
    "px) scaleX(" +
    (mirrored ? -1 : 1) +
    ") rotate(" +
    lean +
    "deg) translate(-18%,-4%)";
}
function handHome() {
  hand.hidden = false;
  handX = innerWidth * 0.735;
  handY = innerHeight * 0.635;
  px = handX;
  py = handY;
  lean = -5;
  positionHand(handX, handY);
}
function readyHand() {
  handReady = !!sprite.naturalWidth;
  if (handReady) intro.classList.add("pointing");
}
sprite.onload = readyHand;
readyHand();
intro.addEventListener("pointerleave", () => {
  if (!caught) hand.hidden = true;
});
const ball = $("#catch"),
  talk = $("#talk"),
  g = $("canvas").getContext("2d"),
  pi = Math.PI,
  TAU = 2 * pi;
for (let [x, y, s] of [
  [9, 33, 6],
  [22, 20, 3],
  [18, 65, 9],
  [6, 80, 3],
  [74, 10, 6],
  [85, 47, 7],
  [79, 78, 4],
  [93, 66, 3],
  [32, 86, 4],
  [60, 6, 3],
]) {
  let el = document.createElement("span");
  el.textContent = "✦";
  el.style.cssText =
    "left:" +
    x +
    "%;top:" +
    y +
    "%;font-size:" +
    s +
    "vw;animation-delay:-" +
    x / 10 +
    "s";
  $("#stars").append(el);
}
function ring(x, y, r, col, edge, thick) {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fillStyle = col;
  g.fill();
  if (edge) {
    g.lineWidth = thick;
    g.strokeStyle = edge;
    g.stroke();
  }
}
function sparkle(x, y, s) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.beginPath();
  g.moveTo(0, -1);
  for (let i = 0; i < 4; i++) {
    g.quadraticCurveTo(0.12, -0.12, 1, 0);
    g.rotate(pi / 2);
  }
  g.lineJoin = "round";
  g.lineWidth = 0.25;
  g.strokeStyle = "#20152e";
  g.stroke();
  g.fillStyle = "#fff";
  g.fill();
  g.restore();
}
function drawBall(t, dx, dy, blink) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, 960, 960);
  g.translate(480, 470);
  ring(10, 18, 426, "#22102b");
  ring(0, 0, 425, "#ffe912", "#200e2a", 8);
  ring(0, 0, 401, "white");
  g.save();
  g.rotate(-0.19);
  ring(0, 0, 390, "#32123d");
  g.clip();
  let speed = t * 0.33;
  for (let i = 0; i < 22; i++) {
    const a = pi * (i / 22 - 0.5),
      b = pi * ((i + 1) / 22 - 0.5);
    for (let j = -1; j < 23; j++) {
      let u = pi * ((j + (speed % 1)) / 22 - 0.5),
        v = u + pi / 22;
      const P = (lat, lon) => [
        393 * Math.cos(lat) * Math.sin(lon),
        393 * Math.sin(lat),
      ];
      let h =
        (174 +
          68 * Math.sin(j * 0.18 + i * 0.15) +
          106 * Math.sin(j * 0.3 - i * 0.17 + 2) +
          i * 7) %
        360;
      let noise = Math.sin((j - Math.floor(speed)) * 1234 + i * 571);
      let l = 54 + noise * 13 + 9 * Math.cos(u * 4) - 13 * Math.sin(a);
      g.fillStyle = "hsl(" + h + " 95% " + l + "%)";
      g.beginPath();
      g.moveTo(...P(a, u));
      g.lineTo(...P(a, v));
      g.lineTo(...P(b, v));
      g.lineTo(...P(b, u));
      g.closePath();
      g.fill();
      g.lineWidth = 2.9;
      g.strokeStyle = "#2a1332";
      g.stroke();
    }
  }
  let grad = g.createRadialGradient(-130, -190, 8, 0, 0, 395);
  for (const [k, c] of [
    [0, "#fff9"],
    [0.45, "#fff0"],
    [0.85, "#18004133"],
    [1, "#22053688"],
  ])
    grad.addColorStop(k, c);
  g.fillStyle = grad;
  g.fillRect(-410, -410, 820, 820);
  g.restore();
  // Sample the mascot’s features from the existing wordmark in its design coordinates.
  g.save();
  g.scale(2.72, 2.72);
  g.translate(-169, -183);
  function piece(path, x = 0, y = 0) {
    g.save();
    g.translate(x, y);
    g.clip(new Path2D(path));
    g.drawImage(logo, 0, 0, 990, 396.5);
    g.restore();
  }
  g.save();
  g.translate(0, 157);
  g.scale(1, blink);
  g.translate(0, -157);
  piece(
    "M33 163 Q59 79 131 105 Q158 108 179 132 Q192 85 248 76 Q290 70 318 99 Q304 126 280 129 L181 154 L81 169 Q55 174 33 163Z",
  );
  for (const [x, y] of [
    [132, 180],
    [230, 151],
  ]) {
    g.save();
    g.translate(x, y);
    g.rotate(-0.22);
    g.scale(1.06, 1);
    g.shadowColor = "#260d3daa";
    g.shadowBlur = 14;
    g.shadowOffsetY = 9;
    ring(0, 0, 51, "#fff", "#250d32", 1.6);
    g.clip();
    g.shadowBlur = 0;
    g.shadowOffsetY = 0;
    g.translate(dx * 10, dy * 10);
    g.rotate(0.22);
    g.drawImage(logo, -x, -y, 990, 396.5);
    g.restore();
  }
  g.restore();
  let y = 4 * Math.sin(t * 3);
  piece(
    "M124 264 C130 242 153 219 176 214 Q191 205 201 209 Q222 198 245 211 Q262 216 264 229 C259 268 226 291 188 295 Q145 302 124 264Z",
    dx * 3,
    y,
  );
  g.restore();
  sparkle(-241, -269, 47 + 9 * Math.sin(4 * t));
  sparkle(313, 191, 30 + 8 * Math.sin(t * 4));
  sparkle(284, -274, 20);
}
let x, y, tx, ty, last, begin, dodges, caught, raf, introSize, escapeAt, px, py;
function resetBall() {
  intro.hidden = false;
  $("#home").inert = true;
  document.body.style.overflow = "hidden";
  x = tx = innerWidth * 0.5;
  y = ty = innerHeight * 0.477;
  px = x;
  py = y;
  begin = last = performance.now();
  dodges = 0;
  caught = false;
  escapeAt = 0;
  handHome();
  talk.textContent = "抓住我！";
  cancelAnimationFrame(raf);
  animateBall(last);
}
function animateBall(now) {
  const dt = Math.min(0.05, (now - last) / 1000),
    t = (now - begin) / 1000;
  last = now;
  if (intro.hidden || caught) return;
  if (!caught && !reduce && !hand.hidden) {
    lean *= Math.exp(-dt * 11);
    positionHand(handX, handY);
  }
  const m = Math.min(innerWidth, innerHeight);
  let z = reduce ? 1 : 1 + 0.54 * Math.exp(-4 * t) * Math.cos(t * 6);
  introSize = Math.min(innerWidth * 0.63, m * (dodges ? 0.6 : 0.86)) * z;
  x += (tx - x) * (1 - Math.exp(-dt * 8));
  y += (ty - y) * (1 - Math.exp(-dt * 8));
  const cy = y + (reduce ? 0 : m * 0.019 * Math.sin(t * 2.7)),
    turn = reduce ? 0 : Math.sin(t * 1.75) * 6 + (x - tx) * 0.032;
  ball.style.width = introSize + "px";
  ball.style.transform =
    "translate(" +
    (x - introSize / 2) +
    "px," +
    (cy - introSize / 2) +
    "px) rotate(" +
    turn +
    "deg) scale(" +
    (caught ? 0.83 : 1) +
    ")";
  talk.style.left = Math.min(innerWidth * 0.75, x + introSize * 0.33) + "px";
  talk.style.top = Math.max(130, cy - introSize * 0.28) + "px";
  if (logo.naturalWidth)
    drawBall(
      reduce ? 0 : t,
      Math.tanh((px - x) / 210),
      Math.tanh((py - cy) / 210),
      reduce
        ? 1
        : Math.max(0.038, Math.min(1, Math.abs(((t + 0.92) % 3) - 1.5) * 10)),
    );
  raf = requestAnimationFrame(animateBall);
}
intro.addEventListener("pointermove", (e) => {
  if (caught) return;
  px = e.clientX;
  py = e.clientY;
  lean = reduce
    ? 0
    : Math.max(-13, Math.min(13, lean * 0.58 + (px - handX) * 0.2));
  handX = px;
  handY = py;
  hand.hidden = false;
  positionHand(px, py);
  if (
    caught ||
    reduce ||
    e.pointerType !== "mouse" ||
    dodges >= 2 ||
    performance.now() - begin < 600 ||
    performance.now() - escapeAt < 540 ||
    e.buttons
  )
    return;
  if (Math.hypot(px - x, py - y) < introSize * 0.48) {
    escapeAt = performance.now();
    tx =
      innerWidth *
      (x < innerWidth * 0.49
        ? 0.72
        : x > innerWidth * 0.51
          ? 0.28
          : px > x
            ? 0.28
            : 0.72);
    ty = innerHeight * (dodges ? 0.4 : 0.59);
    talk.textContent = ["差一点！", "再试试？"][dodges++];
  }
});
function enter(skip = false) {
  if (caught) return;
  caught = true;
  cancelAnimationFrame(raf);
  const reveal = () => {
    intro.hidden = true;
    home.inert = false;
    document.body.style.overflow = "";
    intro.classList.remove("pulling");
    for (const e of [talk, $("#hint"), intro]) e.style.opacity = "";
    if (!gallery.children.length) render();
  };
  if (reduce || skip) {
    reveal();
    return;
  }
  intro.classList.add("pulling");
  hand.hidden = false;
  const bounds = ball.getBoundingClientRect();
  const bx = bounds.left + bounds.width / 2,
    by = bounds.top + bounds.height / 2;
  const angle =
    (Math.atan2(
      new DOMMatrix(getComputedStyle(ball).transform).b,
      new DOMMatrix(getComputedStyle(ball).transform).a,
    ) *
      180) /
    pi;
  const side = handX > innerWidth - hand.offsetWidth * 0.74 ? -1 : 1;
  const size = hand.offsetWidth,
    start = performance.now(),
    tilt = lean;
  const smooth = (v) => {
    v = Math.max(0, Math.min(1, v));
    return v * v * (3 - 2 * v);
  };
  // Keep the same fingertip as the pivot. Slide the globe under the palm while the wrist pulls back.
  function pull(now) {
    const t = now - start;
    const reach = smooth(t / 185),
      gather = smooth((t - 85) / 560),
      tuck = smooth((t - 555) / 295);
    const retreat = Math.pow(Math.max(0, (t - 580) / 450), 2.2);
    const u =
      handX +
      (bx - handX - side * 0.26 * size) * reach +
      side * size * (tuck * 0.25 + retreat * 0.85);
    const v =
      handY +
      (by - handY - 0.34 * size) * reach +
      size * (tuck * 0.22 + retreat * 3.9);
    const rot = tilt * (1 - reach) - reach * 10 + 21 * tuck;
    hand.style.transform =
      "translate(" +
      u +
      "px," +
      v +
      "px) scaleX(" +
      side +
      ") rotate(" +
      rot +
      "deg) translate(-18%,-4%)";
    const ax = bx + (u + side * 0.29 * size - bx) * gather,
      ay = by + (v + size * 0.54 - by) * gather;
    const width =
      (introSize * (1 - gather) * (1 + 0.045 * Math.sin(pi * reach)) +
        size * 0.91 * gather) *
      (1 - 0.98 * tuck);
    ball.style.transform =
      "translate(" +
      (ax - introSize / 2) +
      "px," +
      (ay - introSize / 2) +
      "px) rotate(" +
      (angle + side * (gather * 24 + tuck * 28)) +
      "deg) scale(" +
      width / introSize +
      ")";
    talk.style.opacity = $("#hint").style.opacity = 1 - smooth(t / 135);
    if (t >= 790 && !gallery.children.length) render();
    intro.style.opacity = 1 - smooth((t - 815) / 230);
    if (t < 1050) raf = requestAnimationFrame(pull);
    else reveal();
  }
  raf = requestAnimationFrame(pull);
}
ball.onpointerdown = (e) => {
  if (e.button === 0 && !caught && !intro.hidden) {
    handX = e.clientX;
    handY = e.clientY;
    enter();
  }
};
ball.onclick = () => enter();
$("#skip").onclick = () => enter(true);
addEventListener("resize", () => {
  if (!intro.hidden && !caught) resetBall();
});
