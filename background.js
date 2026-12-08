importScripts("config.js");

const LONG_MAX_SCREENS = 8;        // 长截图最多拼几屏
const LONG_MAX_W = 1600, LONG_MAX_H = 8000;
const IMAGE_MAX_SIDE = 2400;       // 粘贴 / 网页图片的最长边
const SOURCE_LABEL = {
  full: "当前屏幕", region: "框选", fullpage: "整页长图",
  selection: "选中文字", image: "网页图片", paste: "粘贴"
};
let busy = false;

/* ---------------- 入口：图标、右键菜单、快捷键、粘贴白板 ---------------- */

// 点击扩展图标会打开迷你面板（popup.html），面板上的按钮通过消息让这里执行

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === "next-mode") return cycleMode();
  const method = METHODS.find(m => m.command === command);
  if (!method) return;
  if (method.key === "paste") return openPasteBoard();
  tab = tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  run(tab, method.key);
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const id = String(info.menuItemId);
  if (id === "cap:full") return run(tab, "full");
  if (id === "cap:region") return run(tab, "region");
  if (id === "cap:fullpage") return run(tab, "fullpage");
  if (id === "paste") return openPasteBoard();
  if (id === "ask:selection") return run(tab, "selection", { info });
  if (id === "ask:image") return run(tab, "image", { info });
  if (id === "history") return openResults();
  if (id === "settings") return chrome.runtime.openOptionsPage();
  if (id.startsWith("mode:")) return updateSettings(s => { s.activeModeId = id.slice(5); });
  if (id.startsWith("profile:")) return updateSettings(s => { s.activeProfileId = id.slice(8); });
});

// 迷你面板发来的消息
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "ask") {          // 白板里粘贴的图片或文字
    run({ title: "粘贴的内容", url: "" }, "paste", { image: msg.image, text: msg.text });
    sendResponse({ ok: true });
  } else if (msg?.type === "run") {   // 面板上的截图按钮
    currentPageTab().then(tab => run(tab, msg.how));
    sendResponse({ ok: true });
  } else if (msg?.type === "test") {  // 设置页的“测试”按钮
    testProfile(msg.profile).then(sendResponse);
    return true;                      // 异步回复
  }
});

// 画一张写着数字的小图，让模型读出来，能同时验证 Key、模型名和看图能力
async function testProfile(profile) {
  const canvas = new OffscreenCanvas(160, 80);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 160, 80);
  ctx.fillStyle = "#000"; ctx.font = "bold 48px sans-serif"; ctx.fillText("42", 50, 58);
  const image = await blobToDataUrl(await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 }));
  const mode = { prompt: "图片里写的数字是多少？只回答数字。", maxTokens: 1000 };
  const t0 = Date.now();
  const s = await loadSettings();
  try {
    const answer = (await analyze(profile, mode, { image }, { fast: s.geminiFast, timeoutSec: Number(s.timeoutSec) || 60 })).trim();
    if (!answer) return { ok: false, error: "调用成功但没有返回内容，试着把模式的“最多输出 tokens”调大" };
    return { ok: true, answer, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

// 用户正在看的网页标签（跳过面板窗口自己）
async function currentPageTab() {
  const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
  return (await chrome.tabs.query({ active: true, windowId: win.id }))[0];
}

chrome.notifications.onClicked.addListener((id) => {
  chrome.notifications.clear(id);
  openResults();
});

chrome.runtime.onInstalled.addListener(() => refreshUi());
chrome.runtime.onStartup.addListener(() => refreshUi());
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) refreshUi();
});

/* ---------------- 菜单与图标行为 ---------------- */

