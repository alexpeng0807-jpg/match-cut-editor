const gallery = $("#gallery"),
  filters = $("#filters"),
  home = $("#home"),
  search = $("input[type=search]");
let page = "A",
  group = "全部",
  favorites = false,
  selected = items[0],
  results = [],
  hovered,
  likes = new Set();
const picked = new Set();
const tagsOf = (i) => [...i.media, ...i.tags];
function tagMenu(base) {
  const menu = html("details", "chooser"),
    title = html("summary", "", picked.size ? "筛选 · " + picked.size : "筛选");
  title.title = "按素材和动作筛选";
  const panel = html("div", "choices");
  const labels = [...new Set(base.flatMap(tagsOf).concat([...picked]))];
  for (const tag of ["不限", ...labels]) {
    const active = tag === "不限" ? !picked.size : picked.has(tag);
    const b = button(active ? "chosen" : "", tag, () => {
      if (tag === "不限") picked.clear();
      else if (!picked.delete(tag)) picked.add(tag);
      render();
      const reopened = $(".chooser");
      reopened.open = true;
      Array.from(reopened.querySelectorAll("button"))
        .find((x) => x.textContent === tag)
        ?.focus({ preventScroll: true });
    });
    b.setAttribute("aria-pressed", active);
    b.disabled =
      tag !== "不限" &&
      !active &&
      !results.some((i) => tagsOf(i).includes(tag));
    panel.append(b);
  }
  menu.append(title, panel);
  return menu;
}
document.addEventListener("pointerdown", (e) => {
  const menu = $(".chooser");
  if (menu && !menu.contains(e.target)) menu.open = false;
});
const groups = [
  "全部",
  ...new Set(items.flatMap((i) => [i.group, ...(i.alsoIn || [])])),
];
try {
  likes = new Set(JSON.parse(localStorage.motionLikes || "[]"));
} catch {}
const html = (tag, cls, text) => {
  let el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  return el;
};
const button = (cls, text, fn) => {
  const b = html("button", cls, text);
  b.onclick = fn;
  return b;
};
function save(i) {
  const b = button("save", "", () => {
    if (likes.has(i.id)) likes.delete(i.id);
    else likes.add(i.id);
    try {
      localStorage.motionLikes = JSON.stringify([...likes]);
    } catch {}
    document.querySelectorAll(".save").forEach((s) => s.sync());
    if (favorites) render();
    syncFav();
  });
  b.sync = () => {
    let active = likes.has(i.id);
    b.classList.toggle("active", active);
    b.textContent = active ? "♥" : "♡";
    b.setAttribute("aria-label", (active ? "取消收藏" : "收藏") + i.name);
  };
  b.sync();
  return b;
}
function go(i) {
  let a = html("a", "go", "使用模板");
  a.rel = "noopener";
  a.target = "_blank";
  a.href = i.editor;
  return a;
}
function tags(i) {
  let div = html("div", "labels");
  div.append(html("span", "tag", i.material), html("span", "tag", i.action));
  return div;
}
function stopHover() {
  if (!hovered) return;
  hovered.pause();
  hovered.removeAttribute("src");
  hovered.load();
  hovered = null;
}
function video(i) {
  let v = html("video", "");
  v.muted = true;
  v.loop = true;
  v.playsInline = true;
  v.poster = "previews/" + i.id + ".jpg";
  return v;
}
function play(v, i) {
  if (!v.hasAttribute("src")) v.src = i.preview;
  v.play().catch(() => {});
}
let remembered = false,
  offset = 0;
