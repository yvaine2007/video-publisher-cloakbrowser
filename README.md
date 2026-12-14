# video-publisher（CloakBrowser 桥接版）

[![Release](https://img.shields.io/github/v/release/yvaine2007/video-publisher-cloakbrowser)](https://github.com/yvaine2007/video-publisher-cloakbrowser/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

中文 | [English](README.en.md)

将本地视频、标题和封面准备为经过核验的小红书、抖音、Bilibili、微信视频号或 YouTube 草稿，支持中断恢复和状态检查。默认停在最终发布按钮前，最终发布始终由用户手动确认。

本仓库是 [oil-oil/video-publisher-skill](https://github.com/oil-oil/video-publisher-skill)（MIT）的衍生作品：新增零依赖的 CloakBrowser 桥接（实现 ego-browser CLI 契约，技能核心零改动），并基于真实页面证据修正了抖音话题流。浏览器层同时兼容 Ego Lite。改动清单见 [NOTICE.md](NOTICE.md)。

## 安装

```bash
npx skills add yvaine2007/video-publisher-cloakbrowser
```

或把仓库地址交给 Agent：`请帮我安装这个 Skill：https://github.com/yvaine2007/video-publisher-cloakbrowser`

## 目录

- `video-publisher/` — 技能本体（`SKILL.md`、生产入口 `scripts/v2/publisher.mjs`、五平台适配器、CloakBrowser 桥接 `scripts/v2/ego/cloak-bridge.mjs`、验收历史）
- `LICENSE` — 上游 MIT 许可原文
- `NOTICE.md` — 衍生作品声明与基线提交

## 依赖

- Node.js 22+
- CloakBrowser（自行安装，[CloakHQ/CloakBrowser](https://github.com/CloakHQ/CloakBrowser)，MIT；本仓库不打包二进制），或 Ego Lite
- 已登录目标平台创作者后台的浏览器 profile

## 本地测试

```bash
cd video-publisher
node --test scripts/tests/*.test.mjs scripts/v2/tests/*.test.mjs
```

## 免责

仅供草稿准备与状态核验；最终发布由用户手动执行。平台服务条款与账号风险自担；软件按“现状”提供，无任何担保。
