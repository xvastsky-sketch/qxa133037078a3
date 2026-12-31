# anime-body

[English](README.md)

身長や太さ、顔の幅などの数値から、アニメ調の人体の3Dモデルを作るライブラリと、手元で動かすブラウザの画面です。骨・表情・画像の付いたモデルを、プログラムから直接使うことも、GLB と VRM 1.0 で書き出すこともできます。

- この版の標準体型は女性です。男性にも今後対応する予定です
- 同じ数値からは、いつも同じモデルができます
- Rust、C、ブラウザの JavaScript から使えます
- 画面は英語と日本語を切り替えられます。ライブラリのエラーの文は英語です

**コードは Apache License 2.0、モデルデータには別の利用条件があります。** ゲームや動画などの作品には自由に使えますが、モデル単体の配布・販売はできません。くわしくは[利用条件](#利用条件)を見てください。

## 概要

|項目|内容|
|---|---|
|出力形式|メモリの上のモデル（点、三角形、骨、表情、画像）。ファイルにするなら、GLB（glTF 2.0）と VRM 1.0。肌は、GLB では標準の材質、VRM ではアニメ調の材質（MToon）|
|ポリゴン数（三角形）|3種類から選ぶ。軽量（約8万）、標準（約15万）、オリジナル（減らさない元の形、約53万）|
|骨|VRM の人型の骨54本と、ひねり用の補助の骨36本。1つの点に骨4本まで|
|画像|色の画像は、体と頭が各最大4096px、目などの細かい部品が2048px。肌には法線マップも付く|
|表情|まばたき、口の形、感情、ジト目など。目は左右別に動かせる。VRM では標準の表情の名前で使え、視線も動かせる|
|変えられる項目|体つき（身長144〜180cm、太さ、手足の長さなど）、顔、目の形、瞳の色。一覧と範囲は [body_gen](body_gen/README.ja.md)|
|必要な物|画面や JavaScript から使うなら、ブラウザと簡単なファイルサーバー。Rust や C から使うなら、Rust の開発環境|

## ブラウザで試す

Rust は要りません。[リリース](https://github.com/aigamedev916/anime-body/releases/tag/v0.2.0)の `body_gen.bin`、`body_convert.wasm`、`clothes.glb` をダウンロードし、`web/lib/` フォルダーを作って置きます。次の例は Python 3 を使いますが、ファイルを配れるサーバーなら何でもかまいません。`index.html` を直接開いても動きません。

```sh
cd web
python3 -m http.server 8000      # http://localhost:8000/ を開く
```

## コードから使う

リリースの `body_gen.bin` を、このフォルダーのいちばん上に置きます。**ライブラリと同じ版の物を使ってください。** リリースの `SHA256SUMS` で、壊れていないかを確かめられます。

### モデルを直接使う

`body_gen` だけで、モデルをメモリの上に作れます。自分のゲームやツールで描くなら、GLB や VRM への変換は要りません。

```rust
// Cargo.toml: body_gen = { path = "anime-body/body_gen" }
use body_gen::{Library, Params, Triangles};

let library = Library::load(&std::fs::read("body_gen.bin")?)?;
let mut params = Params::standard();
params.set("height_cm", 165.0)?;
let model = library.build(&params, Triangles::Light)?;
// model.points, model.triangles, model.bones, model.expressions, model.look ...
```

```c
#include "body_gen.h"

body_gen_library *library = body_gen_load(bytes, size); /* body_gen.bin の中身 */
body_gen_params *params = body_gen_params_new();
body_gen_set(params, "height_cm", 165);
body_gen_model *model = body_gen_build(library, params, BODY_GEN_LIGHT);
size_t rows;
const float *points = body_gen_table(model, "points", &rows);
```

```js
import { load } from "./body_gen/examples/make.mjs";

const read = (url) => fetch(url).then((r) => r.arrayBuffer());
// リリースの body_convert.wasm には、2つのライブラリが両方入っています。body_gen.bin と一緒に、ページと同じ場所に置きます
const library = await load(await read("body_convert.wasm"), await read("body_gen.bin"));
const model = library.build({ height_cm: 165 }, "light");
const points = model.table("points", "f32", 3);
```

モデルの中身は、[body_gen の README](body_gen/README.ja.md) にあります。

### GLB や VRM のファイルにする

ファイルにしたいときだけ、`body_convert` も使います。1人分を両方の形式で書き出す例です。Rust が必要です。

```sh
cd body_convert
cargo run --release --example convert -- ../body_gen.bin out height_cm=165 waist_cm=52
```

`out.glb` と `out.vrm` ができます。

自分のプログラムからファイルの中身を作る方法は、[body_convert の README](body_convert/README.ja.md) を見てください。

## 中身

|フォルダー|中身|
|---|---|
|[body_gen](body_gen/README.ja.md)|数値から人体モデルを作るライブラリ（Rust、C）。項目の一覧もここにあります|
|[body_convert](body_convert/README.ja.md)|モデルを GLB と VRM 1.0 のファイルにするライブラリ（Rust、C、ブラウザ）。モデルを直接使うなら要りません|
|[web](web/README.ja.md)|ブラウザの画面。ほかの JavaScript の部品は使っていません|

## 利用条件

コードとモデルデータで条件が違います。全体がオープンソースというわけではありません。

|対象|条件|
|---|---|
|コード|[Apache License 2.0](LICENSE)|
|`body_gen.bin` とそれで作ったモデル、サンプル衣装の `clothes.glb`|[モデルデータ利用条件](LICENSE-MODEL.ja.md)（日本語の文が正。[英語](LICENSE-MODEL.md)は参考の訳）|
|使っている部品と素材|[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)|

Apache License 2.0 は、商用も含めて、使うこと、変えること、配ることができ、特許の許可も付く条件です。正しい条件は英語の原文だけです。コードを変えて配るときは、変えたファイルにそのことを書き、[LICENSE](LICENSE) と [NOTICE](NOTICE) を添えてください。

モデルデータの条件は、短く言うと次のとおりです。

- ゲームや動画などの作品に、商用でも無償で使えます。改変もできます
- モデルやデータを単体で配布・販売することはできません。ゲームやツールに組み込んで配ることはできます
- 作品を公開するときは、次の表記が必要です

```
3Dモデル: anime-body（モデルデータ利用条件 1.1）
https://github.com/aigamedev916/anime-body
```

[英語の表記](LICENSE-MODEL.md)でもかまいません。画面か上の例で書き出したファイルには、表記と条件の URL が英語で入りますが、作品にも表記を書いてください。

VRM の許可の欄は、画面と例では、商用と改変は可、再配布は不可、表記は必要、アバターとしての利用は作者だけ、になります。暴力・性的などの表現の欄は、許可にしません。それぞれの意味は [VRM 1.0 の公式の仕様](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/meta.md)に従います。表現の欄は VRM だけの物で、GLB にはなく、モデルデータ利用条件も表現の種類を制限しません。

## 既知の制限

- 髪と服は入りません。画面のモデルが着ているサンプル衣装は、画面の上だけの物で、書き出すファイルには入りません
- 深く曲げた姿勢では、肌が折れ込む所があります
- Unity、VRChat などのアプリと、Chromium 以外のブラウザでは、まだ確かめていません
- `body_gen.bin` を作り直すためのスクリプトは入っていません
- 0.x の間は、項目の範囲や呼び出し方が変わることがあります

## 不具合の報告

[Issues](https://github.com/aigamedev916/anime-body/issues) に、使った版と、項目の数値を書いてください。直しは次の版で出します。
