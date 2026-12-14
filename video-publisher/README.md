# video-publisher

将本地视频、标题和封面准备为经过核验的小红书、抖音、Bilibili、微信视频号或 YouTube 草稿，支持中断恢复和状态检查。默认停在最终发布按钮前；用户明确要求时，可继续完成最终发布。

## 安装

```bash
npx skills add yvaine2007/video-publisher-cloakbrowser
```

也可以把完整仓库地址交给 Agent：

```text
请帮我安装这个 Skill：https://github.com/yvaine2007/video-publisher-cloakbrowser
```

本仓库是 [oil-oil/video-publisher-skill](https://github.com/oil-oil/video-publisher-skill)（MIT）的衍生作品，浏览器层默认改用 CloakBrowser 桥接，技能核心与上游契约保持兼容；出处与改动清单见仓库根目录 `NOTICE.md`。

## 使用

```text
使用 $video-publisher，把 /path/to/video.mp4 准备到我选择的平台草稿里，停在最终发布前。
```

Skill 会验证精确视频、标题、封面、平台设置、草稿身份和上传回执。它不会剪辑视频或制作封面；只有用户明确要求发布本次内容到指定平台，才会核对草稿后点击最终发布按钮。未获授权时始终停在发布前。

## 依赖与数据边界

需要 Node.js 22 或更高版本，以及已经登录目标平台的创作者后台。浏览器层二选一：

- **CloakBrowser（本仓库默认）**：自行安装 [CloakHQ/CloakBrowser](https://github.com/CloakHQ/CloakBrowser)（MIT，本仓库不打包其二进制），按 `references/cloak-bridge.md` 设置 `VIDEO_PUBLISHER_V2_EGO_COMMAND` 指向 `scripts/v2/ego/cloak-bridge.mjs` 并配置 chromePath 与 profile。
- **Ego Lite（上游方式，可选）**：提供可用的 `ego-browser` 命令。

上传只在用户明确调用发布流程后发生；平台账号配置和任务状态保存在用户配置目录，不写入 Skill 仓库。视频、标题和封面会按用户选择发送到对应平台。

## 免责

本技能只把草稿准备到最终发布按钮前，最终发布始终由用户手动确认。创作者后台自动化与反检测浏览器的使用可能涉及平台服务条款与账号风险，由使用者自行评估和承担；软件按“现状”提供，不提供任何担保（见 LICENSE）。

## 本地检查

在本目录运行：

```bash
node --test scripts/tests/*.test.mjs scripts/v2/tests/*.test.mjs
```
