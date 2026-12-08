const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const isWindow = params.has("window");
if (isWindow) document.body.classList.add("window");

const ICONS = {
  region:    '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/>',
  full:      '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/>',
  fullpage:  '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M12 8v7M9 12l3 3 3-3"/>',
  paste:     '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h4"/>',
  selection: '<path d="M5 6h14M5 12h9M5 18h11"/><path d="M17 10v10"/>'
};
const BUTTON_ORDER = ["region", "full", "fullpage", "paste", "selection"];   // “网页图片”只能右键网页图片使用
let sending = false;

(async () => {
  const s = await loadSettings();

  // 模式
  s.modes.forEach(m => $("mode").add(new Option(m.name, m.id, false, m.id === s.activeModeId)));
  $("mode").onchange = async () => {
    const cur = await loadSettings();
    cur.activeModeId = $("mode").value;
    await saveSettings(cur);
  };

  // API 状态
  const usable = s.profiles.filter(p => p.apiKey && p.baseUrl && p.model);
  const active = usable.find(p => p.id === s.activeProfileId) || usable[0];
  $("api").textContent = active ? `API：${active.name} · ${active.model}` : "API：未配置";
  $("warn").hidden = !!active;

  // 按钮
  const cmds = await chrome.commands.getAll();
  const enabled = BUTTON_ORDER.filter(k => s.methods[k]);
  enabled.forEach((key, i) => {
    const m = METHODS.find(x => x.key === key);
    const shortcut = cmds.find(c => c.name === m.command)?.shortcut;
    const b = document.createElement("button");
    b.className = "btn";
    b.id = "btn-" + key;
    b.disabled = !active;
    b.title = m.desc;
    b.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[key]}</svg><span class="txt"><span class="name"></span><span class="key"></span></span>`;
    b.querySelector(".name").textContent = key === "selection" ? "问选中的文字" : m.name;
    b.querySelector(".key").textContent = shortcut ? `${i + 1} · ${shortcut}` : `按 ${i + 1}`;
    b.onclick = () => (key === "paste" ? toggleBoard() : trigger(key));
    $("buttons").appendChild(b);
  });
  if (enabled.length % 2 === 1) $("buttons").lastElementChild?.classList.add("wide");
  if (!enabled.length) $("buttons").innerHTML = '<div style="grid-column:1/-1;color:#6b7280">所有截图方式都关了，可以在设置里打开。</div>';

  // 数字键快速触发
  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "SELECT" || e.metaKey || e.ctrlKey || e.altKey) return;
    const key = enabled[Number(e.key) - 1];
    if (key) { e.preventDefault(); document.getElementById("btn-" + key)?.click(); }
    if (e.key === "Escape") window.close();
  });

  // 最近一次答案
  const { history = [] } = await chrome.storage.local.get("history");
  if (history[0]) {
    $("last").hidden = false;
    $("last").textContent = "最近：" + history[0].answer.replace(/\s+/g, " ");
    $("last").title = history[0].answer;
  }

  // 用快捷键 / 右键菜单打开时，直接展开白板
  const { openPaste } = await chrome.storage.session.get("openPaste");
  if (openPaste || params.has("paste")) {
    await chrome.storage.session.remove("openPaste");
    if (s.methods.paste && active) toggleBoard(true);
  }
})();

$("settings").onclick = () => { chrome.runtime.openOptionsPage(); window.close(); };
$("goSettings").onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); window.close(); };
$("history").onclick = $("last").onclick = (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: chrome.runtime.getURL("result.html") });
  window.close();
};

// 截图类：交给后台执行，面板先关掉，框选时才不会挡住网页
async function trigger(how) {
  await chrome.runtime.sendMessage({ type: "run", how });
  window.close();
}

/* ---------------- 粘贴白板 ---------------- */

function toggleBoard(force) {
  const show = force ?? $("board").hidden;
  $("board").hidden = !show;
  $("btn-paste")?.classList.toggle("on", show);
  if (show) $("drop").focus();
}

function setStatus(text, cls = "") {
  $("status").textContent = text;
  $("status").className = cls;
}

async function send(payload) {
  if (sending) return;
  sending = true;
  const drop = $("drop");
  drop.innerHTML = "";
  if (payload.image) {
    const img = new Image();
    img.src = payload.image;
    drop.appendChild(img);
  } else {
    const t = document.createElement("div");
    t.className = "pasted-text";
    t.textContent = payload.text.slice(0, 400);
    drop.appendChild(t);
  }
  try {
    await chrome.runtime.sendMessage({ type: "ask", ...payload });
    setStatus("已发送，答案会用通知告诉你 ✓", "ok");
    setTimeout(() => window.close(), 700);
  } catch (e) {
    sending = false;
    setStatus("发送失败：" + (e.message || e), "err");
  }
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

async function sendFile(files) {
  const file = [...files].find(f => f && f.type.startsWith("image/"));
  if (!file) return false;
  send({ image: await readFile(file) });
  return true;
}

document.addEventListener("paste", async (e) => {
  if ($("board").hidden) return;
  e.preventDefault();
  const items = [...(e.clipboardData?.items || [])];
  const img = items.find(i => i.kind === "file" && i.type.startsWith("image/"));
  if (img) return sendFile([img.getAsFile()]);
  const text = e.clipboardData?.getData("text/plain");
  if (text?.trim()) return send({ text });
  setStatus("剪贴板里没有图片或文字。", "err");
});

$("drop").addEventListener("dragover", (e) => { e.preventDefault(); $("drop").classList.add("drag"); });
$("drop").addEventListener("dragleave", () => $("drop").classList.remove("drag"));
$("drop").addEventListener("drop", async (e) => {
  e.preventDefault();
  $("drop").classList.remove("drag");
  if (!(await sendFile(e.dataTransfer.files))) setStatus("只支持图片文件。", "err");
});