let uiChain = Promise.resolve();
function refreshUi() {
  uiChain = uiChain.then(async () => {
    const s = await loadSettings();
    await chrome.action.setPopup({ popup: "popup.html" });

    await chrome.contextMenus.removeAll();
    const add = (o) => chrome.contextMenus.create({ contexts: ["action"], ...o }, () => void chrome.runtime.lastError);
    const on = s.methods;

    // 扩展图标的右键菜单（顶层最多 6 项），只显示已开启的方式
    if (on.region) add({ id: "cap:region", title: "框选区域截图" });
    if (on.full) add({ id: "cap:full", title: "截当前屏幕" });
    if (on.fullpage) add({ id: "cap:fullpage", title: "截整页长图" });
    if (on.paste) add({ id: "paste", title: "粘贴图片提问…" });

    add({ id: "modes", title: `模式：${s.modes.find(m => m.id === s.activeModeId)?.name}` });
    s.modes.forEach(m => add({ id: "mode:" + m.id, parentId: "modes", type: "radio", title: m.name, checked: m.id === s.activeModeId }));

    add({ id: "more", title: "更多" });
    const active = s.profiles.find(p => p.id === s.activeProfileId);
    add({ id: "profiles", parentId: "more", title: `API：${active ? active.name : "未配置"}` });
    s.profiles.forEach(p => add({ id: "profile:" + p.id, parentId: "profiles", type: "radio", title: p.name, checked: p.id === s.activeProfileId }));
    add({ id: "history", parentId: "more", title: "历史记录" });
    add({ id: "settings", parentId: "more", title: "设置" });

    // 网页里的右键菜单
    if (on.selection) add({ id: "ask:selection", contexts: ["selection"], title: "snap-ask：问 AI「%s」" });
    if (on.image) add({ id: "ask:image", contexts: ["image"], title: "snap-ask：把这张图发给 AI" });
  }).catch(console.error);
  return uiChain;
}

async function updateSettings(fn) {
  const s = await loadSettings();
  fn(s);
  await saveSettings(s);
}

async function cycleMode() {
  const s = await loadSettings();
  const i = s.modes.findIndex(m => m.id === s.activeModeId);
  const next = s.modes[(i + 1) % s.modes.length];
  s.activeModeId = next.id;
  await saveSettings(s);
  notify({ ...s, notifyDuration: "3" }, "已切换模式", next.name);
}

// 打开面板并直接展开白板；打不开面板时（比如没有聚焦的浏览器窗口）改用小窗口
async function openPasteBoard() {
  const s = await loadSettings();
  if (!s.methods.paste) return notify({ ...s, notifyDuration: "3" }, "粘贴白板已关闭", "可以在设置页的“截图方式”里重新打开。");
  await chrome.storage.session.set({ openPaste: true });
  try {
    await chrome.action.openPopup();
  } catch {
    await chrome.storage.session.remove("openPaste");
    chrome.windows.create({ url: chrome.runtime.getURL("popup.html?window=1&paste=1"), type: "popup", width: 360, height: 480 });
  }
}

function openResults() {
  chrome.tabs.create({ url: chrome.runtime.getURL("result.html") });
}

/* ---------------- 主流程 ---------------- */

async function run(tab, how, extra = {}) {
  if (busy || !tab) return;
  busy = true;
  try {
    const s = await loadSettings();
    const mode = s.modes.find(m => m.id === s.activeModeId);
    const order = orderedProfiles(s);
    if (s.methods[how] === false) {
      const name = METHODS.find(m => m.key === how)?.name || how;
      notify({ ...s, notifyDuration: "3" }, `“${name}”已关闭`, "可以在设置页的“截图方式”里重新打开。");
      return;
    }
    if (!order.length) {
      notify(s, "还没配置 API", "请在设置页添加至少一个 API 配置。");
      chrome.runtime.openOptionsPage();
      return;
    }

    const input = await getInput(tab, how, extra);
    if (!input) return;                       // 用户取消了框选

    setBadge("…", "#4f46e5");
    const t0 = Date.now();
    const { answer, profile } = await askWithFallback(s, order, mode, input, how === "fullpage");
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const text = answer.trim() || "（AI 没有返回内容）";

    await saveHistory(s, {
      id: uid(), time: Date.now(), title: tab.title || "", url: tab.url || "",
      source: SOURCE_LABEL[how] || how, mode: mode.name, profile: `${profile.name} · ${profile.model} · ${secs} 秒`,
      answer: text, image: input.image || null, question: input.text || null
    });

    let copied = false;
    if (s.autoCopy) copied = await copyText(text).catch(() => false);

    const switched = profile.id !== order[0].id ? ` · 已改用 ${profile.name}` : "";
    notify(s, `${mode.name}${switched} · ${secs} 秒${copied ? " · 已复制" : ""}`, text);
    setBadge("✓", "#16a34a");
  } catch (err) {
    console.error(err);
    notify(await loadSettings(), "失败", err.message || String(err));
    setBadge("!", "#dc2626");
  } finally {
    busy = false;
    setTimeout(() => chrome.action.setBadgeText({ text: "" }), 4000);
  }
}

