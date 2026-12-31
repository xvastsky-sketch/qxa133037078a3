# body_convert: a library that turns a human body model into GLB and VRM 1.0

[日本語](README.ja.md)

It converts a human body model built by [body_gen](../body_gen/README.md) into the contents (a byte array) of a GLB (glTF 2.0) or VRM 1.0 file. It is a Rust library that can also be called from C and from JavaScript in the browser. It does not touch files or the network. If your own program uses the model directly, you do not need this library, only body_gen.

```rust
use body_convert::{glb, vrm1, Meta, Options, Permission};

let bytes = glb(&model, Some("copyright notice"), &Options::default())?; // model is the result of lib.build() in body_gen
let bytes = glb(&model, None, &Options { inner: false })?;   // No notice. Do not add the underwear color
let bytes = vrm1(&model, &meta, &Options::default())?;       // meta is the name, author and terms of use. There are no defaults; you must write them
```

```sh
cargo test                                                                                   # Checks that run without the data file
cargo run --release --example convert -- ../body_gen.bin out height_cm=165 triangles=standard   # Write out.glb, out.vrm and out-skin/
cargo build --release                                                                        # libbody_convert.so for C
cargo build --release --target wasm32-unknown-unknown                                        # body_convert.wasm for the browser
```

From C, use [include/body_convert.h](include/body_convert.h). The sample is [examples/convert.c](examples/convert.c). **The C and browser builds also contain all the body_gen functions.** Do not load them together with the body_gen builds; use this one alone.

## What is included

||GLB|VRM 1.0|
|---|---|---|
|Shape, 54 humanoid bones, weights, images|Included|Included. The bones have the VRM humanoid bone names|
|36 twist helper bones (see the body_gen README)|Included. The copied twist is written in the node's `extras.twist`, with the same `source`, `rollAxis` and `weight` as below (the `weight` is negative for a `Swing`, which undoes a twist). Ordinary viewers do not drive them, so if you rotate only the upper arm bone, a shoulder raised far forward becomes thin, just as without helper bones|Included. They are not in the humanoid mapping, and the copied twist is written as a `VRMC_node_constraint` roll constraint. A `Swing`, with a negative share, cannot be written as is. The same motion is made with an aim constraint that points a bone attached to the parent of the upper arm (of the forearm, for the forearm ones) at a marker node placed directly beside the upper arm (`leftUpperArmAim`, for example), and a roll constraint below it. A supporting importer drives them by itself|
|Skin material|An ordinary material that reacts to light. Shadows turn to the shadow color of the skin, not gray (below)|An anime-style material (MToon)|
|Normal maps|Included|Included. The places where the shadow is smoothed (front of the face and neck) are flattened|
|Direction for smoothing the face shadow (`shade` in body_gen)|Included as the per-point value `_SHADE` (3 direction values and a share). Ordinary viewers do not use it|The normals themselves are moved toward that direction (below)|
|Face motion|The 19 expressions of body_gen. The 9 of the eyes (`blink` `joy` `wide` `narrow` `half` `glare` `droop` `squint` `shrink`) are split into left and right, `blinkLeft` and `blinkRight` for example. For both eyes, move the two by the same strength. Also 4 gaze directions (`lookLeft`, for example)|Expressions with the names defined by VRM (below), plus `raise` `worry` `frown` `soft` `smile`, kept as they are, and 8 of the eyes (`joy` `wide` `narrow` `half` `glare` `droop` `squint` `shrink`; three each, `half` for both eyes and `halfLeft` and `halfRight` for one, for example). `a` to `o` are called by the names `aa` `ih` `ou` `ee` `oh`|
|Skin settings that do not go into GLB|`matcap_files` returns them as `matcap.png`, `light_head.png` and `skin.json`. People who draw the original skin themselves use them together with `_SHADE` (see "Images and materials" in the body_gen README)|—|

Contents of the VRM expressions: happy is smiling eyes, soft eyebrows and a smile; angry is angry eyes and eyebrows; sad is sad eyes and troubled eyebrows; relaxed is soft eyebrows and a half smile; surprised is wide eyes and raised eyebrows. The mouth shapes `aa` `ih` `ou` `ee` `oh` are the five Japanese vowels a, i, u, e, o.

