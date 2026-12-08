# snap-ask

截取当前网页或其中框选的一块区域，交给 AI 分析，结果用系统通知显示。

## 功能

- **截图方式**：截整个页面，或者拖动鼠标框选一块区域（按 Esc 取消）
- **多种模式**：内置「只给答案 / 详细讲解 / 翻译成中文 / 总结要点」四种，每种模式有自己的提示词和输出长度，可以随意增删和修改
- **多套 API 配置**：支持 OpenAI、Anthropic、Gemini、通义千问、智谱，以及任何 OpenAI 兼容接口。当前配置请求失败时，会自动依次换用其他配置
- **通知**：停留时长可以选（系统默认 / 一直停留 / 5、10、20 秒后消失），可以设为静音，答案也可以自动复制到剪贴板
- **历史记录**：保存最近 N 次的截图和答案，每条都能复制和删除

## 操作方式

| 操作 | 方式 |
|---|---|
| 截图并分析 | 点扩展图标，或按 `Option+Shift+A`（截整页还是框选，在设置里选） |
| 框选区域 | `Option+Shift+S`，或者右键图标选「框选区域截图」 |
| 切换模式 | `Option+Shift+M`，或者右键图标 → 模式 |
| 切换 API | 右键图标 → API |
| 看历史 | 点通知，或者右键图标 → 历史记录 |

快捷键可以在 `chrome://extensions/shortcuts` 里改。

## 安装

1. 打开 `chrome://extensions`，在右上角打开**开发者模式**
2. 点**加载已解压的扩展程序**，选择这个文件夹
3. 右键扩展图标，选**选项**，添加一个 API 配置

> macOS：要在 系统设置 → 通知 → Google Chrome 里允许通知。如果想让通知「一直停留」，提醒样式要选「提醒」。

## 支持的服务商（模型需要能看图）

| 服务商 | 接口格式 | 默认模型 |
|---|---|---|
| OpenAI | OpenAI | gpt-4o-mini |
| Anthropic | Anthropic | claude-haiku-5-5 |
| Google Gemini | Gemini 原生 | gemini-3.6-flash（想要更快可以改成 gemini-3.5-flash-lite） |
| 通义千问 | OpenAI 兼容 | qwen-vl-max |
| 智谱 | OpenAI 兼容 | glm-4v-flash（免费） |
| 自定义 | OpenAI 兼容 | — |

## 限制

- 只能截当前标签页的可见区域，截不了整个桌面
- `chrome://` 页面和 Chrome 应用商店的页面不能截图
- 设置和 API Key 存在本机的 `chrome.storage.local` 里，不会跟着 Chrome 账号同步

## 文件结构

```
manifest.json      扩展配置（Manifest V3）
background.js      截图、框选、调用 AI、通知、右键菜单、历史记录
config.js          服务商预设、默认模式、读写设置
options.*          设置页
result.*           历史记录页
offscreen.*        用来把答案复制到剪贴板
icons/             图标
```