// 根据方式拿到要发给 AI 的内容：{ image } 或 { text }
async function getInput(tab, how, extra) {
  switch (how) {
    case "full":
      return { image: await captureVisible(tab) };

    case "region": {
      const shot = await captureVisible(tab);  // 先截图，框选层就不会出现在图里
      const rect = await pickRegion(tab.id);
      return rect ? { image: await cropImage(shot, rect) } : null;
    }

    case "fullpage":
      return { image: await captureFullPage(tab) };

    case "selection": {
      const text = (await getSelectedText(tab, extra.info)).trim();
      if (!text) throw new Error("没有拿到选中的文字。");
      return { text: text.slice(0, 20000) };
    }

    case "image":
      return { image: await loadImage(extra.info.srcUrl, { credentials: "include" }) };

    case "paste":
      if (extra.image) return { image: await loadImage(extra.image) };
      if (extra.text?.trim()) return { text: extra.text.trim().slice(0, 20000) };
      throw new Error("剪贴板里没有图片或文字。");
  }
  throw new Error("未知的截图方式：" + how);
}

function orderedProfiles(s) {
  const usable = s.profiles.filter(p => p.apiKey && p.baseUrl && p.model);
  const active = usable.find(p => p.id === s.activeProfileId);
  return active ? [active, ...usable.filter(p => p !== active)] : usable;
}

async function askWithFallback(s, order, mode, input, keepSize = false) {
  const list = s.fallback ? order : order.slice(0, 1);
  const opts = { fast: s.geminiFast, timeoutSec: Number(s.timeoutSec) || 60, keepSize };
  const errors = [];
  for (const profile of list) {
    try {
      return { answer: await analyze(profile, mode, input, opts), profile };
    } catch (e) {
      errors.push(list.length > 1 ? `${profile.name}：${friendlyError(e)}` : friendlyError(e));
    }
  }
  throw new Error(errors.join("\n"));
}

/* ---------------- 截图：当前屏幕 / 框选 ---------------- */

async function captureVisible(tab) {
  try {
    return await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 85 });
  } catch {
    throw new Error("这个页面不能截图（比如 chrome:// 页面或扩展商店）。");
  }
}

async function pickRegion(tabId) {
  let res;
  try {
    [res] = await chrome.scripting.executeScript({ target: { tabId }, func: regionPicker });
  } catch {
    throw new Error("这个页面不能框选，请改用整页截图。");
  }
  return res?.result || null;
}

