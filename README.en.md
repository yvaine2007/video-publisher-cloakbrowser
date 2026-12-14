# video-publisher (CloakBrowser bridge)

[![Release](https://img.shields.io/github/v/release/yvaine2007/video-publisher-cloakbrowser)](https://github.com/yvaine2007/video-publisher-cloakbrowser/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

English | [中文](README.md)

Prepares local videos, titles, and covers as verified drafts on Xiaohongshu, Douyin, Bilibili, WeChat Channels, or YouTube, with resumable uploads and status checks. It always stops before the final publish button; final publishing is always confirmed manually by the user.

This repository is a derivative of [oil-oil/video-publisher-skill](https://github.com/oil-oil/video-publisher-skill) (MIT): it adds a zero-dependency CloakBrowser bridge (implementing the ego-browser CLI contract, zero changes to the skill core) and fixes the Douyin topic flow based on real-page evidence. The browser layer also stays compatible with Ego Lite. See [NOTICE.md](NOTICE.md) for the change list.

## Install

```bash
npx skills add yvaine2007/video-publisher-cloakbrowser
```

Or hand the repository URL to your agent: `Please install this skill: https://github.com/yvaine2007/video-publisher-cloakbrowser`

## Layout

- `video-publisher/` — the skill itself (`SKILL.md`, production entry `scripts/v2/publisher.mjs`, five platform adapters, CloakBrowser bridge `scripts/v2/ego/cloak-bridge.mjs`, acceptance history)
- `LICENSE` — upstream MIT license text
- `NOTICE.md` — derivative-work notice and base commit

## Requirements

- Node.js 22+
- CloakBrowser (install it yourself: [CloakHQ/CloakBrowser](https://github.com/CloakHQ/CloakBrowser), MIT; no binary is bundled with this repository), or Ego Lite
- A browser profile already logged in to the target platform creator backends

## Local tests

```bash
cd video-publisher
node --test scripts/tests/*.test.mjs scripts/v2/tests/*.test.mjs
```

## Disclaimer

Draft preparation and status verification only; final publishing is performed manually by the user. Creator-backend automation and anti-detect browser usage may involve platform terms of service and account risk, assessed and borne by the user. The software is provided "as is" without any warranty (see LICENSE).
