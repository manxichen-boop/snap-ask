const list = document.getElementById("list");

async function render() {
  const { history = [] } = await chrome.storage.local.get("history");
  document.getElementById("count").textContent = history.length ? `${history.length} 条` : "";
  list.innerHTML = "";
  if (!history.length) {
    list.innerHTML = '<div class="empty">还没有记录。点一下扩展图标试试。</div>';
    return;
  }

  history.forEach((h, i) => {
    const item = document.createElement("div");
    item.className = "item" + (i === 0 ? " latest open" : "");

    const meta = document.createElement("div");
    meta.className = "meta";
    const time = document.createElement("span");
    time.textContent = new Date(h.time).toLocaleString();
    const mode = document.createElement("span");
    mode.className = "tag"; mode.textContent = h.mode || "";
    const profile = document.createElement("span");
    profile.textContent = h.profile || "";
    const link = document.createElement("a");
    link.href = h.url || "#"; link.target = "_blank"; link.textContent = h.title || h.url || "";
    meta.append(time, mode, profile, link);

    const answer = document.createElement("div");
    answer.className = "answer";
    answer.textContent = h.answer;

    const actions = document.createElement("div");
    actions.className = "actions";
    const copy = button("复制答案", "primary", async () => {
      await navigator.clipboard.writeText(h.answer);
      copy.textContent = "已复制 ✓";
      setTimeout(() => copy.textContent = "复制答案", 1200);
    });
    const toggle = button(i === 0 ? "收起截图" : "看截图", "", () => {
      item.classList.toggle("open");
      toggle.textContent = item.classList.contains("open") ? "收起截图" : "看截图";
    });
    const del = button("删除", "danger", async () => {
      const { history = [] } = await chrome.storage.local.get("history");
      await chrome.storage.local.set({ history: history.filter(x => x.id !== h.id) });
    });
    actions.append(copy, toggle, del);

    const img = document.createElement("img");
    img.loading = "lazy";
    img.src = h.image;

    item.append(meta, answer, actions, img);
    list.appendChild(item);
  });
}

function button(text, cls, onclick) {
  const b = document.createElement("button");
  b.textContent = text;
  if (cls) b.className = cls;
  b.onclick = onclick;
  return b;
}

document.getElementById("clear").onclick = async () => {
  if (confirm("清空全部历史记录？")) await chrome.storage.local.set({ history: [] });
};
document.getElementById("settings").onclick = () => chrome.runtime.openOptionsPage();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.history) render();
});
render();
