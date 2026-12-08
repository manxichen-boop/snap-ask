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
      if (!box.checked && S.clickAction === m.key) S.clickAction = CLICKABLE.find(k => S.methods[k]) || S.clickAction;
      scheduleSave(); renderMethods();
    };
    body.appendChild(tr);
  });

  const sel = $("clickAction");
  sel.innerHTML = "";
  CLICKABLE.filter(k => S.methods[k]).forEach((k) => {
    sel.add(new Option(METHODS.find(m => m.key === k).name, k, false, k === S.clickAction));
  });
  if (!sel.options.length) sel.add(new Option("（所有截图方式都关了）", ""));
  sel.disabled = !sel.value;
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

$("clickAction").addEventListener("change", () => { S.clickAction = $("clickAction").value; scheduleSave(); });
window.addEventListener("focus", renderShortcuts);   // 从快捷键页面回来时刷新

/* ---------- 其他设置 ---------- */

function bindGeneral() {
  ["notifyDuration", "historyLimit"].forEach((k) => {
    $(k).value = S[k];
    $(k).addEventListener("input", () => {
      S[k] = k === "historyLimit" ? Math.min(200, Math.max(1, Number($(k).value) || 20)) : $(k).value;
      scheduleSave();
    });
  });
  ["fallback", "silent", "autoCopy"].forEach((k) => {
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
