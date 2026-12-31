# body_gen: a library that builds a human body model from numbers

[日本語](README.ja.md)

Pass numbers such as height, girth and face width, and it builds in memory a human body model with bones, weights, expressions, images and skin materials. It is a Rust library that can also be called from C and from JavaScript in the browser. The only other library it uses is `png`, for images.

- It builds variations of a standard body, with a different body shape and face. The standard body in this version is female, and a male one is planned. Hair and clothes are not included
- It does not touch files or the network. The finished model can be used as it is. Only if you want a GLB or VRM file, use the separate library [body_convert](../body_convert/README.md)
- Items you do not set keep the values of the standard body. Changing one item does not move the dimensions of the others. Random numbers are used only when you write a seed and items
- The same input always gives the same result (on a different OS, only the last digits may differ)

## Usage

You need the data file `body_gen.bin`. It is large, so it is not in the repository. The top-level README explains how to get it. Use a library and data of the same version.

```rust
use body_gen::{Library, Params, Triangles};

let data = std::fs::read("body_gen.bin")?;   // Read the data file only once, at the start
let lib = Library::load(&data)?;
let mut p = Params::standard();              // Every item has the standard body value
p.set("height_cm", 165.0)?;                  // Write only the items to change. Out of range is an error
p.set("waist_cm", 52.0)?;
p.set("chin_length_mm", -3.0)?;              // Face items are differences from the standard face
let model = lib.build(&p, Triangles::Light)?; // Light: about 80,000 triangles. Also Standard (about 150,000) and Original (not reduced, about 530,000). If unsure, use Light (`Triangles::default()`)
```

From C, use the functions in [include/body_gen.h](include/body_gen.h). The sample is [examples/make.c](examples/make.c). From a browser or Node.js, call the same C functions through WebAssembly. The sample is [examples/make.mjs](examples/make.mjs).

```sh
cargo test                                                                      # Checks that run without the data file
cargo run --release --example make ../body_gen.bin height_cm=165       # Build one person and print the size and time
cargo build --release                                                           # libbody_gen.so for C is created in target/release
cargo build --release --target wasm32-unknown-unknown                           # body_gen.wasm for the browser (first run rustup target add wasm32-unknown-unknown)
```

## Items

|Name|Item|Standard body|Min|Max|Where it is measured (heights are on the standard body)|
|---|---|---|---|---|---|
|`height_cm`|Height|156.09|144|180|From the soles to the top of the head (without hair)|
|`bust_cm`|Bust|65.9|57.1|79.6|The longest place around the height of the bust points (114.5 to 118cm from the soles on the standard body)|
|`waist_cm`|Waist|49.91|44.8|59.9|The shortest place around a height of 103.5cm (±3cm)|
|`hip_cm`|Hips|77.58|69.8|89.3|The longest place around a height of 83cm (±3cm)|
|`thigh_cm`|Thigh|45.18|40.6|52|Height 75.5cm (4cm below the crotch)|
|`calf_cm`|Calf|29.38|25.8|33.8|The longest place around a height of 37cm (±3cm)|
|`neck_cm`|Neck|23.52|20.6|27.1|Height 131.7cm (1.7cm below the tip of the chin)|
|`shoulder_width`|Shoulder width|1|0.95|1.12|Between the left and right shoulder joints|
|`leg_length`|Leg length (as a share of height)|1|0.95|1.05|Height from the floor to the crotch ÷ height|
|`arm_length`|Arm length (as a share of height)|1|0.93|1.08|From the shoulder joint to the wrist joint ÷ height|
|`face_width_mm`|Face width|0|-6|7|Width from cheek to cheek (at the height of the nose tip). The sides of the head and the ears move with it|
|`jaw_width_mm`|Jaw width|0|-8|6|Width of the jaw from side to side at the height of the mouth|
|`chin_length_mm`|Chin length|0|-5|6|Height of the tip of the chin. + makes it longer downward|
|`chin_forward_mm`|Chin projection|0|-4|4|Front-to-back position of the tip of the chin. + is forward|
|`nose_forward_mm`|Nose projection|0|-4|3|Front-to-back position of the nose tip. + is forward|
|`nose_length_mm`|Nose length|0|-3|4|Height of the nose tip. + is down|
|`mouth_width_mm`|Mouth width|0|-8|8|Between the two corners of the closed mouth. The open mouth changes with it|
|`mouth_height_mm`|Mouth position|0|-4|4|Height of the mouth corners. + is up|
|`eye_spacing_mm`|Eye spacing|0|-4|6|Between the centers of the two eyes. + moves them apart|
|`eye_height_mm`|Eye height|0|-5|5|Height of the eye centers. + is up|
|`eye_tilt_deg`|Eye tilt|0|-8|6|Angle seen from the front. + raises the outer corners|
|`face_fat_pct`|Face fullness|0|-20|100|A share (%) where the standard face is 0 and a fat face is 100. Width and thickness from the cheeks down, and under the chin|
|`body_fat_pct`|Body fullness|0|0|50|0 is standard. Belly, waist, chest, back, arms and legs all get fatter together|
|`eye_size_pct`|Eye size|0|-15|13|Width and opening together, % larger or smaller than the standard eye|
|`eye_width_pct`|Eye width|0|-12|12|From the inner to the outer corner. The inner corner stays, the outer one moves|
|`eye_open_pct`|Eye opening|0|-28|20|From the lower to the upper lid. The upper lid moves most|
|`eye_corner_mm`|Outer eye corner height|0|-5|5|+ raises the outer corner alone (upturned eyes), − lowers it (downturned eyes). The inner half and the eyebrows stay|
|`upper_lid_mm`|Upper lid peak, outward|0|-2|2|How many mm higher the outer half of the upper lid is than the inner half: + raises the outer half and lowers the inner half by as much, − the other way round|
|`lower_lid_mm`|Lower lid height|0|-2|3|Middle of the lower lid. + is up|
|`iris_size_pct`|Iris size|0|-18|14|% larger or smaller than the standard iris|
|`iris_left_hue_deg`|Left iris hue|86|0|360|0 red, 60 yellow, 120 green, 240 blue. The left eye of the model|
|`iris_left_saturation_pct`|Left iris saturation|37|0|100|0 is gray|
|`iris_left_brightness_pct`|Left iris brightness|74|10|100|Brightness of the lower, light half of the iris. The dark upper half goes along|
|`iris_right_hue_deg`|Right iris hue|86|0|360|As on the left, for the right eye|
|`iris_right_saturation_pct`|Right iris saturation|37|0|100|Same|
|`iris_right_brightness_pct`|Right iris brightness|74|10|100|Same|
|`iris_detail`|Iris drawing|0|0|2|0 plain, 1 with fibres and a few spots of the opposite color, 2 detailed (fibres, a dark uneven rim, spots). Whole numbers only, for both eyes|
|`iris_highlight`|Iris highlights|1|0|1|The white spots. 0 without, 1 with. Whole numbers only, for both eyes. Without, the part `glint` has no triangles|