// 注入到网页里执行：画一个遮罩层，让用户拖框，返回框的位置
function regionPicker() {
  return new Promise((resolve) => {
    const root = document.createElement("div");
    root.style.cssText = "position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:rgba(0,0,0,.3);user-select:none;";
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;display:none;border:2px solid #6366f1;box-shadow:0 0 0 100vmax rgba(0,0,0,.3);pointer-events:none;";
    const tip = document.createElement("div");
    tip.textContent = "拖动鼠标选择区域 · Esc 取消";
    tip.style.cssText = "position:fixed;top:16px;left:50%;transform:translateX(-50%);padding:6px 14px;border-radius:8px;background:#111827;color:#fff;font:13px -apple-system,sans-serif;pointer-events:none;";
    root.append(box, tip);
    document.documentElement.appendChild(root);

    let sx = 0, sy = 0, dragging = false;
    const rectFrom = (e) => ({
      x: Math.min(sx, e.clientX), y: Math.min(sy, e.clientY),
      w: Math.abs(e.clientX - sx), h: Math.abs(e.clientY - sy)
    });
    const draw = (r) => Object.assign(box.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px" });
    const finish = (result) => {
      root.remove();
      document.removeEventListener("keydown", onKey, true);
      resolve(result);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(null); }
    };
    document.addEventListener("keydown", onKey, true);

    root.addEventListener("mousedown", (e) => {
      e.preventDefault();
      dragging = true; sx = e.clientX; sy = e.clientY;
      tip.remove();
      root.style.background = "transparent";
      box.style.display = "block";
      draw({ x: sx, y: sy, w: 0, h: 0 });
    });
    root.addEventListener("mousemove", (e) => { if (dragging) draw(rectFrom(e)); });
    root.addEventListener("mouseup", (e) => {
      if (!dragging) return;
      const r = rectFrom(e);
      if (r.w < 8 || r.h < 8) return finish(null);
      finish({ ...r, vw: window.innerWidth, vh: window.innerHeight });
    });
  });
}

async function cropImage(dataUrl, r) {
  const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const kx = bmp.width / r.vw, ky = bmp.height / r.vh;   // 截图像素 / 网页 CSS 像素
  const w = Math.max(1, Math.round(r.w * kx)), h = Math.max(1, Math.round(r.h * ky));
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext("2d").drawImage(bmp, r.x * kx, r.y * ky, r.w * kx, r.h * ky, 0, 0, w, h);
  return blobToDataUrl(await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 }));
}

/* ---------------- 截图：整页长图 ---------------- */

async function captureFullPage(tab) {
  const exec = async (func, args = []) =>
    (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args }))[0]?.result;

  let page;
  try {
    page = await exec(pageMetrics);
  } catch {
    throw new Error("这个页面不能截长图（比如 chrome:// 页面），请改用普通截图。");
  }

  const positions = [];
  for (let y = 0; y < page.scrollH && positions.length < LONG_MAX_SCREENS; y += page.vh) positions.push(y);

  const shots = [];
  try {
    for (let i = 0; i < positions.length; i++) {
      setBadge(`${i + 1}/${positions.length}`, "#4f46e5");
      // 从第二屏开始隐藏固定的顶栏 / 侧栏，避免在长图里重复出现
      const y = await exec(scrollToY, [positions[i], i === 1]);
      await sleep(i === 0 ? 200 : 600);       // Chrome 限制每秒最多截 2 次，同时等页面渲染
      shots.push({ y, img: await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" }) });
    }
  } finally {
    await exec(restorePage, [page.origY]).catch(() => {});
  }

  // 拼接
  const first = await createImageBitmap(await (await fetch(shots[0].img)).blob());
  const k = first.width / page.vw;
  const cssH = Math.min(page.scrollH, shots.at(-1).y + page.vh);
  const W = first.width, H = Math.round(cssH * k);
  const scale = Math.min(1, LONG_MAX_W / W, LONG_MAX_H / H);
  const canvas = new OffscreenCanvas(Math.round(W * scale), Math.round(H * scale));
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  for (const shot of shots) {
    const bmp = shot === shots[0] ? first : await createImageBitmap(await (await fetch(shot.img)).blob());
    ctx.drawImage(bmp, 0, Math.round(shot.y * k));
  }
  return blobToDataUrl(await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 }));
}

// 以下三个函数注入到网页里执行
function pageMetrics() {
  const d = document.documentElement;
  return {
    scrollH: Math.max(d.scrollHeight, document.body ? document.body.scrollHeight : 0),
    vh: window.innerHeight, vw: window.innerWidth, origY: window.scrollY
  };
}

function scrollToY(y, hideFixed) {
  const d = document.documentElement;
  if (!window.__snapAsk) {
    window.__snapAsk = { behavior: d.style.scrollBehavior, hidden: [] };
    d.style.scrollBehavior = "auto";
  }
  if (hideFixed) {
    for (const el of document.querySelectorAll("body *")) {
      const pos = getComputedStyle(el).position;
      if (pos === "fixed" || pos === "sticky") {
        window.__snapAsk.hidden.push([el, el.style.visibility]);
        el.style.visibility = "hidden";
      }
    }
  }
  window.scrollTo(0, y);
  return window.scrollY;
}

