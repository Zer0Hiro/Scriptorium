# Scriptorium: a medieval email app

## Concept

An email client presented as a game-like scene. The user sits at a medieval writing desk lit by an oil lamp and writes emails with a quill on old parchment. When mail arrives, someone knocks on the door and the letter is delivered.

Positioning: a slow, focused email ritual, not a full Gmail replacement. Every animation must be skippable and must never block input.

## Design decisions

- **Name:** Scriptorium (owner's decision). Use it in every user-facing string.
- **Real 3D** (owner's requirement). The desk and everything on it are 3D models under one real light, so the depth of the table is felt: perspective, cast shadows, light falloff, parallax.
- **Platform:** desktop first. The ritual needs a physical keyboard, a soft keyboard would cover half the desk, and the shell is desktop-only. No mobile work until the desktop app is done.
- **View:** close-up of the desk (lamp, inkwell, quill, parchment). Not a full room. The door stays off-screen.
- **Art style:** warm and painterly, one light source (the lamp), deep shadows, orange/red palette. Not pixel art, not photoreal: hand-painted textures on simple forms. The owner's mood reference is `reference/desk-mood.png` (git-ignored, keep it so). Take mood, materials, palette, lighting and level of detail from it. Copy no object design, composition or texture from it: original assets only.
- **No hands or character.** The quill moves on its own.
- **Parchment is the brightest area.** Dark brown ink, handwriting font, large size. Readability beats mood.
- **Incoming mail:** knock sound plus a light or shadow change, then the letter slides onto the desk.
- **Batched delivery:** a courier arrives a few times a day rather than on every email.
- **Sender types:** important contacts get a distinct messenger; newsletters arrive as leaflets under the door.
- **Objects replace menus:** wax seal = send, chest = archive, fireplace = delete, candle = focus timer. A pile of letters is the inbox.
- **The chest and the fireplace are desk-sized.** The chest is a letter coffer and the fireplace is a small brazier, both on the desk. See "Desk objects" for why.
- **Reading is fast:** one click opens a letter, no forced animation.

## Stack

- Web tech, not a game engine (text input, IME, and RTL are the reason).
- Shell: Electron. Chromium has the dependable `contenteditable`, IME, bidi and multi-language spellcheck (Hunspell, several languages at once) on Linux, where Tauri's WebKitGTK is weakest; and `imapflow`/`nodemailer` run in Electron's main process, where Tauri would need a Node sidecar or a Rust rewrite.
- The shell is added at step 3, when Node is first needed. Steps 1 and 2 run in a Chromium browser from the Vite dev server: same engine, less to build.
- Rendering: three.js with `WebGLRenderer`. It has the glTF loader, point-light shadows and `CSS3DRenderer` this design needs, in one library. Not `WebGPURenderer` yet: WebGL2 is the safe path on Linux integrated GPUs. PixiJS is dropped: nothing is left for a 2D renderer to do, and a second renderer means a second GPU context.
- Tooling: Vite + TypeScript (strict), no UI framework. One page and one scene do not need one.
- Mail: IMAP with IDLE for live arrival and SMTP for sending, for every provider. Node libraries: `imapflow`, `nodemailer`, in Electron's main process. See "Mail and accounts".
- Auth: OAuth2 (XOAUTH2) for Microsoft and Google, app passwords elsewhere. See "Mail and accounts".
- Spellcheck: `spellcheck="true"` on the editor. In Electron, call `session.setSpellCheckerLanguages(['en-US', 'he', 'ru'])`; in the browser prototype it follows the browser's own language settings.

Versions in `package.json` (installed, current on npm on 2026-12-13): `three` 0.187.0, `@types/three` 0.187.0, `vite` 8.4.2, `typescript` 7.0.2, `@fontsource/caveat` 5.3.1, `@fontsource/gveret-levin` 5.3.1. To install at step 3a (current on npm on 2026-12-14): `electron` 45.7.0, `imapflow` 2.12.4, `dompurify` 3.5.1, `fast-xml-parser` 5.12.1, `hoodiecrow-imap` 3.3.1, and the current `@types/node`.

## Fonts

No single handwriting font covers all three scripts, so the stack is per script: `font-family: "Caveat", "Gveret Levin", cursive`.

- Caveat (OFL): Latin and Cyrillic, weight 500. Import `@fontsource/caveat/500.css`.
- Gveret Levin (OFL): Hebrew, weight 400. Import `@fontsource/gveret-levin/400.css`. Chosen over Solitreo, whose archaic cursive many Hebrew readers cannot read.
- Both are self-hosted through Fontsource: a desktop app must not fetch fonts from the network. Its `unicode-range` subsets make the per-glyph fallback work.
- Seen together in the preview: both render, but Gveret Levin looks larger and heavier than Caveat at the same size. Even them out with `size-adjust` (start near 85%) in an `@font-face` override for the Hebrew face, not by changing fonts.

## World and camera

- **Units:** metres. Y up, +X to the reader's right, +Z toward the viewer (glTF convention). The desk top is the plane y = 0. The world origin is the point on the desk under the centre of the parchment.
- **Camera:** fixed. Position (0, 0.745, 0.43), looking at (0, 0, 0): about 60 degrees down, close enough to read, low enough that the lamp and inkwell show their height. Vertical FOV 34 degrees at 16:9 and wider. On a narrower window, keep the horizontal FOV (57.1 degrees) and widen the vertical one: `vfov = 2 * atan(tan(28.5deg) / aspect)`. Hyprland tiles windows to any shape, and the lamp and inkwell must stay in frame. Near 0.05, far 5.
- **No free orbit, no idle drift, no depth of field.** Orbit is a toy, not a ritual. Drift moves text the user is reading. Depth of field needs a post-processing pass (integrated GPUs) and cannot blur the DOM text consistently.
- **Parallax is the one camera movement.** The camera position follows the pointer by at most 0.025 m sideways and 0.015 m up or down, still looking at the origin, eased over about 0.6 s. Near objects slide against far ones, which is what makes the depth felt.
- **Nothing moves while the user types.** The camera moves only when the pointer moves; ignore pointer movement for 1.5 s after any key (palm on the touchpad). With `prefers-reduced-motion`, no parallax at all.
- **Step 2 keeps this camera as it is.** No pan to a chest or a hearth: see "Desk objects".
- **Depth comes from:** perspective, real cast shadows that sway with the flame, light falloff across the desk, gaps between the desk boards, the lifted parchment edge, and parallax.

## Lighting

- One `PointLight` at the lamp's `light` anchor, with shadows: colour `#ffc387`, intensity 1.9, `decay` 1, no distance limit. Decay 1 rather than the physical 2 because the far side of the parchment must stay readable.
- Shadows: `PCFShadowMap` (`PCFSoftShadowMap` is deprecated since r186), map size 1024, near 0.01, far 3, `bias` -0.0015, `normalBias` 0.0015, `radius` 3.
- **Which meshes cast and receive.** Every mesh casts and receives, except a mesh whose material blends (`material.transparent`: the lamp chimney, the lens glass) or is unlit (`MeshBasicMaterial`: the two flames). Those do neither. Unlit materials also get `toneMapped = false`. This one rule replaces the step 1 special case for the node named `flame`. The chimney must not cast: the light is inside it.
- Fill: `HemisphereLight(#ffc890, #2a1408, 0.3)`, so shadows keep detail.
- Environment: `public/textures/room-env.png`, an equirectangular painting of the room (dark beams, the hearth low behind the writer's left shoulder, a cold window to the right). Load it with `EquirectangularReflectionMapping` and sRGB, run it through `PMREMGenerator.fromEquirectangular`, `environmentIntensity` 1.8. It replaces `RoomEnvironment`, whose white studio boxes made every metal grey. The off-screen fireplace lives on here: brass reflects it.
- Tone mapping `ACESFilmicToneMapping`, exposure 1.1. Page background and clear colour `#050302`.
- Flames: unlit, `toneMapped = false`. Around the lamp flame, an additive `Sprite` with `public/textures/lamp-glow.png`, 0.34 m across, opacity 0.6, `depthWrite: false`, `toneMapped: false`.
- Flicker: every 60 to 140 ms pick a new level in 0.8..1 and ease toward it. Drive light intensity, glow opacity and flame scale (about 6% in Y) from it, and move the light up to 1.5 mm from its anchor so the shadows sway.
- **Two more lights, neither casts shadows.** They are always in the scene, at intensity 0 when unused, so the shader never recompiles.
  - Candle: `PointLight(#ffb870, 0.3, 0.9, 1.4)` (colour, intensity, distance, decay) at the candle's `light` anchor while the candle burns, with its own flicker, plus a glow sprite 0.2 m across, opacity 0.5.
  - Hover: `PointLight(#ffd9a0, 0.35, 0.32, 1.5)` over the hovered or focused object. See "Desk objects".
- Brazier: no light. Its coals glow by their emissive map, with a glow sprite at the `embers` anchor: colour `#ff6a2a`, 0.2 m across, opacity 0.3.
- The lamp's bronze body sits in its own burner's shadow, so its light is painted into its texture and repeated as an emissive map. Do not "fix" the emissive.
- These numbers were tuned by eye in the preview render and are the starting point, not a contract. The step 1 code still carries the older ones (1.7, 0.22, `RoomEnvironment` at 0.1, exposure 1) and runs on the new art unchanged, only darker.

## Text on the parchment

- The editor is a real `contenteditable` DOM element, laid on the parchment with three's `CSS3DRenderer`: a `CSS3DObject` given the world position and quaternion of the parchment's `text_area` node. It gets the same perspective as the scene and follows the parallax for free. Caret, selection, IME, spellcheck and undo are the browser's own.
- **Plain text only: `contenteditable="plaintext-only"`.** A letter carries no fonts, colours or sizes from elsewhere. The browser then strips formatting from paste, drag-and-drop and formatting shortcuts itself, with native undo. Rejected: `contenteditable="true"` with a `paste` handler calling `execCommand('insertText')`, which is a deprecated API and needs a separate patch for every way rich content can get in (paste, drop, Ctrl+B).
- Consequence: the whole letter is one text node with `\n` between lines (`white-space: pre-wrap`), not a `<div>` and `<br>` per line. The letter's text is the editor's `textContent`.
- Rejected: rendering text into a texture (loses everything native), and a flat overlay merely aligned to the page (breaks as soon as the camera moves, and denies the 3D).
- Scale: 1 CSS px = 0.00025 m (`object.scale.setScalar(0.00025)`). The element is 1080 x 1440 CSS px, which is the 0.27 x 0.36 m text area. Authoring it larger than it appears means Chromium only ever scales the text down. Font size 80 px (0.02 m on the page, about 37 px tall on a 1080p screen), line height 1.4, ink `#3a2210`. The editor scrolls vertically inside its box, scrollbar hidden.
- **Layer order, back to front:** the WebGL canvas, the CSS3D layer, then a 2D canvas for the quill (`pointer-events: none`). The text must be above the parchment and the quill above the text.
- **Getting the quill on top with one WebGL context.** Each frame: render the quill alone on a transparent background (quill on layer 1, `camera.layers.set(1)`, `scene.background = null`, clear alpha 0), `drawImage` the WebGL canvas onto the 2D canvas, then render the whole scene (layer 0, quill included) normally. Lights need `layers.enableAll()`. Set `shadowMap.autoUpdate = false` for the quill pass, so it reuses the shadow map, and `needsUpdate = true` before the full pass. The quill under the text is hidden by its copy above it. Add a depth-only copy of the inkwell (`colorWrite: false`) to layer 1 so the pot hides the nib when it dips.
- The ink is not lit by the lamp: it stays its CSS colour while the page under it brightens and darkens. Not noticeable on dark ink.

## Asset pipeline

- **Format:** glTF binary, one `.glb` per object, textures embedded. `public/models/<object>.glb`, kebab-case. Loose textures that are not part of a model go in `public/textures/`.
- **Materials:** metallic-roughness PBR. Maps a final asset may carry: base colour (sRGB), normal (OpenGL convention), and occlusion/roughness/metalness packed in one texture. Unlit (`KHR_materials_unlit`) for the flame only. No Draco, meshopt or KTX2 until file size is a real problem.
- **Scale and axes:** real-world metres, Y up, +Z toward the viewer. An object must be the right size without the app scaling it.
- **Origin:** where the object rests on the desk (centre of its base, y = 0), so placing it is a position on the desk plane. The quill is the exception: its origin is the nib tip.
- **Anchors:** empty nodes inside the file mark the points the app needs (`light`, `dip`, `text_area`). The app looks them up by name and hard-codes no offsets, so an artist can reshape an object and move its anchor with it.
- **Naming:** root node = object name (the file name in snake_case). Meshes `<object>_<part>`, materials `<object>_<material>`, anchors as plain lowercase names. All snake_case. The lamp's flame mesh is plain `flame`, from step 1.
- **Moving parts** are their own nodes with the pivot where the motion needs it (`seal_stamp`, `coffer_lid`, `candle_wax`, `candle_top`). Everything that never moves is merged into one mesh per material, coloured by vertex colour (`COLOR_0`), to save draw calls.
- **Cut-out edges** use `alphaMode: MASK` (three's `alphaTest` 0.5) with the outline in the base colour's alpha: parchment, quill vane, mat, papers. Their shadows follow the cut.
- **Budget per asset:** see "Performance budget".
- **Placeholders (now):** built procedurally in `tools/placeholder-art/` (three.js geometry, canvas-painted textures, seeded, original): `lib.js` (noise, brushes, geometry helpers), `models.js` (writing set), `props.js` (interactive objects), `clutter.js`, `layout.js` (positions, shared with the preview). `npm run art` rebuilds every file and re-renders `preview.png` (the desk at rest) and `preview-active.png` (every interactive object active, the seal hovered). Each run prints draw calls, triangles, texture memory and how close each interactive object comes to the frame edge. It needs `chromium` on PATH (or `CHROMIUM=/path`).
  - `node tools/placeholder-art/generate.mjs --only=lamp,desk` rebuilds a subset. `--no-build` only renders. `--shot=name:query:WxH` renders `preview-name.png` with a preview query (`bare`, `ltr`, `state=hover`, `cam=1,-1`, `li=`, `fill=`, `env=`, `exp=`).
  - `--gpu --shot=bench:bench=200` times 200 whole frames on the machine's real GPU.
- **Final art (later):** modelled in Blender, exported under the same file names with the same origin, axes, anchor names and rough size. Then replacing the file is the whole swap. Blender sources go in `art-src/`, outside `public/`. When the final files land, delete `tools/placeholder-art/`.

### Assets

Writing set:

| File | Size (m) | Origin (pivot) | Contents |
|---|---|---|---|
| `desk.glb` | top spans x -0.85..0.85, z -0.38..0.47; 0.05 thick | on the top surface, under the parchment centre | `desk_top`: six chamfered boards of uneven width and height with 3 mm gaps, one mesh. Base colour and normal 2048x1024, roughness 1024x512. Butt joints, nails, cracks, ink and wax stains are painted for this layout. The texture covers x -0.68..0.68 and mirrors beyond. |
| `parchment.glb` | 0.34 x 0.44 sheet, top edge toward -Z | centre of the sheet, on the desk | `parchment_sheet`: torn, scorched outline cut by alpha, crumple in the normal map (calmer inside the text area), edges that lift between the weights, the far right corner rolled up. Double-sided. Anchors `text_area`, `seal_spot`. |
| `paperweights.glb` | three weights, each under 0.034 across, 0.024 tall | the parchment's origin | `paperweights_brass`: a hexagonal, a bell and a cushion weight on three corners of the sheet. Place it where the parchment is. |
| `lamp.glb` | foot radius 0.048, 0.168 to the wick tip | centre of the foot, on the desk | Bronze pedestal lamp with a brass burner, wick knob and ring handle: `lamp_metal`. Child mesh `flame`. Anchor `light`. |
| `lamp-chimney.glb` | radius 0.026, spans y 0.146..0.257 | the lamp's origin | `lamp_chimney_glass`: the glass chimney, blended, double-sided. Its own file because step 1's loader makes every mesh cast a shadow, and a chimney that casts one blacks out the scene. Place it where the lamp is. |
| `inkwell.glb` | radius 0.045, 0.0635 tall | centre of the base, on the desk | Capstan pot in olive glaze, hollow: `inkwell_pot` (mouth 0.032 across inside), `inkwell_ink`. Anchor `dip`. |
| `quill.glb` | 0.30 long | **the nib tip** | Shaft runs up +Y. The vane lies in the XY plane, broad side toward +X, faces along +Z and -Z. `quill_shaft` (with the nib), `quill_vane` (double-sided, outline cut by alpha). |

Interactive objects:

| File | Size (m) | Origin (pivot) | Contents |
|---|---|---|---|
| `seal.glb` | 0.11 x 0.06 footprint, stamp 0.075 tall | centre of the footprint, on the desk | `seal_stamp`: brass matrix on a pearwood handle, the part that moves; its own origin is the centre of its face. `seal_rest`: oak block, wax sticks and drips. |
| `seal-impression.glb` | radius 0.015, 0.003 thick | centre of its underside | `seal_impression_wax`: the pressed disc of red wax. The app puts it on the parchment's `seal_spot`. |
| `coffer.glb` | 0.15 x 0.095, 0.088 tall closed | centre of the base, on the desk; front faces +Z | `coffer_body` (open box, letters inside), `coffer_lid` (arched, iron-strapped). The lid's origin is the hinge line at the back: `rotation.x = -angle` opens it. |
| `brazier.glb` | radius 0.056 (0.072 with handles), 0.052 tall | centre, on the desk | `brazier_bowl`, `brazier_embers` (base colour plus emissive map; raise `emissiveIntensity` to flare). Anchor `embers`. |
| `candle.glb` | pan radius 0.047, 0.13 to the flame tip | centre of the pan, on the desk | `candle_holder`; `candle_wax` (origin at its own base, `userData.height` 0.088); group `candle_top` holding `candle_wick`, `candle_flame` and anchor `light`. |
| `letter.glb` | 0.115 x 0.078, 0.004 thick | centre of its underside | `letter_paper`: one folded, sealed letter. The app clones it for the pile. |

Clutter (never interactive):

| File | Size (m) | Origin | Contents |
|---|---|---|---|
| `books.glb` | 0.24 x 0.17, 0.07 tall | centre of the lower book, on the desk | `books_stack`: two leather books, blind-tooled covers, clasps. |
| `scroll.glb` | 0.19 long, 0.036 tall | centre, on the desk | `scroll_roll`: a rolled sheet tied with a faded ribbon, lying along X. |
| `keys.glb` | 0.11 across | centre of the ring, on the desk | `keys_iron`: two keys with trefoil bows on a ring. |
| `mat.glb` | 0.28 x 0.36 | centre, on the desk | `mat_weave`: worn woven mat, fringe cut by alpha. The letters lie on it. |
| `papers.glb` | 0.20 x 0.26 | centre of the lower leaf | `papers_leaves`: a page of illegible notes and a geometer's sketch. |
| `snuffer.glb` | 0.11 long | under the cone | `snuffer_brass`: candle snuffer on its side. |
| `lens.glb` | glass radius 0.028, handle to x 0.10 | under the centre of the glass | `lens_frame`, `lens_glass` (blended). |

Loose textures: `public/textures/lamp-glow.png` (256x256, radial falloff with alpha, for the additive sprites) and `public/textures/room-env.png` (512x256, the room as an equirectangular image, see "Lighting").

Anchors (positions in the object's own space):

| Anchor | In | Position | Meaning |
|---|---|---|---|
| `text_area` | parchment | (0, 0.0008, 0) | Centre of the text plane. Local +X = reading right, +Y = top of the page, +Z = up off the page. `userData` (glTF `extras`): `width` 0.27, `height` 0.36. |
| `seal_spot` | parchment | (0.066, 0.0008, 0.199) | Where the wax seal goes: the foot of the page, below the text area. |
| `flame` | lamp | (0, 0.168, 0) | The flame mesh; its pivot is its base, on the wick tip. Scale it from there. |
| `light` | lamp | (0, 0.19, 0) | Where the point light and the glow sprite go. |
| `dip` | inkwell | (0, 0.04, 0) | Centre of the ink surface: where the nib goes to take ink and where the quill rests. |
| `embers` | brazier | (0, 0.05, 0) | Top of the coals: the glow sprite, and later where a burning letter goes. |
| `light` | candle (inside `candle_top`) | 0.019 above `candle_top` | Where the candle's light and glow go. It moves down as the candle burns. |

### Scene layout

World position of each object's origin, and its turn about Y in degrees. No scale. `tools/placeholder-art/layout.js` holds the same numbers.

| Object | Position | rotY |
|---|---|---|
| desk, parchment, paperweights | (0, 0, 0) | 0 |
| lamp, lamp-chimney | (-0.33, 0, -0.06) | 0 |
| inkwell | (0.3, 0, -0.19) | 0 |
| quill | moves: nib on the caret, or at the inkwell's `dip` | |
| seal | (0.3, 0, 0.172) | -14 |
| seal-impression | at the parchment's `seal_spot`, hidden until sealed | 0 |
| coffer | (0.3, 0, -0.05) | -8 |
| brazier | (-0.262, 0, -0.225) | 0 |
| candle | (0.335, 0, 0.068) | 0 |
| letters (group of `letter` clones) | (-0.315, 0.004, 0.155) | per letter |
| mat | (-0.365, 0, 0.205) | 7 |
| books | (-0.05, 0, -0.335) | 4 |
| scroll | (0.155, 0, -0.295) | 22 |
| keys | (-0.228, 0, 0.03) | -62 |
| snuffer | (0.425, 0, -0.07) | 100 |
| papers | (0.45, 0, 0.27) | -17 |
| lens | (0.385, 0.004, 0.232) | -35 |

Letter k of the pile (k = 0 at the bottom) lies at the group's origin plus (dx, k * 0.0042, dz), turned rotY: (0, 0, 12), (0.012, -0.008, -9), (-0.006, 0.006, 24), (0.008, 0.01, -3), (-0.01, -0.004, 15). Show five at most.

Why things stand where they do:

- **What the frame shows.** At 16:9 the camera sees the desk plane from z -0.369 (half-width 0.568) to z 0.258 (half-width 0.397). A narrower window keeps the width and adds depth. A tall object leans outward in the frame, so it must stand further in than its base suggests. `npm run art` prints `reach` per interactive object: the furthest any of its vertices gets toward the frame edge (1 = on it) over the whole parallax range at 16:9 and 4:3. Keep every one under 0.97. Now: seal 0.95, letters 0.95, candle 0.88, coffer 0.92 with the lid open, brazier 0.96.
- **The inkwell moved** from (0.26, -0.04) to the far right corner. A quill resting in the inkwell leans away from the camera, and the quill is drawn over everything. At the old place its feather lay across the whole upper right of the desk and hid whatever stood there. In the corner the feather runs out of the frame. The quill's travel to the ink is longer, which costs nothing: its easing does not depend on distance.
- **Right of the page, the writer's tools:** inkwell, coffer, candle, seal, far to near. **Left, the mail:** the brazier beyond the lamp, the letters on the mat in front of it. The brazier is the one destructive object and stands alone in the far left corner, as far from the coffer as the desk allows, so a slip of the hand cannot burn what was meant to be kept.
- The lamp's font is narrow and its burner sits tight under the flame on purpose: anything wider or higher there throws its shadow across the parchment.
- The top edge of the frame cuts the books and the scroll. That is wanted: the desk goes on beyond the view.

## Desk objects

Five objects on the desk do what a mail client's toolbar does. Everything else on the desk is clutter and does nothing.

| Id | Object | Stands for | Model |
|---|---|---|---|
| `seal` | seal matrix beside its wax | send | `seal.glb`, `seal-impression.glb` |
| `letters` | pile of sealed letters on the mat | inbox | clones of `letter.glb` in a group named `letters` |
| `candle` | tallow candle in a chamberstick | focus timer | `candle.glb` |
| `coffer` | iron-strapped letter coffer | archive (the chest) | `coffer.glb` |
| `brazier` | iron fire-pan of coals | delete (the fireplace) | `brazier.glb` |

### Why a coffer and a brazier, and no camera move

The view is the desk and nothing else, and a room-sized chest or hearth cannot be in it. Three ways out were weighed.

- **A camera move to the room** (glance up to the hearth, down to a chest). Rejected. Archive and delete are the two most frequent things done to a letter, and each would cost a camera trip there and back. The trip moves the page the user is reading, which "World and camera" forbids. The controls would be off-screen exactly when they are needed, a hidden menu by another name. It also needs a room modelled and lit: a second scene inside the same budget.
- **At the edge of the frame** (a glow from the side for the fire, a lid poking in for the chest). Rejected. A glow is not a thing one can aim at, and keyboard focus has nothing to land on. Hyprland tiles the window to any shape, and an object pinned to the frame edge is the first thing a narrow window cuts.
- **Desk-sized stand-ins.** Chosen. Both are things a writing desk really had: a coffer for letters worth keeping, and a small pan of coals for softening sealing wax. Every action is one click away, in view, with no travel. The ritual stays slow where it should be slow, in the writing, and never in reaching for a control. The fireplace still exists off-screen: it is the warm patch in the environment map that the brass reflects, and the knock at the door can come from the same room later.

The inbox is a pile of letters on the desk, left of the page, on the mat. Step 3 needs the place, and the final-art brief needs the layout fixed now. In step 2 it holds three demo letters.

### Interaction model

**Hot.** An object is hot while the pointer is over it or its button has keyboard focus. Hover and focus look the same:

- The object rises 4 mm (eased, about 120 ms).
- The hover light comes up over it (see "Lighting"): placed at the top centre of the object's bounding box, 0.06 m higher and 0.03 m toward the viewer, intensity eased 0 to 0.35 over about 150 ms. It lights the object and a hand's width of desk around it. Prototyped in the preview (`state=hover`); an additive halo on the desk was tried first and was too faint to see.
- The cursor becomes `pointer`.
- A label appears under the object: its name and what it does. Plain legible type, not the handwriting font.

**Picking.** One `Raycaster` against the five objects' meshes, never against clutter. Walk up from the hit mesh to the root that is in the registry. Listen for `pointermove` on `window`, keep only the last position, and cast at most once a frame, and only if the pointer or the camera moved. A pointer event whose target is inside `#editor` means no object is hot: the page wins. The quill is drawn on a canvas above everything with `pointer-events: none` and never blocks a pick.

**Click.** Activate on `pointerup` if the same object was hot at `pointerdown`. Call `preventDefault()` on a `pointerdown` over an object, so the editor keeps focus and its selection: the user lights the candle and goes on typing.

**Keyboard and assistive technology.** Each object has a real `<button>` in the DOM. That is what makes it focusable, announced and operable without a pointer.

- The buttons live in `<div id="desk" role="group" aria-label="Desk">` after the editor, in this order, which is the Tab order: seal, letters, candle, coffer, brazier. Most used first, the destructive one last.
- A button's text is the object's label, so the visible label and the accessible name are the same. The candle button carries `aria-pressed`.
- Each frame in which the camera or the object moved, set the button's box to the object's projected screen bounds (its eight bounding-box corners). Screen magnifiers and focus-following tools then find it where the object is.
- The buttons are transparent, with `pointer-events: none`: the pointer goes through to the canvas and is picked by the raycaster. `:focus-visible` draws a 2 px outline in `#ffd9a0` with a 4 px offset. The label is shown when the button has `:focus-visible` or the class `hot`.
- Enter and Space activate, the browser's own button behaviour. Escape on a button returns focus to the editor. Ctrl+Enter in the editor activates the seal. Tab from the editor must reach the seal: check that Chromium's `plaintext-only` editor lets Tab out, and if it inserts a tab instead, handle Tab in `keydown`.
- After a keyboard activation, focus stays on the button.
- One `<p id="status" role="status" aria-live="polite">` shows the result of every activation as a sentence, in the same plain type, at the bottom centre of the window. It fades after 4 s; the text stays in the DOM until the next message.

**Animations never block and can always be skipped.**

- Whatever an activation does happens at once, inside the click or key handler: the status text, the state change, the timer start. The animation only shows it. Nothing awaits an animation, and no animation gates the next input.
- Every animation is a small state machine advanced in the frame loop with frame-rate-independent easing, like the quill's.
- Any key in the editor, Escape, or activating the same object again ends its running animation at its end state.
- With `prefers-reduced-motion`: no rise, no travel, no lid swing. End states apply at once. Lights and glows still change, with their fades.

### What each object does in step 2

There is no mail yet, so each object does only what is true without mail, and says so.

| Object | Label | On activation | Status text |
|---|---|---|---|
| seal | "Seal: send the letter" | Page has text: `seal_stamp` arcs to the parchment's `seal_spot` (450 ms, rising 0.06 m on the way), presses (120 ms), returns (450 ms). The impression appears at the press, growing from 0.7 to full size in 120 ms. It stays until the next `input` event in the editor, then shrinks away in 200 ms: editing breaks the seal. | "Sealed. This build cannot send yet." |
| seal, page empty | | The stamp rocks 6 degrees each way twice (300 ms) and stays put. | "Nothing to seal. The page is empty." |
| letters | "Letters: your inbox" | The top letter rises 0.02 m and tips 17 degrees toward the viewer (250 ms), holds 500 ms, settles (250 ms). | "Three letters wait. This build cannot open them yet." |
| candle, unlit | "Candle: quiet time" | Lights: `candle_flame` shows, candle light and glow come up. A fresh candle: `candle_wax` back to full height. A 25 minute timer starts. | "The candle is lit. 25 minutes." |
| candle, lit | "Candle: 18 minutes left" (updated each minute) | Snuffs it: flame, light and glow off. The wax stays at its burnt height. | "The candle is out." |
| coffer | "Coffer: keep a letter" | `coffer_lid.rotation.x` goes to -35 degrees (300 ms), holds 500 ms, closes (300 ms). The letters inside show. | "Nothing to keep yet." |
| brazier | "Brazier: burn a letter" | The coals flare: `emissiveIntensity` 1 to 2.5 in 120 ms and back over 800 ms, glow sprite to 0.3 m and opacity 0.6 with it. | "Nothing to burn yet." |

The candle is the one object that works for real in step 2, because it needs no mail.

- While lit, once a second: `scale.y` of `candle_wax` = 0.15 + 0.85 x (time left / 25 min), then `candle_top.position.y = candle_wax.position.y + (height - 0.003) * scale.y`, with `height` from `candle_wax.userData`. Move the candle light and glow to the `light` anchor's new world position.
- Time comes from the clock (`Date.now()`), not from frame counts. The render loop stops while the window is hidden; the end of the timer is a `setTimeout`, so it fires anyway.
- When it runs out: flame, light and glow off, status "The candle has burned down."
- Idle, the coals breathe: `emissiveIntensity` wanders within 8% of 1 over a few seconds.
- Later steps add the length setting, a sound at the end, and holding back deliveries while it burns.

### Known gaps in the placeholder art

Judged against the mood reference, side by side. A final artist should close these; the builder should not try.

- Every form is a lathe, a box or a bent sheet. Nothing is sculpted: no dents, no sag, no hand-made asymmetry.
- The wood has planks, grain, cracks, nails and stains, but it is noise with brush marks over it. It lacks the reference's deep weathering and reads cleaner and redder.
- One lamp lights the desk, so the right third is dim until the candle burns. The reference is evenly lit. This follows from "one light source" and is left as is.
- The parchment's crumple is a normal map and a little painted shading, kept faint so text stays readable. Up close it is flatter than a crumpled sheet.
- The coals are a cell pattern. The letters read as modern envelopes. The mat's pattern is blocky. The quill's vane is a flat strip.
- The desk is sparser than the reference: seven clutter objects, none overlapping the page.
- Tall objects near the frame edge lean outward (the candle most). That is the 57 degree lens, not the models.

## Quill mechanics

1. The parchment holds a real `contenteditable` element with the native caret hidden (`caret-color: transparent`).
2. On each `input` event, read the caret rectangle from the collapsed selection range (`getClientRects()[0]`), in screen pixels.
3. Map it to the page: cast a ray from the camera through the centre of that rectangle, intersect the `text_area` plane, then move 0.28 of a line height down the page (world +Z) to the baseline. That point is the nib target. Use the rectangle's centre, not a corner: under perspective the rectangle is the bounding box of a slanted caret, and only its centre is exact.
4. The quill's origin is the nib tip. It eases toward the target each frame (factor about 0.25). It never jumps. When writing, the nib touches the page (target y is the plane).
5. Pose: the shaft leans 45 degrees off vertical, away from what was just written and slightly away from the viewer: shaft direction `normalize(0.64, 0.71, -0.29)` for LTR, X negated for RTL (Hebrew), eased so mirroring is a smooth swing. Leaning it toward the viewer would be truer to a held pen but shows it end-on. Spin it about the shaft so the vane faces the camera: basis Y = shaft, Z = the direction to the camera with its shaft component removed, X = Y cross Z.
6. Each keystroke adds a small random tilt (a few degrees) and a slight bob (the nib lifts 2 to 3 mm and settles).
7. Each new character fades from transparent to dark brown over about 150 ms, with the CSS Custom Highlight API, not by wrapping characters in spans: script-made DOM edits inside a `contenteditable` break native undo and IME composition and split words for spellcheck.
8. After about 2 s idle, the quill glides back to the inkwell and rests with its nib at `dip`. Every 40 or so characters it does a quick dip, skipped if keys are still arriving.
9. Travel: the nib rises with its horizontal distance from the target (`min(0.08, 1.5 * distance)` above the target height), so it arcs over the inkwell rim and comes down into the mouth from above. At the inkwell the lean eases to 20 degrees, or the shaft cuts through the pot.
10. The shadow is real: the lamp's shadow map. It meets the nib on the page and stretches away from the lamp, and it lengthens as the quill lifts. No shadow sprite.

## Text requirements

Must work correctly with Hebrew, Russian, and English: typing, paste, selection, spellcheck, and RTL.

## Performance budget

Target: 60 fps at 1920x1080 on an integrated GPU (Intel UHD / Iris Xe class), in Chromium on Linux.

- Whole scene under 60k triangles and 40 draw calls in the main pass. The budget stands after step 2's art. Measured in the preview (`renderer.info`): 35.5k triangles and 33 draw calls at rest with three letters; 36.3k and 36 with the candle lit and the seal pressed; two more calls with five letters. Next savings if a later step needs room: draw the letters as one `InstancedMesh`, then merge the brass clutter.
- The shadow pass adds about 58 draw calls and 97k triangles a frame on top (measured: 91 calls and 133k triangles for a whole frame).
- Frame time, measured with `--gpu --shot=bench:bench=200`: 9.7 ms median, 11.8 ms at the 95th percentile, three runs within 0.2 ms, at 1920x1080 on an Intel Arc 140V (Lunar Lake, Mesa, ANGLE on Vulkan). At 2880x1620, the 1.5 pixel-ratio case, 12.2 ms. Each frame is what the app draws: quill pass, copy to the 2D canvas, shadow pass, main pass. The Arc 140V is faster than the Iris Xe and UHD chips the target names. Nothing here was measured on those.
- One shadow-casting light. Its cube shadow map costs six more passes over the scene, which is why the scene stays small. Map size 1024; drop to 512 if frame time slips.
- No post-processing passes: no depth of field, bloom or SSAO. Glow is a sprite.
- Textures at most 2048 px on a side, under 64 MB on the GPU in total. Per asset: desk and parchment up to 2048, props up to 1024. Now about 50 MB by the preview's estimate (33 textures, RGBA8 with mipmaps). The models and textures are 5.4 MB on disk.
- Pixel ratio capped: `renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))`.
- Render loop on `requestAnimationFrame`; stop it while the window is hidden.
- Check frame time with `renderer.info` and the DevTools performance panel on the real GPU before adding anything.

## Sound

The desk has sound effects for every object the user can act on, and one piece of quiet background music. The builder adds sound in the same build as step 3a. Sound needs no mail and no Electron, so it also runs in the browser from the Vite dev server.

### Audio pipeline

- **All audio is original and synthesised by script.** `tools/audio/` builds every file from noise, damped sines and plucked-string models. It uses no samples and no third-party audio, and the tune is not borrowed. Nothing needs a licence or a credit.
- `npm run audio` rebuilds every file, sets its loudness, encodes it, decodes it again and prints what it measured. It needs `ffmpeg` with libopus on PATH (or `FFMPEG=/path`). The same seed gives the same bytes. A full run takes about 80 seconds, nearly all of it the music.
  - `node tools/audio/generate.mjs --only=sfx`, `--only=music` or `--only=bell,knock` rebuilds a subset. `--no-preview` skips the pictures.
  - The run writes spectrograms and waveforms to `tools/audio/preview/`: `sfx.png` and `sfx-wave.png` (every effect in file order, 0.25 s apart), `music.png`, `music-wave.png`, and `music-seam.png` (the last 4 s followed by the first 4 s).
- `npm run audio:check` decodes every file in headless Chromium, the engine the app runs on. It prints each decoded length, plays the music loop across its seam in an `OfflineAudioContext`, and compares the step at the seam with the steps around it. It needs `chromium` on PATH (or `CHROMIUM=/path`).
- Files: `lib.js` (noise, filters, reverb, the BS.1770 loudness meter, WAV writer), `effects.js` (one function and one loudness per effect), `music.js` (the score, the instruments, the mix), `generate.mjs`, `check-browser.mjs`.
- **Format: Ogg Opus, 48 kHz, for everything.** Chromium decodes it without a plugin, and `decodeAudioData` drops the encoder's padding, so a decoded file has exactly the samples that went in (checked for all 22 files, in ffmpeg and in Chromium). That exact length is what makes the music loop. MP3 pads both ends and cannot loop cleanly. WAV would make the music 82 MB. Effects are mono at 64 kbit/s, the music is stereo at 80 kbit/s, both variable bitrate.
- **Layout:** `public/audio/sfx/<name>.ogg` and `public/audio/music/<name>.ogg`, kebab-case. All of it is 2.9 MB on disk: the music 2.7 MB, the 21 effects 0.2 MB.
- **Loudness.** The mix is in the files. The app plays every effect at the same gain, and the number in `effects.js` decides how loud each one is.
  - Effects are measured by their loudest 400 ms (BS.1770 momentary), because most are too short for an integrated reading. Targets run from -21 LUFS (seal, knock) down to -38 LUFS (quill scratch). No effect peaks above -1.5 dBFS.
  - Music: -23 LUFS integrated, loudness range 4.8 LU, true peak -5.5 dBFS (ffmpeg `ebur128`, which agrees with the generator's own meter).
  - At the default volumes the music plays near -34 LUFS and the loudest effect near -25 LUFS. The music sits 9 dB or more under the effects the user triggers, and the quill scratch sits under the music.
- To change how loud one effect is, change its number in the table at the foot of `effects.js` and run `npm run audio`. Do not add per-sound gains in the app.

### Sound effects

Measured on the decoded files. "Loudest" is the loudest 400 ms in LUFS, "peak" is the sample peak in dBFS.

| File in `sfx/` | Length (s) | Size (kB) | Loudest | Peak | What it is |
|---|---|---|---|---|---|
| `seal-stamp.ogg` | 0.75 | 5.0 | -21.0 | -2.3 | The matrix lands on wax: a low thump, the desk's wood, the wax giving. |
| `seal-rock.ogg` | 0.73 | 5.6 | -30.0 | -11.5 | Four light wooden taps as the stamp rocks on its rest. |
| `letter-pick.ogg` | 0.59 | 4.3 | -27.0 | -13.5 | A letter lifted off the pile: a short rustle. |
| `letter-lay.ogg` | 0.63 | 4.7 | -27.0 | -6.2 | A letter dropped on the pile: a flat pat and a settle. |
| `letter-open.ogg` | 1.05 | 8.0 | -25.0 | -7.3 | The seal cracks and two folds open. |
| `letter-close.ogg` | 0.85 | 6.1 | -26.0 | -5.6 | The letter folded and patted shut. |
| `candle-light.ogg` | 0.93 | 6.6 | -25.0 | -12.1 | A small flame catches. |
| `candle-out.ogg` | 0.72 | 5.6 | -27.1 | -9.1 | A puff of breath, then the wick hisses. |
| `coffer-open.ogg` | 0.75 | 7.4 | -26.0 | -5.9 | The hasp, then a dry hinge creak rising. |
| `coffer-close.ogg` | 1.03 | 8.9 | -23.0 | -4.9 | A falling creak, then the lid lands 0.27 s in, with a rattle of iron. |
| `brazier-flare.ogg` | 1.30 | 11.4 | -23.0 | -11.1 | The coals take a breath: up in 0.13 s, down over 0.9 s, with crackle. |
| `brazier-burn.ogg` | 2.93 | 31.8 | -23.0 | -11.8 | A letter burns on the coals. For step 6. |
| `quill-dip.ogg` | 0.71 | 6.2 | -31.0 | -15.2 | The nib meets the ink, then taps the rim twice. |
| `quill-scratch-1.ogg` to `-4.ogg` | 0.11 to 0.16 | 1.5 to 2.0 | -38.0 | -18.5 to -22.3 | One stroke of the nib on parchment. Four takes, so no two strokes in a row sound the same. |
| `sheet.ogg` | 1.14 | 8.1 | -26.0 | -4.7 | A full sheet of parchment slid onto the desk. |
| `bell.ogg` | 2.70 | 25.2 | -27.0 | -17.6 | A small hand bell on D, the music's home note. |
| `thud.ogg` | 0.75 | 5.3 | -26.0 | -8.2 | Two dull knocks on wood: something was refused. |
| `knock.ogg` | 2.10 | 13.7 | -21.9 | -7.1 | Three raps on a heavy door across the room. For step 5. |

There is no lamp sound. The lamp is not an object the user acts on, and a constant flame hiss tires the ear. There is no hover sound for the same reason.

### Music

`music/copyists-evening.ogg`: "The Copyist's Evening", 213.12 s (3 min 33 s), 2.7 MB, stereo.

- An original piece in D Dorian, in 6/8 at 54 dotted quarters a minute. Twelve sections of eight bars. Three tunes (A, B and C in `music.js`) pass between a recorder, a lute and a harp, over a drone on D and A. A frame drum plays in five of the twelve sections. The chords are D minor, C, G, A minor and F. The G major chord with its B natural is what makes the mode Dorian.
- The instruments are models, not recordings: plucked strings (Karplus-Strong) for the lute and the harp, a near-sine with breath noise for the recorder, damped membrane modes for the drum, slow-beating partials for the drone. One reverb puts them in the same stone room.
- **It loops with no seam.** Every note and reverb tail that rings past the last bar is folded back onto the first bar. The drone and its swells complete whole cycles in the loop. The last section thins out to the drone alone, so the loop point falls in a quiet bar. Measured on the decoded file: the length is exactly 10,229,760 samples, and the step from the last sample to the first is 0.007, between the median step (0.003) and the 99th percentile (0.04) inside the file.
- The piece is mixed by measurement: each instrument is set to its own loudness (lute -24, recorder -27, harp -26.5, drum -31, drone -33, reverb -35 LUFS) and the sum to -23.

### Sound in the app

Name the data first. A suggested shape, in `src/sound.ts`:

```ts
type SoundName =
  | 'seal-stamp' | 'seal-rock' | 'letter-pick' | 'letter-lay' | 'letter-open' | 'letter-close'
  | 'candle-light' | 'candle-out' | 'coffer-open' | 'coffer-close' | 'brazier-flare' | 'brazier-burn'
  | 'quill-dip' | 'quill-scratch' | 'sheet' | 'bell' | 'thud' | 'knock';
interface SoundSettings { muted: boolean; master: number; music: number; effects: number; scratch: boolean } // volumes are slider positions, 0 to 1
interface Sound {
  /** Plays at once or not at all. Never throws, never returns a promise. `pan` is -1 (left) to 1 (right). */
  play(name: SoundName, pan?: number): void;
  readonly settings: SoundSettings;
  set(change: Partial<SoundSettings>): void;
}
```

**Engine.** Web Audio, one `AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })`. The graph is: each source, then an optional `StereoPannerNode`, then the effects gain or the music gain, then the master gain, then the destination. A gain is the slider position squared. Change a gain with `setTargetAtTime` (time constant 0.03 s), never by setting `value`, so no change clicks.

**Nothing sounds before the first gesture.** Chromium does not let a page start audio before the user acts, and the app should not want to. Create the context in the first `pointerdown` or `keydown` on `window`, not before. Do not switch the rule off in Electron with `autoplay-policy`: the browser and the shell must behave the same.

**Loading.** After the first frame is drawn, fetch the 21 effect files as `ArrayBuffer`s (0.2 MB). On the first gesture, create the context and decode them. Fetch and decode the music only when it will be heard (not muted, music volume above 0): decoded, it is 82 MB of memory. A sound that is asked for before it is decoded does not play. Never queue it for later: a late sound is worse than none.

**Music.** Play the decoded buffer through an `AudioBufferSourceNode` with `loop = true`. Do not use an `<audio loop>` element: it leaves a gap at the loop point. Start the music 1.5 s after it is decoded, with a 3 s fade in. When the window is hidden (`visibilitychange`), fade the master gain out over 1 s and call `context.suspend()`. When the window shows again, call `resume()` and fade in over 1 s. A window that is visible but not focused keeps playing.

**Never block input.** `play` is synchronous and returns nothing. No input handler awaits a sound, a decode or a fetch. If the context is not running, the file is missing or the decode failed, `play` does nothing and logs once. At most 8 effects sound at a time: a ninth is dropped. The same name does not start twice within 40 ms.

**Where sounds come from.** Effects are mono. Pan each one by where its object is on screen: `pan = 0.35 * x`, with x the centre of the object's button box from -1 at the left window edge to 1 at the right. The quill scratch uses the caret's x with a factor of 0.2.

**When each sound plays.**

| Moment | Sound |
|---|---|
| The seal presses the page | `seal-stamp`, at the press: 450 ms after activation, when the stamp arrives. If the animation is skipped or motion is reduced, at once. |
| The seal is activated on an empty page | `seal-rock`, at once |
| A letter is opened on the parchment | `letter-open` |
| Leafing to the next or the previous letter | `letter-pick` |
| Back to writing from a letter | `letter-close` |
| New letters land on the pile after a check | `letter-lay`, once per check however many arrive |
| The candle is lit | `candle-light` |
| The candle is snuffed, or burns down | `candle-out` |
| The coffer is activated | `coffer-open` at once. `coffer-close` when the lid starts down, 800 ms later, so the lid lands with the sound. If the animation is skipped before then, play `coffer-close` at the skip. With reduced motion, `coffer-close` alone, at once. |
| The brazier is activated | `brazier-flare`, at once |
| The quill takes ink on a quick dip | `quill-dip`, when the nib reaches `dip`. Not when the quill goes to rest after 2 s idle. At most once in 6 s. |
| A character is written | `quill-scratch`, by the rules below |
| The letter of introduction appears or is put aside | `sheet` |
| An account connects for the first time | `bell` |
| An error sentence appears (sign-in refused, no connection) | `thud`, at most once in 2 s |
| Knock at the door (step 5), a letter burns (step 6) | `knock`, `brazier-burn`: the files exist, nothing plays them yet |

Each object's animation state machine fires its sounds on its transitions. A sound that has started is never cut off, also when its animation is skipped.

**Quill scratch.** It plays on an `input` event whose `inputType` is `insertText` or `insertCompositionText`, the same events that fade the ink in. It does not play for paste, deletion, undo or a held key (`KeyboardEvent.repeat` on the last `keydown`). At most one scratch starts in 110 ms. Pick one of the four files at random, never the one just played, with a playback rate between 0.9 and 1.1 and a gain between 0.7 and 1. The user can switch it off on its own. If the owner finds it tiring by ear, make it off by default: the setting exists for that.

**The sound control.** Sound is not a desk object. A mute is not part of the writing ritual, and a sixth object would take frame space the layout does not have. The control is plain DOM in the bottom right corner of the window, in the same plain type as the status line:

- `<div id="sound" role="group" aria-label="Sound">`, after `#desk` in the DOM, so it follows the brazier in the Tab order.
- A mute button with `aria-pressed`, the label "Sound" and the title "Sound on. Ctrl+Shift+M mutes." (or "Sound off. Ctrl+Shift+M unmutes."). Its icon is this bell, drawn for the app. Show the slash only when muted. Colour `#c9a878` at opacity 0.55, full opacity on hover and focus.

```html
<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12 3.2v1.6M6.2 16.5c1-1.4 1.5-3.2 1.5-5.4 0-3.4 1.8-5.5 4.3-5.5s4.3 2.1 4.3 5.5c0 2.2.5 4 1.5 5.4z"/>
  <path d="M10.6 19.2a1.5 1.5 0 0 0 2.8 0"/>
  <path class="slash" d="M4.5 4.5l15 15"/>
</svg>
```

- A second button, "Volumes", with `aria-expanded`, opens a small panel above it: three `<input type="range" min="0" max="1" step="0.05">` labelled "Everything", "Music" and "Effects", and a checkbox "Quill scratch". Escape closes the panel and returns focus to the editor. A click outside closes it.
- Ctrl+Shift+M toggles mute from anywhere, the editor included. Call `preventDefault()`. Show "Sound off." or "Sound on." in the status line.
- Mute fades the master gain to 0 in 60 ms and then suspends the context, so a muted app does no audio work. Unmute resumes it. The music continues from where it stopped.
- Defaults: not muted, Everything 0.9, Music 0.6, Effects 0.9, Quill scratch on.
- Settings persist in `localStorage` under `scriptorium.sound`, as JSON with a `v: 1` field. Parse it at the boundary: a missing or malformed value gives the defaults. Save on every change.

**Reduced motion and quiet time.**

- `prefers-reduced-motion` does not silence anything. Sound is not motion. Where an animation is replaced by its end state, its sound plays at activation, as the table says.
- The candle's quiet time is about interruptions, and it does not touch the music or the sounds of the user's own actions. From step 5, the knock and the bell do not sound while the candle burns. Step 6 holds the deliveries themselves back.
- There is no "reduced sound" media query. Mute is the setting, and it persists.

**Dev hook.** Add `sound` to `window.scriptorium`: `state` (the context state or `'none'`), `played` (the last 50 names with times), `settings`, and `play(name)`.

### Sound acceptance checks

1. `npm run build` passes. `npm run audio:check` prints 22 files, each with a length, and exits 0.
2. A fresh load makes no `AudioContext` and no sound until the first key or click. The console shows no autoplay warning.
3. After the first gesture the music fades in within 5 s. Left running for 8 minutes, it passes its loop point twice with no click and no gap. The owner checks this by ear.
4. Each row of the table above plays its sound at its moment. Check with the dev hook's `played` list and by ear.
5. A key typed in the same instant as any sound starts appears with no delay. With the network blocked for `/audio/`, the app works in silence and logs once.
6. Typing a paragraph gives scratches that never bunch up: `played` shows no two closer than 110 ms. Paste, Backspace and a held key give none.
7. Tab from the brazier reaches the mute button, then "Volumes". Enter toggles each. Ctrl+Shift+M mutes from the editor without typing a character. The accessibility tree has a group "Sound" with a pressed state on the mute button.
8. Mute, reload: the app starts muted and never fetches the music. Change the three volumes, reload: they are as left.
9. Hide the window: the context is `suspended` within 2 s. Show it: the music resumes.
10. With `prefers-reduced-motion`, the seal sounds at once and the coffer gives `coffer-close` alone.
11. The owner listens to every effect and the whole piece once, on speakers and on headphones, and says which are wrong. See "What was not judged by ear".

### What was not judged by ear

Nobody has heard these files. They were made and checked by an agent that cannot listen. What was checked: the spectrogram and waveform of every file by eye, loudness and peaks by meter, exact decoded lengths, the loop seam sample by sample in ffmpeg and in Chromium, the tuning of the plucked strings (within half a cent from F2 to F6), and that two runs give the same bytes.

What nobody can vouch for until the owner listens:

- Whether each effect is recognisable as what it stands for. The paper, fire and creak sounds are filtered noise, and that kind can sound like static.
- Whether the music is pleasant. The notes follow modal practice on paper. Whether the tunes hold up, whether the synthetic recorder is sweet or shrill, and whether the lute sounds like a lute are open.
- Whether 3 min 33 s of one piece gets tiring over an evening. If it does, the cheap fixes are a lower default music volume or a second piece in `music.js`.
- The balance between effects, and between effects and music, on real speakers. The numbers are in `effects.js` for this reason.

A sound the owner rejects is changed in `tools/audio/` and rebuilt. The builder does not edit audio files and does not replace one with a downloaded sample. If a third-party sample is ever added, it must be CC0 or public domain, and its source URL and licence go in this section.

## Step 1 spec (feel prototype)

Built and committed. Kept as the record of what step 1 is. Where it gives a layout, light numbers or a file list, the sections above now say otherwise and they win.

Goal: test the feel. Parchment on a 3D desk, a real editor on it, the quill following the caret, the lamp flickering. No email code, no Electron yet.

Run: `npm install && npm run dev`, then open the printed URL in Chromium. `npm run build` must pass (`tsc --noEmit && vite build`).

Starting state: `package.json` has the dependencies and scripts; the art is in `public/`. `index.html` and `tsconfig.json` are leftovers from an abandoned 2D scaffold: rewrite `index.html` (title `Scriptorium`), keep or adjust `tsconfig.json`. `src/` is empty. Suggested files: `src/main.ts` (boot, render loop), `src/scene.ts` (load models, lights, camera, flicker, parallax), `src/editor.ts` (CSS3D layer, caret to world point, ink fade), `src/quill.ts` (quill motion), `src/style.css`.

`tools/placeholder-art/preview.html` is a working reference for the static part: loading the files, the lights, the camera, the CSS3D text layer, the caret-to-page mapping, the quill pose and the quill-on-top pass. It renders one frame and animates nothing. Read it, then write the app properly; do not import from `tools/`.

- **Load** the five GLBs with `GLTFLoader`, place them per "Scene layout", set `castShadow` and `receiveShadow` on every mesh except the flame. Find anchors with `getObjectByName`.
- **Light, camera, flicker, parallax:** as specified in "Lighting" and "World and camera".
- **Editor:** as specified in "Text on the parchment". `unicode-bidi: plaintext; text-align: start; white-space: pre-wrap` on the editor, so each line takes its direction from its own first strong character.
- **Caret position.** Refresh on `input`, `selectionchange`, editor `scroll`, window `resize`, and once fonts have loaded (`document.fonts.ready`). Convert to a world point at once and cache that; the world point stays valid while the camera moves. A collapsed range on an empty line returns no rectangle, and in a plaintext-only editor there is no `<br>` to measure instead. Fall back to the rectangle of the `\n` just before the caret (a range over that one character): the caret is one line height below its top, at the editor's left edge. With no text at all, it is the first line at the editor's left edge. Never fall back to the editor's own box: that sends the quill to the top of the page.
- **RTL lean.** Pick the side from the last strong character before the caret (Hebrew or Arabic script means RTL); with none, keep the current lean.
- **Ink fade.** On `input` with `inputType` `insertText` or `insertCompositionText`, make a `Range` over the inserted characters and move it through five `Highlight` objects (`::highlight(ink0)` to `ink4`, ink colour at alpha 0.1, 0.3, 0.5, 0.7, 0.85) over 150 ms, then drop it. Pasted text does not fade.
- **Quill states.** Follow the caret (ease 0.25); idle after 2 s without input or caret movement, glide to the inkwell (ease about 0.08); dip when 40 characters have been written and typing has paused for about 350 ms, cancelled by the next key. Make the easing frame-rate independent (`1 - (1 - k) ** (dt * 60)`).
- **Never block input.** The text is real the instant it is typed; every animation only reads state. No animation is awaited anywhere.
- **Verify** with English, Russian and Hebrew: typing, paste, selection, undo, an empty line, a mixed-direction line, and (by hand) an IME and spellcheck. Check the frame rate against the budget.

Known and checked in the preview render (headless Chromium, software GL): the GLBs load; the text layer sits on the parchment in perspective and stays sharp; the caret maps to the right point on the page for an English line and a Hebrew line; the quill-on-top pass composes correctly.

Not checked, so check first: typing, selection and IME candidate-window placement inside the CSS3D-transformed editor; text sharpness while the parallax animates and on a HiDPI screen; the per-frame cost of the quill-on-top copy on an integrated GPU (if it is too slow, copy only the quill's screen bounding box).

## Step 2 spec (desk objects)

Goal: the whole desk, with five objects that respond to pointer and keyboard. No mail code, no Electron yet. Read "Lighting", "Assets", "Scene layout" and "Desk objects" first: they are the specification. This section is the work list and the checks.

Starting state: step 1 is in `src/` and runs unchanged on the new art (checked: it loads its five files and draws the desk, without the new objects). The art is in `public/`. `tools/placeholder-art/preview.html` shows the static part of everything below: loading, layout, the shadow rule, the environment, the three lights, the candle burnt to 60%, the open lid, the impression on its spot. Read it, then write the app properly; do not import from `tools/`.

Name the data first. A suggested shape:

```ts
type DeskObjectId = 'seal' | 'letters' | 'candle' | 'coffer' | 'brazier';
interface DeskObject {
  readonly id: DeskObjectId;
  readonly root: THREE.Object3D;      // what the raycaster and the bounds use
  readonly button: HTMLButtonElement;
  activate(now: number): string;      // does the thing at once, returns the status sentence
  update(dt: number, now: number): void; // advances its animation
  skip(): void;                       // jumps the animation to its end state
}
```

Suggested files: `src/scene.ts` (load from a layout table, lights, environment), `src/desk.ts` (registry, picking, hot state, buttons, labels, status line), `src/objects.ts` (the five behaviours). Keep each animation a discriminated-union state, as `src/quill.ts` does.

Work list:

- **Load everything.** One layout table with position and rotY for every file in "Scene layout". Build the `letters` group from three clones of `letter.glb`. Hide `candle_flame` and the seal impression at start, and put the impression on the parchment's `seal_spot`. Look nodes up by name with the existing `need()`, so a missing node fails loudly.
- **Shadow rule, lights, environment, exposure:** as "Lighting" now says. Add the candle light and the hover light at intensity 0.
- **Inkwell position** changes in the layout table. The quill needs no change: it reads the `dip` anchor. The depth-only copy of the inkwell for the quill pass must follow.
- **Brazier glow sprite** at `embers`, always on.
- **Desk objects:** hot state, picking, click, buttons, labels, status line, the five behaviours, skip and reduced motion, as "Desk objects" says.
- **Dev hook.** Extend `window.scriptorium` (dev only) with `desk`: `hot` (the hot id or null), `activate(id)`, the object list, and a way to start the candle with a length in seconds. The checks below use it.
- **Leave alone:** the editor, the quill's motion, the parallax, the flicker. The camera does not change.

Acceptance checks:

1. `npm run build` passes.
2. The desk matches `tools/placeholder-art/preview.png`: same objects, places and light. Nothing is cut by the frame that the preview shows whole.
3. Pointer over each of the five: cursor `pointer`, the object rises, the hover light comes up, the label shows. Moving off undoes all four. Over the lamp, inkwell, parchment, weights and every clutter object: nothing.
4. Click on each: the behaviour and status text in the table. The editor still has focus and its selection afterwards, and a key typed in the same instant lands in the letter.
5. Tab from the editor visits seal, letters, candle, coffer, brazier in that order, each with a visible outline and label. Shift+Tab goes back. Enter and Space activate. Escape returns to the editor. Ctrl+Enter in the editor seals.
6. The accessibility tree has a group "Desk" with five buttons named by their labels, the candle with a pressed state, and a status region that receives each sentence.
7. During the seal's travel, a key typed in the editor puts the stamp back at rest at once with the impression shown, and the character appears with no delay. Then that same input removes the impression.
8. With `prefers-reduced-motion`, nothing travels, rises or swings, and every activation still gives its end state and status text.
9. Candle started through the dev hook with 10 s: the wax shortens, the flame and light follow it down, and at 10 s the flame goes out with "The candle has burned down." Hide the window for the last seconds and the status still arrives.
10. Buttons stay on their objects while the parallax moves the camera, and at 4:3 and 21:9 window shapes.
11. `renderer.info` in the main pass: under 40 draw calls and 60k triangles. Frame time holds 60 fps on the machine at hand; say which GPU.
12. Step 1 still holds: typing, selection, paste and undo in English, Russian and Hebrew; the quill follows the caret, dips, and rests in the inkwell at its new place.

Not checked in the preview, so check first: whether Tab leaves a `plaintext-only` editor in Chromium; whether a `pointerdown` over the canvas with `preventDefault()` really keeps the editor's focus and selection; the hover light's look on each object other than the seal; raycast cost on the coffer and candle meshes (a few thousand triangles, no acceleration structure, expected to be negligible); the parchment's cut edge at pixel ratio 1.5 (if it looks jagged, set `alphaToCoverage = true` on `parchment_sheet`'s material).

## Step 3a spec (the shell and the inbox)

Goal: Scriptorium becomes a desktop app, signs in to one mail account with a password or an app password, and shows the inbox as letters the user can read on the parchment. Read "Mail and accounts", "Desk objects" and "Sound" first. The same build adds sound: "Sound" is its specification and has its own checks.

Facts in this section marked "measured" were settled by throwaway prototypes on the owner's machine on 2026-12-14, with Electron 45.7.0, imapflow 2.12.4, Vite 8.4.2 and Node 26.

Starting state: steps 1 and 2 are in `src/` and run in a browser. There is no `vite.config`, no Electron, no mail code and no test. The audio is in `public/audio/`.

### What step 3a leaves out

- **Sending.** The seal keeps its step 2 behaviour and says "This build cannot send yet." No SMTP, no `nodemailer`. Step 4.
- **Live arrival.** No IMAP IDLE, no polling timer, no knock. Letters are fetched at launch, after sign-in, and when the user asks. Set `disableAutoIdle: true`. Step 5.
- **OAuth.** Outlook.com and Microsoft 365 cannot sign in yet, and the sheet says so. Gmail signs in by app password only. Step 3b.
- **The coffer and the brazier.** They keep their step 2 stubs. No letter is moved, archived or deleted. The Archive and Trash folders are found and remembered, and nothing uses them yet. Step 6.
- **More than one account.** The stored data is a list. The app uses the first entry and the sheet adds only when there is none.
- **Attachments, pictures and remote content.** A letter lists its attachments by name and size. Nothing is downloaded or shown. There is no "load pictures" switch.
- **Mail on disk.** No cache, no index, no search. Letters live in memory for the session.
- **Folders other than the inbox, threading, mark as unread, replies.**
- **Packaging.** No installer. `npm start` runs the built app. When packaging comes, use `electron-builder`: it makes AppImage, pacman and deb targets directly, and `@electron/packager` only makes the app directory.

### The Electron shell

**Three processes, three folders.** The renderer stays where it is.

| Folder | Runs in | May import | Holds |
|---|---|---|---|
| `src/*.ts`, `index.html` | renderer (sandboxed Chromium) | `three`, `dompurify`, `src/shared` types | the scene, the editor, the desk, sound, the letters and the sheet. Steps 1 and 2 are not moved or rewritten. |
| `src/preload/index.ts` | preload | `electron` only | the bridge: one object on `window.mail` |
| `src/main/*.ts` | main (Node) | `electron`, `imapflow`, `fast-xml-parser`, Node built-ins | the window, the protocol, IPC handlers, IMAP, discovery, credentials |
| `src/shared/ipc.ts` | all three | nothing | types and channel names only. No code that runs. |

- **The renderer never sees a password after it hands one over, and never opens a socket.** It asks main for mail operations and gets plain data back.
- **The scene carries over unchanged because the bridge is optional.** `window.mail` is `undefined` in a plain browser. The renderer's mail module checks once at boot. With no bridge, the app is exactly step 2 plus sound, and the letters object says "Letters: open Scriptorium as an app to read mail." This keeps `npm run dev:web` useful for scene and sound work.
- Renderer code keeps absolute asset paths (`/models/lamp.glb`, `/audio/sfx/bell.ogg`). They resolve in the dev server and under `app://bundle/` alike.

**Window and process settings.**

- `app.enableSandbox()` before `ready`. `BrowserWindow` with `webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: true }`. Measured: this combination works, and `require` is undefined in the page.
- Window 1600 x 900, minimum 960 x 600, `backgroundColor: '#050302'`, `show: false` until `ready-to-show`, title `Scriptorium`. `Menu.setApplicationMenu(null)`. In dev, F12 opens DevTools.
- `app.requestSingleInstanceLock()`: a second launch focuses the first window and quits.
- `session.setSpellCheckerLanguages(['en-US', 'he', 'ru'])`, as "Stack" says.
- If the environment variable `SCRIPTORIUM_USER_DATA` is set, call `app.setPath('userData', ...)` with it before `ready`. The checks use it, so they never touch the owner's real profile.
- Wayland needs no flag. Measured: Electron 45 picks Wayland on Hyprland by itself. It logs one harmless error line about Vulkan.
- The main process is an ES module. The preload must be one self-contained CommonJS file: measured, a sandboxed preload can `require` only `electron`, and an `import` statement in it fails.

**Loading the page.**

- Dev: `win.loadURL(process.env.VITE_DEV_SERVER_URL)`.
- Built: `win.loadURL('app://bundle/index.html')`. Not `file://`: `fetch` does not work there, and the model loader uses `fetch`.
- Register the scheme before `ready`, and serve `dist/` with `fs`, not with `net.fetch('file://...')`. Measured: `net.fetch` inside the handler goes through the request filter below and is cancelled by it.

```ts
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
protocol.handle('app', async (request) => {
	const { host, pathname } = new URL(request.url);
	if (host !== 'bundle') return new Response('bad host', { status: 404 });
	let rel: string;
	try { rel = decodeURIComponent(pathname); } catch { return new Response('bad path', { status: 400 }); }
	const file = path.resolve(ROOT, '.' + rel);
	if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return new Response('forbidden', { status: 403 });
	try { return new Response(await readFile(file), { headers: headersFor(file) }); }
	catch { return new Response('not found', { status: 404 }); }
});
```

- `headersFor` sets `content-type` by extension: `.html` (`text/html; charset=utf-8`), `.js`, `.css`, `.json`, `.glb` (`model/gltf-binary`), `.png`, `.woff2`, `.woff`, `.ogg` (`audio/ogg`), `.svg`. Measured with this handler: `fetch` of a binary file, a module script, and `decodeAudioData` of an Ogg Opus file all work, and `/..%2Fx` gives 403.
- On `.html` it also sets this `content-security-policy`: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; media-src 'self'; connect-src 'self' blob:; base-uri 'none'; form-action 'none'`. `blob:` is there because the glTF loader reads embedded textures through blob URLs. In dev the Vite server sends no policy.

**Nothing leaves the app except IMAP and discovery.** Three layers, each enough alone for remote content in a letter:

1. The sanitiser removes every element and attribute that can load something. See "HTML mail".
2. The content security policy allows no remote origin.
3. `session.defaultSession.webRequest.onBeforeRequest` cancels every request whose URL is not `app://bundle/`, `devtools://`, or in dev the Vite origin (`http` and `ws`). Count what it cancels. Measured: it stops `<img>`, CSS `url()` and `fetch` to a remote host.

Also: `will-navigate` is always prevented. `setWindowOpenHandler` always returns `{ action: 'deny' }`. `setPermissionRequestHandler` refuses everything. A link in a letter opens in the system browser through main, and only if its scheme is `https:`, `http:` or `mailto:`.

**Scripts and build.** No Electron plugin for Vite. Measured: `vite-plugin-electron` 1.2.0 works with Vite 8, but it starts Electron with `--no-sandbox`, puts the profile in `~/.config/<package name>`, and its `onstart` hook runs for only one of the two entries. A 40-line script has none of these problems.

- `tools/dev.mjs`, with Vite's JavaScript API:
  - Renderer: `createServer()` and `listen()`.
  - Main: `build({ configFile: false, build: { ssr: 'src/main/index.ts', outDir: 'dist-electron', emptyOutDir: false, watch: {}, rolldownOptions: { output: { format: 'es', entryFileNames: 'main.js' } } } })`.
  - Preload: the same with `ssr: 'src/preload/index.ts'`, `format: 'cjs'`, `entryFileNames: 'preload.cjs'`.
  - When both first builds end, spawn the binary from `import electronPath from 'electron'` with the arguments `['.']`, `VITE_DEV_SERVER_URL` in its environment, and stdio `['inherit', 'inherit', 'inherit', 'ipc']`. Restart it when main rebuilds. When the preload rebuilds, `child.send('reload')` and main reloads its window.
  - `node tools/dev.mjs build` builds the two files once, without `watch`.
  - With `ssr`, packages in `node_modules` stay external, so `imapflow` is loaded from `node_modules` at run time. That is right until packaging.
- `package.json`: `"main": "dist-electron/main.js"`, and these scripts.

| Script | Command | What it does |
|---|---|---|
| `dev` | `node tools/dev.mjs` | The app in Electron with hot reload. This is now the normal way to run it. |
| `dev:web` | `vite` | The scene and sound in a browser, no mail. What `dev` was. |
| `build` | `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.node.json && vite build && node tools/dev.mjs build` | Type-checks both halves, builds `dist/` and `dist-electron/`. |
| `start` | `electron .` | Runs the built app. |
| `test` | `node --test "src/main/**/*.test.ts"` | The main-process tests against the local IMAP server. |
| `mail:server` | `node tools/mail-test/server.mjs` | The local IMAP server with the seeded inbox, for running the app by hand. |

- `tsconfig.json` keeps the renderer: add `"exclude": ["src/main", "src/preload"]`. A new `tsconfig.node.json` covers `src/main`, `src/preload`, `src/shared` and `tools/mail-test`, with `"types": ["node"]`, `"lib": ["ES2023", "DOM"]` (the preload touches `window`), and `"allowImportingTsExtensions": true`.
- Node 26 runs TypeScript files directly by stripping types. So main-process code imports its own files with the `.ts` extension, and uses no `enum`, no parameter properties and no `namespace`. The tests then need no build and no test framework.
- New dependencies: `imapflow`, `dompurify`, `fast-xml-parser`. New dev dependencies: `electron`, `@types/node`, `hoodiecrow-imap`. `.gitignore` already has `dist-electron/`.
- Not checked: `tsc` 7 over the two projects. If the split gives trouble, three `tsconfig` files (renderer, preload, main) is the fallback.

### The contract between renderer and main

`src/shared/ipc.ts` is the single definition. The preload exposes it as `window.mail` with `contextBridge.exposeInMainWorld`, one `ipcRenderer.invoke` per method. A suggested shape:

```ts
export type AccountId = string & { readonly __brand: 'AccountId' };
export type RequestId = string & { readonly __brand: 'RequestId' };
export type Result<T> = { ok: true; value: T } | { ok: false; error: MailError };

export type MailErrorKind =
	| 'offline' | 'host-not-found' | 'refused' | 'timeout' | 'wrong-security' | 'certificate' | 'no-encryption'
	| 'sign-in-refused' | 'no-inbox' | 'letter-gone' | 'cancelled' | 'unknown';
/** `sentence` is what the user reads. `detail` is the server's own words, shown small under it. */
export interface MailError { kind: MailErrorKind; sentence: string; detail?: string }

export interface ServerSettings { host: string; port: number; security: 'tls' | 'starttls'; username: string }
export type SignIn =
	| { how: 'app-password'; provider: string; helpUrl: string; note: string }
	| { how: 'password' }
	| { how: 'bridge'; note: string }
	| { how: 'not-yet'; note: string }; // OAuth providers, until step 3b
export interface Discovery { address: string; signIn: SignIn; server: ServerSettings | null; foundBy: 'table' | 'ispdb' | 'autoconfig' | 'mx' | 'srv' | 'nothing' }

export interface AccountSummary { id: AccountId; address: string; server: ServerSettings; remembered: boolean; needsPassword: boolean }
export interface KeyringState { usable: boolean; backend: string }

export interface LetterRef { uidValidity: string; uid: number }
export interface Correspondent { name: string; address: string }
export interface LetterSummary extends LetterRef { from: Correspondent; subject: string; date: string; seen: boolean; attachments: number }
export interface Inbox { letters: LetterSummary[]; total: number; unseen: number }
export interface LetterBody {
	ref: LetterRef;
	/** `html` is exactly what the server sent. The renderer must sanitise it before it touches the DOM. */
	content: { kind: 'text'; text: string } | { kind: 'html'; html: string } | { kind: 'empty' };
	truncated: boolean;
	attachments: { name: string; type: string; bytes: number }[];
}

export interface MailApi {
	accounts(): Promise<{ accounts: AccountSummary[]; keyring: KeyringState }>;
	discover(address: string, request: RequestId): Promise<Result<Discovery>>;
	signIn(input: { address: string; password: string; server: ServerSettings }, request: RequestId): Promise<Result<AccountSummary>>;
	removeAccount(id: AccountId): Promise<Result<null>>;
	inbox(id: AccountId, request: RequestId): Promise<Result<Inbox>>;
	body(id: AccountId, ref: LetterRef, request: RequestId): Promise<Result<LetterBody>>;
	markSeen(id: AccountId, ref: LetterRef): Promise<Result<null>>;
	cancel(request: RequestId): Promise<void>;
	openLink(url: string): Promise<void>;
}
```

- **Errors are values.** No handler throws across the bridge. Main catches at the handler, maps the failure with the table in "Errors as plain sentences", and returns `{ ok: false }`.
- **Main trusts nothing from the renderer.** Each handler checks every argument's type, length and range first (address under 255 characters, port 1 to 65535, `uid` a positive integer), and checks that `event.senderFrame.url` starts with `app://bundle/` or the dev URL. A bad call returns `unknown` and logs.
- **Every wait can be cancelled.** The renderer makes a `RequestId` (`crypto.randomUUID()`) for each long call. `cancel` aborts the discovery fetches or closes the connection, and the call resolves with `kind: 'cancelled'`, which shows no sentence.
- `uidValidity` crosses as a string: imapflow gives a `bigint`.
- Channel names are constants in `ipc.ts`, prefixed `mail:`.

### IMAP in the main process

Keep `src/main/imap.ts`, `discover.ts`, `errors.ts` and `accounts.ts` free of `electron` imports, so `node --test` can run them. The cipher (`safeStorage`) and the network (`fetch`, `dns`) are passed in.

**Connecting.**

```ts
new ImapFlow({
	host, port,
	secure: security === 'tls',                 // 993
	doSTARTTLS: security === 'starttls' ? true : undefined, // 143, 1143: fail if the server offers no STARTTLS
	auth: { user: username, pass: password },
	tls: isLoopback(host) ? { rejectUnauthorized: false } : {},
	logger: false,                              // the default logger prints every command to stdout
	disableAutoIdle: true,
	connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 60_000,
});
```

- **TLS always.** There is no cleartext setting. `security` is `tls` (implicit TLS) or `starttls` (required: `doSTARTTLS: true`, which fails the connection when the server does not offer it).
- **The one certificate exception** is a loopback host (`127.0.0.0/8`, `::1`, `localhost`), for Proton Mail Bridge. The local test server uses the same exception.
- imapflow's defaults wait 90 s to connect and 16 s for a greeting (measured). The numbers above keep a wrong host name from holding the sheet for a minute and a half.
- **One connection per account, opened on first use.** Keep it for the next operation and log out after 30 s without one. If it has closed (the `close` event, or `client.usable` is false), the next operation connects again. Run one operation at a time per account, in the order asked.
- **Special-use folders.** Right after sign-in, call `client.list()` and keep the paths whose `specialUse` is `\Sent`, `\Drafts`, `\Trash`, `\Junk`, and `\Archive` or, when there is no `\Archive`, `\All` (Gmail). Never match by name. A folder that is not flagged stays `null`: step 6 decides what to do then. Step 3a opens only `INBOX`.

**The inbox.**

```ts
const lock = await client.getMailboxLock('INBOX');
try {
	const total = client.mailbox.exists;
	const range = `${Math.max(1, total - 29)}:*`;   // the newest 30 by arrival
	for await (const m of client.fetch(range, { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: true })) { ... }
} finally { lock.release(); }
```

- **30 letters, the newest by arrival.** That is one screen of the list and one cheap fetch. `total` and the unseen count (`client.status('INBOX', { unseen: true })`) tell the user how many more the server holds.
- Order them newest first by `internalDate`, then by `uid`.
- The envelope already decodes encoded-word names and subjects (measured, with UTF-8, KOI8-R and Windows-1255). A missing subject becomes "(no subject)". A missing sender name becomes the address.
- `attachments` counts the `bodyStructure` nodes whose `disposition` is `attachment`.
- `seen` is whether `flags` has `\Seen`.

**A letter's body.** Download only the text, never the whole message.

- Walk `bodyStructure` depth first and skip every node whose `disposition` is `attachment`. Take the first `text/plain` and the first `text/html`. A single-part message has no `part` on its root node: download it as part `'1'` (measured).
- `client.download(String(uid), part, { uid: true, maxBytes: 512 * 1024 })`. Measured: imapflow converts the part to UTF-8 whatever its charset and transfer encoding, so read the stream and decode it as UTF-8. Do not decode a second time.
- `maxBytes` cuts without an error and may cut inside a character (measured). If 512 kB arrived, set `truncated` and drop a trailing U+FFFD.
- **Prefer the plain text.** If the `text/plain` part has any non-space character, send it as `kind: 'text'`. Otherwise send the HTML part as `kind: 'html'`. With neither, `kind: 'empty'`. A letter is ink on a page, plain text is what the sender wrote without a layout, and it is the safest thing to show.
- If the server answers that the UID no longer exists, or `uidValidity` differs from the one in `ref`, return `letter-gone`. The renderer then fetches the inbox again.
- `markSeen` is `client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true })` under the same lock.

**Errors as plain sentences.** `src/main/errors.ts` is one pure function from what imapflow threw to a `MailError`. The left column was measured: all of these reject `connect()`, none arrives as an `'error'` event.

| What imapflow gives | Kind | Sentence |
|---|---|---|
| `code` `ENOTFOUND` or `EAI_AGAIN`, and `net.isOnline()` is false | `offline` | "This computer is offline. Connect to the network and try again." |
| `code` `ENOTFOUND` or `EAI_AGAIN`, online | `host-not-found` | "There is no mail server named {host}. Check the server name." |
| `code` `ECONNREFUSED` | `refused` | "{host} does not accept mail connections on port {port}. Check the port." On a loopback host: "Nothing answers on {host} port {port}. Start Proton Mail Bridge and try again." |
| `code` `CONNECT_TIMEOUT`, `ETIMEOUT` or `ETIMEDOUT` | `timeout` | "{host} did not answer. Check the server name and the port, or try again later." |
| `code` `ERR_SSL_WRONG_VERSION_NUMBER` or `GREETING_TIMEOUT` | `wrong-security` | "{host} did not answer as a secure mail server on port {port}. Port 993 goes with TLS. Ports 143 and 1143 go with STARTTLS." |
| `code` `DEPTH_ZERO_SELF_SIGNED_CERT`, `SELF_SIGNED_CERT_IN_CHAIN`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `CERT_HAS_EXPIRED`, `ERR_TLS_CERT_ALTNAME_INVALID` | `certificate` | "{host} could not prove who it is. Scriptorium did not send your password." |
| STARTTLS was required and the server does not offer it | `no-encryption` | "{host} offers no encryption. Scriptorium did not send your password." |
| `authenticationFailed === true` | `sign-in-refused` | By provider. Gmail: "Google refused the sign-in. Gmail takes an app password here, not your usual password. Check it and try again." iCloud, Fastmail, Yahoo: the same with the provider's name. Any other server: "{host} refused this user name and password." |
| The inbox cannot be opened | `no-inbox` | "This account has no inbox that Scriptorium can open." |
| Anything else | `unknown` | "Something went wrong with {host}." |

- The auth failure has no `code` and is not an `instanceof` anything useful. Test the `authenticationFailed` field. `detail` is its `responseText` ("Authentication failed."), shown small under the sentence after "The server said:". Server text can carry the real reason (IMAP switched off, too many connections), so always pass it on for `sign-in-refused` and `unknown`.
- Not measured: what imapflow throws when `doSTARTTLS: true` meets a server without STARTTLS. Find its `code` first and add it to the table and to a test.
- A `detail` string comes from a server. Show it as text (`textContent`), cut at 200 characters.

### Account setup

**Finding the server** follows "Finding server settings", all six steps, in `src/main/discover.ts`.

- Each network step has 5 s. The whole discovery has 12 s and can be cancelled. A step that fails or times out is skipped without a word. Use Node's `fetch` and `dns.promises`, HTTPS only.
- Parse the autoconfig XML with `fast-xml-parser`. Take the first `incomingServer` of type `imap`: `hostname`, `port`, `socketType` (`SSL` is `tls`, `STARTTLS` is `starttls`, anything else is skipped) and `username` (`%EMAILADDRESS%`, `%EMAILLOCALPART%`).
- The user name is the full address unless discovery says otherwise.
- A domain under `.test`, `.example`, `.invalid`, `.localhost` or `.local` goes straight to step 6 and sends nothing to the network. These names are never public, and the test server uses one.
- The provider table (`src/main/providers.ts`) gives each row its domains, its IMAP server and its `SignIn`:

| Provider | Domains | `SignIn` | Help link and note |
|---|---|---|---|
| Gmail | `gmail.com`, `googlemail.com`, and domains whose MX ends in `google.com` | `app-password` | `https://myaccount.google.com/apppasswords`. "Gmail takes an app password for apps like this one. Your Google account needs 2-Step Verification first. The password is 16 letters." Remove spaces from what the user types. |
| iCloud | `icloud.com`, `me.com`, `mac.com` | `app-password` | `https://account.apple.com`. "Apple takes an app-specific password. Make one under Sign-In and Security." |
| Fastmail | `fastmail.com`, `fastmail.fm`, and domains whose MX ends in `messagingengine.com` | `app-password` | `https://app.fastmail.com/settings/security/apps`. "Fastmail takes an app password. Your usual password does not work here." |
| Yahoo, AOL | `yahoo.com` and its country domains, `aol.com` | `app-password` | `https://login.yahoo.com/account/security`. "Yahoo takes an app password." |
| Proton | `proton.me`, `protonmail.com`, `pm.me` | `bridge` | "Proton needs Proton Mail Bridge running on this computer. Copy the host, port, user name and password that Bridge shows." Prefill 127.0.0.1, 1143, STARTTLS. |
| Microsoft | `outlook.com`, `hotmail.com`, `live.com`, `msn.com`, and domains whose MX ends in `outlook.com` | `not-yet` | "Microsoft accounts sign in through the browser. Scriptorium cannot do that yet." |

- The four help links were not opened during this work. Check each before the build ships, as "Mail and accounts" asks for all provider facts.

**The letter of introduction** is an element `#introduction` in the same CSS3D object as the editor, with the same box. While it shows, the editor is hidden (`visibility: hidden` and `inert`, never removed, so its text and undo history stay).

- It shows at launch when there is no account. Its text is in the handwriting font, ink on the page. Buttons and the help link are real `<button>` and `<a>` elements in the same font, underlined.
- State, as one discriminated union: `address`, `finding`, `secret` (password or app password), `server` (host, port, security, user name, password), `not-yet`, `connecting`, `failed` (back in `secret` or `server` with the sentence shown and every field kept).

| State | The sheet says | Controls |
|---|---|---|
| `address` | "A letter of introduction." "To receive your letters here, write your email address." | The address line. "Continue" (Enter). "Not now" (Escape). |
| `finding` | "Looking for the mail server of {domain}." | "Stop" |
| `secret` | The provider's note, with its help link. For `password`: "Write the password for {address}." | One `<input type="password">`. "Sign in" (Enter). "Use another address". |
| `server` | "Scriptorium could not find the mail server for {domain}. Write its details." Or Proton's note. | Host, port, a TLS or STARTTLS choice, user name, password. What discovery found is filled in. "Sign in". |
| `not-yet` | The provider's note. | "Use another address". "Not now". |
| `connecting` | "Signing in to {host}." | "Stop" |
| `failed` | The error sentence, then the server's words small. | The fields again. |

- **The address is written with the quill.** The address line is a one-line `contenteditable="plaintext-only"` element with `role="textbox"`, `aria-label="Email address"`, `spellcheck="false"` and `inputmode="email"`. Enter continues and never makes a new line. This needs one change to step 1 code: the caret tracking in `src/editor.ts` takes the element it follows as a value, and follows whichever of `#editor` and the address line has focus. Every other field is a plain `<input>`, and the quill rests in the inkwell while one has focus.
- The password field is `<input type="password">` with `autocomplete="off"`. Clear its value when sign-in succeeds and when the sheet is put aside. Keep it after a failure, so the user can correct a typo.
- "Not now" and Escape put the sheet aside. The app is then step 2 with sound, and the user can write. Activating the letters object brings the sheet back.
- On success: `bell`, the sheet goes, the status line says "Signed in as {address}." and the inbox is fetched.
- Nothing on the sheet is animated except its fade in (200 ms, none with reduced motion). `sheet` plays when it appears and when it is put aside.

**Keeping the password.** `src/main/accounts.ts`.

- One file, `accounts.json` in `userData`: `{ version: 1, accounts: [{ id, address, server, secret? }] }`. `secret` is `safeStorage.encryptString(password)` in base64. Write the file to a temporary name, then rename it over the old one, with mode `0600`.
- **Hyprland needs a switch.** Measured on the owner's machine with gnome-keyring running: with default flags `safeStorage.isEncryptionAvailable()` is false and the backend is `basic_text`, because Chromium does not know the desktop name `Hyprland`. With `app.commandLine.appendSwitch('password-store', 'gnome-libsecret')` before `ready`, it is true and the backend is `gnome_libsecret`. So on Linux, when the user passed no `--password-store` and `XDG_CURRENT_DESKTOP` names none of GNOME, KDE, Unity, XFCE, Cinnamon, Deepin, Pantheon or UKUI, add that switch.
- **Refuse a keyring that is not one.** After `ready`, the keyring is usable only if `isEncryptionAvailable()` is true and `getSelectedStorageBackend()` is not `basic_text` (and on Linux not `unknown`). If it is not usable:
  - Sign-in still works. The password stays in memory until the app closes.
  - The file gets the account without `secret`. At the next launch the sheet opens in `secret` for that address, so the user types only the password.
  - The status line says once per launch: "No keyring is unlocked, so Scriptorium will not save your password. Install and unlock gnome-keyring or KWallet to stay signed in."
- A `secret` that fails to decrypt (another machine, a reset keyring) is treated as missing.
- **Removing an account.** A small plain control `#account` sits beside the sound control, before it in the Tab order: a button whose label is the address. It opens a panel with "Signed in as {address}", then "The password is in the system keyring." or "The password is kept until you close Scriptorium.", then a button "Remove this account". The first activation changes the button to "Remove {address}? Your letters stay on the server." A second activation within 5 s removes. Removal logs out, deletes the entry from the file, forgets the letters, closes any open letter and shows the letter of introduction. Escape closes the panel.
- With no account, `#account` is hidden.

### Letters

**The pile is the inbox.** The `letters` group shows `min(5, unseen)` letters, and one letter when every letter is read, so the object stays there to click. With no letters at all, or no account, the pile is empty: the pointer finds nothing, and the button stays for the keyboard. The pile is rebuilt when an inbox arrives. Nothing animates in.

| State | Label on the letters object | On activation |
|---|---|---|
| No bridge (browser) | "Letters: open Scriptorium as an app to read mail" | Status: the same sentence. |
| No account | "Letters: no account yet" | The letter of introduction shows. |
| Fetching | "Letters: looking for letters" | Nothing. |
| Fetched, some unread | "Letters: 3 unread" | Opens the newest unread letter. |
| Fetched, none unread | "Letters: nothing new" | Opens the list of all letters. |
| Fetch failed | "Letters: could not reach the server" | Fetches again. |

- The inbox is fetched at launch, after sign-in, and on demand: F5, Ctrl+R, or "Look for new letters" in the list. Call `preventDefault()` on both keys so the page never reloads. A fetch never blocks anything: the user writes while it runs.
- When a fetch brings letters that were not there before: `letter-lay`, and the status line says "12 letters, 3 unread." When it brings nothing new after the user asked: "No new letters." When it fails: the error sentence, with `thud`.
- The step 2 demo letters and the sentence "This build cannot open them yet." go.

**Reading.** One click on the pile puts a letter on the parchment. No animation is in the way: the text is there in the same frame, and the body fills in when it arrives.

- The letter is an element `#letter` in the same CSS3D object and box as the editor. While it shows, the editor is hidden the same way as under the introduction sheet. The draft is never touched.
- `#letter` has `role="document"`, `tabindex="0"` and `aria-label="Letter from {name}: {subject}"`, and takes focus when it opens. It scrolls inside its box with the scrollbar hidden, by wheel, arrows, Page Up, Page Down and Space.
- Layout, in the editor's font stack and ink: the sender's name at 72 px, the address and the date at 48 px in ink at 70% opacity, the subject at 64 px, a gap, then the body at 56 px with line height 1.4. Format the date with `Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' })`.
- Until the body arrives, the place of the body says "Fetching the letter." If it fails, the error sentence stands there with a "Try again" button.
- `truncated`: after the body, "This letter is longer than Scriptorium shows." Attachments: "With this letter: report.pdf (240 kB), photo.jpg (1.2 MB). Scriptorium cannot open attachments yet."
- The quill goes to the inkwell and rests while a letter or the list is shown.
- **Read state.** Opening a letter marks it read at once in the app, and `markSeen` tells the server. If `markSeen` fails, the letter stays read in the app and the failure is logged. Nothing marks a letter unread in step 3a.
- **The reading bar** `#reading` is plain DOM at the bottom centre, above the status line, shown only while a letter or the list is open. Real buttons, in this order: "Back to writing" (Escape), "Newer" (K), a counter "3 of 30", "Older" (J), "All letters" (L). Match the letter keys by `event.code` (`KeyK`, `KeyJ`, `KeyL`), so they work on a Hebrew or a Russian layout. They act only while `#letter` or the bar has focus.
- "Newer" and "Older" leaf through the 30 with `letter-pick`. Opening plays `letter-open`. "Back to writing" plays `letter-close`, shows the editor and returns focus to it with the caret where it was.
- **The list of all letters** shows in the same `#letter` box: a heading "30 of 412 letters", a button "Look for new letters", then an `<ol>` with one `<button>` per letter: sender, subject and a short date on one or two lines at 48 px. An unread letter has a wax-red dot (`#8c1c13`) before the sender and `aria-label` text that starts with "Unread.". Activating a row opens that letter.
- Activating the letters object while a letter is open opens the next unread letter, or says "No unread letters."
- Status sentences: "Letter from {name}." on opening. Nothing on leafing: the counter shows the place.
- Bodies fetched in this session are kept in a `Map` in the renderer, so going back to a letter is instant. They are dropped when the account is removed.

**Plain text.** Put it in the page with `textContent` into one block with `white-space: pre-wrap; unicode-bidi: plaintext; text-align: start; overflow-wrap: anywhere`. Each paragraph then takes its direction from its own first strong character, as in the editor. Turn `https://` and `http://` URLs into links by building `<a>` elements with the DOM API. Never build HTML from letter text as a string.

**HTML mail.** `src/sanitise.ts`, in the renderer, with DOMPurify. The renderer does it because the parser that sanitises must be the parser that renders: a second HTML parser in main reads broken markup differently, and that difference is how sanitiser bypasses work.

- Call `DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true, ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, ALLOWED_URI_REGEXP: /^(?:https?|mailto):/i })` and append the fragment. Never assign letter HTML to `innerHTML`.
- `ALLOWED_TAGS`: `p`, `br`, `div`, `span`, `a`, `b`, `strong`, `i`, `em`, `u`, `s`, `blockquote`, `pre`, `code`, `ul`, `ol`, `li`, `h1` to `h6`, `hr`. `ALLOWED_ATTR`: `href`, `dir`, `lang`.
- So these go, with everything they could load: `img`, `picture`, `svg`, `video`, `audio`, `iframe`, `object`, `embed`, `form`, `input`, `button`, `link`, `meta`, `base`, `style`, `script`, and the attributes `style`, `class`, `id`, `src`, `srcset`, `background`, and every `on...` handler. DOMPurify keeps the text inside a removed layout tag such as `table`, so a newsletter becomes its words in reading order. Add `style`, `script`, `title` and `head` to `FORBID_CONTENTS`, so that their text goes too.
- A letter cannot bring a font, a colour, a size or a picture. That is the plain-text rule of the editor, applied to reading. **No remote content, with no switch to allow it.** A tracking pixel is an `img`: it is removed before it is in the document.
- After sanitising, in a DOMPurify `afterSanitizeAttributes` hook or one pass over the fragment: every block element gets `dir="auto"` unless it has a `dir`. Every `a` gets `rel="noreferrer"`, and when its text is not its own address, its host is added after it in brackets: "Confirm your account [evil.example]". The user sees where a link goes before following it.
- **Links.** A click or Enter on a link calls `preventDefault()` and then `window.mail.openLink(href)`. Main parses the URL, accepts `https:`, `http:` and `mailto:` only, and calls `shell.openExternal`. Hover or focus shows the full address in the status line.
- Hebrew and Russian need nothing more: the font stack covers both scripts, `dir="auto"` and `unicode-bidi: plaintext` set the direction, and imapflow has already converted the charset.

### Testing without a real account

**The local server is `hoodiecrow-imap`, a dev dependency that runs inside the test process.** Measured against a Dovecot container with the same checks: sign-in, a refused password, special-use flags on Sent, Drafts, Archive, Junk and Trash, `APPEND`, `fetch`, `download` and `\Seen` gave the same results in imapflow on both. Hoodiecrow listens in 18 ms on a port of its own, with fresh state for each test, and needs no container. Dovecot needs podman, a pulled image, and 2 s per refused password unless reconfigured.

```js
hoodiecrow({
	secureConnection: true, // its own self-signed certificate: the loopback exception accepts it
	plugins: ['SPECIAL-USE', 'LIST-STATUS', 'UIDPLUS', 'IDLE', 'ENABLE', 'CONDSTORE'],
	users: { alice: { password: 's3cret' } },
	storage: { INBOX: {}, '': { separator: '/', folders: {
		Sent: { 'special-use': '\\Sent' }, Archive: { 'special-use': '\\Archive' }, Trash: { 'special-use': '\\Trash' },
		Drafts: { 'special-use': '\\Drafts' }, Junk: { 'special-use': '\\Junk' } } } },
}).listen(0, '127.0.0.1', callback);
```

`tools/mail-test/` holds:

- `fixtures/*.eml`, the seeded inbox, appended oldest first with imapflow's `client.append`:
  - 40 short filler letters, so the inbox holds more than 30.
  - `plain-english.eml`.
  - `russian-koi8r.eml`: KOI8-R, base64, with an encoded-word subject and sender name.
  - `hebrew-1255.eml`: Windows-1255, quoted-printable, right to left.
  - `mixed-direction.eml`: UTF-8, with English, Hebrew and Russian paragraphs.
  - `alternative.eml`: `multipart/alternative`, where the plain part and the HTML part say different words, so a check can tell which one shows.
  - `html-only-hostile.eml`: no plain part. It has a tracking pixel and a CSS `background:url()` that both point at the canary, a `<script>`, a `<style>`, a `<form>`, an `onerror` attribute, a `javascript:` link, an `<iframe>`, a layout table, and a link whose text is `https://bank.example` and whose `href` is `https://evil.example`.
  - `attachment.eml`: `multipart/mixed` with a PDF.
  - `long.eml`: a 2 MB plain body.
  - `no-subject.eml`: no Subject header and no sender name.
  - `already-read.eml`: appended with `\Seen`.
- `server.mjs`: exports `startTestServer({ port })`, which starts hoodiecrow, seeds it, starts the canary, and returns the ports, a `close()` and the canary's hit count. Run directly (`npm run mail:server`), it listens on 127.0.0.1 port 1993 with the canary on 1980, and prints the sign-in: address `alice@scriptorium.test`, user name `alice`, password `s3cret`, host `127.0.0.1`, port 1993, TLS.
- The canary is a plain HTTP server that counts every request. The hostile letter's pixel points at it. Nothing in the app may ever reach it.

`npm test` covers the main process with `node:test`, each test against its own server:

- `imap.test.ts`: sign-in; the five special-use paths; the inbox returns the newest 30 of the seeded letters, newest first, with decoded Russian and Hebrew subjects; the body of each fixture (the plain part wins in `alternative`, `html` for the hostile one, `truncated` for the long one, one attachment named for `attachment`); `markSeen` is still set after a new connection.
- `errors.test.ts`: a wrong password, a closed port, a plaintext port with `tls`, and a certificate refused when the loopback exception is switched off, each mapped to its kind. The other rows of the error table from hand-made error objects.
- `discover.test.ts`: the provider table by domain; an autoconfig XML string parsed; a reserved domain sends nothing (the injected `fetch` and resolver are never called); MX names mapped to Gmail and Microsoft.
- `accounts.test.ts`: with a working fake cipher the file holds no cleartext password and reads back; with an unusable cipher the file holds no `secret` at all; removal; a corrupt file gives an empty list and is kept aside, not overwritten.

Tests assert what a caller of these modules sees. None reaches into imapflow.

**One realism check with Dovecot**, run once by hand before the Gmail check, because hoodiecrow is a test double and Dovecot is a server people run:

```
podman run -d --rm -p 127.0.0.1:19993:31993 -e USER_PASSWORD=s3cret \
  -v ./specialuse.conf:/etc/dovecot/conf.d/specialuse.conf:ro,Z \
  -v ./testing.conf:/etc/dovecot/conf.d/testing.conf:ro,Z docker.io/dovecot/dovecot:latest
```

- `specialuse.conf`: `namespace inbox { mailbox Archive { special_use = \Archive  auto = subscribe } }` and the same for Drafts, Sent, Trash and Junk.
- `testing.conf`: `auth_failure_delay = 0` and `login_trusted_networks = 0.0.0.0/0 ::/0`. Without it a refused password takes 2 s and the next sign-in 4 s.
- Any user name works with the password `s3cret`. Keep both files in `tools/mail-test/dovecot/`. Use podman: docker has no socket permission on this machine. Stop the container by its id afterwards.

**Dev hook.** Add `mail` to `window.scriptorium`: `state` (the account, the inbox, the open letter, the sheet's state), `open(uid)`, `refresh()`, `blocked` (the count of requests the filter cancelled, asked from main), and `probe(url)`, which appends an `<img>` with that address to the page.

### Step 3a acceptance checks

Run 2 to 16 in Electron (`npm run dev`), with `SCRIPTORIUM_USER_DATA` set to an empty temporary folder and `npm run mail:server` running.

1. `npm run build` and `npm test` pass. `npm start` opens the built app from `app://bundle/`, with the scene, the fonts, the models and the sound loading.
2. Steps 1 and 2 still hold in Electron: their acceptance checks 3 to 10 and 12, and frame time still inside the budget. `npm run dev:web` still shows the desk in a browser, with the letters object saying mail needs the app.
3. In DevTools: `typeof require` is `'undefined'`, `window.mail` has only the methods of `MailApi`, and `window.open('https://example.com')` and `location.href = 'https://example.com'` do nothing.
4. First launch shows the letter of introduction. The quill writes the address. Escape puts the sheet aside and the editor works. Activating the letters object brings the sheet back.
5. `alice@scriptorium.test` goes to the server fields with no network request (watch the server log and `blocked`). With host 127.0.0.1, port 1993, TLS, user `alice`, password `s3cret`: the bell, "Signed in as alice@scriptorium.test.", and the pile fills.
6. Each wrong input gives its sentence from the error table and keeps the fields: password `wrong`; port 1994; port 1993 with STARTTLS; host `no-such-host.test`. "Stop" during `connecting` returns to the fields at once with no sentence.
7. The pile shows five letters and the label gives the unread count. One click opens the newest unread letter, with no delay before the header shows. Typing in the editor before, during and after the fetch is never held up.
8. "All letters" lists 30 rows, newest first, the read fixture without a dot. K, J and L work with the keyboard layout set to Russian and to Hebrew. Escape returns to the draft with its text, caret and undo history as they were.
9. The Russian letter reads as Russian, with its subject and sender decoded. The Hebrew letter runs right to left and is right-aligned. In the mixed letter each paragraph has its own direction.
10. `alternative` shows the plain part's words. `attachment` names the PDF and its size. `long` ends with the truncation sentence, and opening it does not stall the frame rate. `no-subject` shows "(no subject)" and the address as the name.
11. The hostile letter shows its words in reading order. The `#letter` subtree has no `img`, `script`, `style`, `form`, `iframe` or `table` element, no `style` attribute, no `on...` attribute and no `javascript:` address. The disguised link reads "https://bank.example [evil.example]". The canary's count is 0 and `blocked` is 0.
12. The filter alone holds: `scriptorium.mail.probe('http://127.0.0.1:1980/x.gif')` raises `blocked` by 1 and the canary's count stays 0.
13. A link opens the system browser at its address. A `mailto:` link opens the mail handler. Nothing navigates inside the window.
14. Opening a letter lowers the unread count at once. After quitting and starting again, the same letters are still read (the server kept `\Seen`).
15. Quit and start again: no sheet, the inbox loads, and `accounts.json` holds no readable password. Start once with `--password-store=basic`: the keyring sentence shows, sign-in works, and after a restart the sheet asks only for the password.
16. "Remove this account" needs two activations, then shows the sheet, and `accounts.json` has no account. F5 and Ctrl+R fetch letters and never reload the page.
17. The Dovecot check: sign in to the container at 127.0.0.1 port 19993 and repeat checks 7, 9 and 14.
18. **The owner's check, with a real Gmail account.** Nobody else can run it.
    1. In the Google account, turn on 2-Step Verification, open `https://myaccount.google.com/apppasswords`, and make an app password named Scriptorium.
    2. Start the app with a normal profile (`npm run dev`, no `SCRIPTORIUM_USER_DATA`). Write the Gmail address on the sheet. The sheet must name Gmail and ask for an app password without asking for a server.
    3. Type the Google account's usual password first. Expect "Google refused the sign-in..." with Google's own words under it.
    4. Paste the 16-letter app password, with its spaces. Expect the bell and the newest 30 letters of the inbox.
    5. Open a plain letter, a newsletter, and a letter in Hebrew or Russian. Expect readable text, no pictures, and the right direction.
    6. Open an unread letter, then look at Gmail on the web: the letter is read there.
    7. Quit and start again: signed in, with no sheet. `accounts.json` in `~/.config/Scriptorium/` holds no readable password.
    8. Remove the account, then revoke the app password in the Google account.

Not checked in the prototypes, so check first:

- Whether the scene loads under the content security policy as written, `style-src 'self'` above all. three.js and `CSS3DRenderer` set styles through the CSSOM, which the policy allows. A library that writes a `style` attribute as a string would need `'unsafe-inline'` for styles, and that is acceptable: no letter markup keeps a `style` attribute.
- Whether `setSpellCheckerLanguages` downloads its dictionaries past the request filter. Electron fetches Hunspell files from a Google server on first use. If the filter stops them, allow that one host for that download and say so here.
- Whether `visibility: hidden` with `inert` keeps the editor's undo history in Chromium while a letter shows.
- Whether the caret tracking works unchanged on the one-line address element.
- The error imapflow gives for a missing STARTTLS, and what Gmail's `responseText` says for a wrong password and for an account with IMAP switched off.
- `socketTimeout: 60_000` against a slow real server during a 512 kB download.
- Whether 30 clones of the list row and a 512 kB letter body scroll at 60 fps inside the CSS3D transform. If not, cut the body shown at 100 kB with a "Show the rest" button.

## Mail and accounts

Must work with Gmail and Outlook (Outlook.com and Microsoft 365); should work with Yahoo, iCloud, Proton, Fastmail and any IMAP server. Provider facts below were checked on 2026-12-13 and they change: recheck before building step 3.

### Protocol

- **IMAP + SMTP for every provider. No Gmail API, no Microsoft Graph.**
  - One code path covers all seven targets. The two APIs would be two more mail back ends for two providers.
  - Live arrival: IMAP IDLE works from a desktop with no server of ours. Gmail API push goes through Cloud Pub/Sub and Graph change notifications go to a public webhook, so a desktop app would need a relay server or fall back to polling.
  - The APIs do not make auth easier. Every Gmail scope that can read mail is restricted, and Google's list says `https://mail.google.com/` "includes any usage of IMAP, SMTP, and POP3", so verification is the same either way.
  - Cost accepted: a Microsoft 365 tenant can switch IMAP or SMTP AUTH off, and then that account cannot connect. Say so plainly in the error. Graph as a fallback for those tenants is a later decision, not built now.
- **Folders, not labels.** Find Inbox, Sent, Archive and Trash by their special-use flags (RFC 6154), never by name. The chest (archive) moves a letter to Archive; on Gmail that is All Mail. The fireplace (delete) moves it to Trash; never expunge directly. Gmail labels show up as folders and are otherwise ignored.
- **Threading:** group by `References` / `In-Reply-To`. On Gmail use the thread id the server gives (`X-GM-THRID`, exposed by `imapflow`).
- **Send:** SMTP submission, port 465 or 587 with STARTTLS. Gmail and Microsoft file the sent copy themselves; for everyone else, append it to Sent over IMAP.
- **TLS only.** Refuse a server that offers no TLS. One exception: Proton Bridge on 127.0.0.1, whose certificate is self-signed.

### Auth per provider

| Provider | Auth | Notes |
|---|---|---|
| Outlook.com, Microsoft 365 | OAuth2 only | Basic auth is gone for IMAP (Outlook.com since 2024-09-16, Exchange Online earlier). Exchange Online turns basic SMTP AUTH off by default at the end of December 2026. Scopes `https://outlook.office.com/IMAP.AccessAsUser.All`, `https://outlook.office.com/SMTP.Send`, `offline_access`; authority `common`. IMAP `outlook.office365.com:993`, SMTP `smtp.office365.com:587`. Work accounts may need their admin to approve the app or enable SMTP AUTH. |
| Gmail, Google Workspace | OAuth2, or app password | App passwords still work for accounts with 2-Step Verification (not with Advanced Protection, and a Workspace admin can disable them). OAuth scope `https://mail.google.com/`, a restricted scope. IMAP `imap.gmail.com:993`, SMTP `smtp.gmail.com:465`. |
| iCloud | App-specific password | Needs two-factor on the Apple Account. `imap.mail.me.com:993`, `smtp.mail.me.com:587`. Username is the full address. |
| Fastmail | App password | The normal password is rejected for IMAP. Fastmail has OAuth, but clients are registered by hand with Fastmail; not worth it yet. `imap.fastmail.com:993`, `smtp.fastmail.com:465`. |
| Yahoo, AOL | App password | Yahoo OAuth for IMAP needs an application and a signed commercial agreement. Not pursued. |
| Proton | Proton Mail Bridge | The user runs Bridge (paid Proton plans only); we connect to it on 127.0.0.1 with the host, ports and password Bridge shows. No Proton-specific code. |
| Any other server | Password | Settings from autodiscovery, or typed by hand. |

### OAuth in Electron

- All of it runs in the main process. The renderer never sees a token or a password; it asks for mail operations over IPC.
- Flow: authorization code with PKCE (S256) and a `state` value, in the **system browser** (`shell.openExternal`), redirecting to a one-shot listener on `http://127.0.0.1:<random port>`. No embedded webview: Google refuses them, and a login page inside our window teaches users to type passwords into apps.
- Written by hand on `fetch` (two endpoints per provider), not with MSAL or Google's SDK: both providers follow the same standard flow, and two SDKs are more code than the flow itself.
- Client IDs live in one provider table in the source (`src/main/providers.ts`): authority URLs, scopes, hosts, client ID. They are public identifiers, not secrets. Google also issues a "client secret" for desktop clients and says itself that it is not confidential; it ships in the same table. Until the owner has registered the apps, read both IDs from `.env.local`.
- XOAUTH2: pass the access token to `imapflow` (`auth: { user, accessToken }`) and `nodemailer` (`auth: { type: 'OAuth2', user, accessToken }`). Refresh it in our own code before it expires, and reconnect IDLE with the new token.
- Storage: only the refresh token (or the app password) is persisted, encrypted with Electron's `safeStorage`, in a file under `userData`. Access tokens stay in memory. No `keytar`: it is an archived native module, and `safeStorage` uses the same OS keyring.
- Linux caveat, and it applies to the owner's Hyprland setup: with no keyring running, `safeStorage` falls back to a hard-coded key. On Hyprland it does so even with gnome-keyring running, until the app passes `--password-store=gnome-libsecret` (measured, see "Step 3a spec"). If `safeStorage.getSelectedStorageBackend()` returns `basic_text`, do not persist anything; keep the credential in memory for the session and tell the user to install and unlock a keyring (gnome-keyring or KWallet).

### Finding server settings

From the address the user types, in this order, stopping at the first hit:

1. The built-in provider table (the rows above, matched by domain).
2. Thunderbird's ISPDB: `https://autoconfig.thunderbird.net/v1.1/<domain>`. Send the domain only, never the address.
3. The domain's own autoconfig: `https://autoconfig.<domain>/mail/config-v1.1.xml`, then `https://<domain>/.well-known/autoconfig/mail/config-v1.1.xml`. HTTPS only.
4. The domain's MX host, looked up again in the provider table and the ISPDB. This is how custom domains hosted at Google or Microsoft are recognised.
5. DNS SRV records (`_imaps._tcp`, `_submissions._tcp`, `_submission._tcp`, RFC 6186 and 8314).
6. Ask for the host and port.

### Account setup in the scene

- First launch: a single sheet lies on the desk, a letter of introduction. The user writes their address on it with the quill. That is the only question asked up front.
- OAuth providers: a line on the sheet says the browser will open so they can sign in with Microsoft or Google, and it opens. The desk waits, candle burning, with a visible way to cancel. On return, the first letters arrive.
- App-password providers: the sheet says in plain words that this provider needs an app password, with a link to the provider's page for making one, and shows one field for it. The field is a real `<input type="password">`, not the handwriting editor.
- Unknown servers: the sheet shows what autodiscovery found and lets the user correct it; with nothing found, it asks for host and port.
- Errors are plain sentences naming the cause and the next step ("Your organisation has not allowed this app. Ask your administrator to approve it."). No in-character riddles: readability beats mood.
- Nothing here is a forced animation. Every wait can be cancelled.

## Build order

1. Prototype: 3D desk, parchment, editor, quill following the caret, lamp flicker. No email code. Goal is to test the feel.
2. Desk scene with clickable objects: seal, letters, candle, coffer, brazier, with hover, keyboard access and stub behaviours. The candle's timer works. See "Step 2 spec".
3. Read the inbox over IMAP, shown as letters. Electron shell added here. In two parts:
   - 3a. Accounts that sign in with a password or app password: Gmail (app password), iCloud, Fastmail, Yahoo, Proton Bridge, any IMAP server. Includes the setup sheet, autodiscovery and `safeStorage`. Needs nothing registered, so the owner can use it at once. See "Step 3a spec". Sound is built in the same step: see "Sound".
   - 3b. OAuth: Microsoft first (Outlook cannot connect any other way), then Google with the same code.
4. Write and send over SMTP with the wax seal, for every account type from step 3.
5. Knock and delivery on new mail (IMAP IDLE), including token refresh on long-lived connections.
6. Batching, sender types, the coffer and brazier acting on real letters, the candle's length setting, end sound and holding back deliveries.

## Open decisions

- How long the candle burns. Step 2 fixes it at 25 minutes. Recommendation: keep one length until the timer has been used for a while, then add a setting only if the owner misses it.
- Whether the lamp's chimney goes back into `lamp.glb`. It is a separate file only so the step 1 code keeps running. Recommendation: fold it in when the final art is commissioned, since the shadow rule in "Lighting" then covers it.
- Source of the final art. Recommendation only, because it is a budget call for the owner: commission one 3D artist for the whole desk once step 2 has fixed the layout, so every model and texture comes from one hand, briefed with the "Asset pipeline" rules and the asset and anchor tables above. The step 2 placeholders are closer to the mood reference than step 1's but are still computed shapes with computed paint: see the gaps listed under "Known gaps in the placeholder art". Until then the procedural placeholders stand in.
- Microsoft app registration. Needed for step 3b. Registering an app in Microsoft Entra is free and takes a Microsoft account; register it for "any organisation and personal accounts", as a public client with the redirect `http://localhost`. Recommendation: the owner registers it under an account they will keep, since the client ID ships in the app.
- Microsoft publisher verification. Without it the consent screen says "unverified", and many work tenants block their users from consenting to such apps. It needs a Microsoft partner account for a verified business. Recommendation: skip it until Microsoft 365 work accounts matter; tell those users to ask their admin for approval.
- Google OAuth verification. `https://mail.google.com/` is a restricted scope. An unverified app is limited to test users the owner lists by hand, with sign-ins that expire after a week (from memory, not rechecked). Public use needs Google's restricted-scope verification: a privacy policy, a home page on a verified domain, a demo video, and a yearly re-verification. Google's text ties the paid CASA security assessment to apps that send mail data to or through a server; Scriptorium keeps everything on the user's machine, so it may be exempt, but Google does not say so outright and no fee is published. Recommendation: for personal use and a small beta, use app passwords and the test-user mode; start verification only when going public, and get Google's written answer on CASA before paying an assessor.
- Yahoo OAuth. It needs a signed commercial agreement with Yahoo. Recommendation: do not pursue; app passwords work.
- Sound by ear. Every effect and the music were made and measured by an agent that cannot listen. Recommendation: the owner listens once before or right after the step 3a build and names what is wrong; each fix is a number or a function in `tools/audio/` and a rebuild. See "What was not judged by ear".
- Whether the quill scratch is on by default. It is on, at -38 LUFS and at most nine a second. Recommendation: keep it on unless the owner finds it tiring in the first evening of use.
- A second piece of music. One 3.5 minute loop repeats 17 times an hour. Recommendation: wait for the owner's ear on the first piece, then add a second in `music.js` and play the two in turn with a pause between them.
- How to reach letters beyond the newest 30. Step 3a shows 30 and says how many the server holds. Recommendation: add "Older letters" paging to the list when the coffer becomes real in step 6, since both need folder views.