Items ending in `_cm` are in cm. Face items ending in `_mm` and `_deg` are differences from the standard face (mm and degrees; widths and spacings are the total difference of both sides). `_pct` is a share, and the others are ratios to the standard body. A girth is the length of a tape measure pulled tight once around horizontally (it does not follow hollows, and the arms are not included in the bust). When you change the body shape, the measuring places move up and down with the same spot on the skin. So if you measure the finished body again by another reference, such as the distance from the crotch, it may differ by 1 to 3%.

The face items are independent of each other, and any combination can be used. Only `face_fat_pct` also changes the width of the finished face. `face_width_mm` and `jaw_width_mm` refer to the widths when the fullness is 0. They are not linked to the body items, so when you make the body fatter with `body_fat_pct`, set the face yourself too. `eye_spacing_mm`, `eye_height_mm` and `eye_tilt_deg` move the eyes without changing their shape, and the eyebrows move and tilt with them. The seven items from `eye_size_pct` to `iris_size_pct` change the shape. The iris stays round however wide or open the eye is, and the arc of the closed laughing eye is kept on narrow eyes, too. The six items of the iris color and `iris_detail` change only the irises on the image of the eyes, so models with other irises have another image. Colors and drawings can be combined freely: the spots of the opposite color turn with the hue, and fade when the saturation is lowered. Expressions (opening and closing the mouth and eyes) also move to match the changed face. Changing the body shape does not change the face.

`body_fat_pct` adds flesh to the body defined by the other body items. The six girth items refer to the dimensions before the flesh is added. So when you raise the fullness, the finished body is thicker than the values you set. Height, shoulder width, and leg and arm length do not change. For a person with a torso shorter than standard (a short person, for example), the thickness of the added flesh is also reduced, by 70% of how much the torso is shortened.

The minimum and maximum are provisional values. They are limited so that even a person who combines the extremes has no flipped triangles and no noticeable creases that the standard body does not have. The skin round eyes of another shape bends a little more than elsewhere.

Some ranges are also narrowed by the value of another item. If you go outside them, `build` returns an error that says which item must be set from what to what. To check in advance, use `Params::range` (`body_gen_get` in C). In the table below, x is the ratio of the "Decided by" item to its standard body value, and Min and Max are ratios of that item to its standard body value. For the items of the eyes, whose standard value is 0, they are the values themselves.

