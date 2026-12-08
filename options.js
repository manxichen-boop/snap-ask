const $ = (id) => document.getElementById(id);
let S;
let saveTimer;

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await saveSettings(S);
    $("status").textContent = "已保存 ✓";
    setTimeout(() => $("status").textContent = "", 1500);
  }, 300);
}

function fillPresetSelect(sel) {
  for (const [key, p] of Object.entries(PRESETS)) sel.add(new Option(p.label, key));
}

/* ---------- API 配置 ---------- */

function renderProfiles() {
  const box = $("profiles");
  box.innerHTML = "";
  if (!S.profiles.length) {
    box.innerHTML = '<div class="empty">还没有配置。在右上角选一个服务商，然后点“添加”。</div>';
    return;
  }
  S.profiles.forEach((p) => {
    const el = $("profileTpl").content.firstElementChild.cloneNode(true);
    const isActive = p.id === S.activeProfileId;
    el.classList.toggle("active", isActive);

    const radio = el.querySelector("input[type=radio]");
    radio.checked = isActive;
    radio.onchange = () => { S.activeProfileId = p.id; scheduleSave(); renderProfiles(); };

    fillPresetSelect(el.querySelector('[data-k="provider"]'));
    el.querySelectorAll("[data-k]").forEach((input) => {
      const k = input.dataset.k;
      input.value = p[k] ?? "";
      input.addEventListener("input", () => {
        p[k] = input.value.trim();
        if (k === "provider") {
          const preset = PRESETS[p.provider];
          Object.assign(p, { format: preset.format, baseUrl: preset.baseUrl, model: preset.model });
          if (!p.name || Object.values(PRESETS).some(x => x.label === p.name)) p.name = preset.label;
          renderProfiles();
        }
        scheduleSave();
      });
    });

    setupModelPicker(el, p);

    const keyInput = el.querySelector('[data-k="apiKey"]');
    el.querySelector(".show").onclick = (e) => {
      const hidden = keyInput.type === "password";
      keyInput.type = hidden ? "text" : "password";
      e.target.textContent = hidden ? "隐藏" : "显示";
    };

    el.querySelector(".del").onclick = () => {
      if (!confirm(`删除配置“${p.name}”？`)) return;
      S.profiles = S.profiles.filter(x => x !== p);
      if (S.activeProfileId === p.id) S.activeProfileId = S.profiles[0]?.id || "";
      scheduleSave(); renderProfiles();
    };
    box.appendChild(el);
  });
}

/* ---------- 自动获取模型列表 ---------- */

const modelCache = new Map();   // 缓存键：格式|地址|Key → { models } 或 { error }