try {
  if (localStorage.dualMode === "C") page = "C";
} catch {}
function syncFav() {
  const f = $("#favs");
  f.classList.toggle("active", favorites);
  f.setAttribute("aria-pressed", favorites);
  f.textContent = favorites ? "♥" : "♡";
  f.title = "我的收藏 · " + likes.size;
  if (likes.size) f.append(html("small", "", likes.size));
}
function card(i, pos) {
  const el = html("article", "card");
  el.dataset.id = i.id;
  el.style.setProperty("--tone", ["#ff74c4", "#97ff55", "#c5a0ff"][pos % 3]);
  const v = video(i);
  let cover = button("media", "", () => {
    selected = i;
    offset = v.currentTime;
    switchTo("C");
  });
  cover.setAttribute("aria-label", "在工作台查看" + i.name);
  cover.append(
    v,
    html("span", "play", "▶"),
    html("span", "lift", "工作台看大图 ↗"),
  );
  cover.onpointerenter = (e) => {
    if (e.pointerType === "mouse" && !reduce) {
      stopHover();
      hovered = v;
      play(v, i);
    }
  };
  cover.onpointerleave = () => {
    if (v === hovered) stopHover();
  };
  el.append(cover, save(i));
  let text = html("div", "copy"),
    foot = html("div", "foot");
  foot.append(tags(i), go(i));
  text.append(html("h2", "", i.name), html("p", "", i.description), foot);
  el.append(text);
  if (remembered && selected === i) {
    el.classList.add("recent");
    cover.append(html("span", "recentLabel", "刚刚看过"));
  }
  return el;
}
function next(k) {
  if (!results.length) return;
  selected =
    results[(results.indexOf(selected) + k + results.length) % results.length];
  offset = 0;
  render();
}
function stage(root) {
  root.replaceChildren();
  const i = selected,
    box = html("div", "stage"),
    info = html("div", "info"),
    head = html("div", "row"),
    movie = html("div", "player"),
    v = video(i),
    controls = html("div", "control");
  const pp = button("", "▶", () => (v.paused ? play(v, i) : v.pause())),
    range = html("input", ""),
    time = html("time", "", "0.0s");
  range.type = "range";
  range.min = 0;
  range.max = 1000;
  range.value = 0;
  range.setAttribute("aria-label", "预览进度");
  range.oninput = () => {
    v.pause();
    if (v.duration) v.currentTime = (v.duration * range.value) / 1000;
  };
  v.ontimeupdate = () => {
    range.value = (1000 * v.currentTime) / v.duration || 0;
    time.textContent = v.currentTime.toFixed(1) + "s";
  };
  v.onplay = () => (pp.textContent = "Ⅱ");
  v.onpause = () => (pp.textContent = "▶");
  v.onclick = pp.onclick;
  const prev = button("skip", "❮", () => next(-1)),
    after = button("skip", "❯", () => next(1));
  prev.title = "上一个 ←";
  after.title = "下一个 →";
  pp.title = "播放 / 暂停 · 空格";
  prev.disabled = after.disabled = results.length < 2;
  controls.append(pp, range, time, prev, after);
  if (offset > 0) {
    const start = offset;
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(start, v.duration - 0.05);
    };
  }
  movie.append(v, controls);
  head.append(html("h2", "", i.name), save(i));
  info.append(
    head,
    tags(i),
    html("p", "", i.description),
    html("h4", "", "适合用在"),
    html("p", "", i.goal),
    html("h4", "", "输出画幅"),
    html("p", "", i.canvas),
    html("div", "tip", i.risk),
    go(i),
  );
  box.append(movie, info);
  root.append(box);
  play(v, i);
}
function render() {
  stopHover();
  document.body.dataset.mode = page;
  document.querySelectorAll("nav button").forEach((b) => {
    b.classList.toggle("on", b.dataset.page === page);
    b.setAttribute("aria-pressed", b.dataset.page === page);
  });
  syncFav();
  const words = search.value.toLowerCase().trim().split(/\s+/);
  let base = items.filter(
    (i) =>
      (!favorites || likes.has(i.id)) &&
      words.every((w) =>
        [
          i.name,
          i.description,
          i.goal,
          i.group,
          i.material,
          i.keywords,
          ...i.tags,
          ...i.cues,
          ...i.media,
          i.action,
          i.mood,
          i.keep,
          ...(i.alsoIn || []),
        ]
          .join(" ")
          .toLowerCase()
          .includes(w),
      ),
  );
  const inGroup = (i, s) =>
    s === "全部" || i.group === s || i.alsoIn?.includes(s);
  const scope = base.filter((i) => inGroup(i, group));
  results = scope.filter((i) =>
    [...picked].every((t) => tagsOf(i).includes(t)),
  );
  filters.replaceChildren();
  for (const s of groups) {
    let b = button(s === group ? "on" : "", s, () => {
      group = s;
      picked.clear();
      render();
    });
    if (page === "C")
      b.append(
        html("small", "", String(base.filter((i) => inGroup(i, s)).length)),
      );
    filters.append(b);
  }
  filters.append(tagMenu(scope));
  filters.append(
    html("b", "", page === "C" ? "动效分类" : "共 " + results.length + " 个"),
  );
  gallery.querySelectorAll("video").forEach((v) => v.pause());
  gallery.replaceChildren();
  if (!results.length) {
    const empty = html("div", "empty");
    empty.append(
      html(
        "h2",
        "",
        favorites && !likes.size
          ? "点一下爱心，把喜欢的动效放在这里"
          : "没有找到匹配的动效",
      ),
      button("", "查看全部", () => {
        favorites = false;
        search.value = "";
        group = "全部";
        picked.clear();
        render();
      }),
    );
    gallery.append(empty);
    return;
  }
  if (!results.includes(selected)) {
    selected = results[0];
    offset = 0;
    remembered = false;
  }
  if (page === "C") {
    const root = html("div", "viewer"),
      thumbs = html("div", "thumbs");
    gallery.append(root, thumbs);
    stage(root);
    const rail = html("div", "rail");
    rail.append(
      html(
        "strong",
        "",
        "动效预览  ·  " +
          (results.indexOf(selected) + 1) +
          " / " +
          results.length,
      ),
      html("span", "", "←  →  切换动效　　 空格  播放 / 暂停　　 Esc  回画廊"),
    );
    gallery.insertBefore(rail, thumbs);
    results.forEach((i) => {
      let t = button("thumb" + (selected === i ? " on" : ""), i.name, () => {
        selected = i;
        offset = 0;
        render();
      });
      let img = new Image();
      img.src = "previews/" + i.id + ".jpg";
      t.prepend(img);
      thumbs.append(t);
    });
    const active = thumbs.querySelector(".on");
    if (active)
      thumbs.scrollLeft =
        active.offsetLeft - thumbs.clientWidth / 2 + active.clientWidth / 2;
  } else gallery.append(...results.map(card));
}
search.oninput = () => {
  offset = 0;
  render();
};
$("#favs").onclick = () => {
  favorites = !favorites;
  render();
};
function switchTo(p) {
  if (p === page) return;
  if (page === "C") {
    remembered = true;
    offset = $(".player video")?.currentTime || 0;
  }
  page = p;
  try {
    localStorage.dualMode = p;
  } catch {}
  render();
  scrollTo(0, 0);
  if (p === "A") {
    const recent = $(".recent");
    if (recent && recent.getBoundingClientRect().bottom > innerHeight)
      recent.scrollIntoView({ block: "center" });
  }
  if (!reduce)
    gallery.animate(
      [
        { opacity: 0.45, transform: "translateY(12px)" },
        { opacity: 1, transform: "none" },
      ],
      280,
    );
}
document
  .querySelectorAll("nav button")
  .forEach((b) => (b.onclick = () => switchTo(b.dataset.page)));
$(".brand").onclick = () => {
  stopHover();
  gallery.querySelectorAll("video").forEach((v) => v.pause());
  gallery.replaceChildren();
  scrollTo(0, 0);
  resetBall();
};
addEventListener("keydown", (e) => {
  if (!intro.hidden) {
    if (e.key === "Escape") enter(true);
    return;
  }
  if (e.key === "Escape" && $(".chooser")?.open) {
    $(".chooser").open = false;
    return;
  }
  if (e.target.type === "search" || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === "/") {
    e.preventDefault();
    search.focus();
    return;
  }
  if (page === "C") {
    if (e.key === "Escape") switchTo("A");
    if (e.target.type === "range") return;
    if (["ArrowRight", "ArrowLeft"].includes(e.key)) {
      e.preventDefault();
      next(e.key === "ArrowRight" ? 1 : -1);
    }
    if (
      e.code === "Space" &&
      results.length &&
      !(
        e.target.tagName === "BUTTON" &&
        e.target.matches(":focus-visible") &&
        !e.target.dataset.page
      )
    ) {
      e.preventDefault();
      $(".control button").click();
    }
  }
});
resetBall();