function restorePage(y) {
  const st = window.__snapAsk;
  if (!st) return;
  st.hidden.forEach(([el, v]) => { el.style.visibility = v; });
  window.scrollTo(0, y);
  document.documentElement.style.scrollBehavior = st.behavior;
  delete window.__snapAsk;
}

/* ---------------- 选中文字 / 图片 ---------------- */

// 右键菜单会带上 info；用快捷键时没有，就在所有框架里找选中的文字
async function getSelectedText(tab, info) {
  try {
    const target = { tabId: tab.id };
    if (info?.frameId) target.frameIds = [info.frameId];
    else if (!info) target.allFrames = true;
    const results = await chrome.scripting.executeScript({ target, func: () => window.getSelection().toString() });
    const hit = results.map(r => r.result).find(t => t && t.trim());
    if (hit) return hit;                           // 这样能保留换行
  } catch {}
  if (!info) throw new Error("没有选中文字，或者这个页面不能读取选中内容。");
  return info.selectionText || "";
}

// 读入任意图片（网址或 data URL），统一转成 JPEG 并限制尺寸
async function loadImage(src, fetchOpts = {}, maxSide = IMAGE_MAX_SIDE) {
  let blob;
  try {
    const res = await fetch(src, fetchOpts);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    blob = await res.blob();
  } catch (e) {
    throw new Error("图片下载失败：" + (e.message || e));
  }
  let bmp;
  try {
    bmp = await createImageBitmap(blob);
  } catch {
    throw new Error("这种图片格式读不了（比如 SVG），请改用框选截图。");
  }
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";                         // 透明背景的 PNG 垫成白底
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  return blobToDataUrl(await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 }));
}

