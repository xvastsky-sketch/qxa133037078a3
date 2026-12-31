# Browser page for making models

[日本語](README.ja.md)

A page that runs the generation library ([body_gen](../body_gen/README.md)) and the conversion library (body_convert) in the browser, where you change items, turn the model to look at it, and save VRM and GLB. It uses no other JavaScript components.

## Run the page

Put three files in `lib/` in this folder (they are not in the repository).

- `body_convert.wasm`: the conversion library built for the browser (see [the body_convert README](../body_convert/README.md) for how to build it). It also contains the generation functions
- `body_gen.bin`: the data file of the same version as the library. The top-level README explains how to get it
- `clothes.glb`: the sample clothes that the models wear on the screen only. It is in the same place as `body_gen.bin`

```sh
python3 -m http.server 8000      # Run in this folder and open http://localhost:8000/. Opening the file directly does not work
```

## Languages

English is the default. Switch with `English | 日本語` at the top right; the browser remembers the choice. Texts are written where they are used, as pairs `[English, Japanese]` (`words.js`, and `data-ja` in `index.html`). Error messages from the libraries are shown as they are.

## Controls not shown on the page

- Drag to turn. Use the wheel, or "+" and "−" at the bottom right of the picture, to go from the eyes to the whole body and back (the same in every tab). Right-drag, or drag while holding Shift, to move the view point. Press "Body", "Face" or "Eyes" next to "Framing" to reset
- While the model is selected, the arrow keys also turn it, and the "+" and "−" keys zoom

## Rules

- Items you do not set have the standard values. No random numbers are used
- Changed values and expressions are remembered separately for each of the 10 samples. Choosing another person does not clear them; only the reset buttons do, back to the values of that sample. The pose, angle and display are shared by all 10. When the page is opened again, only the person in the link gets the values of the link; the others are as the samples
- To add state that belongs to a person, put it in `OWN` and `fresh` in `app.js`. Choosing, resetting and undoing all work from there
- The list of items, the standard values and the movable ranges are read from the library. `people.js` holds only the ordering, the 10 samples and where to draw lines. When the library gains items, add them to `GROUPS` and `LABELS` (if you forget, the check fails)
- "Body thickness" is one scale of the page over seven library items: below standard it makes the six girths smaller together (down to −10%, `thin` in `app.js`), above it raises `body_fat_pct`. Files and links hold the library items as before; links add `thin` where it differs from the sample
- The girths on the page are those of the finished body, measured by `tape.js`. When one is typed, the page looks for the value of the library item that gives it (`setFinished`). The vertical line of a girth is where it goes with the thickness; a part that was changed keeps its difference in % when the thickness changes
- You cannot move a value outside its range. Except for the girths under "Body thickness", other items are never moved on their own to make it fit
- The skin color is calculated by the shader in `view.js`. The face shadow is calculated with the directions in the library table `shade`
- Expression shading is applied by changing the point normals only by the difference in direction of the moved triangles
- In poses, the twist helper bones are driven too (`rolled` in `pose.js`). The model is lowered until its lowest point touches the floor. Poses are for viewing on the page; exported files always have the arms stretched straight out to the sides
- For fat people, the angles of Stand, Walk, Sit and Squat are widened so that the arms do not sink into the torso or legs, and the thighs do not sink into the belly (`room` in `pose.js`). For the standard body and thinner bodies, the angles do not change
  - Arms: based on the thickness of that person's arm and the posed torso and leg points, the upper arm is opened outward by only the smallest angle needed, and the forearm is brought back down where it does not collide
  - Legs: in Sit and Squat, the legs are spread and the thighs are lowered to match how far the belly sticks out
- Exported files automatically get the values and credit that match the Model Data Terms (`save` in `library.js`). The main points of the terms and the credit are shown above the save button (the credit is in `terms.js`). The values for avatar use and for kinds of expression are not shown on the page. For VRM: only the author may use it, commercial use is allowed for corporations too, modification is allowed, redistribution is not allowed, and credit is required. The permission flags are not set for violent, sexual, political or religious, or antisocial or hateful expression. For GLB, the copyright field gets the credit and the URL of the terms
- `clothes.js` reshapes the sample clothes to each body, on the screen only. The library and the exported files know nothing of them

## Checks

```sh
node check.mjs      # Operations, ranges, links, export. Needs playwright and Chromium. About 1 minute
```

This was checked with a browser (Chromium) in an environment without a graphics card. It has not been checked with a real graphics card or with other browsers.
