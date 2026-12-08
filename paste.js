const board = document.getElementById("board");
const statusEl = document.getElementById("status");
const modeSel = document.getElementById("mode");
const isWindow = new URLSearchParams(location.search).has("window");
let sent = false;

if (isWindow) document.body.classList.add("window");
board.focus();

(async () => {
  const s = await loadSettings();
  s.modes.forEach(m => modeSel.add(new Option(m.name, m.id, false, m.id === s.activeModeId)));
  modeSel.onchange = async () => {
    const cur = await loadSettings();
    cur.activeModeId = modeSel.value;
    await saveSettings(cur);
    board.focus();
  };
})();

function setStatus(text, cls = "") {
  statusEl.textContent = text;
  statusEl.className = cls;
}

async function send(payload, previewSrc) {
  if (sent) return;
  sent = true;
  if (previewSrc) {
    board.innerHTML = "";
    const img = new Image();
    img.src = previewSrc;
    board.appendChild(img);
  } else {
    board.textContent = payload.text.slice(0, 300);
  }
  try {
    await chrome.runtime.sendMessage({ type: "ask", ...payload });
    setStatus("已发送，结果会用通知告诉你 ✓", "ok");
    setTimeout(() => window.close(), 700);
  } catch (e) {
    sent = false;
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

async function handleFiles(files) {
  const file = [...files].find(f => f.type.startsWith("image/"));
  if (!file) return false;
  const dataUrl = await readFile(file);
  send({ image: dataUrl }, dataUrl);
  return true;
}

document.addEventListener("paste", async (e) => {
  e.preventDefault();
  const items = [...(e.clipboardData?.items || [])];
  const imgItem = items.find(i => i.kind === "file" && i.type.startsWith("image/"));
  if (imgItem) return handleFiles([imgItem.getAsFile()]);
  const text = e.clipboardData?.getData("text/plain");
  if (text?.trim()) return send({ text });
  setStatus("剪贴板里没有图片或文字。", "err");
});

board.addEventListener("dragover", (e) => { e.preventDefault(); board.classList.add("drag"); });
board.addEventListener("dragleave", () => board.classList.remove("drag"));
board.addEventListener("drop", async (e) => {
  e.preventDefault();
  board.classList.remove("drag");
  if (!(await handleFiles(e.dataTransfer.files))) setStatus("只支持图片文件。", "err");
});

document.addEventListener("keydown", (e) => { if (e.key === "Escape") window.close(); });
