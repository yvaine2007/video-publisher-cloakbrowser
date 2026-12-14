# CloakBrowser 桥接（本机定制）

本副本的 video-publisher 不使用 Ego Lite，浏览器层由 `scripts/v2/ego/cloak-bridge.mjs` 提供：
它在 CloakBrowser（便携 Chromium，CDP）之上实现 ego-browser CLI 契约，技能核心代码零改动。

## 调用方式

运行 publisher/run-platform 前设置环境变量（PowerShell）：

```powershell
$env:VIDEO_PUBLISHER_V2_EGO_COMMAND = "<SKILL_DIR>\scripts\v2\ego\cloak-bridge.mjs"
```

`<SKILL_DIR>` 是本技能目录（含 `SKILL.md` 的目录）的绝对路径。

桥接零依赖，Node ≥ 21 即可（stdin 接收 runner 脚本）。

## 配置与状态

- 桥接配置：`%USERPROFILE%\.config\video-publisher\cloak-bridge.json`
  （或 `XDG_CONFIG_HOME` / 环境变量 `CLOAK_BRIDGE_CONFIG` 指定）
  （chromePath、profiles：每个 profileId 映射一个独立 user-data 目录）
- 运行状态：同目录 `cloak-bridge-state.json`（taskSpace 注册表 + 各 profile 浏览器端口，自旋锁保护）

## Profile 约定

publisher.mjs 对全部平台使用同一个 profileId（`--profile-id` 或留空）。
在你选定的 profile 的 user-data 目录里登录全部目标平台的创作者后台即可（留空 profileId 时桥接使用默认 profile）。
按平台分 profile 的能力桥接已支持，但编排器一次只传一个 profileId，如需分平台需按平台分别调用。

## taskSpace 语义映射

- 一个 taskSpace = 某 profile 浏览器里的一个命名标签页；数字 id 持久化在状态文件。
- 标签页被关掉/浏览器被杀 → 下次按 id 查找抛 `task space not found`，
  core.mjs 自动按名称重建（与 Ego 崩溃恢复语义一致）。
- `claimTaskSpace` 为直通实现（无用户接管仲裁）；用户手动关页等同通道断开，
  runner 会产出可重试的 `INPUT_CHANNEL_BROKEN`。

## 验证记录（2026-12-14）

- 技能离线测试 157/158；唯一失败为负载敏感的预存时序用例（原始副本同样失败，单独跑通过）。
- 真机冒烟：default + douyin 两 profile 启动、taskSpace 建/查/激活、
  抖音创作者中心页面加载（标题/视口/正文读取）、pageInfo、清理，全部通过。
- 未验证：五平台登录态下的完整上传/封面流程（需先登录）。

## 首跑步骤

1. 手动启动一次默认 profile 的 CloakBrowser（或直接用技能触发），在 `user_data_default`
   里登录五个创作者后台。
2. 设置上面的环境变量后运行 `--inspect-only` 只读复查。
3. 小素材监督首跑，停在最终发布按钮前。
