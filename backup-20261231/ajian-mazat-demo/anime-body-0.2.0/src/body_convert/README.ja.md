# body_convert: 人体モデルを GLB と VRM 1.0 にするライブラリ

[English](README.md)

[body_gen](../body_gen/README.ja.md) が作った人体モデルを、GLB（glTF 2.0）か VRM 1.0 のファイルの中身（バイト列）に直す。Rust のライブラリで、C と、ブラウザの JavaScript からも呼べる。ファイルやネットワークには触らない。モデルを自分のプログラムで直接使うなら、変換は要らず、body_gen だけでよい。

```rust
use body_convert::{glb, vrm1, Meta, Options, Permission};

let bytes = glb(&model, Some("著作権の表示"), &Options::default())?; // model は body_gen の lib.build() の結果
let bytes = glb(&model, None, &Options { inner: false })?;   // 表示なし。インナーの色を付けない
let bytes = vrm1(&model, &meta, &Options::default())?;       // meta は名前・作者・利用条件。既定の値はなく、必ず書く
```

```sh
cargo test                                                                                   # データファイルなしでできる検査
cargo run --release --example convert -- ../body_gen.bin out height_cm=165 triangles=standard   # out.glb、out.vrm、out-skin/ を書く
cargo build --release                                                                        # C 用の libbody_convert.so
cargo build --release --target wasm32-unknown-unknown                                        # ブラウザ用の body_convert.wasm
```

C からは [include/body_convert.h](include/body_convert.h) を使う。見本は [examples/convert.c](examples/convert.c)。**C 用とブラウザ用には、body_gen の関数も全部入っている。** body_gen の方と一緒に読み込まず、これ1つを使う。

## 入るもの

||GLB|VRM 1.0|
|---|---|---|
|形・人型の骨54本・重み・画像|入る|入る。骨には VRM の人型の骨の名前が付く|
|ひねり用の補助の骨36本（body_gen の README）|入る。写すひねりは、節の `extras.twist` に、下と同じ `source`・`rollAxis`・`weight` で書く（ひねりを戻す `Swing` は `weight` がマイナス）。普通のビューアーは動かさないので、上腕の骨だけを回すと、大きく前へ上げた肩は、補助の骨がないときと同じように細くなる|入る。人型の割り当てには入れず、写すひねりを `VRMC_node_constraint` の roll constraint で書く。割合がマイナスの `Swing` は、そのままでは書けないので、上腕（前腕のものは前腕）の親に付けた骨を、その骨の真横に置いた目印の節（`leftUpperArmAim` など）へ向ける aim constraint と、その下の roll constraint で、同じ動きにする。対応した読み込み側なら、自分で動く|
|肌の材質|光に反応する普通の材質。影は灰色でなく、肌の影の色になる（下）|アニメ調の材質（MToon）|
|法線マップ|入る|入る。影をなだらかにする所（顔の前側と首）は平らにする|
|顔の影をなだらかにする向き（body_gen の `shade`）|点ごとの値 `_SHADE`（向き3つと割合）として入る。普通のビューアーは使わない|法線そのものを、その向きへ寄せる（下）|
|顔の動き|body_gen の19の表情。目の9つ（`blink` `joy` `wide` `narrow` `half` `glare` `droop` `squint` `shrink`）は、`blinkLeft` と `blinkRight` のように、左右に分ける。両目は、2つを同じ強さで動かす。ほかに、視線の4つ（`lookLeft` など）|VRM の決まった名前の表情（下）と、そのまま残した `raise` `worry` `frown` `soft` `smile`、目の8つ（`joy` `wide` `narrow` `half` `glare` `droop` `squint` `shrink`。両目の `half` と、片目の `halfLeft` `halfRight` のように3つずつ）。`a`〜`o` は、`aa` `ih` `ou` `ee` `oh` の名前で呼ぶ|
|GLB に入らない肌の設定|`matcap_files` が、`matcap.png`・`light_head.png`・`skin.json` として返す。元の肌を自分で描く人が、`_SHADE` と合わせて使う（使い方は body_gen の README の「画像と材質」）|—|

VRM の表情の中身: happy は笑い目・やわらかい眉・笑顔、angry は怒り目と怒り眉、sad は悲しい目と困り眉、relaxed はやわらかい眉と半分の笑顔、surprised は見開きと上げた眉。口の `aa` `ih` `ou` `ee` `oh` は「あいうえお」。

