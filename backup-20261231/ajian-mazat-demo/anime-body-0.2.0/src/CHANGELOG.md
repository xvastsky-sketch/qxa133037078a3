# Changelog

[日本語](CHANGELOG.ja.md)

## 0.2.0

**Changes that need action when you update:**

- The body shapes were revised. The same numbers give a different shape than in 0.1.0
- The eye expressions in GLB files are now named for each eye (`joyLeft`, `joyRight` and so on)
- Links made with the page of 0.1.0 can open another body
- The three choices of triangles are now called by name, in the libraries too. If you choose nothing, you still get the light one

  |Name|Triangles|Rust: before → now|C: before → now|
  |---|---|---|---|
  |Light (default)|about 80,000|`T70k` → `Light`|`BODY_GEN_70K` → `BODY_GEN_LIGHT`|
  |Standard|about 150,000|`T140k` → `Standard`|`BODY_GEN_140K` → `BODY_GEN_STANDARD`|
  |Original|about 530,000|`Original` (unchanged)|`BODY_GEN_ORIGINAL` (unchanged)|

  In the browser, `body_gen_build` now takes 1 (light), 2 (standard) or 0 (original). 70000 and 140000 give an error. `build` of `make.mjs` takes `"light"`, `"standard"` or `"original"`. The `convert` example takes `triangles=light`, `standard` or `original`

The revised body shapes:

- when the body gets fuller, the lower half no longer widens far more than the rest
- larger hips also grow toward the back
- the sample bodies on the page are now 10 instead of 12

Bug fixes to the body shape:

- a faint line on the back of the neck
- the crease at the top of the thighs
- the teeth and tongue showing through closed lips
- on heavier bodies, the crease under the arms and the dent when an arm is twisted

The exported files now look closer to the browser page:

- the skin in GLB files was grayish and dark
- the edges of the lips were blurred in GLB and VRM files

The eyes can be changed:

- items for the form of the eyes: size, width, opening, outer corner, upper and lower lid, iris size
- iris color, for each eye, iris drawing, and the white highlights on or off
- expressions of the eyes: half-closed, glaring, drooping, raised lower lids, small irises. Each eye can move by itself

The generation library now also gives the gaze and the expressions of one eye (`Model::movements`), as in GLB files.

On the page:

- the view zooms from the eyes to the whole body in every tab
- one slider makes the body thinner or fuller
- changes are kept for each sample body when you choose another one. Buttons undo them by item, by tab, for one body or for all

The models on the page now wear sample clothes that fit each body. "Wearing" at the bottom changes them to underwear only or nothing. They are not in the exported files. To run the page, also put `clothes.glb` in `web/lib/`.

The Model Data Terms are now version 1.1. They also cover the sample clothes; the other terms have not changed.

Use the `body_gen.bin` from this release with this version of the libraries.

## 0.1.0

First public release. The standard body is female; a male one is planned.