|Item|Decided by|Min|Max|Reason|
|---|---|---|---|---|
|`bust_cm`|`waist_cm`|0.276 + 0.644x|0.148 + 1.03x|A person with a thicker waist also has a thicker ribcage. The swell of the bust is decided relative to that ribcage. With a narrow waist, a bust larger than this makes the left and right skin pass through each other in the cleavage|
|`hip_cm`|`thigh_cm`|0.95x|1.12x|The hips surround both thighs|
|`shoulder_width`|`bust_cm`|0.7833 + 0.1667x|—|If the torso is thick but the shoulders are narrow, the lowered arms go into the torso|
|`shoulder_width`|`waist_cm`|0.7 + 0.25x|—|Same|
|`eye_width_pct`|`eye_size_pct`|-15 − x|13 − x|The size counts toward the width: the skin beside the eye follows only so far|
|`eye_open_pct`|`eye_size_pct`|-28 − x|20 − x|Same, for the opening|
|`iris_size_pct`|`eye_width_pct`|—|14 + x|In a narrow eye a large iris would come out of the inner corner|

Items you did not set also enter these conditions with their standard body values. For example, if you set only the waist to the thickest value, 59.9, then the bust still at the standard 65.9 (the range starts at 69.123) and the shoulder width still at the standard 1.0 (the range starts at 1.001) are out of range, and `build` returns an error. `build` never silently changes a value. There are two ways to fix it.

- Choose values yourself within the range written in the error. Errors come one item at a time, so if two items are out of range, another error appears after you fix the first
- Call `Params::fit` (`body_gen_fit` in C) before building. It moves only the bust, hips, shoulder width, eye width, eye opening and iris size that are out of range, to the end of the range, and returns the items moved and their values before the move (in C, only the number of items moved; you can tell which ones moved with `body_gen_get` before and after). The waist, thigh and other items do not move

There are two other helpers for making the input.

- `Params::scale_girths(1.05)` multiplies all six girth items by the same number
- `Params::random(seed, &["height_cm", "waist_cm"])` varies only the items you write. Among the combinations within range, each is about equally likely. It does not follow how common body shapes are among people

Places with no item to set (upper arms, ribcage, hip joint spacing, size of hands and feet) move to match the items you set. The upper arms are decided by the calf, the ribcage by the waist (and by the bust where that is very large or small), the hip joint spacing by the hips and thighs, and the size of the hands and feet by the height. The size of the head does not change

## The model you get

Units are m, up is +Y, the face points to +Z (the left side of the body is +X), the soles are at y=0, and the arms are stretched straight out to the sides.

|Table|Contents|
|---|---|
|`points`, `normals`, `uv`|Points, normals (for any triangle count, those of the mesh before reduction), and positions in the image (origin at the bottom left)|
|`shade`|A smooth direction (length 1) used only for shadow calculation, and the share at which it is used (0 to 1). Greater than 0 only on the front of the face and the neck. The same for every body shape|
|`tangents`|The right direction and sign for reading the normal map. Same as glTF `TANGENT`|
|`triangles`, `parts`|Triangles (counterclockwise seen from the front), the ranges for each of 12 parts, and the number of the image to paint (3 images: body, head, and parts such as the eyes)|
|`bones`, `bone_index`, `bone_weight`|The 54 VRM 1.0 humanoid bones, followed by 36 twist helper bones (name, parent, joint position, copied twist). Up to 4 weights per point|
|`expressions`|The moving points and amounts for 19 expressions ("Expressions" below)|
|`look`|Images and materials ("Images and materials" below)|
|`params`|All the input used to build it|

Changing the body shape leaves the number and order of points, the triangles, the image coordinates, `shade`, the weights and the images the same. Only the color and the drawing of the irises change an image (`colours[2]`).

The parts are, in order, `head`, `mouth` (inside of the mouth), `body` (from the neck down), `white`, `iris`, `glint` (white of the eye, iris, eye highlight), `teeth`, `tongue`, `lash` (eyelashes), `fold` (double eyelid line), `lower` (lower eyelashes) and `brow` (eyebrows). All of them are cut out to their actual shape, so no transparent images are needed. Eyelashes, eyebrows and such are single surfaces, so draw both sides. The original mesh has 528,788 triangles.

### Expressions

|Kind|Names|
|---|---|
|Mouth|`a` `i` `u` `e` `o` `smile`|
|Eyes|`blink` `joy` (laughing, closed) `wide` `narrow` `half` (half-closed, flat upper lid) `glare` (upper lid slants down to the nose) `droop` (upper lid slants down to the outside) `squint` (lower lid up). For one eye, use `movements` below. The same goes for `shrink`|
|Iris|`shrink` (smaller iris)|
|Eyebrows|`raise` `worry` `frown` `soft`|

Multiply the amounts by a strength from 0 to 1 and add them to the points. Movements of different kinds can be added freely. Movements of the eyes all move the same lids, so two of them at full strength go too far (the lashes sink in, or the closed eye opens again). Before adding them, change their strengths like this:

1. Multiply all the eye movements other than `blink` by (1 − strength of `blink`)
2. If the sum of those is still over 1, divide each of them by the sum

`shrink` moves only the iris and its highlight, so it does not count here.

Expressions of one eye and the gaze come from `Model::movements` (the tables `movement_name`, `movement_start`, `movement_point` and `movement_move` in C). They have the same form as `expressions`.

- The eye movements of `expressions`, `shrink` included, each split into left and right (`blinkLeft` and `blinkRight`, for example). For both eyes, move the two with the same strength. Left and right are those of the model. Use the rules above for each eye by itself
- The mouth and the eyebrows, the same as in `expressions`
- The gaze: `lookLeft` and `lookRight` (3 mm sideways), `lookUp` (3 mm) and `lookDown` (2 mm). They slide the iris and its highlight along the white of the eye. For a diagonal, add one sideways and one vertical movement

The names and amounts are the same as those of the face movements in the GLB of the conversion library. They are computed on every call (in C, once, when one of the tables is first asked for).

### Twist helper bones

When you twist an arm or hand around the bone axis, ordinary weight blending makes the shoulder, the area above the elbow, and the wrist collapse and become thin. Raising a lowered arm forward is also, seen from the shape with the arms stretched to the sides, mostly a twist of the upper arm. These bones reduce that.

- Elbow to wrist: the forearm is split into 6 steps. Closer to the elbow, more of the forearm twist is undone. Closer to the wrist, more of the hand twist is copied
- Shoulder: 6 bones on the base side of the upper arm undo the upper arm twist, more of it closer to the base

- Each name is the name of the original bone followed by `Twist1` to `Twist6` for bones that copy the twist of the far bone, or `Swing1` to `Swing6` for bones that undo a twist (`leftLowerArmTwist1`, for example). `twist` (the tables `bone_twist_of` and `bone_twist_share` in C) holds the bone whose twist is read and the share copied. For a `Swing`, the bone read is its parent itself, and the share is negative (−1 to −1/6). The parent of `Twist1` to `Twist5` is the `Swing` with the next number (`Swing2` for `Twist1`), and the parent of `Twist6` is the forearm. `Swing2` to `Swing6` of the forearm only serve to attach a `Twist` and have no weights (the bones with weights, including the humanoid ones, number 76)
- How to drive them: from the quaternion (x, y, z, w) of the rotation of the bone read (relative to its parent), take the angle around the x axis 2·atan2(x, w) (wrap it to −180 to 180 degrees), multiply by the share, and rotate the helper bone around the x axis. Those with a positive share are the same as the roll constraint of VRM `VRMC_node_constraint`
- If you do not drive them, they move with their parents and give nearly the same shape as without helper bones
- The weights are built at load time from the weights of the 54 bones and the joint positions in `body_gen.bin` (`src/twist.rs`). `body_gen.bin` does not contain the helper bones
- No helper bones are placed for twisting the thighs or neck

### Images and materials

The images are the contents of PNG files and can be put into GLB and the like as they are. They are the same for everyone, except for the irises when their color or drawing is changed. Only the normal maps differ by triangle count.

|In `look`|Table name in C|Contents|
|---|---|---|
|`colours`|`colour_body`, `colour_head`, `colour_parts`|Colors of the body, head, and parts such as the eyes (sRGB, 4096, 4096, 2048)|
|`normal_maps`|`normal_body`, `normal_head`, `normal_parts`|Normal maps (green is up, 2048, 1024, 1024)|
|`light`, `light_colour`|`light`, row 4 of `skin_colour`|Share of the nose highlight (grayscale, 4096, same positions as the head image) and its color|
|`skin`|`matcap`, `skin_colour`, `skin_number`|Skin material. A color image looked up by surface direction (512), and the colors, borders and blur widths of two shadow steps|

- For the body and head, multiply the color of the skin material by `colours`. White areas stay plain skin. The skin color is determined by the light and the view direction, so `colours` alone looks white. The sample calculation is the shader of the page (`view.js`). The page has one white light, coming from (-0.3, 0.45, 0.85) (right, up, toward the viewer) as the viewer sees it
- For shadows, and for how the highlight fades out, take the direction after reading the normal map, move it toward the `shade` direction by that share, and then calculate. Without it, side light breaks the face shadow into patches. Look up the MatCap with the direction before moving it
- The body image contains only the underwear color. If you do not use it (with plain white), you get skin without underwear
- Draw parts such as the eyes, teeth and eyebrows in the `colours` color without shading
- For the highlight, move the shaded color toward `light_colour` by the `light` share. Remove it inside the first shadow step
- The `normals` of the head are smoother than the shape only around the nose, so that the shading comes out clean
- The up direction of the normal map is cross(normal, right direction) × sign. It can be read with this direction for people with a changed body shape too