**目の動きの重ね方**: まぶたを動かす表情にまばたきを足すと、閉じすぎたり、閉じきらなかったりする。VRM の目の8つには、`shrink` のほかは、効いている分だけまばたきを止める印（`overrideBlink`）を付けてある。目を動かす happy・angry・sad・surprised も同じ。GLB では、使う側で、ほかの目の動きに「1 − まばたきの強さ」を掛ける。目の動きどうしの強さの合計は、片目ごとに1までにする（`shrink` は数えない）。

利用条件や表記は、ライブラリが自動では書かない。渡したものだけを書く（GLB は `asset.copyright`、VRM は同じ欄と VRM の利用条件の欄）。付属のデータから作ったモデルに要る値は、[examples/convert.rs](examples/convert.rs) にある。

## 作り方で決めたこと

- **視線**: 目の骨は入っているが、回しても使わない。この目は、平たい瞳が白目のすぐ前にある作りなので、回すと白目にめり込む。代わりに、瞳と目の光を、白目の面に沿ってずらす（横 3mm、上 3mm、下 2mm）。VRM では、横 30度・縦 20度でいちばん端になる。上を向くときだけは、瞳の下端（下まぶたの陰でまっすぐ切ってある）を動かさず、そこから 10mm の間を、下ほど少なく動かす。全部を持ち上げると、切り口と下の白目が見えるため
- **表情の陰**: 動かした後の形から向きを計算し直して、表情ごとに法線の変化を入れる
- **GLB の肌**: GLB の規格には、面の向きで引く絵（MatCap）と影の色がない。影の色を、光がなくても見える色（emissive）として入れ、そこから正面の色までの残りだけを、読み込んだ側の光に任せる。光が当たった所は元の肌の正面の色、影は肌の影の色になる。鼻のハイライトは光に任せる側だけに入れるので、影では消える。**輪郭に沿った赤い縁は出せない。暗い所でも、影の色とほぼ同じ明るさまでしか暗くならない**
- **VRM の肌**: 元の肌は、面の向きで引く絵（MatCap）を掛け算で使う。MToon の MatCap は足し算だけなので、絵のいちばん小さい色を地の色に、残りを足す絵に分ける。2段目の影は出せない。影の色は、掛け算でなく引き算になるので、平均より暗い色の縁は引きすぎて赤くなる。その引きすぎの3割を、足す絵の暗い色に戻す（全部戻すと、影でない所の縁が明るくなりすぎる）。**縁は、元の色より赤い所がまだ残る**
- **頭の色の画像**: 横の幅を半分（2048×4096）にして入れる。異方性フィルターを使わない読み込み側で、唇の縁がぼけるのを減らすため
- **VRM の顔の影**: 元の肌は、影の計算だけに、なだらかな向きを使う。MToon は向きを1つしか持てないので、顔の前側と首は、法線そのものをその向きへ寄せ、同じ所の法線マップと、表情での法線の変化を、同じ割合だけ弱める。そのため、つや（MatCap）の付き方も少しなだらかになり、表情を付けても、顔の前側の陰は変わらない
- **VRM に接線（TANGENT）を入れない**: three-vrm 3.7.0 は、接線のある MToon の肌を描けない（シェーダーのエラーになる）。公式の検査は「接線がない」という警告を2つ出す

## 検査

```sh
(cd check && npm ci)
sh check/people.sh <body_gen.bin> <作業フォルダー>        # check/people.txt の16人 × 3つの形
```

- [check/check.mjs](check/check.mjs) は、glTF の公式の検査（gltf-validator）を通し、three.js と three-vrm で読み直して、形・表情・姿勢を変換する前の数値と比べる。公式の検査は VRM と MToon の部分を見ないので、表情の一覧・視線・材質の値・画像の組は、check.mjs が1つずつ見る

残っている違い:

- GLB の肌: 縁の赤みが弱く、影の境目がなだらか。法線マップの細かい凹凸の陰は、元の肌と違う所に出る。開くアプリの光が強いほど白く、弱いほど影の色に近い
- 口や頬の細い線: 開くアプリが画像を異方性フィルターなしで読むと、画面（8倍）よりわずかにぼける。異方性フィルターは glTF のファイルに書けないので、アプリの側で設定する
- VRM の縁の色: 元の色との差が、赤の側に残る。後ろからの光では、元の肌の2段目の影が出ないので、全体が元より明るい
- 斜め下をいっぱいに見ると、瞳が、目頭の側で下まぶたの縁へわずかにはみ出す。横と縦の動きの足し算で斜めを作るため。半分の強さでは見えない

確かめていないこと:

- three.js と three-vrm 以外で開いた見た目（Unity、Blender、VRChat など）。three-vrm 3.7.0 では、環境マップの光だけだと VRM は黒くなる。向きのある光か、一様な環境光を足す
