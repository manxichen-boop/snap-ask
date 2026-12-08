// 共享：服务商预设、默认设置、读写设置
const PRESETS = {
  openai:    { label: "OpenAI",              format: "openai",    baseUrl: "https://api.openai.com/v1",                          model: "gpt-4o-mini" },
  anthropic: { label: "Anthropic (Claude)",  format: "anthropic", baseUrl: "https://api.anthropic.com",                          model: "claude-haiku-5-5" },
  gemini:    { label: "Google Gemini",       format: "gemini",    baseUrl: "https://generativelanguage.googleapis.com",          model: "gemini-3.6-flash" },
  qwen:      { label: "通义千问（阿里百炼）",   format: "openai",    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",  model: "qwen-vl-max" },
  zhipu:     { label: "智谱 GLM",             format: "openai",    baseUrl: "https://open.bigmodel.cn/api/paas/v4",               model: "glm-4v-flash" },
  custom:    { label: "自定义（OpenAI 兼容）",  format: "openai",    baseUrl: "",                                                   model: "" }
};

const DEFAULT_MODES = [
  { id: "answer",    name: "只给答案", maxTokens: 300,
    prompt: "看这张截图里的问题，只输出最终答案，不要解释、不要过程、不要复述题目。选择题只给选项字母和内容；如果有多道题，每道一行，格式“题号. 答案”。" },
  { id: "explain",   name: "详细讲解", maxTokens: 1500,
    prompt: "用中文讲解截图里的问题：先给出答案，再分步骤说明思路，最后指出容易出错的地方。" },
  { id: "translate", name: "翻译成中文", maxTokens: 1500,
    prompt: "把截图里的主要文字翻译成中文，保留原来的段落结构，只输出译文。" },
  { id: "summary",   name: "总结要点", maxTokens: 600,
    prompt: "用中文列出这张截图内容的 3 到 5 个要点，每条一句话。" }
];

// 截图方式：key 对应 background.js 里的 how；command 是 manifest 里的快捷键命令
const METHODS = [
  { key: "region",    name: "框选区域",     desc: "拖一个框，只截题目那一块",                  command: "capture-region" },
  { key: "full",      name: "当前屏幕",     desc: "截浏览器当前看得见的部分",                  command: "capture-full" },
  { key: "fullpage",  name: "整页长图",     desc: "自动滚动，把整个网页拼成长图（最多 8 屏）",  command: "capture-fullpage" },
  { key: "paste",     name: "粘贴白板",     desc: "弹出白板，粘贴系统截图或文字",              command: "open-paste" },
  { key: "selection", name: "选中文字",     desc: "选中网页文字后右键或按快捷键，直接发文字",   command: "ask-selection" },
  { key: "image",     name: "网页图片",     desc: "右键网页上的图片，把原图发给 AI",           command: null }
];
const CLICKABLE = ["region", "full", "fullpage", "paste"];   // 可以设为“点击图标”的方式

const DEFAULT_SETTINGS = {
  methods: { region: true, full: true, fullpage: true, paste: true, selection: true, image: true },
  profiles: [],             // [{ id, name, provider, format, baseUrl, model, apiKey }]
  activeProfileId: "",
  fallback: true,           // 当前配置失败时依次尝试其他配置
  modes: DEFAULT_MODES,
  activeModeId: "answer",
  clickAction: "full",      // 点击图标时用哪种方式（CLICKABLE 之一）
  notifyDuration: "system", // system 系统默认 | sticky 一直停留 | "5" / "10" / "20" 秒后消失
  silent: false,
  autoCopy: false,
  historyLimit: 20
};

const clone = (o) => JSON.parse(JSON.stringify(o));
const uid = () => Math.random().toString(36).slice(2, 10);

function newProfile(presetKey = "openai") {
  const p = PRESETS[presetKey];
  return { id: uid(), name: p.label, provider: presetKey, format: p.format, baseUrl: p.baseUrl, model: p.model, apiKey: "" };
}

function newMode() {
  return { id: uid(), name: "新模式", prompt: "", maxTokens: 800 };
}

async function loadSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  const s = settings ? { ...clone(DEFAULT_SETTINGS), ...settings } : await migrateOldSettings();

  if (!Array.isArray(s.modes) || !s.modes.length) s.modes = clone(DEFAULT_MODES);
  if (!Array.isArray(s.profiles)) s.profiles = [];
  if (!s.profiles.some(p => p.id === s.activeProfileId)) s.activeProfileId = s.profiles[0]?.id || "";
  if (!s.modes.some(m => m.id === s.activeModeId)) s.activeModeId = s.modes[0].id;
  s.methods = { ...DEFAULT_SETTINGS.methods, ...(s.methods || {}) };
  if (!CLICKABLE.includes(s.clickAction) || !s.methods[s.clickAction]) {
    s.clickAction = CLICKABLE.find(k => s.methods[k]) || "full";
  }
  return s;
}

async function saveSettings(s) {
  const out = {};
  Object.keys(DEFAULT_SETTINGS).forEach(k => out[k] = s[k]);
  await chrome.storage.local.set({ settings: out });
}

// 第一版把单一配置存在 storage.sync 里，这里自动搬过来
async function migrateOldSettings() {
  const s = clone(DEFAULT_SETTINGS);
  const old = await chrome.storage.sync.get(null);
  if (old.apiKey) {
    const preset = PRESETS[old.provider] ? old.provider : "custom";
    const p = {
      id: uid(), name: PRESETS[preset].label, provider: preset,
      format: old.format || PRESETS[preset].format,
      baseUrl: old.baseUrl || PRESETS[preset].baseUrl,
      model: old.model || PRESETS[preset].model,
      apiKey: old.apiKey
    };
    s.profiles = [p];
    s.activeProfileId = p.id;
    if (old.prompt && old.prompt.trim() && old.prompt !== s.modes[0].prompt) s.modes[0].prompt = old.prompt;
  }
  await saveSettings(s);
  await chrome.storage.sync.clear();
  return s;
}