function setupModelPicker(el, p) {
  const sel = el.querySelector(".model-select");
  const input = el.querySelector('[data-k="model"]');
  const status = el.querySelector(".model-status");
  let timer;

  const say = (text, cls = "") => { status.textContent = text; status.className = "model-status " + cls; };
  const manual = () => { sel.hidden = true; input.hidden = false; };

  function show(models) {
    sel.innerHTML = "";
    if (!p.model || !models.includes(p.model)) {
      // 当前没有模型或模型不在列表里：优先用预设的默认模型，否则选第一个
      const preset = PRESETS[p.provider]?.model;
      const pick = !p.model && models.includes(preset) ? preset : (!p.model ? models[0] : null);
      if (pick) { p.model = pick; input.value = pick; scheduleSave(); }
    }
    if (p.model && !models.includes(p.model)) sel.add(new Option(`${p.model}（不在列表里）`, p.model));
    models.forEach(m => sel.add(new Option(m, m)));
    sel.add(new Option("✎ 手动输入…", "__manual"));
    sel.value = p.model;
    sel.hidden = false; input.hidden = true;
    const bad = !models.includes(p.model);
    say(bad ? "Key 有效，但服务商返回的列表里没有这个模型（有些服务商的列表不完整），点“测试”确认能不能用"
            : `✓ Key 有效，找到 ${models.length} 个可用模型`, bad ? "warn" : "ok");
  }

  // 用一张小图片真实调用一次
  el.querySelector(".test").onclick = async (e) => {
    e.preventDefault();
    if (!p.apiKey || !p.baseUrl || !p.model) return say("先填好 API 地址、Key 和模型", "err");
    const btn = e.currentTarget;
    btn.disabled = true;
    say(`正在用 ${p.model} 测试…`);
    try {
      const r = await chrome.runtime.sendMessage({ type: "test", profile: { ...p } });
      if (r?.ok) say(`✓ 测试成功（${(r.ms / 1000).toFixed(1)} 秒）：${r.answer.slice(0, 60)}`, "ok");
      else say("✗ 测试失败：" + (r?.error || "后台没有响应，请在 chrome://extensions 刷新插件"), "err");
    } catch (err) {
      say("✗ 测试失败：" + err.message, "err");
    } finally {
      btn.disabled = false;
    }
  };

  async function load(force = false) {
    if (!p.apiKey || !p.baseUrl) { manual(); say(p.apiKey ? "" : "填好 API Key 后会自动获取模型列表"); return; }
    const key = `${p.format}|${p.baseUrl}|${p.apiKey}`;
    if (force) modelCache.delete(key);
    if (!modelCache.has(key)) {
      say("正在获取模型列表…");
      try { modelCache.set(key, { models: await fetchModels(p) }); }
      catch (e) { modelCache.set(key, { error: e.message }); }
    }
    if (`${p.format}|${p.baseUrl}|${p.apiKey}` !== key) return;   // 等待期间用户又改了
    const r = modelCache.get(key);
    if (r.error) { manual(); say(r.error, "err"); }
    else if (!r.models.length) { manual(); say("没有找到能看图的模型，请手动填写", "warn"); }
    else show(r.models);
  }

  sel.onchange = () => {
    if (sel.value === "__manual") { manual(); input.focus(); input.select(); say("手动输入模型名，要和服务商文档里的一字不差"); return; }
    p.model = input.value = sel.value;
    scheduleSave();
    say(`✓ 已选择 ${p.model}`, "ok");
  };
  el.querySelector(".refresh").onclick = (e) => { e.preventDefault(); load(true); };
  ["apiKey", "baseUrl", "format"].forEach(k => {
    el.querySelector(`[data-k="${k}"]`).addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(load, 700);
    });
  });
  load();
}

