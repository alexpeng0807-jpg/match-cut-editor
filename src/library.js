const $ = (s) => document.querySelector(s);
const cards = $("#cards"),
  empty = $("#empty"),
  search = $("input"),
  nav = $("nav");
let category = "全部",
  active,
  hoverTimer;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const groups = [...cards.querySelectorAll("section")],
  entries = new Map();
let sub = "全部";
for (const label of [
  "全部",
  ...new Set(
    catalog.filter((e) => e.group === "视觉动效").map((e) => e.category),
  ),
]) {
  const button = document.createElement("button");
  button.textContent = label;
  button.onclick = () => {
    sub = label;
    filter();
  };
  $("#sub").append(button);
}
for (const label of ["全部", ...groups.map((g) => g.dataset.group)]) {
  const tab = document.createElement("button");
  tab.textContent = label;
  tab.onclick = () => {
    category = label;
    sub = "全部";
    filter();
  };
  nav.append(tab);
}
function stop() {
  clearTimeout(hoverTimer);
  if (!active) return;
  const { video, update } = active;
  active = null;
  video.pause();
  video.currentTime = 0;
  update(false);
}
for (const entry of catalog) {
  const card = $("#item").content.firstElementChild.cloneNode(true);
  const video = card.querySelector("video"),
    cover = card.querySelector(".screen"),
    button = card.querySelector(".preview"),
    link = card.querySelector("a");
  card.dataset.kind = entry.id;
  card.querySelector("h2").textContent = entry.name;
  card.querySelector("p").textContent = entry.description;
  link.href = entry.id + ".html";
  link.setAttribute("aria-label", "使用模板：" + entry.name);
  video.poster = "previews/" + entry.id + ".jpg";
  video.muted = true;
  function update(playing) {
    button.innerHTML =
      '<svg viewBox="0 0 24 24"><path d="' +
      (playing ? "M6 4H9V20H6ZM15 4H18V20H15Z" : "M6 4L20 12L6 20Z") +
      '"/></svg>';
    button.setAttribute(
      "aria-label",
      (playing ? "停止预览" : "播放预览") + entry.name,
    );
  }
  update(false);
  function start(hover) {
    stop();
    if (!video.src) video.src = "previews/" + entry.id + ".mp4";
    active = { video, update, hover };
    update(true);
    video.play().catch(() => {
      if (active?.video === video) {
        stop();
        button.title = "无法播放，请打开模板查看";
      }
    });
  }
  cover.onpointerenter = (e) => {
    if (e.pointerType === "mouse" && !reduced.matches && !active)
      hoverTimer = setTimeout(() => start(true), 250);
  };
  cover.onpointerleave = () => {
    clearTimeout(hoverTimer);
    if (active?.video === video && active.hover) stop();
  };
  cover.onclick = () => (active?.video === video ? stop() : start(false));
  entries.set(entry.id, card);
  groups
    .find((g) => g.dataset.group === entry.group)
    .querySelector(".collection")
    .append(card);
}
function filter() {
  stop();
  const words = search.value.trim().toLowerCase().split(/\s+/);
  let shown = 0;
  for (const tab of nav.children)
    tab.setAttribute("aria-pressed", String(tab.textContent === category));
  catalog.forEach((entry, i) => {
    const match =
      (category === "全部" || category === entry.group) &&
      (entry.group !== "视觉动效" ||
        sub === "全部" ||
        entry.category === sub) &&
      words.every((w) =>
        [
          entry.name,
          entry.description,
          entry.keywords,
          entry.category,
          entry.group,
        ]
          .join(" ")
          .toLowerCase()
          .includes(w),
      );
    entries.get(entry.id).hidden = !match;
    if (match) shown++;
  });
  for (const b of $("#sub").children)
    b.setAttribute("aria-pressed", String(b.textContent === sub));
  for (const g of groups)
    g.hidden =
      !g.querySelector("article:not([hidden])") &&
      !(
        g.dataset.group === "视觉动效" &&
        category !== "信息可视化" &&
        sub !== "全部"
      );
  empty.hidden = !!shown;
  empty.querySelector("h2").textContent = "没有找到匹配的动效";
  $("#count").textContent = "共 " + shown + " 个动效模板";
}
empty.querySelector("button").onclick = () => {
  search.value = "";
  category = "全部";
  sub = "全部";
  filter();
  search.focus();
};
search.oninput = () => {
  sub = "全部";
  filter();
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
});
filter();