**Combining eye movements**: A blink on top of an expression that moves the eyelids closes the eye too far or not fully. In VRM, the 8 of the eyes, except `shrink`, are marked to stop the blink by as much as they are active (`overrideBlink`). So are happy, angry, sad and surprised, which move the eyes. With GLB, multiply the other eye movements by "1 − strength of the blink" yourself. Keep the sum of the strengths of the eye movements at 1 or less for each eye (`shrink` does not count).

The library does not write terms of use or credit automatically. It writes only what you pass (`asset.copyright` for GLB; the same field and the VRM terms of use fields for VRM). The values needed for models made from the bundled data are in [examples/convert.rs](examples/convert.rs).

## Design decisions

- **Gaze**: The eye bones are included, but rotating them is not used. These eyes are built with a flat iris just in front of the white, so rotating them sinks the iris into the white. Instead, the iris and eye highlight are shifted along the surface of the white (3mm sideways, 3mm up, 2mm down). In VRM, the limit is reached at 30 degrees horizontally and 20 degrees vertically. Only when looking up, the bottom edge of the iris (cut straight, in the shade of the lower eyelid) is not moved, and over the 10mm above it, lower points move less. Lifting the whole iris would show the cut edge and the white below it
- **Expression shading**: Directions are recalculated from the shape after moving, and the normal changes are stored for each expression
- **GLB skin**: The GLB standard has no picture looked up by surface direction (MatCap) and no shadow color. The shadow color is written as color visible without light (emissive), and only the rest, up to the front color, is left to the light of the program that loads it. Lit places get the front color of the original skin, and shadows get its shadow color. The nose highlight is only in the part left to the light, so it disappears in shadow. **The red rims along the outline cannot be shown. Even in dark places, skin only gets about as dark as the shadow color**
- **VRM skin**: The original skin multiplies by a picture looked up by surface direction (MatCap). The MatCap of MToon can only add, so the darkest color of the picture becomes the base color and the rest becomes the picture to add. The second shadow step cannot be reproduced. The shadow color is applied by subtraction instead of multiplication, so edges with colors darker than average are over-subtracted and turn red. 30% of that over-subtraction is put back into the dark colors of the added picture (putting all of it back makes the edges outside the shadow too bright). **Places on the edges that are redder than the original color still remain**
- **Head color image**: Stored at half its width (2048×4096). This reduces blur at the edges of the lips in programs that read it without anisotropic filtering
- **VRM face shadow**: The original skin uses a smooth direction only for shadow calculation. MToon can have only one direction, so on the front of the face and the neck, the normals themselves are moved toward that direction, and the normal map and the normal changes of expressions in the same places are weakened by the same share. As a result, the way the sheen (MatCap) falls also becomes somewhat smoother, and the shading on the front of the face does not change when an expression is applied
- **No tangents (TANGENT) in VRM**: three-vrm 3.7.0 cannot draw MToon skin that has tangents (it causes a shader error). The official validator gives two warnings that there are no tangents

## Checks

```sh
(cd check && npm ci)
sh check/people.sh <body_gen.bin> <work folder>        # 16 people in check/people.txt × 3 meshes
```

- [check/check.mjs](check/check.mjs) runs the official glTF validator (gltf-validator), reloads the files with three.js and three-vrm, and compares the shape, expressions and poses with the numbers before conversion. The official validator does not look at the VRM and MToon parts, so check.mjs checks the list of expressions, the gaze, the material values and the images one by one

Remaining differences:

- GLB skin: the red of the edges is weak and the shadow border is soft. The shading of fine relief in the normal maps appears in different places from the original skin. The stronger the light of the program that opens it, the whiter the skin; the weaker, the closer to the shadow color
- Fine lines of the mouth and cheeks: very slightly blurrier than on the page (which uses 8x) when the program that opens the file reads the images without anisotropic filtering. glTF files cannot specify anisotropic filtering, so set it in the program
- VRM edge color: the difference from the original color remains on the red side. With light from behind, the second shadow step of the original skin does not appear, so the whole is brighter than the original
- When looking fully diagonally down, the iris sticks out slightly past the lower eyelid edge on the side of the inner corner. This is because the diagonal is made by adding the horizontal and vertical motions. It is not visible at half strength

Not checked:

- The appearance in anything other than three.js and three-vrm (Unity, Blender, VRChat, etc.). In three-vrm 3.7.0, a VRM lit only by an environment map is black. Add a directional light or an even ambient light
