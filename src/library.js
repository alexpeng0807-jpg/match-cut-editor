const $ = (s) => document.querySelector(s);
const cards = $("#cards"),
  empty = $("#empty"),
  search = $("input"),
  nav = $("nav");
let category = "全部",
  active,
  hoverTimer;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
for (const label of ["全部", ...new Set(catalog.map((e) => e.category))]) {
  const tab = document.createElement("button");
  tab.textContent = label;
  tab.onclick = () => {
    category = label;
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
  cards.append(card);
}
function filter() {
  stop();
  const words = search.value.trim().toLowerCase().split(/\s+/);
  let shown = 0;
  for (const tab of nav.children)
    tab.setAttribute("aria-pressed", String(tab.textContent === category));
  catalog.forEach((entry, i) => {
    const match =
      (category === "全部" || category === entry.category) &&
      words.every((w) =>
        [entry.name, entry.description, entry.keywords, entry.category]
          .join(" ")
          .toLowerCase()
          .includes(w),
      );
    cards.children[i].hidden = !match;
    if (match) shown++;
  });
  empty.hidden = !!shown;
  empty.querySelector("h2").textContent = "没有找到匹配的动效";
  $("#count").textContent = "共 " + shown + " 个动效模板";
}
empty.querySelector("button").onclick = () => {
  search.value = "";
  category = "全部";
  filter();
  search.focus();
};
search.oninput = filter;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
});
filter();