async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type};base64,${btoa(bin)}`;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/* ---------------- 调用 AI ---------------- */

function buildPrompt(mode, input) {
  if (!input.text) return mode.prompt;
  return `${mode.prompt}\n\n（这次没有截图，题目是下面这段文字。）\n\n${input.text}`;
}

async function analyze(profile, mode, input, opts = {}) {
  const base = profile.baseUrl.replace(/\/+$/, "");
  const maxTokens = Number(mode.maxTokens) || 800;
  const prompt = buildPrompt(mode, input);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), (opts.timeoutSec || 60) * 1000);

  try {
    if (profile.format === "gemini") {
      let image = input.image;
      // 速度优先：截图最长边压到 1280 像素，图片越小，Gemini 读得越快（长截图除外，压了会看不清字）
      if (opts.fast && image && !opts.keepSize) image = await loadImage(image, {}, 1280);
      return await callGemini(base, profile, prompt, image, ctrl.signal, opts.fast);
    }

    if (profile.format === "anthropic") {
      const content = [{ type: "text", text: prompt }];
      if (input.image) content.unshift({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: input.image.split(",")[1] } });
      const res = await fetch(`${base}/v1/messages`, {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          "content-type": "application/json",
          "x-api-key": profile.apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true"
        },
        body: JSON.stringify({ model: profile.model, max_tokens: maxTokens, messages: [{ role: "user", content }] })
      });
      const json = await readJson(res);
      return (json.content || []).filter(b => b.type === "text").map(b => b.text).join("\n");
    }

    // OpenAI 兼容格式（OpenAI / 通义 / 智谱 / 其他）
    const content = input.image
      ? [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: input.image } }]
      : prompt;
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "content-type": "application/json", "authorization": `Bearer ${profile.apiKey}` },
      body: JSON.stringify({ model: profile.model, max_tokens: maxTokens, messages: [{ role: "user", content }] })
    });
    const json = await readJson(res);
    const out = json.choices?.[0]?.message?.content;
    return Array.isArray(out) ? out.map(c => c.text || "").join("\n") : (out || "");
  } finally {
    clearTimeout(timer);
  }
}

// Google Gemini 原生接口（generateContent）
// Gemini 默认会先“思考”再回答，这是变慢的主要原因。按顺序尝试更省思考的设置，
// 模型不支持某个设置时（返回 400）就换下一个，并记住哪个能用，下次直接用。
const GEMINI_FAST = [
  { thinkingConfig: { thinkingLevel: "minimal" } },   // Gemini 3 Flash / Flash-Lite：几乎不思考
  { thinkingConfig: { thinkingLevel: "low" } },       // Gemini 3 Pro 最低只能到 low
  { thinkingConfig: { thinkingBudget: 0 } },          // Gemini 2.5 Flash：关闭思考
  {}                                                  // 都不支持就用默认
];
const GEMINI_NORMAL = [{ thinkingConfig: { thinkingLevel: "low" } }, {}];
const geminiConfigIndex = new Map();                  // 模型 → 能用的设置序号

async function callGemini(base, profile, prompt, image, signal, fast) {
  const url = `${base}/v1beta/models/${encodeURIComponent(profile.model)}:generateContent`;
  const parts = [{ text: prompt }];
  if (image) parts.push({ inline_data: { mime_type: "image/jpeg", data: image.split(",")[1] } });
  const configs = fast ? GEMINI_FAST : GEMINI_NORMAL;
  const cacheKey = `${fast}|${profile.model}`;

  let res;
  for (let i = geminiConfigIndex.get(cacheKey) ?? 0; i < configs.length; i++) {
    res = await fetch(url, {
      method: "POST",
      signal,
      headers: { "content-type": "application/json", "x-goog-api-key": profile.apiKey },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: configs[i] })
    });
    if (res.status === 400 && i < configs.length - 1 && /thinking|budget|level/i.test(await res.clone().text())) continue;
    if (res.ok) geminiConfigIndex.set(cacheKey, i);
    break;
  }
  const json = await readJson(res);

  const cand = json.candidates?.[0];
  const text = (cand?.content?.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join("\n");
  if (!text && json.promptFeedback?.blockReason) throw new Error(`Gemini 拒绝了这个请求（${json.promptFeedback.blockReason}）`);
  if (!text && cand?.finishReason && cand.finishReason !== "STOP") throw new Error(`Gemini 没有返回答案（${cand.finishReason}）`);
  return text;
}

async function readJson(res) {
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) {
    const msg = json?.error?.message || json?.message || text.slice(0, 200);
    throw new Error(`HTTP ${res.status}：${msg}`);
  }
  return json || {};
}

function friendlyError(err) {
  if (err.name === "AbortError") return "请求超时：可以在设置里打开 Gemini 速度优先、换成 Flash-Lite 模型，或者把超时时间调长";
  const m = String(err.message || err);
  if (/HTTP 40[13]/.test(m)) return "API Key 无效或没有权限 · " + m;
  if (/Failed to fetch/i.test(m)) return "连不上 API 地址，检查网络或地址是否填对";
  return m.slice(0, 200);
}

/* ---------------- 历史、复制、通知 ---------------- */

async function saveHistory(s, entry) {
  const { history = [] } = await chrome.storage.local.get("history");
  history.unshift(entry);
  await chrome.storage.local.set({ history: history.slice(0, Math.max(1, Number(s.historyLimit) || 20)) });
}

async function copyText(text) {
  try {
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["CLIPBOARD"],
      justification: "把 AI 的答案复制到剪贴板"
    });
  } catch {} // 已经存在就直接用
  const res = await chrome.runtime.sendMessage({ target: "offscreen", type: "copy", text });
  return !!res?.ok;
}

function notify(s, title, message) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title,
    message: String(message).slice(0, 500),
    priority: 2,
    requireInteraction: s.notifyDuration === "sticky",
    silent: !!s.silent
  }, (id) => {
    const sec = Number(s.notifyDuration);
    if (id && sec > 0) setTimeout(() => chrome.notifications.clear(id), sec * 1000);
  });
}

function setBadge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}
