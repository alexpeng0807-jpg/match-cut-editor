const $ = (s) => document.querySelector(s);
const cards = $("#cards"),
  empty = $("#empty"),
  search = $("input"),
  nav = $("nav");
let category = "全部",
  active,
  hoverTimer;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const groups = [
    ...new Set(catalog.flatMap((e) => [e.group, ...(e.alsoIn || [])])),
  ],
  entries = new Map();
const selected = new Set();
const belongs = (entry, group) =>
  group === "全部" || entry.group === group || entry.alsoIn?.includes(group);
const tagsOf = (e) => [...e.media, ...e.tags];
const allTags = [
  ...new Set([
    ...catalog.flatMap((e) => e.media),
    ...catalog.flatMap((e) => e.tags),
  ]),
];
function tagButton(label, clear = false) {
  const button = document.createElement("button");
  button.textContent = label;
  button.setAttribute("aria-pressed", "false");
  button.onclick = () => {
    if (clear) selected.clear();
    else if (!selected.delete(label)) selected.add(label);
    filter();
  };
  return button;
}
$("#sub").append(
  tagButton("不限", true),
  ...allTags.map((label) => tagButton(label)),
);
for (const label of ["全部", ...groups]) {
  const tab = document.createElement("button");
  tab.textContent = label;
  tab.onclick = () => {
    category = label;
    selected.clear();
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
  const tags = card.querySelector(".tags");
  for (const text of [entry.material, entry.action]) {
    const label = document.createElement("span");
    label.textContent = text;
    tags.append(label);
  }
  link.href = entry.editor;
  video.preload = "none";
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
    if (!video.src) video.src = entry.preview;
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
}
function filter() {
  stop();
  const words = search.value.trim().toLowerCase().split(/\s+/);
  const inScope = catalog.filter((e) => belongs(e, category));
  for (const tab of nav.children)
    tab.setAttribute("aria-pressed", String(tab.textContent === category));
  const matches = (e) =>
    words.every((word) =>
      [
        e.name,
        e.description,
        e.keywords,
        e.goal,
        e.material,
        e.action,
        e.mood,
        e.keep,
        ...e.cues,
        ...e.media,
        e.group,
        ...(e.alsoIn || []),
        ...e.tags,
      ]
        .join(" ")
        .toLowerCase()
        .includes(word),
    ) && [...selected].every((t) => tagsOf(e).includes(t));
  const results = inScope.filter(matches);
  for (const button of $("#sub").children) {
    const tag = button.textContent;
    const reset = button === button.parentNode.firstElementChild;
    button.hidden = !reset && !inScope.some((e) => tagsOf(e).includes(tag));
    button.disabled =
      !reset &&
      !selected.has(tag) &&
      !results.some((e) => tagsOf(e).includes(tag));
    button.setAttribute(
      "aria-pressed",
      String(reset ? !selected.size : selected.has(tag)),
    );
  }
  results.sort((a, b) =>
    category === "全部"
      ? 0
      : Number(a.group !== category) - Number(b.group !== category),
  );
  cards.replaceChildren(...results.map((e) => entries.get(e.id)));
  $("#filters summary").textContent = selected.size
    ? "已筛选 · " + [...selected].join(" / ")
    : "按素材和动作筛选";
  empty.hidden = results.length > 0;
  empty.querySelector("h2").textContent = "没有找到匹配的动效";
  $("#count").textContent = "共 " + results.length + " 个动效模板";
}
empty.querySelector("button").onclick = () => {
  search.value = "";
  category = "全部";
  selected.clear();
  filter();
  search.focus();
};
search.oninput = filter;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
});
filter();
