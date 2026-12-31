# anime-body

[日本語](README.ja.md)

Libraries, and a browser page that you run on your own computer, that make anime-style 3D human body models from numbers such as height, girths and face width. Models come with bones, expressions and textures. Your program can use them directly, or save them as GLB or VRM 1.0.

- The standard body in this version is female; a male one is planned
- The same numbers always give the same model
- Usable from Rust, C and JavaScript in the browser
- The page can be switched between English and Japanese. Error messages from the libraries are in English

**The code is under the Apache License 2.0. The model data has its own terms**: free for games, videos and other works, but not for sharing or selling a model on its own. See [License](#license).

## Overview

|Item|Details|
|---|---|
|Output|A model in memory (points, triangles, bones, expressions, images), or a file: GLB (glTF 2.0) or VRM 1.0. The skin uses a standard material in GLB and an anime-style one (MToon) in VRM|
|Triangles|Choose from three: Light (about 80,000), Standard (about 150,000) or Original (not reduced, about 530,000)|
|Bones|The 54 humanoid bones of VRM, plus 36 helper bones for twisting. Up to 4 bones per point|
|Images|Color images: up to 4096 px each for the body and the head, 2048 px for the eyes and other small parts. The skin also has normal maps|
|Expressions|Blinking, mouth shapes, emotions, half-closed eyes and more, each eye by itself if needed. VRM files use the standard VRM expression names, and can also move the gaze|
|What you can change|The body (height from 144 to 180 cm, girths, arm and leg length and more), the face, the form of the eyes and the iris color. [body_gen](body_gen/README.md) lists the items and their ranges|
|What you need|For the page or JavaScript, a browser and a simple file server. For Rust or C, the Rust toolchain|

## Try it in the browser

This does not need Rust. Download `body_gen.bin`, `body_convert.wasm` and `clothes.glb` from the [release](https://github.com/aigamedev916/anime-body/releases/tag/v0.2.0), make a folder `web/lib/` and put them there. The example uses Python 3, but any static file server works. Opening `index.html` directly does not.

```sh
cd web
python3 -m http.server 8000      # open http://localhost:8000/
```

## Use it from code

Put `body_gen.bin` from the release in the top folder of this repository. **Use the file of the same version as the libraries.** `SHA256SUMS` in the release lets you check the download.

### Use a model directly

`body_gen` alone makes the model in memory. If your game or tool draws it itself, you do not need to convert it to GLB or VRM.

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

body_gen_library *library = body_gen_load(bytes, size); /* contents of body_gen.bin */
body_gen_params *params = body_gen_params_new();
body_gen_set(params, "height_cm", 165);
body_gen_model *model = body_gen_build(library, params, BODY_GEN_LIGHT);
size_t rows;
const float *points = body_gen_table(model, "points", &rows);
```

```js
import { load } from "./body_gen/examples/make.mjs";

const read = (url) => fetch(url).then((r) => r.arrayBuffer());
// body_convert.wasm from the release has both libraries. Put it and body_gen.bin next to your page
const library = await load(await read("body_convert.wasm"), await read("body_gen.bin"));
const model = library.build({ height_cm: 165 }, "light");
const points = model.table("points", "f32", 3);
```

The [body_gen README](body_gen/README.md) explains the contents of a model.

### Save as GLB or VRM

Only if you want a file, use `body_convert` as well. This example saves one person as both (needs Rust):

```sh
cd body_convert
cargo run --release --example convert -- ../body_gen.bin out height_cm=165 waist_cm=52
```

This writes `out.glb` and `out.vrm`.

To get the contents of the files from your own program, see the [body_convert README](body_convert/README.md).

## Contents

|Folder|What it is|
|---|---|
|[body_gen](body_gen/README.md)|Library that makes a body model from numbers (Rust, C). The list of items is here too|
|[body_convert](body_convert/README.md)|Library that turns the model into GLB and VRM 1.0 files (Rust, C, browser). Not needed if you use the model directly|
|[web](web/README.md)|The browser page. It uses no other JavaScript packages|

## License

The code and the model data have different terms, so the project as a whole is not open source.

|What|Terms|
|---|---|
|Code|[Apache License 2.0](LICENSE)|
|`body_gen.bin` and the models made with it, and the sample clothes `clothes.glb`|[Model Data Terms](LICENSE-MODEL.md) (the [Japanese text](LICENSE-MODEL.ja.md) is the binding one)|
|Third-party parts and materials|[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)|

The Apache License 2.0 lets you use, change and distribute the code, commercially too, and includes a patent license. Only its original English text is valid. If you distribute the code with changes, say so in the files you changed, and include [LICENSE](LICENSE) and [NOTICE](NOTICE).

In short, the terms for the model data are:

- You may use it in games, videos and other works free of charge, commercially too, and you may modify it
- You may not distribute or sell a model or the data on its own. You may ship it as a part of a game or a tool
- When you publish a work, this credit is required:

```
3D model: anime-body (Model Data Terms 1.1)
https://github.com/aigamedev916/anime-body
```

The [Japanese credit](LICENSE-MODEL.ja.md) is equally valid. Files saved by the page or by the example above contain the credit and the URL of the terms, but you must still show the credit in your work.

In VRM files, the page and the example set the permission fields to: commercial use and modification allowed, redistribution not allowed, credit required, use as an avatar by the author only. The fields for violent, sexual and similar expression are left as not allowed. The meaning of each field follows the [official VRM 1.0 specification](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/meta.md). The expression fields exist only in VRM: GLB has none, and the Model Data Terms do not limit kinds of expression.

## Known limits

- Hair and clothes are not included. The sample clothes that the models on the page wear are only on the screen, not in the exported files
- In deeply bent poses the skin folds into itself in places
- Not yet checked in apps such as Unity and VRChat, or in browsers other than Chromium
- The scripts that make `body_gen.bin` are not included
- During 0.x, ranges and function calls may change

## Reporting problems

Open an [issue](https://github.com/aigamedev916/anime-body/issues) with the version and the numbers you used. Fixes come out in the next version.
