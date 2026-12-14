# NOTICE

This repository is a derivative work of
[oil-oil/video-publisher-skill](https://github.com/oil-oil/video-publisher-skill),
used under the MIT License (see `LICENSE`; upstream copyright © 2026 oil-oil).

Base upstream commit: `a3155191f8ade0f70ddb4456f7500ddf78dbb37e` (2026-12-06, `main`).

Changes in this fork:

- Added `video-publisher/scripts/v2/ego/cloak-bridge.mjs`: a zero-dependency
  bridge that implements the `ego-browser` CLI contract on top of CloakBrowser
  (portable Chromium, CDP), so the skill core runs unchanged without Ego Lite.
  CloakBrowser (CloakHQ/CloakBrowser, MIT) is NOT bundled; users install it
  themselves and point the bridge config at their own binary.
- Douyin adapter fixes based on real-page evidence (2026-12-14): topic entry
  via `#` typed into the focused editor instead of the toolbar button;
  trailing-plain-text slicing across text nodes with zero-width stripping;
  description gate uses normalized `expectedProse`.
- Acceptance records updated in `video-publisher/references/acceptance-history.md`.

The upstream `ego-browser` contract is preserved, so Ego Lite remains a
supported browser layer.