// 向服务商查询这个 Key 能用的模型，只保留能看图、能对话的
async function fetchModels(p) {
  const base = p.baseUrl.replace(/\/+$/, "");
  let url, headers = {};
  if (p.format === "gemini") {
    url = `${base}/v1beta/models?pageSize=1000`;
    headers["x-goog-api-key"] = p.apiKey;
  } else if (p.format === "anthropic") {
    url = `${base}/v1/models?limit=1000`;
    Object.assign(headers, { "x-api-key": p.apiKey, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" });
  } else {
    url = `${base}/models`;
    headers.authorization = `Bearer ${p.apiKey}`;
  }

  let res;
  try {
    res = await fetch(url, { headers });
  } catch {
    throw new Error("连不上这个 API 地址，检查地址和网络");
  }
  if (res.status === 401 || res.status === 403) throw new Error("✗ API Key 无效或没有权限");
  if (res.status === 400) {
    const t = await res.text();
    throw new Error(/key/i.test(t) ? "✗ API Key 无效" : "请求出错：" + t.slice(0, 120));
  }
  if (res.status === 404) throw new Error("这个服务商不提供模型列表，请手动填写模型名");
  if (!res.ok) throw new Error(`获取失败（HTTP ${res.status}），请手动填写`);
  const json = await res.json();

  const skip = /embed|tts|whisper|dall-e|moderation|audio|realtime|transcri|translate|davinci|babbage|imagen|image-gen|-image|sora|veo|live|robotics|computer-use|aqa|search|rerank/i;
  let ids;
  if (p.format === "gemini") {
    ids = (json.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map(m => m.name.replace(/^models\//, ""))
      .filter(id => id.startsWith("gemini"));
  } else {
    ids = (json.data || []).filter(m => {
      const inputs = m.architecture?.input_modalities;      // OpenRouter 会标明输入类型
      return !inputs || inputs.includes("image");
    }).map(m => m.id);
  }
  return [...new Set(ids.filter(id => id && !skip.test(id)))].sort();
}

$("addProfile").onclick = () => {
  const p = newProfile($("newProfilePreset").value);
  S.profiles.push(p);
  if (!S.activeProfileId) S.activeProfileId = p.id;
  scheduleSave(); renderProfiles();
  $("profiles").lastElementChild?.querySelector('[data-k="apiKey"]')?.focus();
};

/* ---------- 模式 ---------- */

function renderModes() {
  const box = $("modes");
  box.innerHTML = "";
  S.modes.forEach((m) => {
    const el = $("modeTpl").content.firstElementChild.cloneNode(true);
    const isActive = m.id === S.activeModeId;
    el.classList.toggle("active", isActive);

    const radio = el.querySelector("input[type=radio]");
    radio.checked = isActive;
    radio.onchange = () => { S.activeModeId = m.id; scheduleSave(); renderModes(); };

    el.querySelectorAll("[data-k]").forEach((input) => {
      const k = input.dataset.k;
      input.value = m[k] ?? "";
      input.addEventListener("input", () => {
        m[k] = k === "maxTokens" ? Number(input.value) || 800 : input.value;
        scheduleSave();
      });
    });

    el.querySelector(".del").onclick = () => {
      if (S.modes.length === 1) return alert("至少要保留一个模式。");
      if (!confirm(`删除模式“${m.name}”？`)) return;
      S.modes = S.modes.filter(x => x !== m);
      if (S.activeModeId === m.id) S.activeModeId = S.modes[0].id;
      scheduleSave(); renderModes();
    };
    box.appendChild(el);
  });
}

$("addMode").onclick = () => {
  S.modes.push(newMode());
  scheduleSave(); renderModes();
  $("modes").lastElementChild?.querySelector('[data-k="name"]')?.select();
};

$("resetModes").onclick = () => {
  if (!confirm("恢复成默认的 4 个模式？你自己改过或新增的模式会被覆盖。")) return;
  S.modes = clone(DEFAULT_MODES);
  S.activeModeId = S.modes[0].id;
  scheduleSave(); renderModes();
};

/* ---------- 截图方式与快捷键 ---------- */

function renderMethods() {
  const body = $("methods");
  body.innerHTML = "";
  METHODS.forEach((m) => {
    const tr = document.createElement("tr");
    tr.classList.toggle("off", !S.methods[m.key]);
    tr.innerHTML = `
      <td><label class="switch"><input type="checkbox"><span></span></label></td>
      <td><b></b><div class="desc"></div></td>
      <td>${m.command ? `<span class="kbd" data-cmd="${m.command}"></span>` : '<span class="desc">右键网页图片</span>'}</td>`;
    tr.querySelector("b").textContent = m.name;
    tr.querySelector(".desc").textContent = m.desc;
    const box = tr.querySelector("input");
    box.checked = !!S.methods[m.key];
    box.onchange = () => {
      S.methods[m.key] = box.checked;
      scheduleSave(); renderMethods();
    };
    body.appendChild(tr);
  });
  renderShortcuts();
}

async function renderShortcuts() {
  const cmds = await chrome.commands.getAll();
  document.querySelectorAll(".kbd[data-cmd]").forEach((el) => {
    const key = cmds.find(c => c.name === el.dataset.cmd)?.shortcut;
    el.textContent = key || "未设置";
    el.classList.toggle("none", !key);
  });
}

window.addEventListener("focus", renderShortcuts);   // 从快捷键页面回来时刷新

/* ---------- 其他设置 ---------- */

function bindGeneral() {
  ["notifyDuration", "historyLimit", "timeoutSec"].forEach((k) => {
    $(k).value = S[k];
    $(k).addEventListener("input", () => {
      S[k] = k === "historyLimit" ? Math.min(200, Math.max(1, Number($(k).value) || 20)) : k === "timeoutSec" ? Number($(k).value) : $(k).value;
      scheduleSave();
    });
  });
  ["fallback", "geminiFast", "silent", "autoCopy"].forEach((k) => {
    $(k).checked = !!S[k];
    $(k).addEventListener("change", () => { S[k] = $(k).checked; scheduleSave(); });
  });
  $("shortcuts").onclick = () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
  $("openHistory").onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL("result.html") });
}

(async () => {
  S = await loadSettings();
  fillPresetSelect($("newProfilePreset"));
  renderProfiles();
  renderModes();
  renderMethods();
  bindGeneral();
})();
