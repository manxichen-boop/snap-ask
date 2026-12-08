// 共享的默认设置与服务商预设
const PRESETS = {
  openai:    { label: "OpenAI",              format: "openai",    baseUrl: "https://api.openai.com/v1",                          model: "gpt-4o-mini" },
  anthropic: { label: "Anthropic (Claude)",  format: "anthropic", baseUrl: "https://api.anthropic.com",                          model: "claude-haiku-5-5" },
  qwen:      { label: "通义千问（阿里百炼）",   format: "openai",    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",  model: "qwen-vl-max" },
  zhipu:     { label: "智谱 GLM",             format: "openai",    baseUrl: "https://open.bigmodel.cn/api/paas/v4",               model: "glm-4v-flash" },
  custom:    { label: "自定义（OpenAI 兼容）",  format: "openai",    baseUrl: "",                                                   model: "" }
};

const DEFAULTS = {
  provider: "openai",
  format: "openai",
  baseUrl: PRESETS.openai.baseUrl,
  model: PRESETS.openai.model,
  apiKey: "",
  prompt: "看这张截图里的问题，只输出最终答案，不要解释、不要过程、不要复述题目。选择题只给选项字母和内容；如果有多道题，每道一行，格式“题号. 答案”。",
  maxTokens: 300
};
