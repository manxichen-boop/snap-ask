importScripts("config.js");

const TIMEOUT_MS = 60_000;

chrome.action.onClicked.addListener(async (tab) => {
  const cfg = { ...DEFAULTS, ...(await chrome.storage.sync.get(null)) };

  if (!cfg.apiKey || !cfg.baseUrl || !cfg.model) {
    notify("还没配置 API", "请在设置页填写 API Key、地址和模型。");
    chrome.runtime.openOptionsPage();
    return;
  }

  setBadge("…", "#4f46e5");
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 80 });
    const answer = (await analyze(cfg, dataUrl)).trim();

    await chrome.storage.local.set({
      last: { answer, time: Date.now(), title: tab.title || "", url: tab.url || "", image: dataUrl }
    });

    notify("答案", answer || "（AI 没有返回内容）");
    setBadge("✓", "#16a34a");
  } catch (err) {
    console.error(err);
    notify("分析失败", friendlyError(err));
    setBadge("!", "#dc2626");
  } finally {
    setTimeout(() => chrome.action.setBadgeText({ text: "" }), 4000);
  }
});

// 点击通知 → 打开结果页（截图 + 完整答案）
chrome.notifications.onClicked.addListener((id) => {
  chrome.notifications.clear(id);
  chrome.tabs.create({ url: chrome.runtime.getURL("result.html") });
});

async function analyze(cfg, dataUrl) {
  const base = cfg.baseUrl.replace(/\/+$/, "");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);

  try {
    if (cfg.format === "anthropic") {
      const res = await fetch(`${base}/v1/messages`, {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          "content-type": "application/json",
          "x-api-key": cfg.apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true"
        },
        body: JSON.stringify({
          model: cfg.model,
          max_tokens: Number(cfg.maxTokens) || 300,
          messages: [{
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: "image/jpeg", data: dataUrl.split(",")[1] } },
              { type: "text", text: cfg.prompt }
            ]
          }]
        })
      });
      const json = await readJson(res);
      return (json.content || []).filter(b => b.type === "text").map(b => b.text).join("\n");
    }

    // OpenAI 兼容格式（OpenAI / 通义 / 智谱 / 其他）
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "content-type": "application/json", "authorization": `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: Number(cfg.maxTokens) || 300,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: cfg.prompt },
            { type: "image_url", image_url: { url: dataUrl } }
          ]
        }]
      })
    });
    const json = await readJson(res);
    const content = json.choices?.[0]?.message?.content;
    return Array.isArray(content) ? content.map(c => c.text || "").join("\n") : (content || "");
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(res) {
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  if (!res.ok) {
    const msg = json?.error?.message || json?.message || text.slice(0, 200);
    throw new Error(`HTTP ${res.status}：${msg}`);
  }
  return json || {};
}

function friendlyError(err) {
  if (err.name === "AbortError") return "请求超时（60 秒），检查网络或换个更快的模型。";
  const m = String(err.message || err);
  if (/Cannot access|chrome:\/\/|cannot be scripted|captureVisibleTab/i.test(m))
    return "这个页面不能截图（比如 chrome:// 页面或扩展商店）。";
  if (/401|403/.test(m)) return "API Key 无效或没有权限：" + m;
  return m.slice(0, 250);
}

function notify(title, message) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title,
    message: message.slice(0, 500),
    priority: 2
  });
}

function setBadge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}
