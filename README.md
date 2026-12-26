# Acoustic Array Designer

音響浮遊研究用の半球型アレイの「ホルダー形状」を設計するWebアプリです。CAD形状の生成だけを行います。

公開URL(GitHub Pagesを有効にした後): https://dogks4776-ctrl.github.io/acoustic-array-designer/

## ファイル
- `index.html` — 完成品(これ1つで動きます。STEP出力の初回だけネット接続が必要)
- `src/` — ソース
- `build.mjs` — `npm install && node build.mjs` で `index.html` を作り直します
- `test/core.mjs` — `node test/core.mjs` で配置計算と出力形状を検査します

## 使っているライブラリ
three.js (MIT) / manifold-3d (Apache-2.0) / replicad (MIT) / replicad-opencascadejs (LGPL-2.1)
