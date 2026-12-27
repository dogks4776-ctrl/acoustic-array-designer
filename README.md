# Acoustic Array Designer

音響浮遊研究用の半球型アレイの「ホルダー形状」を設計するWebアプリです。CAD形状の生成だけを行います。

公開URL: https://dogks4776-ctrl.github.io/acoustic-array-designer/

## 使い方
最初の画面には基本の項目(穴数・内径・深さ・スピーカー直径・配置方式・分割・土台用の突起)と、STL・試験片・土台STL・図面PDFのボタンがあります。そのほかは「詳細設定」を押すと同じ欄の下に出ます(STEP・CSVもここ)。色分けは表示と対応表だけのもので、駆動制御はしません。

- 間隔の自動調整: 同心円リングと六角格子風では、穴が少ないとき穴の間隔を広げます(ドームの大きさは変えません)。詳細設定でオフにできます。角度の目標はTinyLevを参考にした判断で、浮く確率を計算したものではありません。
- 土台: 「土台STL」は高さ100 mmの十字型の土台です。突起を付けたドーム(内径160 mmまで)を4本の円柱に上から載せます。実物の強度とはまり具合は未確認です。
- 穴の中の突起の締め代は、試験片を印刷して決めてください。STEPには分割・ピンも入ります。発音面の中心座標と向きはCSVと図面PDFに出ます(設計上の値で、実測値ではありません)。

## ファイル
- `index.html` — 完成品(これ1つで動きます。STEP出力の初回だけネット接続が必要)
- `src/` — ソース
- `build.mjs` — `npm install && node build.mjs` で `index.html` を作り直します
- `test/core.mjs` — `node test/core.mjs` で配置計算と出力形状を検査します

## 使っているライブラリ
three.js (MIT) / manifold-3d (Apache-2.0) / replicad (MIT) / replicad-opencascadejs (LGPL-2.1)
