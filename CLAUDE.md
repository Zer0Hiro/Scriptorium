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

Versions in `package.json` (installed, current on npm on 2026-12-13): `three` 0.187.0, `@types/three` 0.187.0, `vite` 8.4.2, `typescript` 7.0.2, `@fontsource/caveat` 5.3.1, `@fontsource/gveret-levin` 5.3.1. Later: `electron` 45.7.0.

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
- Linux caveat, and it applies to the owner's Hyprland setup: with no keyring running, `safeStorage` falls back to a hard-coded key. If `safeStorage.getSelectedStorageBackend()` returns `basic_text`, do not persist anything; keep the credential in memory for the session and tell the user to install and unlock a keyring (gnome-keyring or KWallet).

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
   - 3a. Accounts that sign in with a password or app password: Gmail (app password), iCloud, Fastmail, Yahoo, Proton Bridge, any IMAP server. Includes the setup sheet, autodiscovery and `safeStorage`. Needs nothing registered, so the owner can use it at once.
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
