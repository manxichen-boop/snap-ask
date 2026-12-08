const $ = (id) => document.getElementById(id);
const FIELDS = ["provider", "format", "baseUrl", "model", "apiKey", "prompt", "maxTokens"];

for (const [key, p] of Object.entries(PRESETS)) {
  $("provider").add(new Option(p.label, key));
}

(async () => {
  const cfg = { ...DEFAULTS, ...(await chrome.storage.sync.get(null)) };
  FIELDS.forEach(f => $(f).value = cfg[f]);
})();

$("provider").addEventListener("change", () => {
  const p = PRESETS[$("provider").value];
  $("format").value = p.format;
  $("baseUrl").value = p.baseUrl;
  $("model").value = p.model;
});

$("reset").addEventListener("click", () => { $("prompt").value = DEFAULTS.prompt; });

$("save").addEventListener("click", async () => {
  const data = {};
  FIELDS.forEach(f => data[f] = $(f).value.trim());
  data.maxTokens = Number(data.maxTokens) || DEFAULTS.maxTokens;
  await chrome.storage.sync.set(data);
  $("status").textContent = "已保存 ✓";
  setTimeout(() => $("status").textContent = "", 2000);
});
