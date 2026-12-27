# Acoustic Array Designer

音響浮遊研究用の半球型アレイの「ホルダー形状」を設計するWebアプリです。CAD形状の生成だけを行います。

公開URL: https://dogks4776-ctrl.github.io/acoustic-array-designer/

## 使い方
①形 → ②穴 → ③分割・配線 → ④出力 の順にタブを進みます。④からSTL・STEP・図面PDF・CSVを保存できます。色分けは表示と対応表だけのもので、駆動制御はしません。

穴の中の突起(締め代で保持)と入口の面取りは②で設定します。締め代は④の試験片を印刷して決めてください。STEPには分割・ピン・結束バンドの輪も入ります。発音面の中心座標と向きはCSVと図面PDFに出ます(設計上の値で、実測値ではありません)。

## ファイル
- `index.html` — 完成品(これ1つで動きます。STEP出力の初回だけネット接続が必要)
- `src/` — ソース
- `build.mjs` — `npm install && node build.mjs` で `index.html` を作り直します
- `test/core.mjs` — `node test/core.mjs` で配置計算と出力形状を検査します

## 使っているライブラリ
three.js (MIT) / manifold-3d (Apache-2.0) / replicad (MIT) / replicad-opencascadejs (LGPL-2.1)
