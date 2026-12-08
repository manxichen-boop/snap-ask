# snap-ask

点一下就截取当前网页，交给 AI 识别里面的问题，用系统通知直接给出答案。

## 功能

- 点击扩展图标，或按 `Alt+Shift+A`（Mac 上是 `Option+Shift+A`），截取当前标签页的可见区域
- 截图发给支持看图的 AI 模型（OpenAI 兼容接口或 Anthropic 接口）
- 系统通知里只显示答案，不带解释
- 点击通知会打开结果页，能看到截图、完整答案，还有一键复制

## 安装

1. 打开 `chrome://extensions`，在右上角打开**开发者模式**
2. 点**加载已解压的扩展程序**，选择这个文件夹
3. 右键扩展图标，选**选项**，然后选服务商、填 API Key，保存

> macOS 用户：系统设置 → 通知 → Google Chrome，要允许通知，不然收不到弹窗。

## 支持的服务商（需要能看图的模型）

| 服务商 | 接口格式 | 默认模型 |
|---|---|---|
| OpenAI | OpenAI | gpt-4o-mini |
| Anthropic | Anthropic | claude-haiku-5-5 |
| 通义千问 | OpenAI 兼容 | qwen-vl-max |
| 智谱 | OpenAI 兼容 | glm-4v-flash（免费） |
| 自定义 | OpenAI 兼容 | — |

模型名可以在设置页随时改。

## 限制

- 只能截当前标签页的可见区域，截不了整个桌面
- `chrome://` 页面和 Chrome 应用商店的页面截不了
- API Key 存在 `chrome.storage.sync` 里，会跟着你的 Chrome 账号同步

## 文件结构

```
manifest.json   扩展配置（Manifest V3）
background.js   截屏、调用 API、发通知
config.js       服务商预设和默认设置
options.*       设置页
result.*        结果页
icons/          图标
```
