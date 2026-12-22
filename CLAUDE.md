# Scriptorium: a medieval email app

## Concept

An email client presented as a game-like scene. The user sits at a medieval writing desk lit by an oil lamp and writes emails with a quill on old parchment. When mail arrives, someone knocks on the door and the letter is delivered.

Positioning: a slow, focused email ritual, not a full Gmail replacement. Every animation must be skippable and must never block input.

## Design decisions

- **Name:** Scriptorium (owner's decision). Use it in every user-facing string.
- **Real 3D** (owner's requirement). The desk and everything on it are 3D models under real lights, so the depth of the table is felt: perspective, cast shadows, light falloff, parallax.
- **Platform:** desktop first. The ritual needs a physical keyboard, a soft keyboard would cover half the desk, and the shell is desktop-only. No mobile work until the desktop app is done.
- **View:** close-up of the desk (lamp, inkwell, quill, parchment). Not a full room. The door stays off-screen.
- **Art style: "Rain at the window".** A gouache picture-book desk at night. The lamp gives warm light in brush strokes, shade is violet and never black, and the moon comes through a leaded window on the right with rain running down it. Forms are fat and hand-made, with a thin dark outline. Not pixel art, not photoreal. The owner chose it from three prototypes on 2026-12-22 ("direction a is great"), and `tools/placeholder-art/preview.png` is the picture to match. It replaces the earlier brown desk. `reference/desk-mood.png` (git-ignored, keep it so) was the mood reference of that desk. Copy no object design, composition or texture from it: original assets only.
- **No hands or character.** The quill moves on its own.
- **Parchment is the brightest area,** the lamp's own flame apart. Dark brown ink, handwriting font, large size. Readability beats mood. Ink `#3a2210` must keep a contrast of 5.8 on every part of the text area with the flicker at its lowest. Measured: 7.4 at the dimmest point of the bare page (6.3 before this look), and 6.4 at the worst point under the quill's shadow (5.1 before).
- **Incoming mail:** knock sound plus a light or shadow change, then the letter slides onto the desk.
- **Batched delivery:** a courier arrives a few times a day rather than on every email.
- **Sender types:** important contacts get a distinct messenger; newsletters arrive as leaflets under the door.
- **Objects replace menus:** wax seal = send, chest = archive, fireplace = delete, candle = focus timer. A pile of letters is the inbox.
- **A cup of herb tea stands on the desk, and it can be spilt.** Spilling it over the page throws away the letter being written and leaves a fresh sheet. It never touches mail on the server. See "Step 9 spec".
- **The chest and the fireplace are desk-sized.** The chest is a letter coffer and the fireplace is a small brazier, both on the desk. See "Desk objects" for why.
- **Reading is fast:** one click opens a letter, no forced animation.

## Stack

- Web tech, not a game engine (text input, IME, and RTL are the reason).
- Shell: Electron. Chromium has the dependable `contenteditable`, IME, bidi and multi-language spellcheck (Hunspell, several languages at once) on Linux, where Tauri's WebKitGTK is weakest; and `imapflow`/`nodemailer` run in Electron's main process, where Tauri would need a Node sidecar or a Rust rewrite.
- The shell is added at step 3, when Node is first needed. Steps 1 and 2 run in a Chromium browser from the Vite dev server: same engine, less to build.
- Rendering: three.js with `WebGLRenderer`. It has the glTF loader, point-light shadows and `CSS3DRenderer` this design needs, in one library. Not `WebGPURenderer` yet: WebGL2 is the safe path on Linux integrated GPUs. PixiJS is dropped: nothing is left for a 2D renderer to do, and a second renderer means a second GPU context.
- Tooling: Vite + TypeScript (strict), no UI framework. One page and one scene do not need one.
- Mail: IMAP with IDLE for live arrival and SMTP for sending, for every provider. Node libraries: `imapflow`, `nodemailer`, in Electron's main process. See "Mail and accounts".
- Auth: OAuth2 for Google (step 3b), app passwords elsewhere. Microsoft needs OAuth2 too and is deferred. See "Mail and accounts".
- Spellcheck: `spellcheck="true"` on the editor. In Electron, call `session.setSpellCheckerLanguages(['en-US', 'he', 'ru'])`; in the browser prototype it follows the browser's own language settings.

Versions in `package.json` (installed, current on npm on 2026-12-13): `three` 0.187.0, `@types/three` 0.187.0, `vite` 8.4.2, `typescript` 7.0.2, `@fontsource/caveat` 5.3.1, `@fontsource/gveret-levin` 5.3.1. Installed for step 8 (current on npm on 2026-12-15): `@fontsource/eb-garamond` 5.3.1 and `@fontsource/frank-ruhl-libre` 5.3.1, as dev dependencies. Installed for the interface (current on npm on 2026-12-22): `@fontsource/m-plus-rounded-1c` 5.3.1, as a dev dependency. To install at step 7b (current on npm on 2026-12-15): `electron-builder` 26.18.0, as a dev dependency. To install at step 3a (current on npm on 2026-12-14): `electron` 45.7.0, `imapflow` 2.12.4, `dompurify` 3.5.1, `fast-xml-parser` 5.12.1, `hoodiecrow-imap` 3.3.1, and the current `@types/node`.

## Fonts

No single handwriting font covers all three scripts, so the stack is per script: `font-family: "Caveat", "Gveret Levin", cursive`.

- Caveat (OFL): Latin and Cyrillic, weight 500. Import `@fontsource/caveat/500.css`.
- Gveret Levin (OFL): Hebrew, weight 400. Import `@fontsource/gveret-levin/400.css`. Chosen over Solitreo, whose archaic cursive many Hebrew readers cannot read.
- Both are self-hosted through Fontsource: a desktop app must not fetch fonts from the network. Its `unicode-range` subsets make the per-glyph fallback work.
- M PLUS Rounded 1c (OFL): the app's own words, weights 500, 700 and 800, in Latin, Latin Extended, Cyrillic and Hebrew. `src/style.css` has its own `@font-face` rules for those twelve files, because the package's own CSS brings the Japanese ones too. A letter can never use it: see "The interface".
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

**The look replaces three's shading.** `src/look.glsl` paints every `MeshStandardMaterial`, and `src/look.ts` puts it in place once, before any material compiles, by patching `ShaderLib.physical` (that is what a standard material compiles from; patching `ShaderLib.standard` changes nothing). It replaces everything from `lights_physical_fragment` to `outgoingLight`, so a material keeps its maps, its alpha test and its shadows. If a new three moves one of the lines it looks for, the app fails at boot with that line in the message.

- **Every lit material must be dressed:** `dress(material, surface, extra)` gives it the uniforms the look reads. `src/scene.ts` does it for every loaded file. `clone()` does not carry it, so a cloned material is dressed again. `extra` is the material's own turn at the shader: `src/burn.ts` and `src/stain.ts` use it, and the include lines they replace survive the patch.
- `surface` is `thing`, `page` or `wood`. The page is calm: hardly any brushwork, no rain, weaker moonlight, and only 58% of any shadow on it, so that the quill's shadow never hides a word. Wood takes long strokes.
- **What the look does.** The lamp's light falls in steps, and a brush texture moves the edge of each step. The turn from light to shade is reddish. Metal is four flat paints chosen by what it would mirror, with no environment map. Glaze takes one dab for the lamp and one for the window. A thing less than a hand's width from the flame does not burn out.
- **How a part is painted** is two vertex attributes in the GLB. `_mat` is gloss (0 matt to 1 glaze), metal (0 or 1) and glow (0 none, 0.3 sealing wax and feather, 0.6 candle wax, 1 live coals). `_hull` is the width of the outline, above 0 only on the shell that draws it: the mesh again, turned inside out, in the same mesh and so in the same draw call. The shell folds to a point in the shadow maps. A file with neither attribute reads as matt with no outline.
- **The lamp.** One `PointLight` at its `light` anchor, with shadows: colour `#ffc07c`, intensity 1.95, `decay` 1, no distance limit. Decay 1 rather than the physical 2 because the far side of the parchment must stay readable. Shadows: `PCFShadowMap` (`PCFSoftShadowMap` is deprecated since r186), map size 1024, near 0.01, far 3, `bias` -0.0015, `normalBias` 0.0015, `radius` 6, `shadow.intensity` 0.92. The look takes the first point light for the lamp. three puts the one that casts shadows first, so no other point light may cast one.
- **The moon.** One `DirectionalLight(#8fc4ff, 1)` along `MOON_FROM`, with a 1024 shadow map that is drawn again only on a frame in which something that casts a shadow has moved, come or gone. `src/scene.ts` finds that out by itself. The window's image is computed in `windowLight`: two lancets of diamond panes, 0.105 m to a pane on the desk, with soft thin leads. A finer, darker lattice was prototyped and pulled the eye from the coffer and the candle.
- **The rain** is drops running down the window, seen in the moonlight on the desk: `rainOn`, two layers of lanes, 3 to 9 cm/s, each drop with a wet track. It never falls on the page. It keeps running while the user types, off the page, and slowly on purpose.
- **Time.** `passTime` moves one clock that the rain, the coals and the flames run on. With `prefers-reduced-motion` it is never called, and all three stand still.
- **There is no fill light and no environment map.** Shade is a colour in the look, a violet, warmer on the page. `room-env.png` and its PMREM step are gone.
- **Which meshes cast and receive.** Every mesh casts and receives, except one whose material in the file blends (the lamp chimney, the lens) or is unlit (the two flames). Those do neither, and get shaders of their own at load: `src/glass.ts` draws glass by its edges and one glint, `src/flame.ts` draws a flame with a blue root, an orange body and a pale core that leans and licks. The chimney must not cast: the light is inside it.
- **Contact shadows are painted, not computed.** The desk's texture is dark where each standing object covers it and for about a centimetre round it. It is painted for this layout from `layout.js` by `contact` in `tools/placeholder-art/marks.js`: move an object and the desk must be built again.
- **Tone mapping:** `CustomToneMapping`, exposure 1. The function is `src/grade.glsl`, one soft curve that rolls bright paint off and keeps colours strong. It runs in each lit material's own fragment shader, so it is not a pass. Unlit materials skip it. Page background and clear colour `#0d0a1e`.
- **Vignette:** a `div.vignette` above the quill canvas and below every control, `radial-gradient(ellipse farthest-corner, transparent 60%, rgba(14, 6, 34, 0.6) 100%)`. The text area's far corner is at about 0.6 of the ellipse at 16:9, and nearer at every other shape, so it does not lie on the text. It is the one thing the compositor adds for the look.
- **Glows.** The lamp, candle and embers each have one, all in one mesh and one draw call (`src/glows.ts`): a quad for each, turned to the camera in the vertex shader, additive, with `public/textures/lamp-glow.png`, which is white and takes its colour from the glow. Lamp `#ffc070`, 0.62 m across, opacity 0.5. Each is drawn 0.02 m toward the camera from its anchor and after the chimney glass (`renderOrder` 1), or the flame's near half and the glass would dull it. A glow at opacity 0 has no size. Where this document says "glow sprite", it is a glow in that mesh.
- **Flicker:** every 60 to 140 ms pick a new level in 0.8..1 and ease toward it. Drive light intensity, glow opacity and flame scale (about 6% in Y) from it, and move the light up to 1.5 mm from its anchor so the shadows sway.
- **Three more point lights, none casts shadows.** They are always in the scene, at intensity 0 when unused, so the shader never recompiles.
  - Candle: `PointLight(#ffb870, 0.42, 0.9, 1.4)` (colour, intensity, distance, decay) at the candle's `light` anchor while the candle burns, with its own flicker, plus a glow `#ffc070`, 0.24 m across, opacity 0.5.
  - Hover: `PointLight(#ffd9a0, 0.35, 0.32, 1.5)` over the hovered or focused object. See "Desk objects".
  - Door: `PointLight(#c9dcf4, 2.4, 0.6, 2)` at (-0.7, 0.18, 0.3), beyond the left edge of the frame, while a letter is delivered. It is paler than the moon and comes from the other side, where the moon never falls. Its distance keeps it off the parchment. See "The delivery on the desk" in "Step 5 spec".
- **Brazier: no light.** The look paints the coals from `_mat` glow 1: the heat lies in the gaps between them and wanders. `emissiveIntensity` of `brazier_embers` is how hard they are blown on, 1 at rest. Its glow is `#ff6a24`, 0.22 m across, opacity 0.42.
- **Particles.** Every particle on the desk is a speck in one pool (`src/particles.ts`): 512 points, one unlit material, one draw call, always in the scene. A speck's flight is worked out in the vertex shader from where and when it was born, so the page writes it once. Blending is premultiplied, so specks that add light (`glow`, `glint`, `flame`) and specks that cover (`smoke`, `flake`) share the call. No speck is drawn over the text area: the shader finds the desk point each one is seen against and fades it out there. The falloff of a `glow` is steep, because the screen's own curve lifts what is faint and showed each speck as a disc with an edge. Glows stay quads: a point cannot be large enough on every GPU.

## Text on the parchment

- The editor is a real `contenteditable` DOM element, laid on the parchment with three's `CSS3DRenderer`: a `CSS3DObject` given the world position and quaternion of the parchment's `text_area` node. It gets the same perspective as the scene and follows the parallax for free. Caret, selection, IME, spellcheck and undo are the browser's own.
- **Plain text only: `contenteditable="plaintext-only"`.** A letter carries no fonts, colours or sizes from elsewhere. The browser then strips formatting from paste, drag-and-drop and formatting shortcuts itself, with native undo. Rejected: `contenteditable="true"` with a `paste` handler calling `execCommand('insertText')`, which is a deprecated API and needs a separate patch for every way rich content can get in (paste, drop, Ctrl+B).
- Consequence: the whole letter is one text node with `\n` between lines (`white-space: pre-wrap`), not a `<div>` and `<br>` per line. The letter's text is the editor's `textContent`.
- Rejected: rendering text into a texture (loses everything native), and a flat overlay merely aligned to the page (breaks as soon as the camera moves, and denies the 3D).
- Scale: 1 CSS px = 0.00025 m (`object.scale.setScalar(0.00025)`). The element is 1080 x 1440 CSS px, which is the 0.27 x 0.36 m text area. Authoring it larger than it appears means Chromium only ever scales the text down. Font size 80 px (0.02 m on the page, about 37 px tall on a 1080p screen), line height 1.4, ink `#3a2210`. The editor scrolls vertically inside its box, scrollbar hidden.
- **Layer order, back to front:** the WebGL canvas, the CSS3D layer, then a 2D canvas for the quill (`pointer-events: none`), then the vignette (see "Lighting"). The text must be above the parchment and the quill above the text.
- **Getting the quill on top with one WebGL context.** Each frame: render the quill alone on a transparent background (quill on layer 1, `camera.layers.set(1)`, `scene.background = null`, clear alpha 0), `drawImage` the WebGL canvas onto the 2D canvas, then render the whole scene (layer 0, quill included) normally. Lights need `layers.enableAll()`. Set `shadowMap.autoUpdate = false` for the quill pass, so it reuses the shadow map, and `needsUpdate = true` before the full pass. The quill under the text is hidden by its copy above it. Add a depth-only copy of the inkwell (`colorWrite: false`) to layer 1 so the pot hides the nib when it dips.
- The ink is not lit by the lamp: it stays its CSS colour while the page under it brightens and darkens. Not noticeable on dark ink.

## Asset pipeline

- **Format:** glTF binary, one `.glb` per object, textures embedded. `public/models/<object>.glb`, kebab-case. Loose textures that are not part of a model go in `public/textures/`.
- **Materials:** a file says what is a texture and what is paint, and the look does the rest (see "Lighting"). It uses base colour (sRGB), a metalness texture where brass is inlaid in one mesh (the books), vertex colours, and the attributes `_mat` and `_hull`. Leave roughness at 0.6 or above: below that a surface reads as glazed. Unlit (`KHR_materials_unlit`) for the flames only. No Draco, meshopt or KTX2 until file size is a real problem.
- **Scale and axes:** real-world metres, Y up, +Z toward the viewer. An object must be the right size without the app scaling it.
- **Origin:** where the object rests on the desk (centre of its base, y = 0), so placing it is a position on the desk plane. The quill is the exception: its origin is the nib tip.
- **Anchors:** empty nodes inside the file mark the points the app needs (`light`, `dip`, `text_area`). The app looks them up by name and hard-codes no offsets, so an artist can reshape an object and move its anchor with it.
- **Naming:** root node = object name (the file name in snake_case). Meshes `<object>_<part>`, materials `<object>_<material>`, anchors as plain lowercase names. All snake_case. The lamp's flame mesh is plain `flame`, from step 1.
- **Moving parts** are their own nodes with the pivot where the motion needs it (`seal_stamp`, `coffer_lid`, `candle_wax`, `candle_top`). Everything that never moves is merged into one mesh per material, coloured by vertex colour (`COLOR_0`), to save draw calls. `merge` in `lib.js` does it and adds the outline.
- **Cut-out edges** use `alphaMode: MASK` (three's `alphaTest` 0.5) with the outline in the base colour's alpha: parchment, quill vane, mat, papers. Their shadows follow the cut.
- **Budget per asset:** see "Performance budget".
- **Placeholders (now):** built procedurally in `tools/placeholder-art/` (three.js geometry, canvas-painted textures, seeded, original): `lib.js` (noise, brush strokes, forms, outlines), `models.js` (writing set), `props.js` (interactive objects), `clutter.js`, `paint.js` (the palette and every texture), `marks.js` (vines, hare, snail, stars, torn edges, contact shade), `layout.js` (positions). `npm run art` rebuilds every file and renders `preview.png` (the desk at rest), `preview-active.png` (every interactive object active, the seal hovered), `preview-knock.png` (the door light at its peak and a letter on its way in), `preview-sorts.png` (letters, leaflets and a ribboned letter in the pile), `preview-keep.png` (a letter in the open coffer and one leaning on the brazier) and `preview-spill.png` (the cup on its side and the tea over the page). Each run prints draw calls, triangles, texture memory and how close each interactive object comes to the frame edge. It needs `chromium` on PATH (or `CHROMIUM=/path`).
  - **The preview draws with the app's own code.** `preview.html` imports `src/scene.ts`, `src/quill.ts` and `src/stain.ts` through `app-source.mjs`, which strips the types as it serves them. It holds no light and no shader of its own, so it cannot drift from the app. `tools/html-samples/generate.mjs` uses the same page.
  - `node tools/placeholder-art/generate.mjs --only=lamp,desk` rebuilds a subset. `--no-build` only renders. `--shot=name:query:WxH` renders `preview-name.png` with a preview query. The queries are listed at the head of `preview.html`: `bare`, `ltr`, `state=hover`, `cam=1,-1`, `li=`, `candle=`, `door=2.4`, `arrive=0.45`, `t=` (seconds of rain), `pile=lflfr`, `keep`, `burn`, `spill=0.5` and `vig=0`.
  - `--gpu --shot=bench:bench=200` times 200 whole frames on the machine's real GPU.
- **Final art (later):** modelled in Blender, exported under the same file names with the same origin, axes, anchor names and rough size. Then replacing the file is the whole swap. Blender sources go in `art-src/`, outside `public/`. When the final files land, delete `tools/placeholder-art/`.

### Assets

Writing set:

| File | Size (m) | Origin (pivot) | Contents |
|---|---|---|---|
| `desk.glb` | top spans x -0.85..0.85, z -0.38..0.47; 0.05 thick | on the top surface, under the parchment centre | `desk_top`: five chamfered boards of uneven depth and height with 2.4 mm gaps, one mesh. One texture, 2048x1280: planks, knots, pegs, ink blots, tally marks, drops of wax, and the contact shade of this layout (see "Lighting"). It covers x -0.68..0.68 and repeats beyond. |
| `parchment.glb` | 0.34 x 0.44 sheet, top edge toward -Z | centre of the sheet, on the desk | `parchment_sheet`: torn outline cut by alpha, edges that lift between the weights, the far right corner rolled up. In the margins, and never inside the text area, a painted vine, stars, a crescent, a snail and a hare who reads. The edge is whole where the wax is pressed. Double-sided. Anchors `text_area`, `seal_spot`. |
| `paperweights.glb` | three weights, each under 0.034 across, 0.024 tall | the parchment's origin | `paperweights_brass`: a fluted drum with a knob, a snail out of a margin and an acorn, on three corners of the sheet. Place it where the parchment is. |
| `lamp.glb` | foot radius 0.048, 0.168 to the wick tip | centre of the foot, on the desk | `lamp_metal`: a brass foot fluted in twelve round lobes, a teal glazed font, a crown of leaves round the burner, a knob and a ring handle. Child mesh `flame`. Anchor `light`. |
| `lamp-chimney.glb` | radius 0.026, spans y 0.146..0.257 | the lamp's origin | `lamp_chimney_glass`: the glass chimney, blended, double-sided. Its own file because step 1's loader makes every mesh cast a shadow, and a chimney that casts one blacks out the scene. Place it where the lamp is. |
| `inkwell.glb` | radius 0.045, 0.0635 tall | centre of the base, on the desk | A round pot in blue glaze with a brass lip, hollow: `inkwell_pot` (mouth 0.033 across inside), `inkwell_ink`. Anchor `dip`. |
| `quill.glb` | 0.30 long | **the nib tip** | Shaft runs up +Y. The vane lies in the XY plane, broad side toward +X, faces along +Z and -Z. `quill_shaft` (with the nib), `quill_vane` (double-sided, outline cut by alpha). |

Interactive objects:

| File | Size (m) | Origin (pivot) | Contents |
|---|---|---|---|
| `seal.glb` | 0.11 x 0.06 footprint, stamp 0.075 tall | centre of the footprint, on the desk | `seal_stamp`: brass matrix on a red fluted handle, the part that moves; its own origin is the centre of its face. `seal_rest`: wooden block, wax sticks and drips. |
| `seal-impression.glb` | radius 0.015, 0.003 thick | centre of its underside | `seal_impression_wax`: the pressed disc of red wax with a quill in it. The app puts it on the parchment's `seal_spot`. |
| `coffer.glb` | 0.15 x 0.095, 0.088 tall closed | centre of the base, on the desk; front faces +Z | `coffer_body` (open box, painted green with brass straps and a crescent lock, two kept letters inside), `coffer_lid` (arched). The lid's origin is the hinge line at the back: `rotation.x = -angle` opens it. The back carries no straps: no camera sees it. |
| `brazier.glb` | radius 0.056 (0.072 with handles), 0.052 tall | centre, on the desk | `brazier_bowl` (iron with brass rivets and handles), `brazier_embers` (glow 1 in `_mat`; raise `emissiveIntensity` to flare). Anchor `embers`. |
| `candle.glb` | pan radius 0.047, 0.13 to the flame tip | centre of the pan, on the desk | `candle_holder`; `candle_wax` (origin at its own base, `userData.height` 0.088); group `candle_top` holding `candle_flame` and anchor `light`. The wick is part of `candle_wax` from step 9, to save a draw call. |
| `cup.glb` | belly radius 0.032, 0.0605 tall | centre of the foot, on the desk | A handleless stoneware beaker with a painted band of leaves over a bare clay foot. Group `cup_vessel` holds `cup_body`, `cup_tea` (the surface of the tea and two leaves on it, 0.05 up) and anchor `steam`. The group's origin is the point of the belly's rim that the cup rolls over: `rotation.x = angle` tips it toward its own +Z, and 90 degrees lays it on its side. Anchor `spill` on the root. See "Step 9 spec". |
| `letter.glb` | 0.115 x 0.078, 0.004 thick | centre of its underside | `letter_paper`: one folded letter, its wax pressed with a star. The app clones it for the pile. No back: nobody sees one. |
| `letter-ribboned.glb` | as `letter.glb` | centre of its underside | `letter_ribboned_paper`: the same letter tied crosswise with a teal silk ribbon under its seal, two loose ends hanging from it. An important sender's letter. It takes a letter's place in the pile. See "Step 6b spec". |
| `leaflet.glb` | 0.075 x 0.11, 0.002 thick | centre of its underside; top of the print toward -Z | `leaflet_sheet`: a printed handbill in two inks with a heading, a woodcut of a hare under the moon, columns of print and one fold across the middle. No seal. A newsletter. See "Step 6b spec". |

Clutter (never interactive):

| File | Size (m) | Origin | Contents |
|---|---|---|---|
| `books.glb` | 0.24 x 0.17, 0.07 tall | centre of the lower book, on the desk | `books_stack`: two leather books in red and teal with gilt covers and brass corners and clasps. |
| `scroll.glb` | 0.19 long, 0.036 tall | centre, on the desk | `scroll_roll`: a rolled sheet tied with a faded ribbon, lying along X. |
| `keys.glb` | 0.11 across | centre of the ring, on the desk | `keys_iron`: a brass key and an iron one with heart-shaped bows on a ring. |
| `mat.glb` | 0.28 x 0.36 | centre, on the desk | `mat_weave`: a woven rug with a sun and moon, fringe cut by alpha. The letters lie on it. |
| `papers.glb` | 0.20 x 0.26 | centre of the lower leaf | `papers_leaves`: a star chart in blue and a page of illegible notes. |
| `snuffer.glb` | 0.11 long | under the cone | `snuffer_brass`: candle snuffer on its side. |
| `lens.glb` | glass radius 0.028, handle to x 0.10 | under the centre of the glass | `lens_frame`, `lens_glass` (blended). |

Loose textures: `public/textures/lamp-glow.png` (256x256, the falloff of every glow, white with alpha) and `public/textures/brush.png` (512x512, the marks the look paints with: red is one value a stroke, green the bristles, blue broad strokes; it tiles and is not sRGB).

The app icon: `build/icons/16x16.png` to `1024x1024.png`, eight sizes, 1.1 MB, drawn by `tools/icon/` (`npm run icon`). It is not in `public/`: the page never loads it, and `electron-builder` puts it in the packages. See "The icon" in "Step 7b spec".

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
| `steam` | cup (inside `cup_vessel`) | (0, 0.05, 0) from the cup's axis | Centre of the tea's surface: where the steam rises. |
| `spill` | cup | (0, 0, 0.092) | The point on the desk under the mouth of the cup when it lies on its side: where the tea starts to run. |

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
| cup | (0.212, 0, -0.215) | -90 |
| letters (group of `letter` clones) | (-0.315, 0.004, 0.155) | per letter |
| mat | (-0.365, 0, 0.205) | 7 |
| books | (-0.05, 0, -0.335) | 4 |
| scroll | (0.155, 0, -0.295) | 22 |
| keys | (-0.228, 0, 0.03) | -62 |
| snuffer | (0.425, 0, -0.07) | 100 |
| papers | (0.45, 0, 0.27) | -17 |
| lens | (0.385, 0.004, 0.232) | -35 |

Letter k of the pile (k = 0 at the bottom) lies at the group's origin plus (dx, k * 0.0042, dz), turned rotY: (0, 0, 12), (0.012, -0.008, -9), (-0.006, 0.006, 24), (0.008, 0.01, -3), (-0.01, -0.004, 15). Show five at most. From step 6b each place takes `letter.glb`, `letter-ribboned.glb` or `leaflet.glb`, by what the letter is.

Why things stand where they do:

- **What the frame shows.** At 16:9 the camera sees the desk plane from z -0.369 (half-width 0.568) to z 0.258 (half-width 0.397). A narrower window keeps the width and adds depth. A tall object leans outward in the frame, so it must stand further in than its base suggests. `npm run art` prints `reach` per interactive object: the furthest any of its vertices gets toward the frame edge (1 = on it) over the whole parallax range at 16:9 and 4:3. Keep every one under 0.97. Now: seal 0.957, letters 0.956 with five in the pile, candle 0.887, coffer 0.930 with the lid open, brazier 0.961, cup 0.895 standing and 0.852 lying.
- **The inkwell moved** from (0.26, -0.04) to the far right corner. A quill resting in the inkwell leans away from the camera, and the quill is drawn over everything. At the old place its feather lay across the whole upper right of the desk and hid whatever stood there. In the corner the feather runs out of the frame. The quill's travel to the ink is longer, which costs nothing: its easing does not depend on distance.
- **Right of the page, the writer's tools:** inkwell, coffer, candle, seal, far to near. **Left, the mail:** the brazier beyond the lamp, the letters on the mat in front of it. The brazier is the one destructive object and stands alone in the far left corner, as far from the coffer as the desk allows, so a slip of the hand cannot burn what was meant to be kept.
- The lamp's font is narrow and its burner sits tight under the flame on purpose: anything wider or higher there throws its shadow across the parchment.
- **The cup stands beyond the page's far right corner,** between the scroll and the inkwell, and falls toward -X, along the top margin of the page. Left of the page the lamp throws its shadow across the text. In the right column it leans out of the frame (reach over 0.97). Straight above the page, falling toward the viewer, it would lie on the To line. Where it is, the cup on its side rests over the margin and the corner weight, and the tea runs from there down across the page.
- The top edge of the frame cuts the books and the scroll. That is wanted: the desk goes on beyond the view.

## Desk objects

Five objects on the desk do what a mail client's toolbar does. A sixth, the cup of step 9, does what no toolbar does: it throws away the letter being written. Everything else on the desk is clutter and does nothing.

| Id | Object | Stands for | Model |
|---|---|---|---|
| `seal` | seal matrix beside its wax | send | `seal.glb`, `seal-impression.glb` |
| `letters` | pile of sealed letters on the mat | inbox | clones of `letter.glb` in a group named `letters` |
| `candle` | tallow candle in a chamberstick | focus timer | `candle.glb` |
| `coffer` | iron-strapped letter coffer | archive (the chest) | `coffer.glb` |
| `brazier` | iron fire-pan of coals | delete (the fireplace) | `brazier.glb` |
| `cup` | stoneware beaker of herb tea | throw away the letter being written (step 9) | `cup.glb` |

### Why a coffer and a brazier, and no camera move

The view is the desk and nothing else, and a room-sized chest or hearth cannot be in it. Three ways out were weighed.

- **A camera move to the room** (glance up to the hearth, down to a chest). Rejected. Archive and delete are the two most frequent things done to a letter, and each would cost a camera trip there and back. The trip moves the page the user is reading, which "World and camera" forbids. The controls would be off-screen exactly when they are needed, a hidden menu by another name. It also needs a room modelled and lit: a second scene inside the same budget.
- **At the edge of the frame** (a glow from the side for the fire, a lid poking in for the chest). Rejected. A glow is not a thing one can aim at, and keyboard focus has nothing to land on. Hyprland tiles the window to any shape, and an object pinned to the frame edge is the first thing a narrow window cuts.
- **Desk-sized stand-ins.** Chosen. Both are things a writing desk really had: a coffer for letters worth keeping, and a small pan of coals for softening sealing wax. Every action is one click away, in view, with no travel. The ritual stays slow where it should be slow, in the writing, and never in reaching for a control. The fireplace is somewhere in the same dark room as the door.

The inbox is a pile of letters on the desk, left of the page, on the mat. Step 3 needs the place, and the final-art brief needs the layout fixed now. In step 2 it holds three demo letters.

### Interaction model

**Hot.** An object is hot while the pointer is over it or its button has keyboard focus. Hover and focus look the same:

- The object rises 4 mm (eased, about 120 ms).
- The hover light comes up over it (see "Lighting"): placed at the top centre of the object's bounding box, 0.06 m higher and 0.03 m toward the viewer, intensity eased 0 to 0.35 over about 150 ms. It lights the object and a hand's width of desk around it. Prototyped in the preview (`state=hover`); an additive halo on the desk was tried first and was too faint to see.
- The cursor becomes `pointer`.
- A tag hangs from the object on a string: its name and what it does. See "The interface".

**Motes** (`src/motes.ts`). The lamp always has a few warm specks going up its chimney from the flame (2.5 a second) and dust turning in its light (1.5 a second). From step 9 a few faint curls of steam rise from the cup while there is tea in it (3 a second). A hot object gives off something of its own, a small burst and then a drift: red and gold glints at the seal, more steam and a glint on the glaze at the cup, dust off the letters and the coffer, sparks from the brazier, a smoke wisp and a spark or two from a lit candle, gold glints on an unlit one. With `prefers-reduced-motion` no speck is emitted anywhere.

**Picking.** One `Raycaster` against the five objects' meshes, never against clutter. Walk up from the hit mesh to the root that is in the registry. Listen for `pointermove` on `window`, keep only the last position, and cast at most once a frame, and only if the pointer or the camera moved. A pointer event whose target is inside `#editor` means no object is hot: the page wins. The quill is drawn on a canvas above everything with `pointer-events: none` and never blocks a pick.

**Click.** Activate on `pointerup` if the same object was hot at `pointerdown`. Call `preventDefault()` on a `pointerdown` over an object, so the editor keeps focus and its selection: the user lights the candle and goes on typing.

**Keyboard and assistive technology.** Each object has a real `<button>` in the DOM. That is what makes it focusable, announced and operable without a pointer.

- The buttons live in `<div id="desk" role="group" aria-label="Desk">` after the editor, in this order, which is the Tab order: seal, letters, candle, coffer, brazier. Most used first, the destructive one last. From step 9 the cup stands between the coffer and the brazier: the two that destroy come last, and the brazier, which alone changes the server, last of all.
- A button's text is the object's label, so the visible label and the accessible name are the same. The candle button carries `aria-pressed`.
- Each frame in which the camera or the object moved, set the button's box to the object's projected screen bounds (its eight bounding-box corners). Screen magnifiers and focus-following tools then find it where the object is.
- The buttons are transparent, with `pointer-events: none`: the pointer goes through to the canvas and is picked by the raycaster. `:focus-visible` draws a cream ring between two ink ones. The label is shown when the button has `:focus-visible` or the class `hot`.
- Enter and Space activate, the browser's own button behaviour. Escape on a button returns focus to the editor. Ctrl+Enter in the editor activates the seal. Tab from the editor must reach the seal: check that Chromium's `plaintext-only` editor lets Tab out, and if it inserts a tab instead, handle Tab in `keydown`.
- After a keyboard activation, focus stays on the button.
- One `<p id="status" role="status" aria-live="polite">` shows the result of every activation as a sentence, on a slip under the page. It fades after 4 s; the text stays in the DOM until the next message.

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
| brazier | "Brazier: burn a letter" | The coals flare: `emissiveIntensity` 1 to 2.5 in 120 ms and back over 800 ms, glow sprite to 0.32 m and opacity 0.67 with it. | "Nothing to burn yet." |

The candle is the one object that works for real in step 2, because it needs no mail.

- While lit, once a second: `scale.y` of `candle_wax` = 0.15 + 0.85 x (time left / 25 min), then `candle_top.position.y = candle_wax.position.y + (height - 0.003) * scale.y`, with `height` from `candle_wax.userData`. Move the candle light and glow to the `light` anchor's new world position.
- Time comes from the clock (`Date.now()`), not from frame counts. The render loop stops while the window is hidden; the end of the timer is a `setTimeout`, so it fires anyway.
- When it runs out: flame, light and glow off, status "The candle has burned down."
- Idle, the coals breathe: `emissiveIntensity` wanders within 8% of 1 over a few seconds.
- Later steps add the length setting, a sound at the end, and holding back deliveries while it burns.

### Known gaps in the placeholder art

A final artist should close these; the builder should not try.

- Every form is a lathe, a box or a bent sheet, with a slow wobble over it. Nothing is sculpted: no dents, no sag, no hand-made asymmetry.
- Strokes and outlines are computed. A stroke never follows a form the way a painter's would, and an outline breaks where two parts of a mesh pass through each other, at the foot of the candle's socket for example.
- The brass has hard patches of paint that slide as the camera sways. That is the look, and it is strongest on the lamp's foot.
- The pressed wax and the small rivets have few faces, and show them up close.
- The contact shadows are blurred footprints, a rectangle or an ellipse for each object. They do not follow a foot's real outline, and the cup's stays where the cup stood when it is spilt.
- The desk is sparse: seven clutter objects, none overlapping the page.
- Tall objects near the frame edge lean outward (the candle most). That is the 57 degree lens, not the models.

## The interface

Everything the user presses that is not a 3D object. The owner chose this design, "Tied tags", on 2026-12-22 from three. Where a step's section says how a control behaves, it still holds. Where it says how one looks or where it is, this section wins.

- **The idea.** A control on the desk is a tag of kraft paper with an ink edge, tied or tucked to what it belongs to. A control on the parchment is ink on the page. Three colours: kraft `#dca964`, ink `#33182b`, and teal `#1d5f63` for the one thing to do next. The colours are variables at the head of `src/page.css`.
- **Type.** M PLUS Rounded 1c for everything the app says: see "Fonts". What a person wrote stays in the hand, and a printed letter stays in its book face.
- **Files.** `src/page.css` is what lies on the parchment, `src/controls.css` what lies on the desk. `src/icons.ts` holds the drawn icons as constant markup. `src/parts.ts` makes buttons, key caps, tabs and cards. `src/slips.ts` holds the status line and the waits. `src/around.ts` places everything that follows the sheet or the wax, each frame.
- **Reading tabs** (`#reading`). Tucked under the sheet's left edge and following its slant, in three groups. "Back to writing" (Esc). "Newer" (K), the counter, "Older" (J), "All letters" (L). "Reply" (R), "Reply to all" (A), "Forward" (F). Then "Plain words" or "As printed" (V), "Important sender" (I, red while on) and "Put back" (P). Each has an icon and its key. A list shows only "Back to writing". In a small window the keys are not drawn. The tabs start 24 px under the text area's top, clear of the seal of a letter that waits at the brazier.
- **The page's foot is never a cut line.** The text area ends just above the weights and the vine. `src/foot.ts` hides the row or the line that the foot of a list or a letter would cut in half, with a `clip-path`. Something taller than 170 page px, a picture for example, still runs off the foot. The draft's body is a whole number of lines tall, in CSS alone, because its `clip-path` belongs to the ink. A press in the strip under it goes to the body.
- **Hanging tags.** The label of a hot or focused object hangs from it on a string over bare wood: the name in bold, then what a press does. `HANG` in `src/desk.ts` says where each is tied. The button's `aria-label` is the whole label.
- **The status slip** (`#status`) lies under the page and is still the one live region.
- **A slip for each wait** (`.slip.wait`, `data-wait` is `seal`, `held` or `cup`). It says what happened, what comes next, and has one teal button with its key: "Take it back", or "Take it out" for the coffer. The seal's also shows the recipients as Scriptorium read them. Slips stand side by side. One that has no room goes above the corner tags. None covers the warm wax, which is the countdown.
- **Corner tags** (`#corner`): "Unsent" with its count, the account, "Settings", "Sound". Each opens a card, and one card is open at a time. Escape, the cross or a press outside closes it.
- **The settings card** is a strip along the foot of the window, left of the corner tags, in a window at least 1580 px wide, or 1400 px at 3:2 and narrower. So the candle can be seen while its length is chosen. In a smaller window it is a card over the corner, and it covers the seal and the candle while it is open.
- **The address card** (`#recipients`) stands left of the To or Cc line that has focus: the suggestions, then "Read as:" and what was read. It never covers the letter.
- **The list** is grouped by day: Today, Yesterday, This week, Last week, then months (`src/days.ts`). An icon says what each letter is: sealed, ribboned, leaflet or opened. An unread letter has a shut icon and a bold name, and its `aria-label` starts with "Unread". Colour is never the only sign.
- **File names** go through `src/names.ts` everywhere. The ending is an element of its own, always last and on the right, whatever script the name is in, and it is never cut. In a sentence the same is done with isolate characters. Left to the bidi rules, `הזמנה.pdf` drew as "pdf" first, and the user could not see what the file is.
- **Sizes.** Small window means under 1200 px wide or under 700 px high. `--hit` is 24 screen px measured on the page, and every small link takes presses over that height. At 960 x 600 the heading's lines are closer together than that, and "Cc" and the chips' crosses get 17 to 20 px.
- **Contrast** is 4.5 to 1 or better for every word of the app, measured on the rendered page at 1920 x 1080.
- **A letter cannot dress up as the app.** The sanitiser keeps no class, id, `data-` attribute, `font-family`, `svg` or `button`, so a sender reaches neither the typeface nor an icon nor a rule in these two files.
- **The printed layer's filter.** `.text-layer.printing` has `filter: brightness(1)`. It changes no pixel. Without it Chromium cut the right edge off a printed letter in a window under about 1010 px wide.

## Quill mechanics

1. The parchment holds a real `contenteditable` element with the native caret hidden (`caret-color: transparent`).
2. On each `input` event, read the caret rectangle from the collapsed selection range (`getClientRects()[0]`), in screen pixels.
3. Map it to the page: cast a ray from the camera through the centre of that rectangle, intersect the `text_area` plane, then move 0.28 of a line height down the page (world +Z) to the baseline. That point is the nib target. Use the rectangle's centre, not a corner: under perspective the rectangle is the bounding box of a slanted caret, and only its centre is exact.
4. The quill's origin is the nib tip. It eases toward the target each frame (factor about 0.25). It never jumps. When writing, the nib touches the page (target y is the plane).
5. Pose: the shaft leans 45 degrees off vertical, away from what was just written and slightly away from the viewer: shaft direction `normalize(0.64, 0.71, -0.29)` for LTR, X negated for RTL (Hebrew), eased so mirroring is a smooth swing. Leaning it toward the viewer would be truer to a held pen but shows it end-on. Spin it about the shaft so the vane faces the camera: basis Y = shaft, Z = the direction to the camera with its shaft component removed, X = Y cross Z.
6. Each keystroke adds a small random tilt (a few degrees) and a slight bob (the nib lifts 2 to 3 mm and settles).
7. Each new character is written on by the nib. It does not fade in. For 90 ms a veil lies over the character and draws back the way the text runs: left to right, or right to left for a Hebrew or Arabic character. The ink so appears under the nib as it crosses the character.
   - **Pace.** The veil moves as the nib does on its way to the new caret: `written(age)` in `src/ink.ts`, from the quill's own follow factor (`QUILL_FOLLOW` 0.25 in `src/ease.ts`), scaled to reach 1 at 90 ms. It is fastest first.
   - **Shape.** A strip of the character's line. Its edge at the nib leans right by 0.25 em, the slant of the hand, whichever way the text runs. Its far side is upright, 0.1 em past the character, for a glyph that overhangs. It starts 0.04 em before the character. It never reaches further than that on either side, so it does not hide what is already written, also when a character is typed in the middle of a line.
   - **How.** The veil is a hole in the field's `clip-path`: `polygon(evenodd, ...)`, the whole field with the strip cut out, set through the CSSOM on the field's own element and removed when the stroke ends. The glyph under it is the browser's own. Nothing inside the `contenteditable` is touched: script-made DOM edits there break native undo and IME composition and split words for spellcheck.
   - **One at a time.** Only the newest run is veiled. The next `input` of any kind puts the one before on the page at once. So fast typing and a held key never hide text, and at most one character is ever out of sight, for 90 ms.
   - **What is not a stroke.** Text an input method is composing (`insertCompositionText`), pasted text, undo, and a run that is not one piece of one line are on the page at once. With `prefers-reduced-motion` there is no veil at all.
   - **Rejected, each prototyped on the real desk.** The CSS Custom Highlight API, which step 1 used for a 150 ms fade: it cannot clip a glyph, and Chromium paints a highlighted range clipped to its own box, so tall letters and overhangs were cut while the fade ran ("Hello" read "Heııo"). A wet, darker ink that dries over half a second needs the same highlights, for longer. A CSS `mask` with a soft edge: the same sweep, and measured about 2 ms a frame slower than the highlight fade on a loaded machine, because the mask is rastered again each frame. A copy of the glyph in an overlay, with the real one hidden: a second shaping of the text that must line up with the first, and it needs a highlight to hide the real glyph.
8. After about 2 s idle, the quill glides back to the inkwell and rests with its nib at `dip`. Every 40 or so characters it does a quick dip, skipped if keys are still arriving.
9. Travel: the nib rises with its horizontal distance from the target (`min(0.08, 1.5 * distance)` above the target height), so it arcs over the inkwell rim and comes down into the mouth from above. At the inkwell the lean eases to 20 degrees, or the shaft cuts through the pot.
10. The shadow is real: the lamp's shadow map. It meets the nib on the page and stretches away from the lamp, and it lengthens as the quill lifts. No shadow sprite.

## Text requirements

Must work correctly with Hebrew, Russian, and English: typing, paste, selection, spellcheck, and RTL.

## Performance budget

Target: 60 fps at 1920x1080 on an integrated GPU (Intel UHD / Iris Xe class), in Chromium on Linux.

- Whole scene under 60k triangles and 40 draw calls in the main pass. Measured in the running app (`renderer.info`, a second render with no shadow map asked for): 33 calls and 53.2k triangles at rest with three letters. **The fullest desk is 38 calls and 57.5k triangles:** five mixed letters on the pile, the candle lit, the seal pressed, a letter carried or burning, and the particles on. About a third of the triangles are outlines. Room for more is in the small parts: `plain` in `lib.js` takes a part's outline away. The next saving in calls is the letters as one `InstancedMesh`.
- The lamp's shadow pass adds 56 calls and 123k triangles a frame at rest. On a frame in which something moves, the moon's map is drawn too: a whole frame with a letter on its way is 134 calls and 247k triangles.
- New ink costs nothing that could be measured. Whole-frame interval while 20 characters a second are typed into the body, frame-rate cap off, 1920x1080 on the Arc 140V, six runs a side in turn: 3.6 ms median (3.4 to 3.8) with step 1's highlight fade and 3.5 ms (3.3 to 3.5) with the veil. The 95th percentile is 8.2 ms and 8.5 ms, inside each other's range. The `input` handler takes 0.6 ms where it took 0.2 ms: it reads the run's rectangle and the field's computed style once a key. What bounds the frame is the app's own WebGL frame, not the text layer.
- Frame time, 200 whole frames drawn one after another in the running app and each finished with `gl.finish()` and a read of one pixel, at 1920x1080 on an Intel Arc 140V (Lunar Lake, Mesa, ANGLE on Vulkan), five or six runs in each of five launches, the old desk and the new in turn, load about 2. Desk of 0.9.1: 4.7 to 5.4 ms median. This desk: 4.7 to 5.8 ms at rest and 4.9 to 6.0 ms with an object moving in every frame, so that the moon's map is redrawn. No difference was resolved. The Arc 140V is faster than the Iris Xe and UHD chips the target names. Nothing here was measured on those, and this look does more work in each pixel than the last one did.
- Two shadow maps: the lamp's cube, which costs six passes over the scene in every frame, and the moon's, only when something moves. Both are 1024. Drop them to 512 if frame time slips, the lamp's first.
- No post-processing passes: no depth of field, bloom or SSAO. The outlines are in the meshes, the glows are quads, the grade is inside the tone mapping and the contact shadows are a texture, so none is a pass.
- Textures at most 2048 px on a side, under 64 MB on the GPU in total. Per asset: desk and parchment up to 2048, props up to 1024. Now 37 MB (12 textures, RGBA8 with mipmaps) with a ribboned letter and a leaflet on the pile. The models and textures are 8.2 MB on disk.
- Pixel ratio capped: `renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))`.
- Render loop on `requestAnimationFrame`; stop it while the window is hidden.
- Pictures in a letter are baked once, off the main thread, into plates of at most 1060 x 1300 px. The 3D layer never holds an original photograph and never runs a CSS filter. See "Step 3c spec".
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
- **Format: Ogg Opus, 48 kHz, for everything.** Chromium decodes it without a plugin, and `decodeAudioData` drops the encoder's padding, so a decoded file has exactly the samples that went in (checked for all 27 files, in ffmpeg and in Chromium). That exact length is what makes the music loop. MP3 pads both ends and cannot loop cleanly. WAV would make the music 82 MB. Effects are mono at 64 kbit/s, the music is stereo at 80 kbit/s, both variable bitrate.
- **Layout:** `public/audio/sfx/<name>.ogg` and `public/audio/music/<name>.ogg`, kebab-case. All of it is 3.0 MB on disk: the music 2.7 MB, the 29 effects 0.3 MB (312 kB).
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
| `door.ogg` | 1.90 | 14.3 | -29.0 | -9.1 | The same door opens a hand's width: the latch lifts, then the hinge gives a slow, low creak. In the knock's room. For step 5. |
| `knock-ring.ogg` | 2.10 | 15.0 | -22.0 | -6.0 | The messenger: two strokes of the iron ring on the same door, 0.36 s apart. The wood answers low and the ring sings over it at 612, 1466 and 2381 Hz. For step 6b. |
| `leaflet.ogg` | 1.80 | 12.1 | -30.0 | -16.0 | A printed leaf pushed under the door: it scrapes the sill, slides and stops 0.8 s in. For step 6b. |
| `candle-end.ogg` | 4.34 | 36.8 | -27.0 | -15.4 | The quiet time is over: two strokes of a small bell, A and then D a fifth below, 0.62 s apart, ringing out over 3.5 s. For step 6b. |
| `pigeon.ogg` | 3.30 | 26.5 | -26.0 | -5.6 | A carrier pigeon leaves by the window with the letter. A soft two-note coo in the first 0.45 s, around 340 to 400 Hz. From 0.5 s the wings: the first five strokes carry a clap, 0.11 s apart. Then wingbeats that slow from 10 a second to 7, lose their top and go into the distance. 30 dB down by 2.4 s. For step 4's leaving. Built by `pigeon` in `effects.js`, seed 89. |
| `cup-spill.ogg` | 1.97 | 12.5 | -24.0 | -6.6 | The cup goes over: the tea leaves it in one slosh from 0.16 s, the cup lands on its side 0.37 s in and rocks once, and the tea runs out in a trickle of bubbles that thins over 1.5 s. For step 9. Seed 91. |
| `cup-set.ogg` | 1.60 | 9.5 | -27.1 | -8.0 | The cup is stood up again, empty, 0.3 s in, and filled from 0.52 s: a pour whose pitch climbs as the cup fills, then the last drops. For step 9. Seed 92. |
| `cup-rock.ogg` | 0.85 | 6.6 | -31.0 | -11.4 | The cup rocks on its foot and comes down twice, and the tea laps once. A spill that was refused. For step 9. Seed 93. |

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
  | 'quill-dip' | 'quill-scratch' | 'sheet' | 'bell' | 'thud' | 'knock' | 'door' | 'knock-ring' | 'leaflet' | 'candle-end' | 'pigeon'
  | 'cup-spill' | 'cup-set' | 'cup-rock';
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

**Loading.** After the first frame is drawn, fetch the effect files as `ArrayBuffer`s (29 of them from step 9, 0.3 MB). On the first gesture, create the context and decode them. Fetch and decode the music only when it will be heard (not muted, music volume above 0): decoded, it is 82 MB of memory. A sound that is asked for before it is decoded does not play. Never queue it for later: a late sound is worse than none.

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
| A letter is delivered (step 5) | `knock`, `door` and `letter-lay`, by the rows in "The delivery on the desk" in "Step 5 spec". Until step 5 is built, nothing plays the first two. |
| A letter is kept, burned, taken back or put back (step 6a) | By the rows in "The coffer and the brazier on the desk" in "Step 6a spec". They replace the two rows above for the coffer and the brazier when a letter is open. `brazier-burn` plays when a letter burns. |
| A messenger, leaflets, the candle's end (step 6b) | `knock-ring`, `leaflet` and `candle-end`, by the rows in "The delivery on the desk" in "Step 6b spec". Until step 6b is built, nothing plays them. |
| A sealed letter leaves the page (step 4) | `letter-close` at once, `sheet` 350 ms later, `pigeon` 600 ms after the leaving, panned 0.5. With reduced motion, `letter-close` at once and `pigeon` at 600 ms, with no `sheet`. |
| The cup is spilt, set right, or refuses (step 9) | `cup-spill`, `cup-set` and `cup-rock`, by the rows in "Sound" in "Step 9 spec". |

Each object's animation state machine fires its sounds on its transitions. A sound that has started is never cut off, also when its animation is skipped.

**Quill scratch.** It plays on an `input` event whose `inputType` is `insertText` or `insertCompositionText`. It does not play for paste, deletion, undo or a held key (`KeyboardEvent.repeat` on the last `keydown`). At most one scratch starts in 110 ms. Pick one of the four files at random, never the one just played, with a playback rate between 0.9 and 1.1 and a gain between 0.7 and 1. The user can switch it off on its own. If the owner finds it tiring by ear, make it off by default: the setting exists for that.

**The sound control.** Sound is not a desk object. A mute is not part of the writing ritual, and a sixth object would take frame space the layout does not have. The control is one corner tag, last in the Tab order: `<div id="sound" role="group" aria-label="Sound">`. The tag reads "Sound", or "Sound off" with a struck bell when muted. Its card holds:

- A button "Mute" with `aria-pressed` and its shortcut.
- Three `<input type="range" min="0" max="1" step="0.05">` labelled "Everything", "Music" and "Effects", and a checkbox "Quill scratch".

- Ctrl+Shift+M toggles mute from anywhere, the editor included. Call `preventDefault()`. Show "Sound off." or "Sound on." in the status line.
- Mute fades the master gain to 0 in 60 ms and then suspends the context, so a muted app does no audio work. Unmute resumes it. The music continues from where it stopped.
- Defaults: not muted, Everything 0.9, Music 0.6, Effects 0.9, Quill scratch on.
- Settings persist in `localStorage` under `scriptorium.sound`, as JSON with a `v: 1` field. Parse it at the boundary: a missing or malformed value gives the defaults. Save on every change.

**Reduced motion and quiet time.**

- `prefers-reduced-motion` does not silence anything. Sound is not motion. Where an animation is replaced by its end state, its sound plays at activation, as the table says.
- The candle's quiet time is about interruptions, and it does not touch the music or the sounds of the user's own actions. From step 5, the knock, the door and the bell do not sound while the candle burns. Step 6 holds the deliveries themselves back.
- There is no "reduced sound" media query. Mute is the setting, and it persists.

**Dev hook.** Add `sound` to `window.scriptorium`: `state` (the context state or `'none'`), `played` (the last 50 names with times), `settings`, and `play(name)`.

### Sound acceptance checks

1. `npm run build` passes. `npm run audio:check` prints 27 files, each with a length, and exits 0. From step 9 it prints 30, here and wherever a later step says 27.
2. A fresh load makes no `AudioContext` and no sound until the first key or click. The console shows no autoplay warning.
3. After the first gesture the music fades in within 5 s. Left running for 8 minutes, it passes its loop point twice with no click and no gap. The owner checks this by ear.
4. Each row of the table above plays its sound at its moment. Check with the dev hook's `played` list and by ear.
5. A key typed in the same instant as any sound starts appears with no delay. With the network blocked for `/audio/`, the app works in silence and logs once.
6. Typing a paragraph gives scratches that never bunch up: `played` shows no two closer than 110 ms. Paste, Backspace and a held key give none.
7. Tab from the brazier reaches the corner tags, "Sound" last. Enter opens its card, and Enter on "Mute" toggles it. Ctrl+Shift+M mutes from the editor without typing a character. The accessibility tree has a group "Sound" with a pressed state on the mute button.
8. Mute, reload: the app starts muted and never fetches the music. Change the three volumes, reload: they are as left.
9. Hide the window: the context is `suspended` within 2 s. Show it: the music resumes.
10. With `prefers-reduced-motion`, the seal sounds at once and the coffer gives `coffer-close` alone.
11. The owner listens to every effect and the whole piece once, on speakers and on headphones, and says which are wrong. See "What was not judged by ear".

### What was not judged by ear

Nobody has heard these files. They were made and checked by an agent that cannot listen. What was checked: the spectrogram and waveform of every file by eye, loudness and peaks by meter, exact decoded lengths, the loop seam sample by sample in ffmpeg and in Chromium, the tuning of the plucked strings (within half a cent from F2 to F6), and that two runs give the same bytes.

What nobody can vouch for until the owner listens:

- Whether each effect is recognisable as what it stands for. The paper, fire and creak sounds are filtered noise, and that kind can sound like static.
- Whether the three sounds of step 6b do what they are for. `knock-ring.ogg` is the knock's wood with four ringing partials over it, faint beside the wood in its spectrogram: whether the ring is heard at all, and whether it tells the messenger from the courier, is open. `leaflet.ogg` is the paper noise of the other effects, longer and further away: it may be static. `candle-end.ogg` is the hand bell's model struck twice, a fourth lower and then an octave lower: whether it is a pleasant end to a quiet hour or a clock is open. Each is one function in `effects.js`.
- Whether `pigeon.ogg` is a bird. The wingbeats are short bursts of filtered noise, 10 a second, and that kind can sound like a flag in the wind or like static. The claps are dry slaps of noise and may read as paper. The coo is three sines with an 18 Hz roll and a little breath noise: it may sound like an owl, a dove or a synthesiser. Seen in its spectrogram and waveform: the coo's two notes with harmonics at 340, 700 and 1050 Hz, peak -19.9 dBFS. Five claps from 0.49 s, peak -5.6 dBFS at 0.60 s. Separate strokes to about 1.7 s, then a wash that falls to -27.5 dBFS by 2.5 s. Each part is a few lines in `pigeon` in `effects.js`. If the coo is wrong, set its gain (0.11) to 0 and the wings stand alone. If the owner hears it on every letter and tires of it, lower its number in the table from -26.
- Whether the three cup sounds are liquid and clay. The trickle and the pour are clouds of short sines that rise in pitch, 8 to 110 a second, over a little filtered noise. That is how bubbles in water are usually modelled, and it can also sound like a toy or like birds. The cup itself is the desk's wood knock under four clay partials from 1.8 to 6.9 kHz that ring 10 to 45 ms: it may read as wood alone, or as a glass. Seen in the spectrogram of `cup-spill.ogg`: the slosh from 0.16 s, the landing as the brightest column at 0.37 s, separate rising chirps to 1.0 s and a few drops after. Whether the pour of `cup-set.ogg` reads as a cup being filled, and whether a cup that fills by itself needs a sound at all, is open: if not, cut `cupSet` to its first knock. Each part is a few lines in `effects.js`.
- Whether 600 ms after the fold is the right moment, and whether three sounds for one leaving are too many. If they are, drop `sheet` from the leaving before the pigeon: the owner asked for the bird.
- Whether `door.ogg` sounds like a door. It was added for step 5 and is the coffer's hinge model slowed to 20 to 44 pulses a second behind the knock's low-pass filter and reverb. Seen in its spectrogram: the latch in the first 120 ms, at -24.4 dBFS, then 15 to 20 separate pulses up to 0.74 s, at -32.8 dBFS. If the owner rejects it, remove its row from the step 5 timeline: the light and the letter stand without it.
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
- **New ink.** Step 1 as built faded each typed run through five `Highlight` objects over 150 ms. That is replaced: see point 7 of "Quill mechanics". On `input` with `inputType` `insertText`, make a `Range` over the inserted characters. If it has exactly one client rectangle, map its two ends at mid height onto the text layer, as the caret is mapped, and from there into the field's own box as it is seen. That is the run. `veilOver(run, age)` and `veilClip(veil)` in `src/ink.ts` are pure and give the `clip-path` for each frame; the editor sets it after each render for 90 ms and then removes it. A field's `scroll` ends the stroke. The run's direction is that of its first strong character, or of the last one before the caret when it has none (a digit, a space). Pasted and composed text is not veiled. In dev, `scriptorium.editor.holdInk(ms)` holds the veil at that age for a still, and `holdInk(null)` lets it go.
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

Built and committed. Kept as the record of what step 3a is. Where "Step 3b spec" or "Step 3c spec" says otherwise, they win: 3b adds a second way to sign in to Gmail, and 3c lets a letter show pictures.

Goal: Scriptorium becomes a desktop app, signs in to one mail account with a password or an app password, and shows the inbox as letters the user can read on the parchment. Read "Mail and accounts", "Desk objects" and "Sound" first. The same build adds sound: "Sound" is its specification and has its own checks.

Facts in this section marked "measured" were settled by throwaway prototypes on the owner's machine on 2026-12-14, with Electron 45.7.0, imapflow 2.12.4, Vite 8.4.2 and Node 26.

Starting state: steps 1 and 2 are in `src/` and run in a browser. There is no `vite.config`, no Electron, no mail code and no test. The audio is in `public/audio/`.

### What step 3a leaves out

- **Sending.** The seal keeps its step 2 behaviour and says "This build cannot send yet." No SMTP, no `nodemailer`. Step 4.
- **Live arrival.** No IMAP IDLE, no polling timer, no knock. Letters are fetched at launch, after sign-in, and when the user asks. Set `disableAutoIdle: true`. Step 5.
- **OAuth.** Outlook.com and Microsoft 365 cannot sign in yet, and the sheet says so. Gmail signs in by app password only. Step 3b adds the browser sign-in for Google. Microsoft is deferred.
- **The coffer and the brazier.** They keep their step 2 stubs. No letter is moved, archived or deleted. The Archive and Trash folders are found and remembered, and nothing uses them yet. Step 6.
- **More than one account.** The stored data is a list. The app uses the first entry and the sheet adds only when there is none.
- **Attachments, pictures and remote content.** A letter lists its attachments by name and size. Nothing is downloaded or shown. There is no "load pictures" switch. Step 3c.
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
- Window 1600 x 900, minimum 960 x 600, `backgroundColor: '#0d0a1e'`, `show: false` until `ready-to-show`, title `Scriptorium`. `Menu.setApplicationMenu(null)`. In dev, F12 opens DevTools.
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
- **Removing an account.** The corner tag `#account` shows the part of the address before the `@`, and its accessible name is the whole address. It opens a card with "Signed in as {address}", then "The password is in the system keyring." or "The password is kept until you close Scriptorium.", then a button "Remove this account". The first activation changes the button to "Remove {address}? Your letters stay on the server." A second activation within 5 s removes. Removal logs out, deletes the entry from the file, forgets the letters, closes any open letter and shows the letter of introduction. Escape closes the panel.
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
- Layout, in the editor's font stack and ink: the sender's name at 72 px, the address and the date at 48 px in ink at 70% opacity, the subject at 64 px, a gap, then the body at 56 px with line height 1.4. The date reads "Mon 21 December, 18:30", with the year when it is not this one (`fullDate` in `src/days.ts`).
- Until the body arrives, the place of the body says "Fetching the letter." If it fails, the error sentence stands there with a "Try again" button.
- `truncated`: after the body, "This letter is longer than Scriptorium shows." Attachments: "With this letter: report.pdf (240 kB), photo.jpg (1.2 MB). Scriptorium cannot open attachments yet."
- The quill goes to the inkwell and rests while a letter or the list is shown.
- **Read state.** Opening a letter marks it read at once in the app, and `markSeen` tells the server. If `markSeen` fails, the letter stays read in the app and the failure is logged. Nothing marks a letter unread in step 3a.
- **The reading bar** `#reading` is the tabs down the page's left edge (see "The interface"), shown only while a letter or the list is open. Real buttons, in this order: "Back to writing" (Escape), "Newer" (K), a counter "3 of 30", "Older" (J), "All letters" (L). Match the letter keys by `event.code` (`KeyK`, `KeyJ`, `KeyL`), so they work on a Hebrew or a Russian layout. They act only while `#letter` or the bar has focus.
- "Newer" and "Older" leaf through the 30 with `letter-pick`. Opening plays `letter-open`. "Back to writing" plays `letter-close`, shows the editor and returns focus to it with the caret where it was.
- **The list of all letters** shows in the same `#letter` box: a heading "All letters" with "30 of 412, 4 unread", a button "Look for new letters", then the letters by day, one `<button>` per letter: an icon, sender, subject, how many files and the time. An unread letter has a shut icon and a bold name, and `aria-label` text that starts with "Unread". Activating a row opens that letter.
- Activating the letters object while a letter is open opens the next unread letter, or says "No unread letters."
- Status sentences: "Letter from {name}." on opening. Nothing on leafing: the counter shows the place.
- Bodies fetched in this session are kept in a `Map` in the renderer, so going back to a letter is instant. They are dropped when the account is removed.

**Plain text.** Put it in the page with `textContent` into one block with `white-space: pre-wrap; unicode-bidi: plaintext; text-align: start; overflow-wrap: anywhere`. Each paragraph then takes its direction from its own first strong character, as in the editor. Turn `https://` and `http://` URLs into links by building `<a>` elements with the DOM API. Never build HTML from letter text as a string.

**HTML mail.** `src/sanitise.ts`, in the renderer, with DOMPurify. The renderer does it because the parser that sanitises must be the parser that renders: a second HTML parser in main reads broken markup differently, and that difference is how sanitiser bypasses work.

- Call `DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true, ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, ALLOWED_URI_REGEXP: /^(?:https?|mailto):/i })` and append the fragment. Never assign letter HTML to `innerHTML`.
- `ALLOWED_TAGS`: `p`, `br`, `div`, `span`, `a`, `b`, `strong`, `i`, `em`, `u`, `s`, `blockquote`, `pre`, `code`, `ul`, `ol`, `li`, `h1` to `h6`, `hr`. `ALLOWED_ATTR`: `href`, `dir`, `lang`.
- So these go, with everything they could load: `img`, `picture`, `svg`, `video`, `audio`, `iframe`, `object`, `embed`, `form`, `input`, `button`, `link`, `meta`, `base`, `style`, `script`, and the attributes `style`, `class`, `id`, `src`, `srcset`, `background`, and every `on...` handler. DOMPurify keeps the text inside a removed layout tag such as `table`, so a newsletter becomes its words in reading order. Add `style`, `script`, `title` and `head` to `FORBID_CONTENTS`, so that their text goes too.
- A letter cannot bring a font, a colour, a size or a picture. That is the plain-text rule of the editor, applied to reading. **No remote content, with no switch to allow it.** A tracking pixel is an `img`: it is removed before it is in the document. Step 3c changes this rule for pictures and for nothing else: see "Which pictures show".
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

## Step 3b spec (sign in with Google)

Goal: a Gmail or Google Workspace account signs in through the system browser with OAuth2, and Scriptorium then reads its inbox over IMAP with the access token. The app-password path of step 3a stays and works as before. Microsoft is left out: see "Build order" and "Open decisions". Read "OAuth in Electron" and "Step 3a spec" first.

Facts marked "measured" were settled by throwaway prototypes on the owner's machine on 2026-12-14 with imapflow 2.12.4, hoodiecrow-imap 3.3.1 and Electron 45.7.0. Facts about Google come from Google's pages read on the same day. "Not confirmed" marks what those pages did not say.

Starting state: step 3a is built. `src/main/providers.ts` gives Gmail the `app-password` sign-in. `src/main/imap.ts` builds a client from a password string. `accounts.json` stores one encrypted password per account. There is no OAuth code and no client ID.

Step 3b adds no dependency. The flow is two `fetch` calls and one `node:http` listener.

### What step 3b leaves out

- **Microsoft.** Outlook.com and Microsoft 365 keep the `not-yet` sheet.
- **Token refresh on a timer.** A step 3a connection lives for one operation plus 30 s, so a token is refreshed when a connection is opened. Step 5 adds the timer for IDLE: see "Token lifecycle".
- **Sending.** `nodemailer` takes the same access token in step 4.
- **Google's verification.** The client stays in testing mode, for the owner and the test users the owner lists.
- **Google's button artwork.** The control is the sheet's own underlined text. Google's branding rules for a "Sign in with Google" button apply when the app goes for verification: see "Open decisions".

### Facts about Google

| Fact | Value | Source |
|---|---|---|
| Authorization endpoint | `https://accounts.google.com/o/oauth2/v2/auth` | Measured: `https://accounts.google.com/.well-known/openid-configuration` |
| Token endpoint | `https://oauth2.googleapis.com/token` | The same document |
| Revocation endpoint | `https://oauth2.googleapis.com/revoke`, a POST with the token as the `token` parameter and `content-type: application/x-www-form-urlencoded` | The same document, and "OAuth 2.0 for iOS & Desktop Apps" |
| Redirect | `http://127.0.0.1:<port>`, a listener on a random free port. Custom URI schemes are no longer supported. | "OAuth 2.0 for iOS & Desktop Apps" |
| PKCE | `S256` is supported and recommended. The verifier is 43 to 128 unreserved characters. | The same page |
| Client secret | A Desktop client is a public client and the page marks `client_secret` optional. Google's overview says the secret "is obviously not treated as a secret". Since June 2025 the console shows a new secret once, at creation. | The same page, the OAuth 2.0 overview, and Google's developer blog of 2025-04-28 |
| Scopes | `https://mail.google.com/` for IMAP, plus `openid email` so the token response carries an ID token with the account's address | The XOAUTH2 protocol page and the OpenID Connect page |
| Access token life | About an hour. The sample response has `expires_in: 3920`. | "OAuth 2.0 for iOS & Desktop Apps" |
| IMAP mechanisms at `imap.gmail.com:993` | `SASL-IR AUTH=XOAUTH2 AUTH=PLAIN AUTH=PLAIN-CLIENTTOKEN AUTH=OAUTHBEARER` | Measured: the server's `CAPABILITY` answer on 2026-12-14 |
| IMAP session life | "It lasts approximately the validity period of the access token used (usually 1 hour)." | Gmail's IMAP and SMTP page |
| Testing mode | At most 100 test users. "Authorizations by a test user will expire seven days from the time of consent." | Google Cloud help, "Manage App Audience" |
| A refresh token also dies when | the user revokes it, it is unused for six months, the user changes the password (Gmail scopes), the account has more than 100 refresh tokens for this client, or a Workspace admin's session rule ends it. The refresh call then answers `invalid_grant`. | The OAuth 2.0 overview |

The quoted sentences were read through a tool that summarises pages, so a word may differ from Google's. The endpoints and the IMAP mechanisms were read directly.

Not confirmed by Google's pages, so the owner's check settles them:

- Whether a Desktop client accepts any loopback port with no redirect address registered. The page says to listen on "a random available port" and gives no place to register one.
- Whether the token endpoint accepts a Desktop client's request with no `client_secret`. The spec sends the secret.
- Whether IMAP needs the Gmail API enabled in the project. The runbook leaves it off and says what to do if IMAP refuses.
- The words on Google's "unverified app" page and on its "access blocked" page.
- Whether a refresh answer ever carries a new refresh token. The code keeps one if it comes.

### The provider table and the client ID

`src/main/providers.ts` gets one new shape and one function. The shape is ready for a second provider and step 3b fills in one row.

```ts
export interface OAuthProvider {
	readonly id: 'google';
	readonly name: string;                 // 'Google', used in sentences
	readonly authUrl: string;
	readonly tokenUrl: string;
	readonly revokeUrl: string;
	readonly scopes: readonly string[];    // ['openid', 'email', 'https://mail.google.com/']
	readonly mailScope: string;            // the one that must be granted
	readonly clientId: string;
	readonly clientSecret: string;         // '' when there is none
	readonly testing: boolean;             // true until Google has verified the app
}
/** Null when no client ID is configured: Gmail then offers the app password alone, as in step 3a. */
export function googleOAuth(env: Record<string, string | undefined>): OAuthProvider | null;
```

- The client ID and secret come from `SCRIPTORIUM_GOOGLE_CLIENT_ID` and `SCRIPTORIUM_GOOGLE_CLIENT_SECRET`.
- The owner puts both in `.env.local` in the project folder. `.gitignore` already has that file. Main loads it before `ready` with `process.loadEnvFile(path.join(app.getAppPath(), '.env.local'))` inside a `try`. Measured: Electron 45.7.0 runs Node 24.23.0, which has `process.loadEnvFile`. A missing file is not an error.
- When Google has verified the app, the two values move into the table as constants and `testing` becomes false. They are public identifiers, as "OAuth in Electron" says.
- The Gmail row gets `oauth: 'google'`. Its `signIn` is built at run time: with a client ID it is the new `oauth` shape below, and without one it is the step 3a `app-password` shape.
- A custom domain whose MX ends in `google.com` gets the same sign-in, because discovery already maps it to the Gmail row.

### The contract

Changes to `src/shared/ipc.ts`:

```ts
export type SignIn =
	| { how: 'oauth'; provider: 'google'; name: string; testing: boolean; otherwise: Extract<SignIn, { how: 'app-password' }> }
	| { how: 'app-password'; provider: string; helpUrl: string; note: string }
	| { how: 'password' }
	| { how: 'bridge'; note: string }
	| { how: 'not-yet'; note: string }; // Microsoft, until it is built

export type MailErrorKind = /* the step 3a kinds */ | 'sign-in-expired';

export interface AccountSummary { id: AccountId; address: string; server: ServerSettings; how: 'password' | 'google'; remembered: boolean; needsSignIn: boolean }

export interface MailApi {
	/* the step 3a methods, and: */
	/** Opens the system browser, waits for Google, then signs in to IMAP. Resolves when that is done or stopped. */
	signInWithBrowser(input: { address: string; server: ServerSettings }, request: RequestId): Promise<Result<AccountSummary>>;
	/** Opens the browser again on the sign-in that `request` started. Does nothing if that sign-in is over. */
	reopenBrowser(request: RequestId): Promise<void>;
}
```

- `needsPassword` is renamed `needsSignIn` in the same change: it now covers a missing refresh token too. Rename its five uses in `src/mail.ts` and the one in `src/main/handlers.ts`. Do not keep both names.
- `signInWithBrowser` is cancelled like every other wait: `cancel(request)` closes the listener and the call resolves with `cancelled`.
- Main does not take the server from the renderer for an OAuth account. It looks up the provider of `input.server.host` with `providerForHost`, requires that provider to have `oauth`, and uses the table's own host, port and security. The user name is the address Google signed in.
- No token crosses the bridge, in either direction.

### The browser round trip

`src/main/oauth.ts`, with no `electron` import. Everything it needs from outside is passed in, so `node --test` runs it against the mock.

```ts
export interface OAuthDeps {
	fetch: typeof fetch;
	/** Opens the address in the user's browser. In the app: shell.openExternal. */
	open(url: string): Promise<void>;
	now(): number;
	/** How long to wait for the browser. The app passes 10 minutes. */
	waitMs: number;
}
export interface Grant { accessToken: string; expiresAt: number; refreshToken: string; email: string | null }
export type OAuthFailureKind = 'denied' | 'refused' | 'no-mail-permission' | 'timeout' | 'registration' | 'expired' | 'cancelled';
export class OAuthFailure extends Error { readonly kind: OAuthFailureKind; readonly detail?: string }

/** The whole round trip. `onUrl` gets the authorization address, so `reopenBrowser` can open it again. */
export function authorize(provider: OAuthProvider, hint: string, deps: OAuthDeps, signal: AbortSignal, onUrl?: (url: string) => void): Promise<Grant>;
export function refresh(provider: OAuthProvider, refreshToken: string, deps: OAuthDeps, signal?: AbortSignal): Promise<{ accessToken: string; expiresAt: number; refreshToken: string | null }>;
export function revoke(provider: OAuthProvider, token: string, deps: OAuthDeps): Promise<boolean>;
```

`authorize` does this, in this order:

1. Make a verifier (32 random bytes as base64url, 43 characters), its challenge (the SHA-256 of the verifier as base64url with no padding), and a `state` (16 random bytes as base64url). Use `node:crypto`.
2. Start `http.createServer` on `127.0.0.1` port 0. The redirect address is `http://127.0.0.1:<port>` with no path.
3. Build the authorization address with `client_id`, `redirect_uri`, `response_type=code`, `scope` (the scopes joined by spaces), `code_challenge`, `code_challenge_method=S256`, `state`, `access_type=offline`, `prompt=consent` and `login_hint` (the address the user wrote). `prompt=consent` makes Google issue a refresh token every time, also on a second sign-in.
4. Call `onUrl` and `deps.open` with that address.
5. Wait for a `GET` on path `/`. Answer any other path with 404: browsers ask for `/favicon.ico`.
   - A request whose `state` is not ours gets 400 and the words "This sign-in did not start in Scriptorium." The wait goes on. Compare with `crypto.timingSafeEqual`.
   - A request with `error` ends the wait: `access_denied` is `denied`, anything else is `refused` with the code as `detail`.
   - A request with `code` goes to step 6.
6. POST to the token endpoint, as `application/x-www-form-urlencoded`: `grant_type=authorization_code`, `code`, `client_id`, `client_secret` when there is one, `code_verifier` and `redirect_uri`. Give it 15 s.
7. Parse the answer at the boundary. It must have a string `access_token`, a number `expires_in`, a string `refresh_token` and a string `scope`. A missing refresh token is `registration`. A `scope` without the mail scope is `no-mail-permission`: Google lets the user untick a permission.
8. Read the address from the ID token: split `id_token` on dots, decode the middle part as base64url JSON, and take `email` when `email_verified` is true. The signature is not checked. Google's OpenID page requires validation "unless you know that they came directly from Google", and this one came from Google's token endpoint over TLS.
9. Answer the browser, then close the listener. The page is one fixed string with `content-type: text/html; charset=utf-8`, `cache-control: no-store` and `content-security-policy: default-src 'none'`. It has no script, no picture and no link. On success: "Scriptorium has your sign-in. You can close this tab and go back to the desk." On failure: "The sign-in was not completed. Go back to Scriptorium to see why."

- The listener closes in a `finally`, whatever happened. It serves one sign-in and nothing else.
- After `deps.waitMs` with no usable request: `timeout`.
- When the signal aborts: close the listener and throw `cancelled`.
- A token endpoint answer of `invalid_client` or `unauthorized_client` is `registration`. `invalid_grant` here is `refused`. Keep Google's `error` and `error_description` as `detail`.
- One sign-in at a time. A second `signInWithBrowser` aborts the first.
- Never log a code, a verifier, a token or the full authorization address.

### Token lifecycle

```ts
/** One account's access token. */
export interface TokenSource {
	/** A token that is good for at least 5 more minutes. Refreshes first when it is not. */
	get(signal?: AbortSignal): Promise<string>;
	/** The server refused the token it was given: forget it, so the next `get` refreshes. */
	invalidate(): void;
	/** When the current token stops working, for step 5. Null when there is none. */
	expiresAt(): number | null;
}
export function createTokenSource(provider: OAuthProvider, refreshToken: string, deps: OAuthDeps, first?: { accessToken: string; expiresAt: number }, onNewRefreshToken?: (token: string) => void): TokenSource;
```

- **The access token lives in memory only.** It is never written to disk and never sent to the renderer.
- **The refresh token is the stored credential.** It goes where the password goes: `secret` in `accounts.json`, encrypted with `safeStorage`. The entry gets `"oauth": "google"`. An entry without that field is a password account, so step 3a files read unchanged and the version stays 1.
- With no usable keyring the refresh token is kept until the app closes, like a password. The status sentence for that account is: "No keyring is unlocked, so Scriptorium will ask you to sign in with Google at every start. Install and unlock gnome-keyring or KWallet to stay signed in."
- **Refresh before expiry.** `get` returns the token it has while `expiresAt - now` is over 5 minutes. Otherwise it calls `refresh` once, however many callers wait, and all of them get the new token.
- If a refresh answer carries a `refresh_token`, call `onNewRefreshToken` and store it.
- **`invalid_grant` on refresh means the sign-in is over.** `refresh` throws `expired`. The handler then deletes the stored secret, keeps the account entry, sets `needsSignIn`, and returns the kind `sign-in-expired`. In testing mode this happens 7 days after consent.
- A network failure on refresh changes nothing: the error goes through the step 3a error table with the host `oauth2.googleapis.com`.
- **IMAP.** `createClient` and `createSession` in `src/main/imap.ts` take a credential in place of the password string:

```ts
export type Credential = { kind: 'password'; password: string } | { kind: 'oauth'; tokens: TokenSource };
```

- For `oauth`, the session calls `tokens.get()` each time it opens a connection and passes `auth: { user, accessToken }`. Measured: imapflow signs in this way.
- imapflow picks the mechanism and has no setting for it: `OAUTHBEARER` when the server offers it, else `XOAUTH2`. Gmail offers both, so on Gmail it uses `OAUTHBEARER`, the standard form of the same exchange (RFC 7628). Both take the same access token.
- **A refused token is retried once.** When `connect()` fails with `authenticationFailed` on an `oauth` credential, call `tokens.invalidate()` and connect once more. A second refusal goes to the caller. Measured, what imapflow throws for a bad token: `authenticationFailed: true`, `responseText: 'SASL authentication failed'`, `serverResponseCode: 'AUTHENTICATIONFAILED'`, and `oauthError`, the server's decoded answer (`{ status: '400', schemes: 'Bearer', scope: 'https://mail.google.com/' }` over XOAUTH2, `{ status: 'invalid_token' }` over OAUTHBEARER). Put `oauthError.status` after `responseText` in `detail`.
- **Step 5, written down now.** Gmail ends an OAuth IMAP session when its token runs out, about an hour after the token was issued. A step 3a connection never lives that long. The IDLE connection of step 5 does. Step 5 must close and reopen it with a fresh token at `tokens.expiresAt()` minus 5 minutes, with a timer that is reset on every refresh. `TokenSource` already gives it both values. "Step 5 spec" builds this on imapflow's `sessionExpires` and corrects one point: the time belongs to the connection and is fixed when it signs in, because a later refresh does not lengthen a session that began with the old token.

**Removing an account.** For an `oauth` account, `removeAccount` first POSTs the refresh token to the revocation endpoint with a 5 s limit. A failure is logged and the removal goes on. The status line then says "Removed {address}. Google has withdrawn Scriptorium's access." or, when the revocation failed, "Removed {address}. To withdraw Scriptorium's access at Google, open myaccount.google.com/connections." The account panel says "Signed in as {address}" and then "Scriptorium signs in through Google. The sign-in is kept in the system keyring." or "The sign-in is kept until you close Scriptorium."

**A sign-in that IMAP refuses leaves nothing behind.** `signInWithBrowser` connects to IMAP and reads the special-use folders before it saves anything, as `signIn` does. If that fails, it revokes the new refresh token and saves no account.

**The address is Google's, not the sheet's.** The account is saved under the address in the ID token. When the user wrote one address and signed in to Google as another, the status line still says "Signed in as {address}." with Google's. With no address in the ID token, use the one the user wrote.

### The sheet

The Gmail sheet offers both ways. With a client ID, the browser comes first. Without one, the sheet is exactly step 3a's.

| State | The sheet says | Controls |
|---|---|---|
| `secret`, sign-in `oauth` | "Gmail signs in through your browser." In testing mode, smaller: "Scriptorium is in Google's testing mode. Only the Google accounts on its test list can sign in, and Google asks again every 7 days." | "Sign in with Google" (Enter). "Use an app password instead". "Use another address". |
| `secret`, after "Use an app password instead" | The step 3a note for Gmail, with its help link. | The password field. "Sign in" (Enter). "Sign in with Google instead". "Use another address". |
| `browser` | "Your browser has opened. Sign in with Google there, then come back to the desk." In testing mode, smaller: "Google will say that it has not verified this app. Choose Continue. If Google says that access is blocked, this Google account is not on the test list: choose Stop and use an app password." | "Open the browser again". "Stop" (Escape). |
| `failed` | The sentence, then the detail small. Back in `secret` with both ways offered. | |

- `browser` is a new state in the sheet's union. It holds the discovery, the server and the request id, like `connecting`.
- "Sign in with Google" calls `signInWithBrowser` and the sheet goes to `browser` at once. It stays there until the call resolves: main does the IMAP sign-in inside the same call, and that part takes a second or two. The sheet never shows `connecting` for a browser sign-in.
- The quill rests in the inkwell in `browser`. Nothing is animated. The user can put the sheet aside with "Stop" and write.
- Success is step 3a's: `bell`, the sheet goes, "Signed in as {address}.", the inbox is fetched.
- **An account that needs its sign-in again.** At launch, or when an operation returns `sign-in-expired`, the letters object says "Letters: sign in again", and activating it shows the sheet in `secret` for that address. The sentence is shown on the sheet. `thud` plays once, by the step 3a rule for error sentences.

**Sentences.** `src/main/errors.ts` gets one more pure function, from an `OAuthFailure` to a `MailError`.

| What happened | Kind | Sentence |
|---|---|---|
| The user pressed Cancel at Google (`denied`) | `sign-in-refused` | "The sign-in was cancelled at Google. Nothing has changed." |
| Google sent another error (`refused`) | `sign-in-refused` | "Google refused the sign-in." For the code `admin_policy_enforced`: "Your organisation has not allowed Scriptorium. Ask your administrator to approve it, or use an app password." The code is the detail. |
| The mail permission was unticked (`no-mail-permission`) | `sign-in-refused` | "Google signed you in, but without permission to read your mail. Sign in again and allow access to Gmail." |
| Nobody came back in 10 minutes (`timeout`) | `timeout` | "Nobody finished the sign-in in the browser. Try again." |
| "Stop" (`cancelled`) | `cancelled` | None. |
| The client ID or secret is wrong (`registration`) | `unknown` | "Scriptorium's registration with Google is not set up correctly." Google's `error` and `error_description` are the detail. |
| The browser could not be opened | `unknown` | "Scriptorium could not open your browser." |
| Google's servers cannot be reached | the step 3a row for the failure | The step 3a sentence, with the host `accounts.google.com` or `oauth2.googleapis.com`. |
| IMAP refuses a fresh token | `sign-in-refused` | "Google accepted the sign-in, but its mail server refused it. If this is a work or school account, its administrator may have switched IMAP off." |
| A refresh answers `invalid_grant` (`expired`) | `sign-in-expired` | "Google no longer accepts Scriptorium's sign-in for {address}. Sign in again." In testing mode, add: "In Google's testing mode this happens every 7 days." |

What the app cannot see: Google's "unverified app" page, its "access blocked" page for an account that is not a test user, and a closed tab. None of them redirects. The sheet's words in `browser` cover the first two, and "Stop" or the 10 minute limit ends all three.

### Testing without Google

**Hoodiecrow speaks both mechanisms.** Measured: with the plugins `SASL-IR` and `XOAUTH2` added, imapflow signs in with `auth: { user, accessToken }`. With `OAUTHBEARER` added as well, imapflow uses that. A user is `{ password, xoauth2: { accessToken, sessionTimeout } }`, and the same user still signs in by password.

- Hoodiecrow does not end a session when `sessionTimeout` passes (measured with 1.5 s). So a test makes a token expire by changing it on the server: `server.users[name].xoauth2.accessToken = 'next'`. Measured: the old token is then refused and the new one accepted.
- Not checked: whether two users of one hoodiecrow server share its mailboxes. If they do not, give the password user and the OAuth user one name.

**The mock is `tools/mail-test/oauth.mjs`**, a plain `node:http` server that plays Google's three endpoints. It exports `startOAuthMock({ port, onToken })` and is about 120 lines.

- `GET /auth` checks `client_id`, `response_type=code`, `code_challenge_method=S256`, a `code_challenge`, a `state` and a `redirect_uri` on `http://127.0.0.1`. Then it does what `mock.next` says:
  - `grant` (the default): redirect to `redirect_uri` with a `code` and the `state`.
  - `deny`: redirect with `error=access_denied`.
  - `policy`: redirect with `error=admin_policy_enforced`.
  - `wrong-state`: redirect with a code and another `state`.
  - `silent`: answer a page and never redirect.
- `POST /token` with `authorization_code` checks the code, the redirect address, the client ID and that the SHA-256 of `code_verifier` is the challenge it was shown. It answers `access_token`, `expires_in` (`mock.lifetime`, default 3600), `refresh_token`, `scope` and an unsigned `id_token` whose `email` is `mock.email`. `mock.grantScope` can leave the mail scope out. `mock.withRefreshToken = false` leaves the refresh token out.
- `POST /token` with `refresh_token` answers a new access token, or 400 `{ "error": "invalid_grant" }` after `mock.revokeAll()`.
- `POST /revoke` answers 200 and counts.
- `onToken(email, accessToken)` runs for every access token issued. The test server uses it to set that token on its IMAP user, so the IMAP server accepts exactly the tokens the mock gave out.
- The mock records each request: `mock.requests` holds the path and the parsed parameters.

**`npm run mail:server`** also starts the mock on port 1982 and adds the IMAP user `alice@oauth.scriptorium.test` with the plugins `SASL-IR`, `XOAUTH2` and `OAUTHBEARER`. It prints the line to start the app with.

**A mock provider row for running the app by hand.** When `SCRIPTORIUM_OAUTH_MOCK` is set and the app runs in dev (`VITE_DEV_SERVER_URL` is set), the provider table gets one more row: the domain `oauth.scriptorium.test`, IMAP at 127.0.0.1 port 1993 with TLS, and an OAuth provider whose three endpoints are under the address in that variable, with the client ID `mock-client` and `testing: true`. The row is matched in step 1 of discovery, before the rule that sends reserved domains to the server form. In a built app the variable does nothing.

**`npm test` gains `oauth.test.ts`.** In each test, `open` is `(url) => fetch(url)`, which follows the mock's redirect to the listener as a browser would.

- A granted sign-in returns a grant with the mock's tokens and address. The mock saw `S256`, a 43-character challenge that matches the verifier it was later sent, `access_type=offline`, `prompt=consent` and the `login_hint`. Afterwards nothing listens on the redirect port.
- `deny`, `policy`, a missing mail scope and a missing refresh token each give their kind.
- `wrong-state` does not complete the sign-in: with `waitMs` 300 it ends in `timeout`. `silent` with an abort ends in `cancelled`, and the port is closed.
- A token source returns the same token until 5 minutes before expiry (a fake `now`), then refreshes once for three callers at the same moment.
- After `revokeAll`, `get` fails with `expired`.
- A session with an `oauth` credential reads the seeded inbox, once on a server with `XOAUTH2` alone and once with both mechanisms.
- The token is changed on the server: the next operation succeeds, and the mock saw exactly one refresh.
- The token is changed and the mock revoked: the operation fails with `sign-in-expired`.
- `accounts.test.ts`: an OAuth entry holds no readable refresh token and reads back with `oauth: 'google'`. A step 3a file reads back as a password account.
- `errors.test.ts`: each row of the sentence table.

Tests assert what a caller of `oauth.ts`, `imap.ts` and `accounts.ts` sees, and what the mock received. None reaches into imapflow.

### Step 3b acceptance checks

Run 2 to 9 in Electron with `SCRIPTORIUM_USER_DATA` set to an empty temporary folder, `npm run mail:server` running, and `SCRIPTORIUM_OAUTH_MOCK=http://127.0.0.1:1982 npm run dev`.

1. `npm run build` and `npm test` pass. Every step 3a test still passes.
2. With no `.env.local` and no mock variable, a Gmail address gives the step 3a sheet: an app password and no "Sign in with Google".
3. `alice@oauth.scriptorium.test` gives "Sign in with Google" first and "Use an app password instead" second. Enter starts the browser sign-in.
4. The system browser opens on the mock and lands on "Scriptorium has your sign-in." The app rings the bell, says "Signed in as alice@oauth.scriptorium.test." and fills the pile. Nothing listens on the redirect port afterwards (`ss -ltn`).
5. `accounts.json` has `"oauth": "google"` for the account and no readable token. `window.mail` has no method that returns a token. The app's log has no token, code or verifier.
6. Quit and start again: signed in with no sheet and no browser. The mock's log shows one refresh.
7. With the mock set to `deny`, `policy`, `silent` and a missing mail scope in turn: each gives its sentence, and the sheet is back with both ways offered. "Stop" in `browser` returns at once with no sentence. "Open the browser again" opens the same sign-in.
8. With the token changed on the server while the app runs, F5 fetches the inbox with no error. With the mock revoked as well, F5 gives "Google no longer accepts Scriptorium's sign-in..." with the testing sentence, the letters object says "Letters: sign in again", and signing in again restores the inbox.
9. "Remove this account" hits the mock's `/revoke` once, and the status line says access was withdrawn. With the mock stopped first, the account is still removed and the status line names myaccount.google.com/connections.
10. The password accounts of step 3a still work: its checks 5, 6, 15 and 16.
11. **The owner's check, with a real Google account.** Nobody else can run it. `tools/mail-test/google-oauth-setup.md` has the steps: the Google Cloud project, the Desktop client, `.env.local`, then the sign-in, the restart, the 7 day expiry and the removal.

Not checked in the prototypes, so check first:

- Whether `shell.openExternal` opens the default browser from Electron on Hyprland with the sandbox on. If it rejects, show the "could not open your browser" sentence.
- Whether Node's `fetch` in Electron's main process reaches `oauth2.googleapis.com` past the request filter. Discovery already uses `fetch` in main, so it should.
- Everything under "Not confirmed by Google's pages" above. The owner's check records each one.

## Step 3c spec (pictures in letters)

Goal: a letter shows its pictures, printed on the parchment in sepia like photographs in an old newspaper. A click shows a picture in its own colours. Steps 3b and 3c do not depend on each other and can be built in either order. Read "Step 3a spec" first, "HTML mail" and "Nothing leaves the app" above all: this step changes both.

Facts marked "measured" were settled on the owner's machine on 2026-12-14, in headless Chromium and in Electron 45.7.0 with the step 3a window settings, content security policy and request filter.

Starting state: a letter lists its attachments by name and size. The sanitiser removes every `img`. The renderer cannot load anything that is not in the bundle.

Step 3c adds no dependency.

### Which pictures show

| Where the picture is | Shown | Why |
|---|---|---|
| A MIME part of the message: an image attachment, or an inline image the HTML refers to by `cid:` | Always, with no question | It comes over the IMAP connection the letter came over. No third party learns anything. |
| On a web server, linked from the HTML by `https:` or `http:` | Only after the user asks, for that one letter. Main then fetches the `https:` ones and refuses the `http:` ones. | Fetching it tells the server that the letter was opened, when, and from which internet address. A link with an id in it tells the sender who opened it. |
| Given as `data:` or by any other scheme | Never | Not worth a second parser. Mail services strip them anyway. |

**Remote pictures are fetched per letter, on request, by main, and never remembered.** This replaces step 3a's rule "No remote content, with no switch to allow it". The new rule is: nothing remote loads until the user asks for it in that letter, and the renderer still cannot load anything remote at all.

- Not "never": the owner asked for pictures, and most pictures in mail are remote. A newsletter without them is a column of captions.
- Not "always": a tracking pixel is a remote picture. Loading by default turns every opened letter into a read receipt.
- Not "trust this sender": a From line is not proof of the sender, so the trust would be given to whoever writes that name. It also needs a list on disk and a place to edit the list. See "Open decisions".
- The choice is not kept. Opening the letter again in the same session shows the pictures already fetched, from memory. After a restart the letter asks again.
- **Changed on 2026-12-15, by the owner: "automatically fetch pictures and dont ask me to do that, only if its seems sus".** Remote pictures are now fetched as the letter opens. The offer below shows only when `suspicion` in `src/suspicion.ts` finds a reason, and its sentence starts with that reason. Three reasons: a picture on a bare internet address; a picture address that carries the account's own address, plainly, percent-encoded or in base64; a sender name that shows an address on another domain than the From address. Tracking pixels (2 px or less) are still dropped before anything is counted. Main's own rules on what it fetches do not change. The bullets below describe the offer, which now appears only for a suspicious letter.
- **Built and switched on: the owner said yes on 2026-12-14.** The trade-off the owner accepted: with each click on "Fetch the pictures", the servers that hold the pictures learn that this letter was opened, when, and from which internet address, and a link with an id in it tells the sender who opened it. The constant `REMOTE_PICTURES` in `src/pictures.ts` is `true` as shipped. Nothing remote is fetched until the user asks in that letter, and the choice is not remembered. In dev, `scriptorium.mail.allowRemotePictures(on)` still overrides the offer for the session.

**Formats.** JPEG, PNG, GIF and WebP, decided by the first bytes of the file and never by its declared type or its name.

- No SVG. An SVG is a document with its own scripts, styles and links, not a photograph. It stays in the attachment list by name.
- No HEIC, AVIF, TIFF or BMP. Chromium decodes some of them, and each one is another decoder given a stranger's bytes. They stay in the attachment list.
- An animated GIF or WebP shows its first frame on the page. Nothing moves on the parchment while the user reads. The picture plays in the original-colours view.

**Where pictures sit.**

- A letter shown as plain text: every picture part follows the body, in the order of the message, one under the other.
- A letter shown as HTML: a `cid:` picture stands where its `img` stood. Picture parts that no `img` refers to follow the body. Remote pictures stand where their `img` stood, as an empty place until they are fetched.
- Step 3a's rule stays: plain text wins when the letter has any. So the remote pictures of a newsletter that also has a plain part are not offered. See "Open decisions".

### Limits

| Limit | Value | What happens beyond it |
|---|---|---|
| Bytes of one picture part | 10 MB decoded (a `bodyStructure` size up to 14,000,000 for base64) | The part is an attachment, listed by name. |
| Bytes of one remote picture | 5 MB | Counted as "could not be fetched". |
| Pixels of one picture | 40 million, and 16,384 on a side | "{name} is too large to show here." |
| Smallest picture shown | 48 px on both sides | Dropped without a word: it is an icon, a spacer or a tracking pixel. |
| Picture parts fetched for one letter | 12, then a button "Show 12 more pictures" (or the number left) | |
| Remote pictures in one letter | 20 different addresses. The same address in two places is fetched once and shown twice. | The rest are dropped, and the offer says so. |
| Remote fetches at once | 2, and 60 a minute | The rest wait. |
| Time for one remote picture | 15 s | "Could not be fetched". |
| Pictures kept in memory | 150 MB of original bytes and plates together | The letters opened longest ago lose theirs first. |

### The contract

Changes to `src/shared/ipc.ts`:

```ts
export type PictureType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
/** A picture the message carries. `part` is its IMAP part number. `cid` has no angle brackets. */
export interface PicturePart { part: string; name: string; bytes: number; cid: string | null }
/** What main gives back: the bytes as they are, with what their header says. */
export interface Picture { type: PictureType; width: number; height: number; data: Uint8Array }

export type MailErrorKind = /* ... */ | 'not-a-picture' | 'picture-too-large' | 'picture-unreachable';

export interface LetterBody { /* as before, and: */ pictures: PicturePart[] }

export interface MailApi {
	/* ... */
	picture(id: AccountId, ref: LetterRef, part: string, request: RequestId): Promise<Result<Picture>>;
	remotePicture(url: string, request: RequestId): Promise<Result<Picture>>;
}
```

- A picture part is no longer in `attachments`. A part is a picture part when its declared type is `image/jpeg`, `image/jpg`, `image/pjpeg`, `image/png`, `image/gif` or `image/webp`, or its type is `application/octet-stream` and its file name ends in `.jpg`, `.jpeg`, `.png`, `.gif` or `.webp`, and it is within the byte limit. Its disposition does not matter.
- `LetterSummary.attachments` keeps its step 3a meaning.
- `name` is the part's file name, with control characters and path separators removed and cut at 120 characters. With no file name it is "picture".
- Main checks `part` against `/^\d{1,3}(\.\d{1,3}){0,9}$/` and `url` for a length up to 2,048.
- Measured: a 254 kB `Uint8Array` crosses `ipcRenderer.invoke` whole and arrives as a `Uint8Array`.

### Pictures in the main process

`src/main/pictures.ts`, with no `electron` import.

**Reading the header.** `sniff(bytes): { type: PictureType; width: number; height: number } | null` is one pure function. It reads fixed places and never decodes a pixel.

| Format | First bytes | Where the size is |
|---|---|---|
| JPEG | `FF D8 FF` | Walk the segments to the first `SOFn` marker (`C0` to `CF` without `C4`, `C8` and `CC`): height then width, 16 bits each, big-endian, 5 bytes into the segment. Stop at the end of the bytes. |
| PNG | `89 50 4E 47 0D 0A 1A 0A` | Bytes 16 to 23: width then height, 32 bits each, big-endian. |
| GIF | `GIF87a` or `GIF89a` | Bytes 6 to 9: width then height, 16 bits each, little-endian. |
| WebP | `RIFF`, four bytes, `WEBP` | By the next chunk name. `VP8 `: 14 bits each at bytes 26 and 28. `VP8L`: 14 bits each, packed, from byte 21. `VP8X`: 24 bits each plus one, at bytes 24 and 27. |

- `null` is `not-a-picture`. A size over the pixel limit is `picture-too-large`. The check runs before any byte goes to the renderer. A PNG of a few kilobytes can claim 30,000 by 30,000 pixels and would take 3.6 GB to decode.
- The renderer is told the sniffed type. It never sees the declared one.

**A picture part.** `client.download(String(uid), part, { uid: true, maxBytes: 10 * 1024 * 1024 + 1 })` under the inbox lock, as the body is read. More than 10 MB arriving is `picture-too-large`. A changed `uidValidity` or a missing UID is `letter-gone`, as for the body.

**A remote picture.** `fetchRemote(url, deps)` uses `node:https` directly, not `fetch`, because the request must be bound to the address that was checked.

1. Parse the address. Refuse it unless the scheme is `https:`, the port is the default one, and it has no user name or password.
2. Refuse a host that is an IP address (`net.isIP`). Measured: Node does not call the `lookup` function for a literal address, so the check in step 3 would never run for one.
3. Pass `https.get` a `lookup` function that resolves the name with `dns.lookup(host, { all: true })` and fails when any address it returns is not public. Use a `net.BlockList` with these ranges: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.0.0.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `224.0.0.0/3`, `::/127`, `fc00::/7`, `fe80::/10`, `ff00::/8`, and the IPv4 ranges again in their `::ffff:` form. Measured: a name that resolves to 127.0.0.1 is stopped this way before a socket opens. A letter must not make the app ask the user's router or a service on the user's own machine for a picture.
4. Send these headers and no others: `User-Agent: Mozilla/5.0` and `Accept: image/webp,image/png,image/jpeg,image/gif`. Measured: `node:http` adds only `Host` by itself. So there is no cookie, no referrer, and no header that names Scriptorium or the letter. Use a new `https.Agent({ keepAlive: false })`, so one server cannot tie two letters together by the connection.
5. Follow up to 3 redirects (301, 302, 303, 307, 308). Every hop goes through steps 1 to 4 again.
6. Take status 200 only. Refuse a `content-length` over 5 MB, stop reading at 5 MB, and stop everything at 15 s.
7. `sniff` the bytes, with the same limits as a picture part.

- Certificates are verified as usual. There is no loopback exception here.
- Every failure is `picture-unreachable`, except the two that `sniff` gives.
- The request filter and the content security policy do not change. Main's `https` module is Node's network code, not Chromium's, so the filter never sees these requests, as it never saw discovery's.
- **For the checks only.** In dev, when `SCRIPTORIUM_PICTURE_TEST_ORIGIN` is set (for example `http://127.0.0.1:1981`), an address with exactly that origin skips steps 1 to 3. In a built app the variable does nothing. The tests pass the same origin as an option.

"Nothing leaves the app except IMAP and discovery" becomes "except IMAP, discovery, and the remote pictures the user asked for in the open letter". The three layers of step 3a stay as they are, and they still stop every remote load the renderer could try.

### The sanitiser

`sanitiseHtml` returns the fragment and the pictures it found. No `img` leaves it with an address.

```ts
export type PictureSource = { kind: 'cid'; cid: string } | { kind: 'remote'; url: string };
export interface FoundPicture { slot: number; source: PictureSource; alt: string; width: number | null; height: number | null }
export function sanitiseHtml(html: string): { fragment: DocumentFragment; pictures: FoundPicture[] };
```

- Add `img` to `ALLOWED_TAGS` and `alt`, `width`, `height` to `ALLOWED_ATTR`. **`src` is not an allowed attribute and never becomes one.** `srcset`, `picture`, `source` and `background` stay out.
- A `uponSanitizeAttribute` hook sees every `src` on an `IMG` before the allow-list runs. It keeps the value in a `WeakMap` and sets `data.keepAttr = false`.
- An `afterSanitizeAttributes` hook on each `IMG` reads that value, the `alt` and the declared size, and decides:
  - `cid:` followed by anything: a `cid` picture.
  - An address that parses with the scheme `https:` or `http:`: a `remote` picture. Dropped instead when the declared `width` or `height` is 2 or less: that is a tracking pixel, and it is never fetched and never counted. The sanitiser does not judge `http:`. Main is the one place that decides what may be fetched, and it refuses `http:`.
  - Anything else, or no `src`: dropped.
- A kept `img` is replaced by `<span class="picture-slot" data-picture="{slot}">`. A dropped one is removed. After `sanitiseHtml` the fragment holds no `img` at all.
- Measured in Electron with this hook pair: the hook saw a `cid:`, an `http:`, a `data:`, a `javascript:` and an upper-case `SRC`, no `src`, `srcset`, `style` or `onerror` was left on any `img`, the canary got 0 requests and the filter blocked 0. The control without the hooks returned an `img` that still had its remote address. Both hooks run on DOMPurify's inert document, before the fragment is imported into the page, so no load can start.
- Use a DOMPurify instance of the module's own (`DOMPurify()`), so the hooks cannot leak into another caller.
- **A step 3a defect to fix in the same change.** Measured: with the custom `ALLOWED_URI_REGEXP`, DOMPurify removes `dir="rtl"` and `lang="he"`, because it tests every attribute value against that expression unless the attribute is on its safe list. So no `dir` from a sender has ever survived. Add `ADD_URI_SAFE_ATTR: ['dir', 'lang', 'width', 'height']`. Keep the expression as it is: widening it to `cid:` would also let `<a href="cid:...">` through (measured).
- A link that held a picture: the slot moves out of the `a`, to just after it. An `a` left with no text gets its host as its text, so the link is still there to follow.

### From bytes to a plate

A plate is the sepia picture as it lies on the page. The renderer makes it once, off the main thread, at the size it has on the page, and the page then shows an ordinary image.

1. `src/pictures.ts` asks main for the bytes, one picture at a time, in the order of the letter, and only while that letter is shown. The body is fetched first.
2. It posts the bytes to one module worker, `src/plate.worker.ts`, made with `new Worker(new URL('./plate.worker.ts', import.meta.url), { type: 'module' })`.
3. The worker makes a `Blob` with the sniffed type, decodes and scales it with `createImageBitmap(blob, { resizeWidth, resizeHeight, resizeQuality: 'high' })`, draws it on an `OffscreenCanvas`, reads the pixels, runs `printPlate` over them, and returns `canvas.convertToBlob({ type: 'image/png' })`.
4. The page shows the plate as `<img src="blob:...">` and keeps the original bytes as a second `Blob` for the original-colours view.
5. Both object URLs are revoked when the letter leaves the page.

- Measured in Electron under the step 3a policy: the module worker starts from `'self'`, a `blob:` address loads in an `img`, and the request filter does not see it. For a 1600 x 1067 JPEG the worker took 81 ms to decode, scale and print and 58 ms to encode, and the plate was 1.4 MB.
- Why a worker: `printPlate` alone took 29 to 45 ms for a 1060 x 707 plate and up to 65 ms for 975 x 1300 on the main thread (measured in headless Chromium, three runs). That is two to four frames in which a key would wait, before the decode and the encode are counted.
- Why bake the plate, and not put a CSS `filter` on the original: the filter would run on a 12 megapixel photograph inside the 3D layer on every repaint. A plate is at most 1060 x 1300 px, and showing it costs what any image costs.
- Why PNG: the plate needs its alpha channel, and the PNG encoder was 5 times faster than WebP here (58 ms against 295 ms).
- A worker that fails to start or to decode gives "{name} is not a picture Scriptorium can show." Do not fall back to the main thread.
- `printPlate` and `plateSize` live in `src/plate.ts` as pure functions with no DOM, so the worker imports them and nothing else.

### The sepia plate

**A picture is ink on the page.** Every pixel of a plate has the same colour, the plate ink, and the picture is in the alpha channel. Where the photograph is dark, the ink is dense. Where it is light, there is no ink and the parchment shows. So a picture has no white rectangle behind it, the lamp's flicker and falloff reach its highlights as they reach the page, and a chart on a white ground becomes an engraving in the letter.

`tools/picture-samples/plate.js` is the reference, with the numbers below as its `plate` treatment. `node tools/picture-samples/generate.mjs` renders it on four test pictures drawn by script (a landscape, a portrait, a chart with small text, a night street). The builder writes `src/plate.ts` to give the same pixels and does not import from `tools/`.

For a picture already scaled to its size on the page:

1. **Luma.** Put each pixel on white by its own alpha, then `luma = 0.2126 R + 0.7152 G + 0.0722 B` on the sRGB values, 0 to 255.
2. **Levels.** `lo` is the 1st percentile of luma and `hi` the 99th, limited so that `lo` is at most 40 and `hi` at least 150. `tone = clamp((luma - lo) / (hi - lo), 0, 1)`. A night picture is opened up until its shadows can be read and stays a dark picture. A chart keeps its white ground.
3. **Density.** `density = 0.86 * (1 - tone) ** 1.1`. The ink never reaches full cover, as a print never does.
4. **Grain.** Add `(random - 0.5) * 2 * 0.035 * (0.4 + density)` from a seeded generator (mulberry32, seed `width * 31 + height`). There is more grain in the ink than on bare paper. It breaks the banding of smooth skies and reads as print.
5. **Edge.** Over the outer 10 px the ink thins: multiply the density by `0.35 + 0.65 * (distance / 10)` plus a random `±0.075`. A photograph gets a soft, slightly uneven border in place of a ruled line. A picture with a white ground gets no visible edge at all.
6. **Pixel.** Red 66, green 38, blue 15 (`#42260f`, a little warmer than the writing ink `#3a2210`), alpha `round(density * 255)`.

Tried and rejected, each in `tools/picture-samples/out/sheet.png` beside the plate:

- **A CSS filter chain** (`grayscale(1) sepia(0.85) contrast(0.95) brightness(0.97)`). It gives cold grey shadows and an opaque cream rectangle that matches the parchment at one lamp level only.
- **An opaque duotone** from ink to a fixed paper colour. Better tones, the same rectangle.
- **A halftone screen** (45 degrees, 7 px pitch). It reads as newsprint in a still, but it makes the chart's text unreadable, and under the page's perspective it draws moiré bands across a sky (`out/desk-halftone.png`). The bands would crawl with the parallax.

**Size on the page.** `plateSize(naturalWidth, naturalHeight)`: `k = min(1.8, 1060 / naturalWidth, 1300 / naturalHeight)`, and the plate is the natural size times `k`, rounded. 1.8 is the page's 1080 px over a mail layout's usual 600 px, so a small picture keeps its proportion to the text. No plate is wider than the text column or taller than about one page. In an HTML letter, when the `img` declared a `width`, use that width in place of the natural one, and keep the picture's own proportions.

**On the page.**

```html
<figure class="plate">
  <button type="button" class="plate-view" aria-label="Picture: lake-evening.jpg. Show it in its own colours.">
    <img src="blob:..." width="1060" height="707" alt="" decoding="async" draggable="false">
  </button>
  <figcaption>lake-evening.jpg</figcaption>
</figure>
```

- `figure.plate`: `margin: 0.5em 0 0.7em`, a column, centred. The button has no border, no background and no padding, and `cursor: zoom-in`. Its focus ring is the one `#letter button` already has.
- `figcaption`: 40 px, line height 1.2, ink at 70% opacity, centred, 6 px under the picture. The caption is the file name for a picture part and the `alt` text for a picture in HTML. No caption when that text is empty. Set it with `textContent` and cut it at 120 characters.
- A plate is a block of its own, also where the sender put the `img` inside a sentence.
- Nothing fades or slides in. A plate appears when it is ready.
- While picture parts are on their way, one line under the body says "Fetching 3 pictures." and counts down. A failed one adds its sentence there. The plates of a plain-text letter arrive under the text the user is reading, so nothing the user reads moves.
- In an HTML letter a slot is empty until its plate is ready. When the `img` declared both sizes, the slot holds that space from the start.

`tools/picture-samples/out/desk-plate.png` and `desk-plate-chart-night.png` show the result on the real desk render: the mock letter is laid on the parchment with the same matrix `CSS3DRenderer` gives the page.

**The offer of remote pictures** stands at the top of the body, in the `aside` style:

- "This letter has 6 pictures kept on other servers: img.example.com, cdn.example.net and 2 more. Fetching them tells those servers that you opened this letter, when, and from which internet address."
- One button: "Fetch the pictures". With one picture: "Fetch the picture".
- Name up to three hosts, most pictures first.
- After the click the offer becomes "Fetching 6 pictures." and counts down, then goes. Pictures that failed leave one line: "2 pictures could not be fetched."
- The status line shows nothing for pictures. The offer is its own place.

### The original colours

A click, Enter or Space on a plate opens that picture in its own colours, flat on the screen and as large as the window allows. The page shows a plate at about half its size and at a slant, where a chart's small print cannot be read in any colour (`out/desk-plate-chart-night.png`). So the original goes above the scene, not on the page.

- `#picture` is plain DOM above the scene, a sibling of `#reading`: `role="dialog"`, `aria-modal="true"`, `aria-label="Picture: {caption}"`. The ground is `rgba(5, 3, 2, 0.86)`.
- The picture is an `<img>` on the object URL of the original bytes, with `max-width: 86vw` and `max-height: 82vh`, never enlarged, on a mount of kraft paper with the caption and "2 of 5" along its foot.
- Under it, real buttons: "Previous" (Left arrow), "Next" (Right arrow), "Back to the letter" (Escape). A click on the ground also closes.
- Focus goes to "Back to the letter" on opening and back to the plate's button on closing. Tab stays inside the dialog.
- The scene goes on drawing underneath. Nothing is animated, and there is no sound.
- An animated picture plays here. With `prefers-reduced-motion` it shows its first frame, drawn on a canvas.
- The letter keys K, J and L do nothing while the dialog is open.
- `tools/picture-samples/out/desk-original-view.png` shows the layout.

### Performance in the 3D layer

- The 3D layer never holds an original. It holds plates, each at most 1060 x 1300 px, as ordinary images inside the letter's scrolling box.
- A plate decodes to at most 5.5 MB. Twelve of them are 66 MB at worst, and Chromium decodes an image only when it comes near the view.
- The originals are held as compressed bytes and decoded only in the original-colours view.
- The worker does one picture at a time, so memory for decoding is one picture's worth: at the 40 megapixel limit, 160 MB for a moment, outside the page's thread.
- Not measured: the frame time of the real scene while a letter with twelve plates scrolls. Check it first with the `pictures-many` fixture. The budget is step 3a's: 60 fps at 1920 x 1080, and a key typed while plates arrive appears with no delay. If scrolling drops frames, try in this order: `content-visibility: auto` with `contain-intrinsic-size` on `figure.plate`, then a plate width limit of 800 px, then 6 pictures a time in place of 12.

### Fixtures and tests

**The test pictures** are in `tools/picture-samples/source/`, written by `generate.mjs`: `landscape.jpg` (1600 x 1067), `portrait.jpg` (900 x 1200), `chart.png` (1200 x 800), `night.jpg` (1600 x 900), `landscape-small.webp` (800 x 533), `animated.gif` (two frames) and `icon-32.png`.

**The picture letters are built by `tools/mail-test/server.mjs` at seed time** from those files, so no megabyte of base64 goes into git. Small hand-made parts are in `tools/mail-test/fixtures/pictures/`.

| Letter | What it is | What must show |
|---|---|---|
| `pictures-attached` | A plain body, `landscape.jpg` and `chart.png` as attachments, and the PDF of `attachment.eml` | Two plates under the body with their names. The PDF by name and size. |
| `pictures-plain-related` | `multipart/alternative` with a plain part and a `multipart/related` HTML part that shows `portrait.jpg` by `cid:` | The plain words, then one plate. |
| `pictures-inline-html` | HTML only. `portrait.jpg` by `cid:` between two paragraphs with `alt="Miriam at the lake"`. `night.jpg` by `cid:` inside a link to `https://example.com/`. `icon-32.png` by `cid:`. `landscape-small.webp` as a part nothing refers to. | The portrait between the paragraphs with its caption. The night street after its link, and the link reads "example.com". No icon. The WebP after the body. |
| `pictures-remote` | HTML only. Three `img` on `http://{{PICTURES}}/` (`landscape.jpg`, `chart.png`, and `landscape.jpg` again). One `img` on `http://{{CANARY}}/pixel.gif` with `width="1" height="1"`. One `img` on `http://{{CANARY}}/banner.jpg` with no size. One `img` with `src="data:image/gif;base64,..."`. | The offer counts 3 pictures on 2 servers: the pixel and the `data:` picture are not counted, and the same address twice counts once. Nothing is fetched before the click. After it: three plates (the landscape twice, from one fetch) and "1 picture could not be fetched." The canary's count stays 0, because main refuses its address. |
| `pictures-hostile` | A plain body with: `fake.jpg` (HTML text declared `image/jpeg`), `bomb.png` (a 100-byte PNG whose header claims 30,000 x 30,000), `vector.svg` (with a `<script>` and an `<image href>` on the canary), `animated.gif`, and `big.jpg` (`landscape.jpg` padded to 12 MB) | "fake.jpg is not a picture Scriptorium can show." "bomb.png is too large to show here." `vector.svg` and `big.jpg` by name in the attachment list. One still plate for the GIF. |
| `pictures-many` | A plain body with 14 picture attachments | Twelve plates and a button "Show 2 more pictures". |

- `server.mjs` starts one more plain HTTP server, the picture server, which serves `tools/picture-samples/source/` and counts requests by path. It records the headers of each request. `startTestServer` returns its port, `pictureHits()` and `pictureHeaders()`. Run directly, it listens on port 1981.
- `{{PICTURES}}` is replaced like `{{CANARY}}`.
- The inbox tests of step 3a count the seeded letters. Six more letters change those counts.

`npm test` gains `pictures.test.ts`:

- `sniff` gives the right type and size for each of the seven source files, `null` for `fake.jpg` and for an SVG, and a size over the limit for `bomb.png`. It does not throw on an empty buffer, on the first 10 bytes of each file, or on a JPEG cut in the middle of a segment.
- The body of each picture letter lists the picture parts and the attachments that the table above implies.
- `picture` returns bytes equal to the source file, with the sniffed type. For `fake.jpg` it returns `not-a-picture`, for `bomb.png` `picture-too-large`.
- `fetchRemote` refuses, with no request made: an `http:` address, a port, a user name in the address, an IP address, and a name whose injected lookup returns 127.0.0.1, 10.0.0.1, 169.254.169.254 or `::1`.
- With the picture server as the test origin, `fetchRemote` returns `landscape.jpg`, and the server saw exactly the headers `host`, `user-agent`, `accept` and `connection`. It refuses a redirect to the canary, a body over 5 MB, a 404, and a page of HTML.

`npm test` also gains `src/main/plate.test.ts`. `src/plate.ts` has no DOM in it, so Node runs it. For three made-up pictures of 64 x 48 px (a gradient, a mostly black one, one with transparent pixels), `printPlate` from `src/plate.ts` and from `tools/picture-samples/plate.js` give the same bytes. `plateSize` gives 1060 x 707 for 1600 x 1067, 975 x 1300 for 900 x 1200, and 58 x 58 for 32 x 32. A test may import the reference. App code may not.

The sanitiser runs in the renderer, so its cases are acceptance checks, not `node:test` tests.

**Dev hook.** `window.scriptorium.mail` gains `allowRemotePictures(on)` (the offer for this session, whatever `REMOTE_PICTURES` says), `pictures` (for the open letter: each picture's name or address, its state out of `waiting`, `shown`, `dropped` and `failed`, its plate size and the worker's time) and `remoteFetches` (how many remote requests main has made, asked from main).

### Step 3c acceptance checks

Run them in Electron with `SCRIPTORIUM_USER_DATA` set to an empty temporary folder, `npm run mail:server` running, and `SCRIPTORIUM_PICTURE_TEST_ORIGIN=http://127.0.0.1:1981 npm run dev`.

1. `npm run build` and `npm test` pass. `node tools/picture-samples/generate.mjs` runs and rewrites `out/`.
2. `pictures-attached` shows two plates under the body with their file names, and names the PDF. The plates look like `tools/picture-samples/out/desk-plate.png` and `desk-plate-chart-night.png`: sepia ink, the parchment showing through the light parts, no white rectangle, no hard border.
3. The app's plate is the reference's plate: `plate.test.ts` passes, and the `chart.png` plate in the app looks like the chart in `out/desk-plate-chart-night.png`, with its title and axis numbers readable.
4. Every `img` in `#letter` has a `blob:` address. `#letter` holds no `src` that starts with `http`, `cid` or `data`, and no `srcset`.
5. `pictures-plain-related` shows the plain words and one plate. `pictures-inline-html` shows what its row says, with the plate between the two paragraphs.
6. `pictures-hostile` shows its two sentences, one still plate, and two names in the attachment list. The app stays responsive and the renderer's memory does not jump by gigabytes. The canary's count is 0.
7. `pictures-remote` as shipped shows its words and the offer. Before any click: the offer counts 3 pictures on 2 servers, `remoteFetches` is 0, the picture server's count is 0, the canary's count is 0, and `blocked` is 0.
8. After "Fetch the pictures": three plates and "1 picture could not be fetched." The picture server counts 2 requests with only the four headers, the canary's count is 0, and `blocked` is still 0. Leafing away and back shows the plates with no new request. After a restart the letter asks again.
9. Without `SCRIPTORIUM_PICTURE_TEST_ORIGIN`, "Fetch the pictures" gives "3 pictures could not be fetched." and the picture server's count stays 0: main refuses `http:` and a loopback address.
10. In the shipped build (`REMOTE_PICTURES` is `true`), the offer shows without the dev hook. Opening a letter with remote pictures makes no request to any picture server until the user asks, and then only that letter's pictures load.
11. The hostile letter of step 3a still passes its check 11, read with the new rule for `img`. A sender's `dir="rtl"` on a paragraph now survives.
12. A click on a plate opens the original colours. Left and Right go through the letter's pictures, Escape closes, and focus is back on the plate. The GIF plays there and is still on the page. Tab reaches every plate in the letter, and each has a name that says what it is.
13. `pictures-many` shows twelve plates and the button, and the button shows the other two. While the plates arrive, typing in the draft (after "Back to writing") is never held up, and no frame takes longer than 50 ms.
14. Scrolling `pictures-many` from top to bottom holds 60 fps at 1920 x 1080 on the machine at hand. Say which GPU. Parallax over a letter with plates shows no shimmer on them.
15. Leafing through all six picture letters twice does not grow the renderer's memory without bound: the second round ends within 20 MB of the first.
16. Step 3a's checks 9, 10 and 12 still hold.
17. **The owner's look.** Open three real letters with photographs, one with a chart or a screenshot, and one newsletter. Say whether the sepia is right: too dark, too faint, too brown, too soft. Each answer is one number in `src/plate.ts` and in `tools/picture-samples/plate.js`.

Not checked in the prototypes, so check first:

- Whether Vite 8 builds `new Worker(new URL(...), { type: 'module' })` into a file under `dist/` that `app://bundle/` serves with a JavaScript content type. The prototype used a hand-written worker file.
- Whether `createImageBitmap` with `resizeWidth` decodes a 40 megapixel JPEG inside the worker's memory limit. If it fails, lower the pixel limit until it does not, and say the number here.
- The frame time while scrolling, as "Performance in the 3D layer" says.
- Whether a `figure` inside a `p` (an HTML letter's inline `img`) lays out as a block in Chromium when it is put there with the DOM. If not, split the paragraph at the slot.
- How real mail looks through the plate. The four test pictures are drawings, not photographs.

## Step 4 spec (sealing and sending)

Goal: the user writes a letter on the parchment, says who it is for, presses the seal, and the letter goes out over SMTP from the account of step 3. A read letter can be answered or forwarded. A letter that cannot go is kept, and the user is told why in one plain sentence. Read "Step 3a spec" (the contract, errors, the sheet), "Token lifecycle" in "Step 3b spec", "Desk objects" and "Sound" first.

Facts marked "measured" were settled by throwaway prototypes on the owner's machine on 2026-12-14 with nodemailer 10.6.7, smtp-server 3.21.12, imapflow 2.12.4, hoodiecrow-imap 3.3.1 and Node 26. Provider facts come from the providers' own pages and from their servers' greetings, read on the same day. "Not confirmed" marks what neither said.

Starting state: steps 3a, 3b and 3c are built. The seal stamps and says "This build cannot send yet." The page holds one editor and no heading. `accounts.json` knows each account's IMAP server and nothing about SMTP. A letter's body carries no Message-ID and no recipients. Nothing the user writes is saved.

New dependency: `nodemailer` 10.6.7. New dev dependency: `smtp-server` 3.21.12. Both are in `node_modules` already, older, because hoodiecrow pulls them in. Depend on them by name, so that a hoodiecrow update cannot take them away. nodemailer 10 ships its own types: do not add `@types/nodemailer`. It needs Node 20, and Electron 45.7.0 runs Node 24.

### What step 4 leaves out

- **Attachments.** A letter that leaves is words. Nothing can be attached, and a forward carries no picture and no file. See "Security" for how main makes sure of it. A later step.
- **Bcc.** The heading has To, Cc and Subject. A hidden recipient is rare in a letter, and it needs a second copy of the message, with the Bcc line, for the Sent folder.
- **Drafts on the server.** Drafts are kept on this computer. See "Drafts and the Unsent list".
- **More than one account, aliases, a signature.** The letter goes from the one account, under its own address.
- **An address book on disk.** Suggestions come from the mail read in this session and are forgotten when the app closes.
- **Rich text.** The plain-text rule of the editor stands. The HTML part of "The message" carries direction and nothing else.
- **Delivery reports.** A letter refused after the server took it comes back as a bounce in the inbox, like any letter.
- **Microsoft.** Deferred with its sign-in.

### Provider facts

Each greeting was read by connecting, sending `EHLO [127.0.0.1]` and nothing else.

| Provider | Server | Measured in the greeting | Sent copy |
|---|---|---|---|
| Gmail, Google Workspace | `smtp.gmail.com`, port 465, TLS. Port 587 with STARTTLS also answers. | `AUTH LOGIN PLAIN XOAUTH2 PLAIN-CLIENTTOKEN OAUTHBEARER XOAUTH`, `SIZE 35882577`, `SMTPUTF8` | **Gmail files it.** Google's help page (support.google.com/mail/answer/78892): "Sent messages are automatically copied to the Gmail/Sent folder if your email client uses SMTP", and it tells clients not to save sent messages on the server. |
| iCloud | `smtp.mail.me.com`, port 587, STARTTLS. Port 465 does not answer (measured: no greeting in 9 s). | `AUTH LOGIN PLAIN ... XOAUTH2`, `SIZE 28319744`, `SMTPUTF8` | Not confirmed. Apple's page does not say. |
| Fastmail | `smtp.fastmail.com`, port 465, TLS | `AUTH PLAIN LOGIN XOAUTH2 OAUTHBEARER`, `SIZE 71000000` | Not confirmed. Fastmail has a per-identity setting that saves SMTP mail to Sent, described in a 2009 blog post. Its name and default today were not found. |
| Yahoo | `smtp.mail.yahoo.com`, port 465, TLS | `AUTH PLAIN LOGIN XOAUTH2 OAUTHBEARER`, `SIZE 41697280` | Not confirmed by Yahoo. Forum reports say Yahoo files it. |
| AOL | `smtp.aol.com`, port 465, TLS. It greets as `smtp.mail.yahoo.com`: the same service. | The same as Yahoo | Not confirmed. |
| Proton | Proton Mail Bridge on 127.0.0.1. Port 1025 with STARTTLS by third-party guides. Proton's settings page confirms only that the port and the mode can be changed. | Not measured: no Bridge here | Not confirmed. |

Other facts:

- Google's XOAUTH2 page: "The scope for IMAP, POP, and SMTP access is `https://mail.google.com/`." Step 3b's token is the token SMTP takes. No new scope and no new consent.
- Limits from the providers' pages. Google Workspace: 2,000 messages a day, 100 recipients in one message sent by SMTP, 25 MB. iCloud: 500 recipients in one message, 20 MB. Fastmail: 4,000 messages a day on its smallest plan, 70 MB. Yahoo "does not disclose" its limits. The daily limit of a personal Gmail account was not found on Google's pages.
- Google's SMTP error page lists `550 5.4.5` "Daily user sending limit exceeded" and `552 5.3.4` for a message over the size limit.
- RFC 5322, section 2.1.1: a line "MUST be no more than 998 characters, and SHOULD be no more than 78 characters, excluding the CRLF". RFC 8314, section 3.3: clients "SHOULD implement both STARTTLS on port 587 and Implicit TLS on port 465".
- The quoted sentences were read through a tool that summarises pages, so a word may differ. The greetings were read directly.

Not confirmed, so the owner's check records them:

- Whether Gmail keeps the `Message-ID` Scriptorium writes or puts its own in its place.
- Whether Gmail rewrites `From` when the display name is not the one in the Google account.
- What Gmail answers to a stale access token on SMTP. The local server answers `535`.
- Whether iCloud, Fastmail, Yahoo, AOL and Proton Bridge file the sent copy. The design below does not need to know: see "The copy in Sent".
- How Outlook and other clients lay out a Hebrew `text/plain` part. The HTML part exists so that this does not matter.

### Decisions in one place

| Question | Decision | Why |
|---|---|---|
| Where the heading is | On the parchment, above the body: three one-line fields the quill writes in | It is part of the letter. Step 3a's address line already proved the one-line field with the quill. |
| How an address is checked by eye | A strip in plain type under the page repeats the recipients as Scriptorium read them | A handwriting font at a slant is a poor place to tell `l` from `1`. A wrong address sends a private letter to a stranger. |
| Contacts | Suggestions from senders and recipients of mail read in this session. In memory only. | Typing an address by hand is where the errors are. Nothing new goes to disk. |
| The moment of sending | 10 seconds after the seal is pressed. A second press sends at once. | The press is the gesture. The wait is the one moment a wrong recipient can still be caught. |
| Undo | Escape, "Take it back", or any edit breaks the seal while the wax is warm | Editing already broke the seal in step 2. It fails safe: a letter not sent can be sent again. |
| MIME | `multipart/alternative`: `text/plain` in UTF-8, and an HTML part made from the same text that gives each line its direction | Plain text cannot say which way a line runs. The HTML part can, and carries no style. |
| Line length | No hard wrap, no `format=flowed`. The transfer encoding keeps every line at 76 bytes or less. | Measured. A hard wrap breaks a Hebrew paragraph at the wrong side, and few clients read `format=flowed`. |
| `Message-ID` | `<uuid@domain of the account's address>`, made once per letter in main | It names no machine. It is the same on every retry, which is what makes a retry safe. |
| `Date` | The moment the letter left the page, written in UTC | That is when the user sent it. UTC does not give away the time zone. |
| Sent copy | Gmail: never. Every other server: look in Sent for the `Message-ID`, append only if it is missing. | Gmail is the one provider whose page says it files the copy. For the rest the server itself answers the question. |
| Offline | The letter waits and goes when the connection is back, also after a restart | It is what the user asked for when sealing. |
| Drafts | In `papers.json` on this computer. Not synced to the Drafts folder. | IMAP has no update: each save is an append and a delete, and Scriptorium shows no folder but the inbox. |
| Bcc, attachments | Left out | See above. |

### The heading on the parchment

The draft becomes a heading and a body. `#editor` stays the body, with everything step 1 gave it.

```html
<div id="draft">
  <div id="heading" role="group" aria-label="Letter heading">
    <div class="line"><span class="tag" id="to-tag">To</span>
      <div id="to" class="field" contenteditable="plaintext-only" role="textbox" aria-labelledby="to-tag" spellcheck="false" inputmode="email" autocapitalize="off" aria-autocomplete="list" aria-controls="suggestions"></div>
      <button type="button" id="add-cc">Cc</button></div>
    <div class="line" id="cc-line" hidden><span class="tag" id="cc-tag">Cc</span>
      <div id="cc" class="field" contenteditable="plaintext-only" role="textbox" aria-labelledby="cc-tag" spellcheck="false" inputmode="email" autocapitalize="off" aria-autocomplete="list" aria-controls="suggestions"></div></div>
    <div class="line"><span class="tag" id="subject-tag">Subject</span>
      <div id="subject" class="field" contenteditable="plaintext-only" role="textbox" aria-labelledby="subject-tag" spellcheck="true"></div></div>
  </div>
  <div id="editor" ...as now...></div>
</div>
```

- `#draft` takes the place `#editor` has in `src/page.ts`: it is what is hidden and made inert under the sheet and under a letter. It fills the page box as a column. `#heading` takes its own height and `#editor` takes the rest and scrolls.
- **The fields are step 3a's address line, three times.** Each is a one-line `plaintext-only` element. Pass all three to `mountEditor` in its `fields` list, and the quill, the ink fade and the scratch follow the caret into them with no other change. The caret, selection, IME, spellcheck and undo stay the browser's own.
- **Look.** Tags in the app's type, in a column at the left. Field text at 56 px, line height 1.3. Under the heading, a rule: 2 px, ink at 30% opacity, with 14 px above and below. The plain words "To", "Cc" and "Subject": readability beats mood. The heading takes about 180 px, or 250 px with Cc, and leaves the body ten lines.
- **One line, with no script edit.** `white-space: nowrap; overflow-x: auto` with the scrollbar hidden. A pasted line break then shows as a space, and the value is read with every run of `\r`, `\n` and `\t` turned into one space. Do not clean the DOM: a script edit inside the field breaks undo and IME.
- **Direction.** `unicode-bidi: plaintext; text-align: start` on each field, as on the body. A Hebrew subject runs from the right edge of its field. The tags stay on the left: the layout is English.
- **Enter** in a field goes to the next one, and from Subject to the start of the body. Handle it in `beforeinput` for `insertParagraph` and `insertLineBreak`, never in `keydown`: the Enter that confirms an IME candidate must not move the caret. ArrowDown and ArrowUp also step between the fields. Tab order is the DOM order: To, Cc when shown, Subject, the body, then the seal.
- **Cc** is hidden until the "Cc" button is used, or the letter has one. The button is underlined text like the sheet's buttons.
- **Focus.** A new letter starts in the body, as now: writing comes first, and the seal asks for the recipient if there is none. A reply starts in the body. A forward starts in To.
- Refresh the caret on a field's `scroll`, as on the editor's.

**Addresses.** `src/shared/address.ts` is one pure module with no import, used by the renderer for the strip and by main at the boundary. `src/shared/ipc.ts` stays types only. This file is the one exception to "no code that runs" in `src/shared`, because a rule about what an address is must not exist twice.

```ts
export interface Parsed { name: string; address: string }           // address is ASCII, lower-case domain
export type Token = { ok: true; value: Parsed; raw: string } | { ok: false; raw: string };
/** Splits a To or Cc line on commas and semicolons outside quotes and angle brackets. */
export function parseRecipients(line: string): Token[];
```

- A token is `address` or `name <address>`. Quotes round the name are dropped.
- The local part is 1 to 64 characters of `A-Z a-z 0-9 . ! # $ % & ' * + / = ? ^ _ { | } ~ -` and a backtick, with no dot first, last or doubled. Letters outside ASCII before the `@` are refused: sending to them needs `SMTPUTF8`, which Fastmail and Yahoo do not offer (measured).
- The domain may be in any script. Convert it to ASCII (`new URL('http://' + domain).hostname` works in both processes), then require two or more labels of `a-z 0-9 -`, each 1 to 63 long, 253 in all, and a last label that is not all digits. Measured: nodemailer puts a Unicode domain into `RCPT TO` unconverted, so the conversion must be ours.
- No quoted local part, no comment, no group, no address literal. The whole address is at most 254 characters, the name at most 100 with control characters removed.
- The same address twice counts once. To and Cc together hold at most 50.
- **Never hand nodemailer a line of text as an address.** Measured: the string `b@x.test\r\nRCPT TO:<evil@x.test>` is read as a group and the letter goes to `evil@x.test`. Main passes `{ name, address }` objects made from `Parsed`, and nothing else.

**The address card.** `#recipients` stands left of the page beside the To or Cc line that has focus. During the seal's wait the same words are on the seal's slip.

- It repeats what `parseRecipients` read: "Read as: David Levy <david@example.com>, miriam@example.org. Cc: ...". A token that is not an address has a wavy red underline and followed by "(not an address)". The mark is not colour alone.
- It is not a live region. It mirrors a field that the screen reader already reads.

**Suggestions.** At the head of the same card, `<ul id="suggestions" role="listbox">`, with up to five `role="option"` rows.

- The source is a `Map` from address to `{ name, address, last }` in the renderer: the sender of every letter in the fetched inbox, the To, Cc and Reply-To of every letter opened, and everyone written to in this session. It is never saved and never sent to main. The account's own address is left out.
- It opens when the token under the caret has two characters or more and matches the start of a name, of a word in a name, or of an address. Case is ignored. Newest first.
- ArrowDown and ArrowUp choose (`aria-activedescendant` on the field). Enter or Tab takes the chosen row. Escape closes the list and does nothing else. With no row chosen, Enter and Tab keep their meaning.
- Taking a row replaces the token with `Name <address>, ` by setting the field's text and putting the caret after it. That is a script edit, and the field's undo history starts again there. It never runs during an IME composition (`isComposing`).
- Build this last. If it does not come out clean, leave it out and say so: the strip is what guards the address.

### Reply and forward

The reading bar gets three buttons after "Older": "Reply" (R), "Reply to all" (A) and "Forward" (F), by `event.code` (`KeyR`, `KeyA`, `KeyF`) like K, J and L. "Reply to all" shows only when the letter has a recipient other than the user and the sender.

What a letter must bring for this. `LetterBody` gets one field, and `readBody` fills it from the same `fetchOne`, with `envelope: true` and `headers: ['references']` added. Measured: imapflow then gives `envelope.messageId`, `inReplyTo`, `to`, `cc` and `replyTo`, and `headers` as a buffer of the raw `References` lines.

```ts
export interface LetterBody { /* as before, and: */
	heading: { messageId: string | null; references: string[]; replyTo: Correspondent[]; to: Correspondent[]; cc: Correspondent[] };
}
```

- Main keeps only ids that match `/^<[^\s<>@]{1,200}@[^\s<>@]{1,200}>$/`. The same test runs again when an id comes back from the renderer in a paper.
- IMAP fills an absent `Reply-To` with the sender (measured), so `replyTo` is never empty for a letter with a sender.

`src/reply.ts` holds pure functions from a letter to a `PaperContent`. No DOM.

| | Reply | Reply to all | Forward |
|---|---|---|---|
| To | `replyTo` | `replyTo`, then the letter's `to` without the user's own address | empty |
| Cc | empty | the letter's `cc` without the user's own address and without anyone in To | empty |
| Subject | `Re: ` and the subject, unless it starts with `re:` in any case | the same | `Fwd: ` and the subject, unless it starts with `fwd:` or `fw:` |
| `In-Reply-To` | the letter's `messageId` | the same | none |
| `References` | the letter's `references`, then its `messageId` | the same | the same |
| Body | two empty lines, the attribution, the quote | the same | two empty lines, the forwarded block |

- A subject of "(no subject)" becomes `Re: ` or `Fwd: ` with nothing after it. One prefix, never `Re: Re:`. No translated prefixes: `Re:` is what mail in every language uses.
- `References` keeps the first id and the last 20.
- **The quote** is the letter's text as the page showed it: the plain text, or for an HTML letter the `innerText` of its sanitised body. Each line gets `> ` in front, or `>` when it already starts with `>`. Lines are not rewrapped. Beyond 16,000 characters the quote ends with a line `> [...]`.
- **The attribution** is one line: `On 14 December 2026 at 10:02, David Levy wrote:`. The date is formatted with `Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' })`, because the sentence round it is English.
- **The forwarded block** is `---------- Forwarded letter ----------`, then `From: Name <address>`, `Date:`, `Subject:` and `To:` lines, an empty line, and the same text unquoted.
- Direction needs nothing: the attribution starts with a Latin letter and runs left to right, and a quoted Hebrew line starts with `>` and then Hebrew, so it runs right to left with its `>` on the right.
- When the letter has pictures or attachments, the status line says "Forwarding the words only. Scriptorium cannot forward pictures or attachments yet."
- **The letter on the page is never lost.** If the page holds an unfinished letter, it is saved and set aside first, and the status line says "Your unfinished letter is set aside under Unsent." Then the reply lies on the page, the caret on its first line, above the quote.
- Setting the fields of a new paper is a script edit of an empty sheet. Its undo history starts there, which is right.

### Papers: the contract

A paper is a letter the user has written that has not left. Main owns every paper. Changes to `src/shared/ipc.ts`:

```ts
export type PaperId = string & { readonly __brand: 'PaperId' };
/** What the user wrote, as typed. `to` and `cc` are the lines' own text: main parses them again. */
export interface PaperContent { to: string; cc: string; subject: string; text: string; thread: Thread | null }
/** What ties a reply or a forward to the letter it answers. */
export interface Thread { kind: 'reply' | 'forward'; inReplyTo: string | null; references: string[] }
export type PaperStatus =
	| { kind: 'draft' }
	| { kind: 'sealed'; leavesAt: string }                                        // the wax is warm
	| { kind: 'waiting'; since: string; nextTry: string | null; error: MailError | null } // will be tried again
	| { kind: 'sending' }
	| { kind: 'returned'; error: MailError };                                      // needs the user
export interface Paper { id: PaperId; account: AccountId; content: PaperContent; status: PaperStatus; changed: string }
export type PaperEvent =
	| { kind: 'changed'; paper: Paper }
	| { kind: 'sent'; id: PaperId; to: Correspondent[]; refused: Correspondent[]; copy: 'provider' | 'filed' | 'later' | 'none' };

export type MailErrorKind = /* ... */ | 'bad-letter' | 'no-outgoing-server' | 'recipient-refused' | 'send-refused' | 'too-large' | 'sending-limit' | 'too-many' | 'not-sent';

export interface AccountSummary { /* as before, and: */ name: string }

export interface MailApi {
	/* ... */
	papers(): Promise<Paper[]>;
	/** Makes a draft, or changes one. A sealed or returned paper becomes a draft again. Refused while it is waiting or sending. */
	savePaper(input: { id: PaperId | null; account: AccountId; content: PaperContent }): Promise<Result<Paper>>;
	discardPaper(id: PaperId): Promise<Result<null>>;
	/** Checks the letter and marks it sealed. Sends nothing. */
	seal(id: PaperId, leavesAt: string): Promise<Result<Paper>>;
	/** A sealed or waiting paper becomes a draft. Refused while it is sending. */
	takeBack(id: PaperId): Promise<Result<Paper>>;
	/** A sealed or waiting paper goes now. Resolves when it is queued. What happens next comes through `onPaper`. */
	send(id: PaperId): Promise<Result<null>>;
	onPaper(listener: (event: PaperEvent) => void): void;
	/** The outgoing server, or what to put in the form when none is known. */
	outgoing(id: AccountId): Promise<Result<{ server: ServerSettings | null; suggestion: Omit<ServerSettings, 'username'> | null }>>;
	/** Signs in to the outgoing server once, then keeps it. */
	saveOutgoing(id: AccountId, server: Omit<ServerSettings, 'username'>, request: RequestId): Promise<Result<null>>;
	setName(id: AccountId, name: string): Promise<Result<AccountSummary>>;
}
```

- `onPaper` is the app's first message from main to the renderer: `webContents.send(CHANNEL.paper, event)` to the one window, and in the preload `ipcRenderer.on` wrapped so that the page gets the event object and never the `IpcRendererEvent`. Step 5 will use the same road for the knock.
- Main checks every argument as step 3a says: a line up to 4,000 characters, a subject up to 255, a text up to 500,000, at most 30 ids in `references`, each by the expression above.
- A paper's life, and nothing outside this table can happen:

| From | On | To |
|---|---|---|
| none, `draft`, `sealed`, `returned` | `savePaper` | `draft` |
| `draft` | `seal`, when the letter is valid | `sealed` |
| `sealed`, `waiting` | `takeBack` | `draft` |
| `sealed`, `waiting` | `send` | `sending` |
| `sending` | the server took it | gone, with a `sent` event |
| `sending` | a failure that may pass | `waiting`, with the time of the next try |
| `sending` | a failure that will not pass | `returned` |
| `waiting` | 72 hours since it was sealed | `returned` |
| `sealed` | the app starts | `returned`, kind `not-sent` |
| `sending` | the app starts | `waiting` |
| any but `sending` | `discardPaper` | gone |

- **Only a sealed letter can be sent.** `send` on a draft is refused. So no call can send a letter that did not pass `seal`'s checks.
- `sealed` is stored so that a letter cannot vanish between the press and the leaving. If Scriptorium closes in those 10 seconds, the letter is not sent, and the next launch says so: "Scriptorium closed before the letter to {name} left. It was not sent."
- A paper that was `sending` when the app died may or may not have gone. It is tried again with the same `Message-ID`. The recipient may get it twice. A letter lost in silence is worse than a letter twice.

### Drafts and the Unsent list

**Where papers live.** `src/main/papers.ts`, with no `electron` import, shaped like `accounts.ts`. One file, `papers.json` in `userData`: `{ version: 1, papers: [...], toFile: [...] }`, written to a temporary name and renamed over the old one, with mode `0600`. A file that does not parse is set aside, not overwritten.

- The text is stored as it is, readable by the user's own account on this computer, like the mail store of any desktop client. It is not encrypted with the keyring: a keyring that is reset must not take the user's unsent letters with it.
- A paper is deleted when it is sent or discarded. Removing an account discards its papers, and the button's second label says so when there are any: "Remove {address}? Your letters stay on the server. 2 unsent letters on this computer will be thrown away."
- With no bridge (`npm run dev:web`) nothing is saved, as now.

**Saving.** The renderer calls `savePaper` 1 s after the last `input` in the body or the heading, and at once when a letter or the list is opened, when the window is hidden, and before `seal`. A sheet with four empty fields is not a paper: it is not saved, and a paper that becomes empty is discarded.

**At launch** the page gets the paper that changed last among the drafts and the `not-sent` returns. Set the fields before the first focus. Every other paper is in the Unsent list.

**Not synced to the Drafts folder.** IMAP cannot change a message: each save would append a new draft and delete the last one, with `UIDPLUS` to know which, and a draft edited on a phone in between would have to be merged or lost. Scriptorium shows no folder but the inbox, so it could not show a draft made elsewhere either. The `\Drafts` path is found and kept, as step 3a left it. See "Open decisions".

**The Unsent list** is plain DOM, `#unsent`, in `#corner` before `#account`, a corner tag "Unsent 2" and its card. It is hidden when every paper is on the page. It holds the papers that are not on the page: drafts set aside, letters waiting, letters that came back.

| Paper | The row says | Buttons |
|---|---|---|
| `draft` | "To David Levy. Re: Friday." then "Set aside." | "Open", "Throw away" |
| `waiting` | the same first line, then "Waiting for a connection." or the error's sentence, then "Next try at 14:32." | "Send now", "Take back", "Throw away" |
| `sending` | "On its way." | none |
| `returned` | the first line, then the error's sentence and the server's words small | "Open", "Throw away" |

- "Open" and "Take back" put the paper on the page. The letter that was there is saved and set aside first.
- "Throw away" needs a second activation within 5 s: "Throw away the letter to David Levy?", as account removal does.
- A letter with no recipient reads "To nobody yet." One with no subject reads "No subject."
- Escape closes the panel and returns focus to the editor.

### Sending in the main process

Keep `src/main/smtp.ts`, `compose.ts`, `papers.ts` and `outbox.ts` free of `electron` imports. The clock, the timers, the online test and the window to notify are passed in.

**The provider table.** Each row of `src/main/providers.ts` gets `smtp: Omit<ServerSettings, 'username'>` and `sentCopy: 'provider' | 'check'`, from the table in "Provider facts". Gmail and the mock row are `provider`. Every other row is `check`. The mock row's SMTP is 127.0.0.1 port 1465 with TLS. The Proton row has no `smtp`: Bridge's port is the user's to copy.

**Finding the outgoing server.** An account of step 3a or 3b has none stored. `accounts.json` gets two optional fields per account, `smtp` and `name`, and its version stays 1. `save` must keep both when it replaces an account that signs in again.

1. The stored `smtp`.
2. The table row of the account's IMAP host.
3. For any other server, discovery by the address's domain, as in "Finding server settings": the first `outgoingServer` of type `smtp` in the autoconfig XML, then the MX host, then SRV (`_submissions._tcp` is TLS, `_submission._tcp` is STARTTLS). A reserved domain skips this, as in step 3a.
4. Nothing: the letter comes back with `no-outgoing-server`.

- Main looks for it in the background after the inbox is first fetched, so the first letter does not wait for discovery. What steps 2 and 3 find is stored once a send through it has worked.
- **Never guess a host.** A guess such as `smtp.` and the domain would hand the password to a server nobody named. The form may suggest one: the IMAP host with `imap` changed to `smtp`, or 127.0.0.1 port 1025 with STARTTLS for a loopback IMAP host. The user confirms it.
- **The form** is one more state of the letter of introduction, `outgoing`: "To send letters, Scriptorium needs the outgoing mail server of {domain}." Host, port, and the TLS or STARTTLS choice, with the suggestion filled in, and "Save". `saveOutgoing` signs in with `transport.verify()` (measured: it resolves `true`, or rejects with the same errors a send gives), stores the server, and the status line says "Outgoing server saved. Seal the letter again." A failure shows its sentence on the sheet and keeps the fields. The user name and the password are the account's own. A server that wants others for sending cannot be used yet.
- **An OAuth account sends through the table's host only.** Main never sends an access token to a discovered or a typed server, as in step 3b.

**The transport.** One per attempt, closed afterwards. No pool.

```ts
nodemailer.createTransport({
	host, port,
	secure: security === 'tls',                  // 465
	requireTLS: security === 'starttls',         // 587, 1025: fail if the server will not upgrade
	auth: credential.kind === 'password'
		? { user: username, pass: credential.password }
		: { type: 'OAuth2', user: username, accessToken: await credential.tokens.get(signal) },
	name: '[127.0.0.1]',                         // what EHLO says: never the machine's name
	tls: isLoopback(host) ? { rejectUnauthorized: false } : {},
	connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 60_000, dnsTimeout: 10_000,
	disableFileAccess: true, disableUrlAccess: true,
});
```

- **TLS always.** Measured: with `secure: false` and no `requireTLS`, nodemailer signed in and sent in the clear to a server with no STARTTLS. With `requireTLS: true` the same server gives `ETLS` and no password leaves. A server that supports STARTTLS without announcing it is upgraded anyway (measured).
- `Credential` and `TokenSource` are step 3b's, unchanged. Read `src/main/oauth.ts` as it stands: `get(signal)` returns a token good for 5 more minutes and refreshes first when it is not, `invalidate()` forgets it. nodemailer is given the token and no client ID, so it cannot refresh by itself and all refreshing stays in `TokenSource`. Measured: nodemailer signs in with `AUTH XOAUTH2` from `{ type: 'OAuth2', user, accessToken }`.
- **A refused token is retried once**, as IMAP does it: on `EAUTH` with an `oauth` credential, call `tokens.invalidate()` and try once more. A refresh that throws `expired` goes the step 3b way: the secret is forgotten, the account needs its sign-in again, and the letter comes back with `sign-in-expired`.
- `name` pins what nodemailer 10.6.7 already does (measured: it says `EHLO [127.0.0.1]`). The machine's host name must never be what `EHLO` says: a server may copy it into a `Received` line that every recipient can read.
- Measured: `transport.close()` does not stop a send that is waiting for the server's answer. So a send cannot be cancelled once it has started, and nothing offers to.

**The message.** `src/main/compose.ts` is pure: from a `PaperContent`, the account's address and name, an id and a date, to an envelope and the bytes. It is the one place a letter becomes MIME.

```ts
export interface Letter { from: Parsed; to: Parsed[]; cc: Parsed[]; subject: string; text: string; thread: Thread | null }
/** Parses and checks what the user wrote. The error is the sentence the seal shows. */
export function toLetter(content: PaperContent, account: { address: string; name: string }): { ok: true; letter: Letter } | { ok: false; error: MailError };
export function letterHtml(text: string): string;
export function build(letter: Letter, messageId: string, date: Date): Promise<{ envelope: { from: string; to: string[] }; raw: Buffer }>;
```

- Build the bytes once, with nodemailer's `MailComposer` (`import MailComposer from 'nodemailer/lib/mail-composer'`, then `new MailComposer(mail).compile()`, `getEnvelope()` and `build()`), and send exactly those bytes with `sendMail({ envelope, raw })`. Measured: the server receives them byte for byte. The same bytes go to Sent. They are kept in the paper, in base64, while it is `sending` or `waiting`, so every retry is the same message.
- **The mail object is made field by field from a `Letter`:** `from`, `to`, `cc`, `subject`, `text`, `html`, `messageId`, `date`, `inReplyTo`, `references`, `disableFileAccess`, `disableUrlAccess`. No object from the renderer is ever spread into it.
- **`text/plain`** is the user's text: line ends made `\n`, `NUL` and the other C0 controls except tab and line feed removed, nothing wrapped, no signature added, no bidi control character added. The text is stored in logical order, which is all a plain part can do for Hebrew. nodemailer writes `charset=utf-8`, turns every line end into CRLF and picks the transfer encoding. Measured: `7bit` for short ASCII, `quoted-printable` for a 1,200 character ASCII line, `base64` for Hebrew and Russian, and no line over 76 bytes in any of them. Leave the choice to it. English text forced into `base64` is a third larger and cannot be read in the raw message.
- **`text/html`** exists to carry direction. `letterHtml` turns each line into `<div dir="rtl">` or `<div dir="ltr">` by its first strong character, the rule the editor shows with `unicode-bidi: plaintext`. A line with no strong character takes the direction of the line before it. An empty line is `<div><br></div>`. The text is escaped (`&`, `<`, `>`, `"`). The document is `<!DOCTYPE html><html><body>` and the lines: no `style`, no `class`, no font, no colour, no link, no picture. A quoted line stays a line that starts with `&gt;`. So the recipient sees the letter in their own type with each line running the way it ran on the parchment, in a client that would lay out the plain part left to right. Explicit `rtl` and `ltr`, not `dir="auto"`: whether every mail client's HTML engine knows `auto` was not confirmed, and the explicit values are right either way.
- Measured: with both parts nodemailer writes `multipart/alternative` with the plain part first, and the letter read back through `readBody` gives the plain text unchanged, Hebrew, Russian and a 1,500 character line included.
- **`Subject`**: control characters, CR and LF become spaces, then trim, 255 characters at most. nodemailer encodes it as UTF-8 encoded words and folds it (measured).
- **`From`**: `{ name, address }`. The name is the account's `name`, set in the account panel in a text field "Your name, as your letters show it", up to 100 characters. With none, the address stands alone.
- **`Message-ID`**: `<` + `crypto.randomUUID()` + `@` + the ASCII domain of the account's address + `>`. Made on the first `send` and stored in the paper.
- **`Date`**: the time of that first `send`. nodemailer writes it as `+0000` (measured). A letter that waited for a connection keeps the date it was sent on, which is the truth.
- **`In-Reply-To` and `References`** from `thread`, each id checked again.
- **Nothing else.** nodemailer adds only `MIME-Version`, `Content-Type` and `Content-Transfer-Encoding` (measured). No `User-Agent`, no `X-Mailer`: the letter does not say what wrote it.
- No `Bcc` header can be written, because no field feeds one.

**The outbox.** `src/main/outbox.ts` runs one attempt at a time per account, in the order sealed.

1. `send(id)`: the paper must be `sealed` or `waiting`. On the first send, check the rate limits, build the bytes, store the id, the date and the bytes, and mark it `sending`.
2. Find the outgoing server and the credential. Open the transport and send.
3. Sort the outcome:

| What nodemailer gives (measured) | Outcome |
|---|---|
| Resolves, `rejected` empty | sent |
| Resolves, some of `rejected` | sent to the others. The paper stays, `returned` with `recipient-refused`, its To cut down to the refused addresses and its Cc emptied, so the user can correct them and seal again. |
| `EENVELOPE`, all recipients refused (`responseCode` 550 on `RCPT TO`) | `returned`, `recipient-refused` |
| `EDNS`, with `net.isOnline()` false | `waiting`, `offline` |
| `ETIMEDOUT` "Connection timeout", `ECONNECTION` | `waiting`, `timeout` |
| `ESOCKET` with `originalCode` `ENETUNREACH`, `EHOSTUNREACH`, `ECONNRESET` or `EPIPE` (not measured) | `waiting`: `offline` when `net.isOnline()` is false, else `timeout` |
| Any `responseCode` from 400 to 499, for example `EMESSAGE` with 451 | `waiting`, `send-refused` with the server's words |
| `EMESSAGE` with 552 | `returned`, `too-large` |
| A response that holds `5.4.5` | `returned`, `sending-limit` |
| Any other `responseCode` from 500 to 599 | `returned`, `send-refused` |
| `EAUTH` (535) | `returned`, `sign-in-refused`, or the retry above for OAuth |
| `ETLS` | `returned`, `no-encryption` |
| `ESOCKET` with `originalCode` of a certificate error | `returned`, `certificate` |
| `ESOCKET` with `originalCode` `ERR_SSL_WRONG_VERSION_NUMBER`, or `ETIMEDOUT` "Greeting never received" | `returned`, `wrong-security` |
| `ESOCKET` with `originalCode` `ECONNREFUSED` | `returned`, `refused` |
| `EDNS`, online | `returned`, `host-not-found` |
| Anything else | `returned`, `unknown` |

4. A waiting letter is tried again 30 s later, then after 2 minutes, then 10, then every 30. While anything waits, look at `net.isOnline()` every 15 s and try at once when it turns true. "Send now" tries at once.
5. At launch, waiting letters are tried as soon as the account has its credential. The status line says "1 letter is still waiting to go." first.
6. When the app is asked to quit while a letter is `sending`, hold the quit for up to 10 s so the attempt can end. A waiting letter does not hold it.

- nodemailer's errors carry `code`, `command`, `responseCode`, `response`, and for socket errors `originalCode`, the code Node gave. `src/main/errors.ts` gets one more pure function, `mapSmtpError`, that reads those fields and returns the kinds above with step 3a's sentences where the kind is step 3a's. In those sentences the ports are SMTP's: "Port 465 goes with TLS. Ports 587 and 1025 go with STARTTLS."
- **Rate limits**, kept in memory in main: one attempt at a time per account, at most 20 letters accepted in any 10 minutes and 150 in any 24 hours. A letter over the limit comes back with `too-many`. A person writing letters never meets these numbers. A fault or a hostile page that calls `send` in a loop does, long before a provider's own limit locks the account.

**The copy in Sent.** After the server took the letter, when the row says `check`:

1. Wait 5 s, so a provider that files the copy itself has done it.
2. Through the account's IMAP session: lock the `\Sent` folder found in step 3a, and search it for the letter's id, `client.search({ header: { 'message-id': id } }, { uid: true })`.
3. Found: done, the provider filed it. Not found: `client.append(path, raw, ['\\Seen'], date)`.

- Measured on hoodiecrow: the search finds nothing before the append and the one message after it, and the copy has `\Seen`.
- So the question "does this provider file the copy" is put to the server each time, and a provider that changes its mind, or a user who changes Fastmail's setting, gets one copy either way. Running the step twice gives one copy.
- The copy can still double when a provider files its own later than 5 s. Accepted: a second copy in Sent harms nothing.
- With `provider` (Gmail) nothing is searched or appended.
- An account with no `\Sent` folder gets no copy, and the `sent` event says `none`.
- **A copy that cannot be filed never fails the letter.** The letter has gone. The job `{ account, id, raw, since, tries }` goes to `toFile` in `papers.json` and is tried again at the next IMAP operation that works and at launch. It is dropped after 5 tries or 7 days, with a line in the log.

### Errors as plain sentences

New kinds. The others are step 3a's table, with the outgoing host and port.

| Kind | Sentence |
|---|---|
| `bad-letter` | One of: "Write who the letter is for on the To line." "\"{token}\" is not an email address. Check the To line." (or "the Cc line") "A letter can go to 50 people at most. This one has {n}." "This letter is too long to send." |
| `no-outgoing-server` | "Scriptorium does not know the outgoing mail server of {domain}." With a button "Set the outgoing server". |
| `recipient-refused` | "{host} does not accept the address {address}. Check it and seal the letter again." With more than one: "these addresses: {a}, {b}". After a letter that went to the others: "The letter went to the others. {host} does not accept {address}. Correct it to send this copy." |
| `send-refused` | "{host} refused to take the letter." While waiting: "{host} cannot take the letter now. Scriptorium will try again." |
| `too-large` | "{host} says this letter is too large." |
| `sending-limit` | "{name} says this account has sent as much as it may today. The letter is kept. Try again tomorrow." |
| `too-many` | "Scriptorium sends 20 letters in 10 minutes at most. Try again in {n} minutes." |
| `not-sent` | "Scriptorium closed before the letter to {name} left. It was not sent." |
| `offline`, for a letter | "No connection. The letter to {name} waits and will go when the connection is back." |
| `sign-in-refused`, for a letter | Step 3a's sentence for the provider, then "The letter is kept." |

- The server's own words go in `detail`, shown small after "The server said:", cut at 200 characters, as in step 3a. For `send-refused`, `recipient-refused` and `sending-limit` they are often the real reason.
- `{name}` for a letter is the first recipient's name, or address, and "and 2 others" when there are more.

### The seal

The stamp's animation is step 2's and does not change: the arc, the press, the return, the impression. Step 4 gives it something to do.

**Pressing the seal.** Everything in this list happens inside the click or key handler, before any answer from main.

1. A letter or the list is on the page: `seal-rock`, "Go back to your letter first. The seal is for what you write."
2. No bridge: step 2's stamp, and "Sealed. Open Scriptorium as an app with a mail account to send." No account, or the account needs its sign-in: `seal-rock`, "Sign in before you send.", and the sheet shows.
3. The page is empty, body and subject: `seal-rock`, "Nothing to seal. The page is empty."
4. The account has no outgoing server, and the search for one has ended: `seal-rock`, the `no-outgoing-server` sentence, and the form shows. The renderer knows this from `outgoing`, asked once after the inbox is first fetched and again after the form is saved.
5. `parseRecipients` on To and Cc. A fault: `seal-rock`, the `bad-letter` sentence, and focus goes to the field at fault.
6. Otherwise the letter is sealed. The stamp goes, `seal-stamp` sounds at the press, the impression appears. The status line says "Sealed for David Levy and 2 others. It leaves in 10 seconds. Escape takes it back." and holds it for the whole wait. With no subject, add "It has no subject." The seal's slip shows the sentence, the recipients and a button "Take it back". The renderer saves the paper and calls `seal`.

- If `seal` answers with an error, which only a difference between the two processes could cause, the seal breaks with main's sentence.
- `createStatus` gets a way to hold a sentence until told otherwise. The 4 s fade stays the default.

**While the wax is warm.** The 10 seconds run on the clock (`Date.now()`), with a `setTimeout` for the end, as the candle does.

- **The impression glows and cools.** At the press its material gets `emissive` `#ff5a1e` at intensity 0.9, and the intensity falls in a straight line to 0 over the 10 seconds. The cooling wax is the countdown: while it glows, the seal can be lifted. No number ticks anywhere, and the status line is not rewritten every second. With `prefers-reduced-motion` the glow still fades: a light changing is not motion, as "Desk objects" says.
- The seal's label is "Seal: send now".
- **Taking it back:** Escape while the focus is in the draft, on the seal's button or on `body`; the "Take it back" button; or any `input` in the body or the heading. The impression shrinks away as in step 2, `takeBack` is called, and the status line says "The seal is broken. The letter was not sent." No sound.
- **Sending now:** the seal activated again, by click or Ctrl+Enter, 600 ms or more after the press. Sooner than that it is a double click and does nothing.
- Opening a letter or the list does not stop the wait. The strip and its button stay.
- Escape elsewhere keeps its own meaning: it closes a panel, or leaves a letter.

**Leaving.** At the end of the wait, at once:

1. `send(id)` is called.
2. `letter-close` sounds. The four fields are emptied and the impression shrinks away. 350 ms later a fresh sheet is there and `sheet` sounds. 600 ms after the leaving `pigeon` sounds, panned 0.5: the bird leaves by the window on the right of the room. With reduced motion, `letter-close` at once, the fields are empty at once, and `pigeon` still sounds at 600 ms.
3. The status line says "The letter is on its way."
4. The page is a new, empty letter with the caret in the body. The user can write the next one while the first is still going.

Rules for the pigeon:

- **It sounds when the letter leaves the page, not at the `sent` event.** The leaving is the user's own moment: the wait ends or the seal is pressed again, the page empties, and the status line says "The letter is on its way." The bird says the same thing. The `sent` event comes when the server answers, which can be seconds, an hour or the next launch later, and by then the user is writing the next letter. A late sound is worse than none.
- **The 600 ms is a timer on the clock, not part of an animation.** It puts the coo after the fold's pat (0.36 s into `letter-close`) and the first wing clap at 1.1 s, after the fresh sheet has landed (0.85 s). So the three sounds do not cover each other.
- **Send now.** A second press of the seal makes the letter leave at once, and the pigeon follows by the same 600 ms.
- **Reduced motion** does not silence it. Sound is not motion. `sheet` is dropped there because no sheet slides in. The pigeon has no picture, so it stays.
- **Mute:** nothing sounds. The sentence "The letter is on its way." is the message.
- **A letter that waits for a connection.** The pigeon has flown when the letter left the page. If the letter then waits, `thud` and the waiting sentence say so, as now. Later tries, a try at launch, "Send now" in the Unsent list and the final `sent` event are silent. One letter gets one pigeon each time it leaves the page: a returned letter that is sealed again gets another.
- **A window hidden at the end of the wait:** the audio context is suspended, so nothing sounds, and nothing is played later.
- **The candle** does not silence it. It is the sound of the user's own action.
- **No bridge** (`npm run dev:web`): nothing leaves the page, so no pigeon.
- The pan is fixed at 0.5. The window is on the right of the room, where the moonlight comes from, and the door, where mail comes in, is on the left at -0.6. Mail comes in by one side and goes out by the other.
- If the coo and the wings play over a `seal-stamp` of the next letter, both play. The pigeon never starts twice within 40 ms, by the engine's own rule.

**What comes back**, through `onPaper`:

| Event | What the user gets |
|---|---|
| `sent` | "Sent to David Levy and 2 others." No sound: the stamp was the sound of sending. |
| `sent`, with `refused` | The `recipient-refused` sentence for a letter that went to the others, `thud`, held 10 s. The copy for the refused address is in Unsent. |
| `changed` to `waiting` | The error's sentence, `thud`. The Unsent button appears with its count. Only the first time a letter starts to wait: later tries say nothing. |
| `changed` to `returned` | The error's sentence, `thud`, held 10 s. If the page is still empty, the letter is put back on it with its fields as they were, and focus goes to the field at fault when there is one. If the user has begun another letter, the returned one is in Unsent, and the sentence ends "It is under Unsent." |

- A returned letter is a draft the moment the user edits it.
- `sending-limit`, `too-large` and `sign-in-expired` come back the same way. For `sign-in-expired` the letters object also says "Letters: sign in again", as in step 3b.

**Sounds.** No new file. These rows are added to the table in "Sound in the app":

| Moment | Sound |
|---|---|
| The seal presses a valid letter | `seal-stamp`, at the press, as now |
| The seal is refused (empty page, no recipient, a bad address, a letter on the page) | `seal-rock`, at once |
| A sealed letter leaves the page | `letter-close` at once, `sheet` 350 ms later, `pigeon` 600 ms after the leaving, panned 0.5. With reduced motion, `letter-close` at once and `pigeon` at 600 ms, with no `sheet`. |
| A letter starts to wait, or comes back | `thud`, by step 3a's rule for error sentences |
| A reply or a forward is laid on the page | `sheet` |
| The seal is taken back; the letter is sent | none |

**Dev hook.** `window.scriptorium.papers`: `list()` (from main), `page` (the id on the page), `sealed` (the wait's end time or null), `wait(ms)` (sets the length of the wait for this session, so a check need not take 10 s), `contacts` (the suggestion map's size).

### Security

- **Header injection.** Every header value is made in main from a checked field. Addresses are `Parsed` objects and never text. The subject and the names lose their control characters. Message ids pass one strict expression. Measured on nodemailer 10.6.7: a CR LF in a subject becomes spaces, in a name it is encoded inside the encoded word, and in an `In-Reply-To` it becomes a space. So nodemailer alone already keeps a new header out. The checks are there so that the letter is also right, and so that an address string is never parsed by anyone but `address.ts`.
- **No attachment can leave.** The mail object is built from named fields, so `attachments`, `alternatives`, `headers`, `raw`, `envelope`, `icalEvent`, `list` and `dkim` cannot arrive from the renderer. `disableFileAccess` and `disableUrlAccess` are set on the composer and on the transport. Measured: with them, an attachment given by path is refused with `ESTREAM` and `originalCode` `EFILEACCESS`. If a later change did let an attachment field through, nodemailer still could not read a file or fetch an address.
- **The renderer shows mail from strangers, and it can call `send`.** What stands between a hostile letter and the user's outbox: the sanitiser and the content security policy of step 3a, which keep a letter from running script; the rule that only a paper that passed `seal` can be sent; and the rate limits in main. A hostile page that got through all of step 3a could still send 20 letters. It could not send 2,000.
- **Passwords and tokens** go only to the outgoing server found by the rules above, over TLS, with the certificate checked. The one exception is step 3a's: a loopback host, for Proton Mail Bridge.
- **What leaves the app** is now IMAP, discovery, the remote pictures the user asked for, and SMTP to the account's own outgoing server. nodemailer uses Node's sockets, so the request filter does not see it and needs no change.
- **Nothing about the machine is in the letter:** no host name in `EHLO` or in the `Message-ID`, no time zone in `Date`, no client name in any header. The provider still writes the sender's internet address into a `Received` line, as it does for every client.
- **Logs** never hold a password, a token, an address line, a subject or a body. A failure logs the paper's id, the error's `code` and the `responseCode`.
- `papers.json` has mode `0600`.

### Testing without a real account

**The local SMTP server is `tools/mail-test/smtp.mjs`**, built on `smtp-server`, about 120 lines. It exports `startSmtpServer({ port, secure, imap, filesSent, starttls })`.

- `secure: true` is TLS from the first byte. `secure: false` offers STARTTLS, and `starttls: false` takes STARTTLS away (`disabledCommands: ['STARTTLS']`, measured to give `ETLS`). Measured: smtp-server's built-in certificate has expired. The loopback exception accepts it, and with the exception switched off it is the certificate test.
- It signs in `alice` with `s3cret` by `PLAIN` and `LOGIN`, and by `XOAUTH2` with the token the OAuth mock last gave out, set through `setToken` as on the IMAP server.
- It behaves by the recipient's local part, so a test needs no switch:

| Recipient | What the server does |
|---|---|
| `nobody@...` | refuses the address: `550 5.1.1 No such user` |
| `full@...` | refuses the message: `552 5.3.4 Message too big` |
| `limit@...` | refuses the message: `550 5.4.5 Daily user sending limit exceeded` |
| `later@...` | answers `451 4.7.0 Try again later` the first time, then takes it |
| `slow@...` | takes it after 3 s |
| `drop@...` | closes the connection after the message and before the answer, once |
| anyone else | takes it |

- A message for `alice@scriptorium.test` or `alice@oauth.scriptorium.test` is put in that user's inbox with hoodiecrow's `imap.appendMessage('INBOX', [], false, raw)`, the call hoodiecrow's own SMTP helper uses. So a letter sent to oneself can be read back with the app's own reader. With `filesSent: true` the server also puts a copy in Sent, as Gmail does.
- It records every message: `messages` holds the envelope, the bytes, whether the session was encrypted, what `EHLO` said and how the client signed in.
- `startTestServer` starts it too and returns its port. `npm run mail:server` listens on 1465 (TLS) and 1587 (STARTTLS) and prints both. With `--files-sent` it files a copy of every letter in Sent.
- One more fixture, `thread.eml`: a letter to `alice@scriptorium.test` and one other address, with a Cc, a `Reply-To` that is not its sender, a `Message-ID`, and `References` with two ids. One more seeded letter changes the counts in the inbox tests.

`npm test` gains:

- `address.test.ts`: good and bad addresses, a name with a comma in quotes, both separators, a Hebrew domain turned to ASCII, a Hebrew local part refused, a group and an address literal refused, the same address twice, 51 recipients.
- `compose.test.ts`: `toLetter` gives each `bad-letter` sentence. `letterHtml` gives `rtl` for a Hebrew line, `ltr` for an English and a Russian one, the line before for a line of digits, and escapes `<script>`. The built message has the id, the date in `+0000`, `In-Reply-To` and `References` as given, no line over 78 bytes for a Hebrew, a Russian and a 1,500 character line, and no header named `Bcc`, `User-Agent` or `X-Mailer`. A subject and a name with CR LF in them produce no extra header.
- `smtp.test.ts`, each against its own server: a letter goes by TLS and by STARTTLS with a password, and by TLS with a token. The server saw an encrypted session and `EHLO [127.0.0.1]`. The letter sent to oneself, read through `readBody`, has the text that was written, Hebrew and Russian included. A wrong password, a closed port, TLS to the STARTTLS port, a server with no STARTTLS and a certificate refused each give their kind, and with no STARTTLS the server saw no `AUTH`. A stale token is refreshed once and the letter goes. A revoked one gives `sign-in-expired`.
- `outbox.test.ts`, with a clock and timers passed in: `nobody` gives `recipient-refused`. One good and one refused recipient give a `sent` event and a returned paper for the refused one. `later` waits and goes on the next try. `full` and `limit` give their kinds. Offline waits, and goes when the online test turns true. The 21st letter in 10 minutes gives `too-many`. `send` on a draft is refused. A paper left `sealed` by a dead process is `returned` with `not-sent` after a restart, and one left `sending` is `waiting` and then goes with the same `Message-ID`.
- The Sent copy: with `check` and a plain server, Sent holds one copy with `\Seen`, and running the step again leaves one. With `filesSent`, nothing is appended and Sent holds one. With `provider`, the IMAP server sees no search and no append. With IMAP down after the send, the event says `later`, the job is in `toFile`, and it is filed when IMAP is back.
- `papers.test.ts`: saved papers read back; the file has mode `0600`; a corrupt file is set aside; removing an account discards its papers.
- `imap.test.ts`: `readBody` gives `heading` with the id, the references and the recipients of `thread.eml`, and a null id and an empty `references` for `no-subject.eml`.
- `src/main/reply.test.ts` runs `src/reply.ts`, which has no DOM: each cell of the table in "Reply and forward", `Re:` not doubled, a quote of a quote, the 16,000 character cut, the references cut.

Tests assert what a caller of these modules sees and what the server received. None reaches into nodemailer.

### Work order

Suggested files. Main: `smtp.ts`, `compose.ts`, `papers.ts`, `outbox.ts`, and changes to `providers.ts`, `discover.ts`, `accounts.ts`, `errors.ts`, `imap.ts` and `handlers.ts`. Shared: `ipc.ts`, `address.ts`. Preload: the new channels and `onPaper`. Renderer: `heading.ts` (the fields, the strip, suggestions), `papers.ts` (the page's paper, saving, the seal's wait as one discriminated union), `unsent.ts`, `reply.ts`, and changes to `objects.ts` (the seal), `reading.ts`, `sheet.ts`, `account.ts`, `page.ts`, `main.ts`, `index.html` and `style.css`.

Each unit ends in something that can be run.

1. `address.ts` and `compose.ts`, with their tests. No network.
2. `tools/mail-test/smtp.mjs`, `smtp.ts`, the provider table and `mapSmtpError`, with `smtp.test.ts`.
3. `papers.ts` and `outbox.ts`, the Sent copy, the contract and the handlers, with their tests. A letter can now be sent from the dev hook.
4. The heading and the strip. Step 1's checks again, in all four fields.
5. The seal: pressing, the wait, leaving, what comes back.
6. The Unsent list, saving, and the launch states.
7. Reply and forward.
8. The outgoing server form and the name field.
9. Suggestions.

### Step 4 acceptance checks

Run 2 to 20 in Electron with `SCRIPTORIUM_USER_DATA` set to an empty temporary folder, `npm run mail:server` running, and `SCRIPTORIUM_OAUTH_MOCK=http://127.0.0.1:1982 npm run dev`. Sign in as `alice@scriptorium.test`.

1. `npm run build` and `npm test` pass. Every test of steps 3a, 3b and 3c still passes.
2. The page shows To, Subject and the body. The quill writes in each, each character is written on under the nib, and the caret is where the nib is. Tab, Shift+Tab and Enter move through the fields in order. "Cc" adds its line.
3. Step 1 holds in all four fields: typing, paste, selection and undo in English, Russian and Hebrew. A Hebrew subject runs from the right. With an IME, the Enter that confirms a candidate does not leave the field. A pasted line break does not make a second line.
4. With `david@example.com, "Levy, Miriam" <miriam@example.org>; nobody` in To, the strip shows two recipients and marks `nobody`. The seal rocks, names `nobody`, and focus is in To.
5. The seal with an empty To says to write who the letter is for. With an empty page it says so. With a letter open it says to go back first. None of the three seals anything.
6. The first seal with a valid letter rocks and says "Scriptorium does not know the outgoing mail server of scriptorium.test.", and the form shows. Port 1466 gives the refused sentence and keeps the fields. 127.0.0.1, 1465 and TLS are saved, and the letter is still on the page.
7. A letter to `alice@scriptorium.test` with an English, a Hebrew and a Russian paragraph: the stamp, the glow, the sentence with the name, the strip with "Take it back". After 10 s the page is empty, `letter-close`, `sheet` and `pigeon` play in that order, and then "Sent to alice@scriptorium.test." A key typed during any of it appears with no delay.
8. F5: the letter is in the pile. Opened, it reads as written, each paragraph in its direction. In the SMTP server's record: an encrypted session, `EHLO [127.0.0.1]`, a `Message-ID` on `scriptorium.test`, a `Date` in `+0000`, two parts, no line over 78 bytes, and no header that names Scriptorium or this machine.
9. The Sent folder of the test account holds the letter once, read. Start the mail server again with `--files-sent`, which makes its SMTP side file a copy as some providers do, and send another letter: Sent holds that one once too.
10. Escape in the wait breaks the seal, and the server's record does not grow. So does typing a character. So does "Take it back". A second Ctrl+Enter one second after the first sends at once. A double click on the seal does not.
11. With `prefers-reduced-motion`: no travel, the impression and its fading glow, `letter-close` and then `pigeon`, no `sheet`, and the same sentences.
12. Quit during the wait. At the next launch the letter is on the page with "Scriptorium closed before the letter ... left. It was not sent.", and the server's record did not grow.
13. To `nobody@scriptorium.test`: the letter comes back on the page with the refused-address sentence and the server's words. To `alice` and `nobody` together: `alice` gets it, and Unsent holds a copy for `nobody` alone.
14. To `full@` and `limit@`: each sentence, and the letter is kept. To `later@`: the waiting sentence, "Unsent: 1", then "Sent to ..." within a minute with no action.
15. Stop the SMTP server and seal a letter: it waits. Start the server: it goes within 30 s. Stop it, seal, quit, start the server, start the app: "1 letter is still waiting to go.", then it goes. A letter that waits and goes later plays `pigeon` once, at the leaving, and nothing when it goes.
16. With a letter half written, open a letter and press R. The reply is on the page: To is the sender, the subject has one `Re:`, the body has the attribution and the quote, the caret is above them. Unsent holds the unfinished letter, and "Open" brings it back as it was. Seal the reply: the server's record has `In-Reply-To` and `References` with the first letter's id.
17. "Reply to all" on the `thread` fixture fills To with its Reply-To address and its other To recipient, and Cc with its Cc, without the user's own address. F forwards with `Fwd:`, the block and an empty To with the caret in it. On `pictures-attached` the status line says that only the words go.
18. As `alice@oauth.scriptorium.test`, signed in through the browser: a letter goes with no form and no question. With the token changed on the servers, the next letter still goes and the mock saw one refresh. With the mock revoked, the letter comes back with the sign-in sentence, and the letters object says "Letters: sign in again".
19. Type `al` in To after opening a letter from Alice: the suggestion shows. ArrowDown and Enter take it. Escape closes the list and leaves the letter unsealed.
20. `papers.json` holds no paper after everything is sent. `accounts.json` holds the outgoing server and no readable password. The app's log holds no address, subject or body. `scriptorium.mail.blocked` is 0. Removing the account with a paper in Unsent names it in the question and then discards it.
21. Steps 1 to 3 still hold: step 2's checks 3 to 10, step 3a's 7 to 14, and frame time inside the budget with the heading on the page. Say which GPU.
22. **The owner's check, with a real Gmail account.** Nobody else can run it. Use a normal profile (`npm run dev`, no `SCRIPTORIUM_USER_DATA`), signed in with an app password.
    1. In the account panel, set your name.
    2. Write to your own Gmail address. Subject: a few words in English and in Hebrew. Body: a paragraph in English, one in Hebrew, one in Russian, and one very long line. Press the seal. No form may ask for a server.
    3. While the wax glows, read the strip, then press Escape. Expect "The seal is broken." and no letter in Gmail.
    4. Seal again and let it go. Expect "Sent to ..." within a few seconds.
    5. Press F5. The letter is in the pile and reads as written.
    6. In Gmail on the web: the Sent folder has the letter exactly once. The letter in the inbox shows your name, and its Hebrew paragraph is right-aligned.
    7. Open "Show original" there. Write down: whether `Message-ID` ends in `@gmail.com` with Scriptorium's id or Google replaced it, whether SPF and DKIM pass, and that no line names Scriptorium or your computer.
    8. In Scriptorium, reply to that letter and send. In Gmail the two are one conversation.
    9. Switch the network off, seal a letter, and expect the waiting sentence. Switch it on: the letter goes within 30 s with no action.
    10. Send one letter to an address at another provider and read it there. Say whether the Hebrew reads right.
    11. If the account also signs in with Google (step 3b): sign in that way and repeat 2 and 4. This is the only check of XOAUTH2 against Gmail's SMTP server.
    12. If you have an iCloud, Fastmail or Yahoo account: send one letter from it and count the copies in its Sent folder. One is right. Two means that provider files late: say which.

Not checked in the prototypes, so check first:

- Whether three more one-line fields cost anything in the 3D layer, and whether the caret maps right in a field that has scrolled sideways.
- Whether `beforeinput` with `insertParagraph` fires for Enter in a `plaintext-only` element in Electron 45, and stays silent for the Enter that ends an IME composition. If not, use `keydown` with `!event.isComposing && event.keyCode !== 229`.
- Whether `white-space: nowrap` shows a pasted line break as a space in a `plaintext-only` element. If it shows a break, turn the paste into one line in `beforeinput` (`insertFromPaste`, with `getTargetRanges()`), and accept that this one edit is the script's.
- Whether setting `emissive` on the impression's material needs anything from `seal-impression.glb`. It is a standard material. If the glow does not read against the lamp light, add the hover light's trick: a small additive sprite over the impression.
- Whether `tsc` 7 finds nodemailer's types for `nodemailer/lib/mail-composer`. The files are there, beside the code. The import itself was measured in Node 26.
- Whether `webContents.send` to a sandboxed page with this preload delivers a `PaperEvent` whole.
- Whether `net.isOnline()` turns false on this machine when the network goes. If it does not, the 30 s retry still covers it.
- Whether Electron holds `before-quit` for 10 s cleanly on Hyprland.
- What a real server says for each row of the outcome table. The codes were measured against smtp-server. Gmail's words go in `detail` whatever they are.
- Everything under "Not confirmed" in "Provider facts".

## Step 5 spec (the knock)

Goal: while Scriptorium is open, a letter that reaches the server is on the desk within seconds. Someone knocks at the door off-screen, a cold light falls across the left of the desk, and the letter comes in and lands on the pile. Nothing in it blocks a key. Read "Step 3a spec" (the contract, IMAP, letters), "Token lifecycle" in "Step 3b spec", "Papers: the contract" in "Step 4 spec" (the road from main to the page), "Desk objects" and "Sound" first.

Facts marked "measured" were settled by throwaway prototypes on the owner's machine on 2026-12-14 with imapflow 2.12.4, hoodiecrow-imap 3.3.1, the Dovecot container of step 3a, Electron 45.7.0 and Node 26. The prototypes are not in the repository. Facts about imapflow marked "read" come from its source in `node_modules/imapflow/dist/esm`.

Starting state: steps 1 to 4 are built. Letters are fetched at launch, after sign-in and on F5. Every IMAP client is made with `disableAutoIdle: true` and lives for one operation plus 30 s. `knock.ogg` exists and nothing plays it. Main can already send an event to the page (`onPaper`).

Step 5 adds no dependency.

### What step 5 leaves out

- **The courier's rounds.** Every letter is delivered when it comes. Batching a few times a day is step 6.
- **Sender types.** There is one carrier. The messenger for important contacts and the leaflets under the door are step 6.
- **Holding letters back.** While the candle burns a letter still joins the pile, in silence. Keeping it at the door until the candle is out is step 6.
- **Letters read or removed on another device.** The watch ignores `FLAGS` and `EXPUNGE`. The pile's count can be stale until F5. Step 6 needs `EXPUNGE` for the coffer and the brazier and takes both.
- **Folders other than the inbox.** Only `INBOX` is watched.
- **Watching with the window closed.** Closing the window quits the app, as now. There is no tray: see "Open decisions".
- **A second account.** One watch per account is the design. The app still has one account.

### Decisions in one place

| Question | Decision | Why |
|---|---|---|
| Which connection idles | A second connection per account, the watch, used for nothing else | The operation connection changes folder for the Sent copy, logs out after 30 s and is closed to cancel a download. A watch that shares it inherits all three. |
| How new mail is found | By UID, above a mark kept in main. `EXISTS` only says when to look. | A count cannot say which letters are new after a reconnect. A UID can. |
| CONDSTORE, QRESYNC | Not used | They report changed flags. Arrival needs UIDs only. |
| No double knock | One pure function hands out each UID once, to the watch or to an inbox fetch, whichever asks first | Two finders, one ledger. |
| No lost letter | Every connect, push, poll, resume and F5 runs the same catch-up from the mark | A missed push costs time, never a letter. |
| The 29 minutes of RFC 2177 | `maxIdleTime` 20 minutes. In practice imapflow leaves IDLE for a `NOOP` after every quiet minute. | Read and measured. The same `NOOP` finds a dead connection. |
| A server without IDLE | imapflow polls with `NOOP` every 2 minutes on the same connection | Built in, measured. No second code path. |
| Gmail's one-hour session | imapflow's `sessionExpires`, set to the expiry of the token the connection signed in with | Measured. It closes an idle connection 5 minutes before the token ends, and the watch connects again with a fresh one. |
| Suspend, network change | `powerMonitor`, and a 15 s tick that sees a clock jump, a change of addresses and the network coming back | The tick does not depend on a desktop service. Both roads end in the same catch-up. |
| A knock for old letters | No. A knock is for a letter that came in the last 5 minutes. | A late knock says something false. Older letters are laid on the pile with a pat. |
| While the user types | The delivery waits for a 2 s pause, 30 s at most | Nothing moves while the user types. The pause is the moment the quill goes to rest. |
| While the candle burns | The letter joins the pile. No knock, no light, no flight, no sentence. | "Sound" already says so. Step 6 holds the letter itself. |
| Window hidden | No sound, no animation. One desktop notification with the sender's name. | A hidden page has no audio and draws no frame. A mail client that says nothing when minimised is not live. |
| New art | None as a model. One more light. The letter in flight is a clone of `letter.glb`. | Rendered and measured in the preview. |
| New sound | `door.ogg`, one effect. The landing uses `letter-lay`. | The light needs a cause that can be heard. |

### The watch

`src/main/watch.ts`, with no `electron` import. The clock, the online test and the listener are passed in, like the outbox's.

**One connection per account, apart from the operation connection.** The watch selects `INBOX` once and stays there. It runs two commands of its own, a `FETCH` and a `STATUS`, and only after the server reports a new letter. `createSession` of step 3a is not touched: it still serves the inbox, bodies, pictures and the Sent copy, and still logs out after 30 s. An account therefore holds one connection at rest and two for 30 s after an operation. Google's limit is 15 for one account. Read on 2026-12-15: "You can add Gmail to up to 15 email clients at a time per account."

```ts
/** Every UID below `next` has been handed out. */
export interface Mark { uidValidity: string; next: number }
/** Pure. The UIDs nobody has had yet, oldest first, and the mark after them. */
export function claim(mark: Mark, uidValidity: string, uids: readonly number[]): { mark: Mark; fresh: number[] };

export interface WatchTimings {
	backoff: readonly number[];   // [1_000, 5_000, 15_000, 30_000, 60_000]: the last one repeats
	settledMs: number;            // 60_000: a connection that lived this long clears the backoff
	freshMs: number;              // 300_000
	probeMs: number;              // 10_000
	plannedGapMs: number;         // 30_000: at least this long between two planned reconnects
}
export interface WatchDeps {
	server: ServerSettings;
	credential: Credential;                 // step 3b's
	clock: Clock;                           // the outbox's: now() and after(ms, run)
	online(): boolean;
	random(): number;                       // for the jitter
	emit(event: WatchEvent): void;
	timings?: Partial<WatchTimings>;        // the tests pass short ones
	options?: ConnectOptions;
	log?(line: string): void;
}
export type WatchEvent =
	| { kind: 'arrived'; letters: LetterSummary[]; total: number; unseen: number; fresh: boolean }
	| { kind: 'rebuilt' }                                            // UIDVALIDITY changed
	| { kind: 'state'; state: WatchState; error?: unknown };
export type WatchState = 'watching' | 'polling' | 'reconnecting' | 'offline' | 'stopped';
export interface Watch {
	/** Starts from this mark. Called again while running, it only moves the mark forward, or takes a mark with a new `uidValidity`. */
	start(mark: Mark): void;
	stop(): Promise<void>;
	/** Something changed outside: look now. Never throws and is safe at any moment. */
	kick(why: 'online' | 'resume' | 'network' | 'user'): void;
	/** The computer is about to sleep: close, and wait for a kick. */
	sleep(): void;
	state(): WatchState;
}
export function createWatch(deps: WatchDeps): Watch;
```

**The client.** `ConnectOptions` in `src/main/imap.ts` gets one more field, `watch?: { expiresAt: number | null }`. With it, `createClient` makes the client below. Everything not listed is step 3a's, and without the field the client is step 3a's.

```ts
new ImapFlow({
	/* host, port, secure, doSTARTTLS, auth, tls, logger: as step 3a */
	disableAutoIdle: false,
	autoIdleDelay: 1_000,          // IDLE starts 1 s after the last command
	maxIdleTime: 20 * 60_000,      // RFC 2177 asks for less than 29 minutes
	socketTimeout: 60_000,
	connectionTimeout: 15_000, greetingTimeout: 10_000,
	...(expiresAt ? { sessionExpires: expiresAt } : {}), // an OAuth account: see "The token"
});
```

- Measured on hoodiecrow and on Dovecot: after `connect()` and `mailboxOpen('INBOX')` the client is in IDLE within `autoIdleDelay`. A letter appended by another client raises `'exists'` with `{ path, count, prevCount }`. On hoodiecrow the event came 1 to 6 ms after the append. On Dovecot the letter was fetched and announced about 540 ms after the append began.
- Measured: the client leaves IDLE for its own `FETCH` and goes back by itself. With `maxIdleTime` 4 s it re-issued IDLE for 9 s with no error and no lost event, on both servers.
- Read, in the `_socketTimeout` handler: when the socket has been quiet for `socketTimeout` during IDLE, imapflow sends `DONE`, runs `NOOP` and starts IDLE again. If the `NOOP` gets no answer for another `socketTimeout`, it raises `ETIMEOUT` and closes. So IDLE is re-issued after every quiet minute, far inside the 29 minutes, and a dead connection is found in 1 to 2 minutes. Measured with a proxy that stops forwarding and `socketTimeout` 2 s: `ETIMEOUT` and `'close'` after 3.8 s.
- `maxIdleTime` covers the other case, a connection that is never quiet for a minute.
- **A server without IDLE.** Measured on hoodiecrow started without the `IDLE` plugin: the same client polls with `NOOP` every `min(maxIdleTime, 2 minutes)`, and `'exists'` fires as with IDLE. With the interval at 1.5 s, three letters were announced 1.2 to 1.6 s after each append. The watch does nothing different. Its state is `polling` when `client.capabilities.has('IDLE')` is false, so that the account panel can say so.
- imapflow turns TCP keepalive on with a 5 s delay (read). The kernel then finds a silent peer by itself. How fast was not measured.

**The mark and the catch-up.** One routine finds letters. Everything calls it.

1. Read `client.mailbox.uidValidity`. If it is not the mark's, the server rebuilt the mailbox: set the mark to `{ uidValidity, next: client.mailbox.uidNext }`, emit `rebuilt`, and stop here. Nothing is announced.
2. Fetch everything from the mark up, by UID, with the fields `readInbox` asks for: ``client.fetch(`${mark.next}:*`, { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: true }, { uid: true })``. Measured: when nothing is new, the range `99:*` still returns the last letter. `claim` drops every UID below the mark.
3. `client.status('INBOX', { messages: true, unseen: true })`, for the totals. Measured: `status()` can resolve `false` with no error when the connection closes under it. Treat anything without an integer `messages` as a failed catch-up.
4. Read the mark again, call `claim`, store the new mark and emit `arrived`, in one turn of the event loop with no `await` between them.

- **The mark moves only to one more than a UID that was fetched.** Never set it from a `UIDNEXT` read after the fetch. A letter that lands between the two would be skipped for good. The first prototype did exactly this.
- A catch-up that fails at any step changes nothing. The next one fetches the same range.
- One catch-up runs at a time. A request during a run sets a flag, and the run goes round once more.
- `fresh` is true when any letter's `internalDate` is less than `freshMs` old. A letter with no `internalDate` counts as fresh when the catch-up was started by `'exists'`. So an hour-old letter that a push finds, one moved into the inbox by another client for example, gets a pat and not a knock. The first text of this spec made every pushed letter fresh. See "What the build changed". Measured: a letter appended with a date one hour back and found on reconnect gives `fresh: false`. A wrong clock on this computer can only turn a knock into a quiet delivery.
- The summary of a letter is built by the function `readInbox` uses. Move that mapping out of `readInbox` into one exported function. Two mappings would drift.
- **The inbox fetch shares the mark.** `readInbox` also returns `{ uidValidity, next }`, where `next` is one more than the highest UID it fetched, or 1 for an empty inbox. The `inbox` handler passes it to `watch.start`. So a letter that F5 finds first is never announced again, and a letter that arrives after the first fetch of a launch is above the mark when the watch connects. Measured: a UID claimed first by a stand-in for F5 was not announced by the watch.
- Nothing about the mark is written to disk. At launch the inbox fetch shows what came while the app was closed, and those letters get no knock.

**Reconnecting.** The watch is one discriminated union: `stopped`, `connecting`, `watching` or `polling`, `waiting` (with the time of the next try), `offline`, `asleep`.

| What happened | What the watch does |
|---|---|
| `start` | Connect, select, catch up. |
| `'exists'` with `count > prevCount` | Catch up. |
| `'close'` that the watch did not ask for | Wait, then connect. The waits are 1 s, 5 s, 15 s, 30 s, then 60 s for as long as it takes, each changed by up to 20% either way. A try costs one TCP connection. |
| The connection lived `settledMs` or more | The next wait starts at 1 s again. |
| `'close'` with `client.closedByClient` after `sessionExpires` | Connect at once, with no wait and no change to the backoff. Not more often than every `plannedGapMs`. |
| `connect()` fails | The same waits. |
| `online()` is false when a wait would start | State `offline`. No attempt until a kick. |
| `connect()` fails with `authenticationFailed`, password account | Stop. Emit `state: 'stopped'` with the error. Never try a refused password twice: a provider locks an account for that. |
| `authenticationFailed`, OAuth account | `tokens.invalidate()` and one more try, as step 3b does. A second refusal stops the watch. |
| The token refresh throws `expired` | Stop, with that error. The handler does what step 3b does for `sign-in-expired`. |
| `kick('online')` or `kick('user')` while waiting or offline | Connect now, backoff cleared. While watching, both do nothing. |
| `kick('network')` while watching | Probe: `client.noop()` with `probeMs`. An answer is followed by a catch-up. No answer closes the connection, and the row for `'close'` applies. |
| `sleep()` | Close the connection. State `asleep`. Connect on the next kick. |
| `kick('resume')` | Close whatever is open and connect. A socket that slept is not trusted. |
| `stop()` | `logout()` with a 1 s limit, then `close()`. No event after it. |

- Handle `'error'` by logging its `code`. imapflow closes the client itself, and `'close'` drives the watch.
- Measured on hoodiecrow, with the waits cut to 300 ms: the server destroyed the socket and `'close'` came 8 ms later with `closedByClient` false. Two letters appended while the watch was down were announced once, 670 ms after the drop. Five more drops in a row announced nothing. After a kick from `offline` the watch had its next letter in 370 ms.

**The token.** Gmail ends an OAuth session when the access token it began with runs out. imapflow 2.12.4 has this built in, and the watch uses it in place of a timer of its own.

- On each connect: `const accessToken = await tokens.get()`, then `const expiresAt = tokens.expiresAt()` with no `await` between them, and both go to `createClient`.
- `sessionExpires` belongs to the connection, not to the account. "Token lifecycle" says the timer is "reset on every refresh". That is wrong for a session. When the outbox refreshes the token, the watch's session still ends with the old one. So the value is fixed when the connection signs in.
- Read: from `sessionExpiryLead` before that time, 5 minutes by default, imapflow closes the connection the first time it is free, and IDLE counts as free. `'close'` then comes with `closedByClient` true.
- Measured with the mock's `lifetime` at 303 s: the watch signed in, imapflow closed the idle connection 3.0 s later with `closedByClient` true, the watch connected again, and the mock saw exactly one refresh. A letter appended in the gap was announced once.
- Measured: after `mock.revokeAll()` the next planned reconnect ended in `stopped`, and nothing connected again in the next 1.5 s.
- Measured: hoodiecrow does not end a session whose token was changed on the server. With the token changed and the sockets destroyed, the watch was back in 700 ms with one refresh, through the refused-token retry.
- `plannedGapMs` is there for a provider whose tokens live little longer than the lead. Without it the watch would reconnect in a loop.

**Wiring in the app.** `src/main/handlers.ts` owns one watch per account.

- The first `inbox` call that succeeds starts the watch with the mark it read. Each later one calls `start` again, which only moves the mark, and then `kick('user')`, which wakes a watch that is waiting.
- The handler turns each `WatchEvent` into a `MailEvent` with the account's id. When the watch stops on an `expired` refresh, the handler first does what step 3b does for `sign-in-expired`: it deletes the stored secret and sets `needsSignIn`. The page then shows "Letters: sign in again", as for any operation that returns that kind.
- `removeAccount`, a `sign-in-expired` from any operation and `before-quit` call `stop()`. Quitting does not wait for it.
- `powerMonitor.on('suspend')` calls `sleep()`. `powerMonitor.on('resume')` calls `kick('resume')` 2 s later, so the network has a moment to come back. Measured: both subscriptions work in Electron 45.7.0 on this machine. Whether the events fire on Hyprland was not measured, and the tick below covers the case that they do not.
- **The tick.** One `setInterval` of 15 s in main, for all watches:
  - The wall clock moved more than 45 s since the last tick: the computer slept. `kick('resume')`.
  - `net.isOnline()` went from false to true: `kick('online')`.
  - The set of addresses in `os.networkInterfaces()` that are not internal changed: `kick('network')`.
- The tick's three tests are one pure function from the last reading and this one to a list of kicks, in `src/main/tick.ts`. It has a test.
- **An app that started offline.** The first inbox fetch failed, so no watch runs. When the tick sees the network come back and an account has no running watch, main sends `rebuilt` for that account, and the page fetches the inbox as at launch. Without this the app would stay deaf until F5.
- Measured with a child process frozen by `SIGSTOP` for 6 s, as a stand-in for a suspend, and a 1 s tick: the first tick after `SIGCONT` saw the jump, and the two letters appended during the freeze were announced once, 365 ms after waking.
- The log gets one line for each change of state: `watch: watching`, `watch: closed, planned`, `watch: waiting 5 s`. Never a token, an address or a subject.

### The contract

Changes to `src/shared/ipc.ts`:

```ts
export type WatchState = 'watching' | 'polling' | 'reconnecting' | 'offline' | 'stopped';
export type MailEvent =
	| { kind: 'arrived'; account: AccountId; letters: LetterSummary[]; total: number; unseen: number; fresh: boolean }
	| { kind: 'rebuilt'; account: AccountId }                       // fetch the inbox again
	| { kind: 'watch'; account: AccountId; state: WatchState; error?: MailError };

export interface MailApi {
	/* ... */
	onMail(listener: (event: MailEvent) => void): void;
	/** Shows one desktop notification for these letters, or takes it away when the list is empty. */
	announce(id: AccountId, letters: LetterRef[]): Promise<void>;
}
```

- `onMail` goes the way `onPaper` goes: `webContents.send` to the one window, and a wrapped `ipcRenderer.on` in the preload.
- `reconnecting` is what the page hears for `connecting`, `waiting` and `asleep`.
- `error` is set only with `stopped`, and only when a refused sign-in stopped the watch. It is mapped by the functions of steps 3a and 3b.
- **`announce` takes references, never text.** Main keeps the summaries of the last 200 letters the watch announced. It builds the notification from its own copies of those the page names, and ignores a reference it does not know. Main checks the sender frame, the account and that the list holds at most 50, as for every call.
- No event carries a body. The page fetches a body when the user opens the letter, as now.
- The page must tolerate the same letter twice. It keys letters by `uidValidity` and `uid`.

### The courier

`src/courier.ts`, in the renderer. It stands between "main says a letter arrived" and "the letter is in the inbox the user sees". It is the one module step 6 rewrites.

```ts
export type Carrier = 'courier';                       // step 6 adds 'messenger' and 'leaflets'
export type Manner = 'knock' | 'slip' | 'place' | 'silent' | 'away';
export interface Arrival { letter: LetterSummary; fresh: boolean; at: number }  // `at`: when the page heard of it
export interface Desk {
	hidden: boolean;          // document.hidden
	candle: boolean;          // the candle burns
	lastKey: number;          // time of the last keydown anywhere in the window
	lastKnock: number;        // time of the last 'knock' delivery
}
export interface Delivery { letters: LetterSummary[]; carrier: Carrier; manner: Manner }
/** Pure. What to deliver now, and when to ask again if something waits. */
export function plan(waiting: readonly Arrival[], desk: Desk, now: number): { deliver: Delivery | null; again: number | null };
```

- **A letter is not in the inbox until it is delivered.** The courier keeps the arrivals that wait. A delivery adds its letters to the inbox, newest first, and sets `total` and `unseen` from the newest event. This happens at once, in the same call. The ceremony only shows it.
- An inbox fetch (launch, F5, `rebuilt`) is the truth. Any waiting arrival that the fetched inbox holds is dropped from the wait.
- The inbox may now hold more than 30 letters. The next fetch cuts it to the newest 30 again.
- `plan` in step 5, first match wins:

| The desk | Manner | What the user gets |
|---|---|---|
| `hidden` | `away` | The letters join the inbox. No sound and no animation. A notification, unless the candle burns. |
| `candle` | `silent` | The letters join the inbox and the pile is rebuilt in place. No sound, no light, no flight, no sentence, no notification. |
| Every letter of the delivery is already read | `silent` | The same. A letter read on the phone before it got here is no news. |
| A key was pressed less than 2 s ago, and the oldest arrival has waited less than 30 s | none yet | `again` is the earlier of "2 s after the last key" and "30 s after the oldest arrival". |
| No arrival is `fresh` | `place` | The pile is rebuilt in place. `letter-lay`. A sentence. |
| A key was pressed less than 2 s ago, and the wait is over | `place` | The writer did not stop. The letter is laid down with a pat and no knock. |
| The last knock was less than 2 minutes ago | `slip` | The letters fly in with `letter-lay`. No knock, no door, no light: the door still stands open. |
| Otherwise | `knock` | The whole ceremony. |

- Everything that waits goes in one delivery. Three letters that come while the user finishes a sentence get one knock.
- Reading a letter does not change the manner. A knock does not move the page, and the door light does not reach it (measured, below).
- `lastKey` is any `keydown` on `window`, the rule the parallax already uses.
- When the candle goes out or burns down, and letters came in silence while it burned, the status line adds: "2 letters came during the quiet time."
- When the window shows again after `away` deliveries: "2 letters came while the window was hidden." The page then calls `announce` with an empty list.

**Sentences**, in the status line, at the moment of delivery:

| Delivery | Sentence |
|---|---|
| One letter, `knock`, `slip`, or `place` after a wait | "A letter from {name}." |
| Several | "3 letters have come. The newest is from {name}." |
| `place`, not fresh | "A letter from {name} came while Scriptorium was not connected." or "3 letters came while Scriptorium was not connected." |

- The status line is the polite live region of step 2. It is how a screen reader hears the knock. A muted app shows the same sentence.
- The label of the letters object changes with the inbox, as now.

**The notification**, in main, from `announce`:

- `new Notification({ title: 'Scriptorium', body })`. One letter: "A letter from {name}." More: "3 letters. The newest is from {name}."
- The page passes every letter that came since the window was hidden, so each call replaces the text. Main closes the last notification before it shows the next. One is on screen at most.
- A click shows and focuses the window. Nothing else.
- The body names the sender and nothing more. A lock screen shows notifications, and a subject is part of the letter.
- **The name is text from a stranger.** Linux notification daemons read markup in the body. Replace `<`, `>`, `&` and control characters with spaces, make each run of spaces one space, trim, and cut the name at 60 characters before it goes into the body.
- Measured in Electron 45.7.0 on this machine: `Notification.isSupported()` is true, and a notification from main raised `'show'` while the window was hidden. After `win.hide()` the page's `visibilityState` was `hidden`, it ran no animation frame, and its timers ran once a second. IPC still arrives.
- `plan` reaches `away` with no timer, so a throttled page still announces at once.

### The delivery on the desk

`src/delivery.ts` holds the ceremony as one state machine, advanced in the frame loop like every animation. The door is off-screen to the left, beyond the mat, on the side where the mail lies.

**The door light.** A fourth `PointLight`, always in the scene at intensity 0, so the shader never recompiles. See "Lighting".

- `PointLight(#c9dcf4, 0, 0.6, 2)` at (-0.7, 0.18, 0.3). No shadows. `layers.enableAll()`.
- At the peak its intensity is 2.4.
- It is cold on purpose. A warm light of the same strength reads as the lamp's own flicker, which already moves the whole desk by 20%. A cold one changes the colour of the letters and the mat, and that is seen at once.
- Measured in the app at 1920x1080, in mean linear luminance against the desk at rest: the mat and the pile +52%, the foot of the lamp +7%, the text area of the parchment 0.0%, the right third of the desk 0.0%. The distance of 0.6 m is what keeps it off the page. Do not raise it.
- `tools/placeholder-art/preview-knock.png` shows the peak with a letter on its way. `--shot=name:bare&door=2.4&arrive=0.45` renders it again. See "Asset pipeline".
- Frame time with the fourth light, by `--gpu --shot=bench:bench=200`, three runs each on the Arc 140V with other work running: 6.5 to 8.1 ms median without it, 7.1 to 8.9 ms with it. The runs overlap. No cost was resolved, and both are inside the budget.

**The draught.** When the door opens the lamp flame leans away from it, and every shadow the lamp throws sways. This is the shadow change, and it costs nothing: it moves a light that is there already.

- `Stage` gets `draught(now)`. For 600 ms the lamp light's position is pushed toward +X by `4 mm x sin(pi x t)^2`, on top of the flicker's own 1.5 mm, and the flame mesh leans by `rotation.z = -0.3 x` the same curve.
- The flicker's level is held at 0.85 or less for the same 600 ms. It is not pushed lower: the page must not dim.
- Not rendered: the preview draws one frame. See "Not checked".

**A letter's flight.** No new model. The pile is rebuilt to its end state at the moment of delivery, and the top `n` letters of that pile are the ones that fly, with `n` the number of unread letters delivered, 3 at most. A fourth and a fifth letter are in the pile from the start.

- Letter `k` rests at the slot of "Scene layout". With `t` from 0 to 1 over 650 ms and `e = 1 - (1 - t)^3`, its place is the slot plus `(-0.3 x (1 - e), 0.05 x (1 - t)^2, 0.03 x (1 - e))`, turned `rotY - 40 x (1 - e)` degrees and rolled `rotation.z = -14 x (1 - e)` degrees. It comes in over the left edge of the frame 5 cm up, turns and levels as it drops, and is home.
- The preview renders this exact path (`arrive=t`). Looked at for `t` 0.1, 0.25, 0.45, 0.7 and 1: at 0.1 the letter is outside the frame, at 0.25 it crosses the edge, at 0.45 it is over the mat with its own shadow from the lamp under it, at 1 it lies on the pile.
- The second letter starts 180 ms after the first, the third 180 ms later. The lowest of them in the pile starts first, so each next one lands on the last and none passes through another.
- A letter with something above its slot when it starts (a leaflet that lies there from the start) cannot come down from above. It comes in at the height of its slot, with no drop and no roll, and pressed to 0.8 of its thickness, so that its seal does not come up through the sheet above. The press eases off with `1 - t^4`.
- A letter in flight casts and receives shadows like the rest. It is one of the pile's own clones, so the scene never holds more than the five letters "Performance budget" already counts.
- **The letters object keeps its box.** Compute the button's screen box and the reach from the slots, not from a letter in the air. A click on a flying letter is a click on the letters object.

**The timeline of a `knock`**, from the delivery at 0 ms:

| At | What happens |
|---|---|
| 0 ms | The letters are in the inbox. The status sentence. `knock` sounds, panned -0.6. |
| 900 ms | `door` sounds, panned -0.6. The door light rises to 2.4 over 350 ms. The draught starts. |
| 1150 ms | The first letter starts its flight. |
| 1650 ms | `letter-lay`, panned at the pile, once however many letters fly. |
| 300 ms after the last letter is home | The door light falls to 0 over 900 ms. |

- One letter takes 3.0 s from the first rap to the dark. Measured on the decoded file: the three raps of `knock.ogg` start at 10, 230 and 470 ms, and the sound is 20 dB down by 1050 ms. The door opens in the tail of the knock.
- `slip` is the flights and `letter-lay` alone, from 0 ms, with `letter-lay` at 500 ms.
- `place` and `silent` rebuild the pile in place, as step 3a does.
- Until the first flight starts, the pile shows the letters that do not fly. The flying ones are hidden until their own start.

**Never blocking, always skippable.** The rules of "Desk objects" apply as they stand.

- The inbox, the label and the sentence change at 0 ms, in the handler. A click on the pile during the knock opens the new letter.
- Any key in the editor or the heading, Escape, or activating the letters object ends the ceremony at its end state: every letter in its slot, the door light falling to 0 over 150 ms, no draught.
- A sound that has started plays out. If `letter-lay` has not played when the ceremony is skipped, it plays at the skip: the letter did land. A `door` that has not played is dropped.
- A second `knock` cannot start within 2 minutes, by `plan`. A `slip` during a ceremony ends the running one at its end state and starts.
- The camera does not move. The quill is not touched.

**Reduced motion.** With `prefers-reduced-motion` there is no flight and no draught. The sounds and the light keep their times: `knock` at 0, `door` and the light at 900 ms, and at 1150 ms the letters are in their slots with `letter-lay`. A light that changes is not motion, as "Desk objects" says.

**Mute.** No sound. The light, the draught, the flight and the sentence are the knock.

**Hidden and unfocused.**

- A window that is visible but not focused gets the whole ceremony with its sound, as "Sound in the app" already says for the music.
- A hidden window gets `away`. Nothing is played later: a late sound is worse than none.
- On Hyprland a window on another workspace may or may not count as hidden. Not measured. If the page is not told, the knock sounds from the other workspace and no notification shows. If it is told, the notification shows. Both are right.

**Sound.** One new name, `door`, in `SoundName`. These rows join the table in "Sound in the app":

| Moment | Sound |
|---|---|
| A delivery with a knock | `knock` at once, `door` 900 ms later, `letter-lay` when the first letter lands. Panned -0.6 for the first two. |
| A delivery without a knock (`slip`, `place`) | `letter-lay` |
| A delivery while the candle burns, or while the window is hidden | none |

**Dev hook.** `window.scriptorium.courier`: `waiting` (how many arrivals wait), `last` (the last delivery: manner, letters and time), `watch` (the last `WatchState` heard), `knock(n = 1, fresh = true)` and `hide(seconds)`.

- `knock` makes `n` invented arrivals and runs them through `plan` and the ceremony. It works with no bridge, so the ceremony can be built and checked in `npm run dev:web`. It changes the pile and never the inbox.
- `hide` asks main, over a dev-only channel like `DEV_BLOCKED`, to call `win.hide()` and to show the window again after that many seconds. Hyprland has no minimise, and the checks need a hidden window. Measured: after `win.hide()` the page is `hidden`.

**The account panel** gets one line under "Signed in as {address}", from the watch's state: "Scriptorium is watching for new letters." For `polling`: "{host} cannot announce new letters. Scriptorium looks every 2 minutes." For `reconnecting` and `offline`: "Not connected to {host}. Scriptorium tries again by itself." For `stopped` with an error: the error's sentence. No state change writes to the status line. A reconnect is not news.

### What the build changed

Step 5 is built. The builder departed from this spec in four places, and an independent verifier accepted each. Where the text above says otherwise, these win.

1. **A slip that arrives before a knock's first flight joins that knock.** One `mail:knock -- 3` reaches the page in two announcements, a moment apart. By the table in "The courier" the second would be a `slip` on top of the running ceremony. Instead its letters join the flight of the knock that is still at the door, and the status sentence is said again with the full count. After the first flight has started, 1150 ms in, a `slip` is a `slip` as written.
2. **Nothing is delivered before the first inbox fetch.** The courier keeps what main announces and decides nothing until the page has an inbox to compare with. Otherwise a reload could knock for a letter and then lay the same letter with the fetch.
3. **An offline watch reconnects on any tick that finds the network up.** The tick was to kick `online` when two readings in a row showed the network going from down to up. An outage shorter than the 15 s between readings fell between them, and the watch stayed offline until F5. Now every tick that finds the network up wakes the watches that wait for it, and leaves alone a watch that is connected or counting down to a try of its own.
4. **The test server's `revoke` also changes the IMAP user's token.** Google ends the access tokens with the refresh tokens. The mock ended only the refresh tokens, so the app's access token still opened the mailbox and check 17 could not show the watch stopping.

One more, in the same build: **freshness is the letter's own date.** `internalDate` decides when the server gives one, and the push decides only when it gives none. See "The mark and the catch-up".

### What step 6 gets

Step 6 is specified: "Step 6a spec" and "Step 6b spec". The list below is what step 5 handed over, kept as the record. Each question is answered there.


- **One place to change.** Step 6 rewrites `plan` and adds carriers. The watch, the mark, the contract and the ceremony's state machine stay.
- **Batching** is `plan` returning no delivery until a round is due, with `again` at the next round. The wait list is already there. Step 6 decides whether it must survive a restart. If it must, the list of references goes in a file and the letters are fetched again by UID.
- **Sender types** are `Carrier`. `plan` then returns one delivery for each carrier that has letters. `messenger` gets its own knock and light. `leaflets` is `slip` with its own path, low and from under the door.
- **Holding back** is the `candle` row returning no delivery instead of `silent`, and a delivery when the candle goes out.
- **F5 during a hold.** In step 5 an inbox fetch shows everything, also what waits. Step 6 must decide whether F5 still does that. "A letter is not in the inbox until it is delivered" is the rule to keep or to break on purpose.
- **Flags and expunge.** The watch already hears `'flags'` and `'expunge'` and drops them. Step 6 turns them into `rebuilt`, or into finer events.

### Testing

**The test server.** `tools/mail-test/server.mjs` gets:

- `startTestServer({ idle: false })` starts hoodiecrow without the `IDLE` plugin.
- `server.deliver(raw, { date, flags })`, which calls hoodiecrow's `imap.appendMessage('INBOX', flags ?? [], date ?? new Date(), raw)`. Measured: an idle client gets `EXISTS` 1 ms later. The fourth argument is the message and the third is the date: the first prototype had them the wrong way round and every letter looked fresh.
- `server.drop()`, which destroys the socket of every IMAP connection (`imap.connections`). Measured: the client sees `'close'` in 8 ms.
- Run by hand (`npm run mail:server`) it reads lines from stdin: `drop` drops the connections, `token` changes the OAuth user's access token on the server, `revoke` calls the mock's `revokeAll()`. Two flags: `--no-idle`, and `--token-life=330`, which sets the mock's `lifetime` in seconds.
- `tools/mail-test/knock.mjs`, with the script `mail:knock`: `npm run mail:knock -- 3` appends three letters to alice's inbox over IMAP on port 1993, from three different senders, dated now. `--old` dates them an hour back. `--seen` appends them read. `--from="<b>Eve</b> & co"` sets the sender's name.

**`npm test` gains:**

- `watch.test.ts`, each test against its own server, with the waits cut to 300 ms:
  - `claim`: UIDs below the mark are dropped, the same UID twice counts once, the mark is one more than the highest fresh UID, and it does not move when nothing is fresh.
  - A letter delivered while the watch idles is announced once, with `fresh: true`.
  - Three letters delivered in the same tick are announced in one or two events and never twice.
  - `drop`, then two letters, one dated an hour back: after the reconnect both are announced once. A lone old letter gives `fresh: false`.
  - Five drops in a row with nothing new announce nothing.
  - A mark moved by `start` before the push is handled: the watch announces nothing for that UID.
  - `online()` false at a drop gives `offline` and no connection on the server. `kick('online')` connects and catches up.
  - `sleep()` closes the connection. `kick('resume')` connects and announces what came in between, once.
  - A server with `idle: false` gives `polling`, and a letter is announced within one interval.
  - A proxy that stops forwarding, with `socketTimeout` cut to 2 s: the watch leaves `watching` within 5 s and recovers when the proxy forwards again. The proxy is 15 lines of `node:net` in the test file.
  - A wrong password gives `stopped` with an error, and the server saw one connection from the watch, not two.
  - A changed UIDVALIDITY (start the watch with a mark whose `uidValidity` is not the server's) gives `rebuilt` and announces nothing.
- With the OAuth mock:
  - `lifetime` 303: the connection closes within 5 s with `closedByClient`, the watch is back, the mock saw one refresh, and a letter delivered in between is announced once.
  - The token changed on the server and `drop`: back with one refresh.
  - `revokeAll` and `drop`: `stopped` with the `expired` failure, and no new connection in the next second.
- `tick.test.ts`: the pure function gives `resume` for a 60 s jump, `online` for false to true, `network` for a changed address set, and nothing for an ordinary tick.
- `src/main/courier.test.ts` runs `src/courier.ts`, which has no DOM: each row of the table in "The courier", the wait for a pause and its 30 s end, one delivery for everything that waits, and an arrival dropped when a fetched inbox holds it.
- `imap.test.ts`: `readInbox` returns a mark one above its highest UID, and 1 for an empty inbox.

Tests assert what a caller of `watch.ts` sees and what the server saw. None reaches into imapflow.

**The realism check with Dovecot**, once by hand with the container of step 3a: sign in, run `mail:knock` against port 19993, and hear the knock. Then `podman stop` and `podman run` the container again: the account panel says not connected, then watching, and the next `mail:knock` knocks. Measured in the prototype: Dovecot pushed `EXISTS` to the idle watch, and the letter was announced about 540 ms after the append began.

### Work order

Suggested files. Main: `watch.ts`, `tick.ts`, and changes to `imap.ts`, `handlers.ts` and `index.ts`. Shared: `ipc.ts`. Preload: `onMail`, `announce` and the dev channel for `hide`. Renderer: `courier.ts`, `delivery.ts`, and changes to `mail.ts`, `scene.ts`, `objects.ts`, `sound.ts`, `account.ts` and `main.ts`. Tools: `tools/mail-test/server.mjs`, `tools/mail-test/knock.mjs`, and the script `mail:knock` in `package.json`.

Each unit ends in something that can be run.

1. `claim`, the tick's function and `plan`, with their tests. No network and no DOM.
2. The test server's additions, then `watch.ts` with `watch.test.ts`.
3. The contract, the handlers and the preload. The page delivers every arrival as `place`. Letters now appear by themselves, with a pat.
4. The ceremony in `npm run dev:web`, driven by `scriptorium.courier.knock()`: the door light, the draught, the flight, the timeline, `door`, skipping and reduced motion.
5. The courier's rules on the real page: typing, the candle, the 2 minutes, hidden and the notification.
6. The account panel's line, `powerMonitor`, the tick, and the app that started offline.

### Step 5 acceptance checks

Run 2 to 19 in Electron with `SCRIPTORIUM_USER_DATA` set to an empty temporary folder, `npm run mail:server` running, and `SCRIPTORIUM_OAUTH_MOCK=http://127.0.0.1:1982 npm run dev`. Sign in as `alice@scriptorium.test`.

1. `npm run build` and `npm test` pass. Every test of steps 3a to 4 still passes. `npm run audio:check` prints 27 files.
2. With the desk at rest, `npm run mail:knock`: three raps from the left, the door, a cold light on the mat and the pile, the lamp's shadows sway once, a letter comes in over the left edge and lands with a pat, and the light goes. The status line says "A letter from ...". The label counts one more. All of it within 4 s of the command.
3. The parchment does not change brightness during check 2. Compare two screenshots of the text area, one at rest and one at the light's peak.
4. A key typed at any moment of check 2 appears with no delay, and ends the ceremony with the letter in its slot. So does Escape. A click on the pile during the knock opens the new letter.
5. `npm run mail:knock -- 3`: one knock, three letters in flight one after another, one pat. "3 letters have come. The newest is from ...". The pile shows at most five.
6. A second `mail:knock` within 2 minutes of a knock: the letter flies in with a pat, with no knock, no door and no light. After 2 minutes the next one knocks again.
7. Type without stopping and run `mail:knock`. Nothing happens while keys arrive. 2 s after the last key the whole ceremony runs. Then type for 40 s without a pause and run it again: after 30 s the letter is on the pile with a pat and its sentence, and no knock.
8. With a letter open on the parchment, `mail:knock`: the whole ceremony, the open letter stays, and its counter counts one more.
9. Light the candle and run `mail:knock -- 2`: the pile grows in silence, with no light and no sentence. Snuff the candle: "The candle is out. 2 letters came during the quiet time."
10. `mail:knock -- --old`: a pat, "... came while Scriptorium was not connected.", no knock. `mail:knock -- --seen`: the letter is in the list with no sound at all.
11. Muted: check 2 with no sound and everything else. With `prefers-reduced-motion`: the three sounds, the light, the letter in its slot at once, no flight and no sway.
12. `scriptorium.courier.hide(60)`, then `mail:knock -- --from="<b>Eve</b> & co"`: one desktop notification, "A letter from b Eve /b co.", with no bold text. No sound. A second `mail:knock` replaces it: "2 letters. The newest is from ...". A click on it shows the window, with both letters on the pile and "2 letters came while the window was hidden.", and the notification is gone. Once more with the candle lit: no notification shows.
13. Type `drop` in the server's terminal: the account panel says "Not connected...", then "Scriptorium is watching..." within 3 s. `mail:knock` knocks. Do it five times: no knock without a letter, and no letter twice in the list.
14. Stop the mail server for 2 minutes and start it again. The log shows tries at about 1, 6, 21, 51 and 111 s and no faster, and the watch is back within 75 s of the server. The server comes back with the same seeded inbox, so nothing knocks. The next `mail:knock` knocks.
15. Press F5 at the same moment as `mail:knock`: the letter is in the list once, and at most one of `letter-lay` and the knock sounds.
16. Start the server with `--no-idle`: the account panel says "127.0.0.1 cannot announce new letters. Scriptorium looks every 2 minutes." A `mail:knock` knocks within 2 minutes.
17. As `alice@oauth.scriptorium.test` with the server started with `--token-life=330`: the log shows `watch: closed, planned` about every 30 s and `watch: watching` right after, the mock's log shows one refresh for each, and a `mail:knock` at any moment knocks once. Type `token` and then `drop`: the watch is back with one more refresh. Type `revoke` and then `drop`: the letters object says "Letters: sign in again", and the log shows no further connection.
18. The suspend stand-in: find the Electron main process, the one whose command line ends in `electron .`, and `kill -STOP` it, run `mail:knock -- 2`, wait 60 s, then `kill -CONT` it. Within 20 s the log shows a resume, the watch reconnects, and the two letters are delivered once, with a knock.
19. `scriptorium.courier.knock(2)` in `npm run dev:web`, with no bridge: the same ceremony as check 5.
20. Steps 1 to 4 still hold: step 2's checks 3 to 10, step 3a's 7 to 14, step 4's 7 to 10, and frame time inside the budget during a ceremony. Say which GPU. Left idle for 30 minutes with DevTools open, the app shows no error and the watch is still `watching`.
21. **The owner's check, with a real Gmail account.** Nobody else can run it. Use a normal profile, signed in with Google (step 3b) if that is set up, else with an app password.
    1. Leave Scriptorium open and visible. From a phone or from Gmail on the web, send yourself a letter. Expect the knock within about 10 s of Gmail showing it, the light, the letter on the pile, and your name in the status line.
    2. Open it. It is the letter you sent.
    3. Send two more, a few seconds apart. Expect one knock for the first and a pat for the second, and both in the pile once.
    4. Start writing a long sentence and have a letter sent while you type. Expect nothing until you pause.
    5. Light the candle and send one. Expect silence, and the count on the pile one higher.
    6. Move Scriptorium to another workspace and send one. Write down what happened: a knock, a notification, or neither. This settles the Hyprland question in "Not checked".
    7. Leave Scriptorium open for 70 minutes, signed in with Google, and then send a letter. Expect the knock. In the log there is one `watch: closed, planned` near the 55 minute mark and no error. This is the only check of Gmail's session limit.
    8. Close the laptop lid for 2 minutes, or run `systemctl suspend`. Wake it, wait 30 s, send a letter. Expect the knock. Write down whether the log shows the resume from `powerMonitor` or from the tick.
    9. Switch Wi-Fi off for a minute and on again, then send a letter. Expect the knock within 30 s of the network being back.
    10. Send a letter, then quit before opening it, and start again. Expect it on the pile, unread, with no knock.
    11. Listen to `knock`, `door` and `letter-lay` in a row. Say whether the door sounds like a door. See "What was not judged by ear".

Not checked in the prototypes, so check first:

- Whether `powerMonitor`'s `suspend` and `resume` fire on Hyprland. Only subscribing was measured. The tick is the cover.
- Whether a window on another Hyprland workspace has `document.hidden` true. The owner's check 21.6 says.
- Whether mako, or whichever notification daemon runs, reads markup in a body that Electron hands it. The name is stripped either way.
- Gmail in IDLE: that it pushes `EXISTS` within seconds, that it accepts a second connection without complaint, what it says at "too many simultaneous connections", and that closing 5 minutes before the token ends is early enough. Hoodiecrow and Dovecot stood in for it.
- A dead connection on a real network. The proxy showed imapflow's own watchdog. The kernel's keepalive, a NAT that forgets the connection and a Wi-Fi roam were not reproduced.
- Whether `os.networkInterfaces()` changes on this machine when the network does. If it does not, the watchdog still finds the dead connection within 2 minutes.
- The draught and the fades in motion. The preview shows single frames: the light's peak and five moments of the flight. Whether a 4 mm push of the light sways the shadows enough to see, and whether 0.3 rad of lean suits the flame mesh, is for the builder's eye. Both are one number each.
- Whether a fourth light costs frame time on an Iris Xe or UHD chip. On the Arc 140V the difference was inside the noise.
- Whether rebuilding the pile causes a hitch at the moment of delivery. If it does, keep five clones in the scene from the start and show or hide them.
- `door.ogg` by ear.

## Step 6 in two builds

Step 6 is split, as step 3 was.

- **6a, the coffer and the brazier.** Letters are kept and burned for real. It changes what main does to the server: it moves letters between folders. It adds the folder views, the older letters, and what another device did to the inbox.
- **6b, the courier's rounds.** Letters come a few times a day, a messenger brings the important ones, and newsletters come as leaflets. The candle holds everything back, has a length setting and rings at its end. It is page-side timing, art and sound, and one header read in main.

Why two: 6a is the one step that removes a letter from the inbox, and it needs its own checks before anything else rides on it. 6b changes when a letter is seen and never touches the server. Neither needs the other. Build 6a first: a delivery in 6b lays a mixed pile, and 6a is what takes letters off it.

## Step 6a spec (the coffer and the brazier)

Goal: the coffer keeps the open letter and the brazier burns it, on the server, with a few seconds in which the letter can be taken back. Each object is also the way into its folder: the coffer shows the kept letters and the brazier the burned ones, and a letter can be put back on the pile from either. The list reaches letters older than the newest 30. A letter read or removed on another device changes on the desk without F5. Read "Step 3a spec" (the contract, IMAP, letters), "The watch" in "Step 5 spec", "Desk objects" and "Sound" first.

Facts marked "measured" were settled by throwaway prototypes on the owner's machine on 2026-12-15 with imapflow 2.12.4, hoodiecrow-imap 3.3.1, the Dovecot container of step 3a and Node 26. The prototypes are not in the repository. Facts marked "read" come from imapflow's source in `node_modules/imapflow/dist/esm`, or from Google's pages read on the same day through a tool that summarises pages, so a word may differ. "Not confirmed" marks what neither gave.

Starting state: steps 1 to 5 are built. The coffer and the brazier play their step 2 stubs. `specialUse` finds the Archive and Trash paths at sign-in and keeps them in memory, and nothing uses them. A letter's reference is `{ uidValidity, uid }` and means the inbox. The watch hears `'flags'` and `'expunge'` and drops them. The inbox is the newest 30 letters.

Step 6a adds no dependency, no model and no sound file.

### What step 6a leaves out

- **More than one letter at a time.** No selection in the list. One letter is kept or burned, the open one.
- **Conversations.** Keeping a letter keeps that letter, not its thread.
- **Deleting for good.** Scriptorium never empties the burned letters and never expunges one. The server does that in its own time.
- **Folders other than the inbox, the kept and the burned.** No Sent view, no Junk view, no labels, no search.
- **Mark as unread.**
- **Drafts in the server's Drafts folder.** Decided against: see "Decisions in one place".
- **A queue of moves.** A letter that cannot be moved now is not moved later.

### Facts

| Fact | Value | Source |
|---|---|---|
| A move on a server with MOVE and UIDPLUS | `client.messageMove('4', 'Archive', { uid: true })` resolved in 44 ms on hoodiecrow and 42 ms on Dovecot with `{ path, destination, uidValidity, uidMap }`. `uidValidity` is the destination's, and `uidMap` maps the old UID to the new one. | Measured |
| A move without MOVE | imapflow copies the letter, flags it `\Deleted` and expunges. With UIDPLUS it sends `UID EXPUNGE` for that UID, and only that letter went. | Read, and measured on hoodiecrow |
| A move with neither MOVE nor UIDPLUS | imapflow sends a plain `EXPUNGE`. It removed a second letter that another client had flagged `\Deleted` and left in the inbox. | Measured |
| A move of a UID that is not there | Resolves with `{ path, destination }` and no `uidMap`. No error. | Measured on both servers |
| A move to a folder that is not there | Resolves `false`. No error is thrown. | Measured on both servers |
| What an idle second connection hears when a letter is moved out | `'expunge'` with `{ path, seq }` on hoodiecrow. `'expunge'` with `{ path, uid, vanished: true }` on Dovecot, which has QRESYNC. A sequence number alone does not say which letter went. | Measured |
| What it hears when a letter is read elsewhere | `'flags'` with `{ path, seq, uid, flags }` on both servers. | Measured |
| When it hears | Hoodiecrow told the idle connection at once. Dovecot told it about 500 ms after the move, with the flag change and both removals together. | Measured |
| A letter moved into the inbox | The idle connection hears `'exists'`, as for a new letter. On hoodiecrow the event came 40 ms before the move resolved on the other connection. On Dovecot it came 490 ms after. The letter keeps its `internalDate` (hoodiecrow). | Measured |
| The sequence number of a UID | `client.fetchOne('25', { uid: true }, { uid: true })` gives `seq`. With one earlier letter expunged, UID 25 had `seq` 24, and the sequence range `14:23` gave the ten letters before it. For a UID that is gone it resolves `false`. | Measured |
| `client.mailboxCreate('Archive')` | `{ path: 'Archive', created: true }`. For a folder that exists: `created: false`, on both servers, with no error. | Measured |
| **imapflow guesses special-use folders by name** | `client.list()` gives `specialUse` to a folder with no flag from the server when its name is in imapflow's own list of names in many languages, and marks it `specialUseSource: 'name'`. A flag from the server is `'extension'`. A folder named `Archive` made on hoodiecrow came back as `\Archive`. So step 3a's `specialUse` has matched by name all along, against its own rule. | Read, and measured |
| Gmail, deleting from an IMAP folder | "You can find messages you delete from an IMAP folder in your "All Mail" label in Gmail." The setting behind it: "The action that will be executed on a message when it is marked as deleted and expunged from the last visible IMAP folder", with the values archive, trash and deleteForever. | Read: support.google.com/mail/answer/78892, and the Gmail API's `ImapSettings` page |
| Gmail's Trash | "After 30 days: The message is permanently deleted." Before that: "You can recover the message from your trash and move it back to your inbox." | Read: support.google.com/mail/answer/7401 |
| Gmail's special folders | `[Gmail]/All Mail` is flagged `\All` and `[Gmail]/Trash` is flagged `\Trash`. "Gmail treats labels as folders for the purposes of IMAP". | Read: Google's IMAP extensions page |
| Gmail's connection limit | "You can add Gmail to up to 15 email clients at a time per account." Step 5 gave this number from memory. | Read: support.google.com/mail/answer/7126229 |

Not confirmed, so the owner's check records them:

- That moving a letter from `INBOX` to `[Gmail]/All Mail` takes the Inbox label off and does nothing else. Google's pages describe the delete and the labels, not this move. It follows from them: the letter is already in All Mail, so the move is a copy that changes nothing and a removal from the inbox, which Gmail archives.
- That moving a letter to `[Gmail]/Trash` puts it in Gmail's Trash whatever the account's IMAP settings say. The settings are about a delete, and this is a move.
- Whether Gmail answers a move with a `uidMap`. The design works without one.
- Whether Gmail has QRESYNC. It does not matter: see "What another device did".
- What iCloud, Fastmail and Yahoo flag as their archive. A server with no flagged archive is asked about once: see "The folders".

### Decisions in one place

| Question | Decision | Why |
|---|---|---|
| What the coffer does | Moves the open letter to the folder flagged `\Archive`, or `\All` on Gmail | "Mail and accounts" said so. On Gmail that is archiving. |
| What the brazier does | Moves the open letter to the folder flagged `\Trash`. Never an expunge. | The letter can be got back, and the server decides when it goes for good. |
| Undo | The server is not touched for 5 seconds. Z, or "Take it back", ends it. The object pressed again does it at once. | It is the seal's wait again. It fails safe: if Scriptorium closes in those seconds, the letter is where it was. An undo after the move would need the letter's new UID, which not every server gives. |
| What shows the wait | The coffer's lid stands open with the letter in it. The letter leans on the brazier's rim and the coals rise. | The open lid and the unburnt letter are the countdown. No number ticks. |
| A server with neither MOVE nor UIDPLUS | Nothing is kept or burned there, and the sentence says why | Measured: the only way left is a plain `EXPUNGE`, and it removed a letter Scriptorium was not asked about. |
| A folder found by its name, or not found | Scriptorium asks once, then remembers the path | Step 3a's rule was "never match by name", and imapflow matched by name anyway. A guess is fine as a suggestion and wrong as a destination for a delete. |
| A move that fails | The letter comes back to its list with one sentence. It is not tried again. | A delete that happens an hour later, when the connection is back, is a surprise. A letter still in the inbox is not. |
| Where a kept letter can be seen | The coffer, with no letter open, shows the kept letters. The brazier shows the burned ones. | The object is the door to its folder. No new control. |
| Putting a letter back | "Put back on the pile" in the reading bar, for a kept or a burned letter | A burn with no way back inside the app is too hard. It is one more move. |
| A letter's reference | `{ box, uidValidity, uid }`, with `box` one of `inbox`, `kept`, `burned` | A UID means nothing without its folder. Main turns the box into a path. The page never names a folder. |
| Letters beyond the newest 30 | "Older letters" at the foot of each list fetches 30 more | Step 3a left it for this step. One call serves the three boxes. |
| Read or removed on another device | The watch reports a read flag by UID, and reports a removal as "fetch again" | Measured: the flag event names its letter on both servers, and the removal names it on one. |
| A letter put back on the pile | The watch is hushed for the move, so it is not announced | Measured: the idle connection hears the letter as new, before or after the move resolves. |
| Drafts in the server's Drafts folder | Not built, and not planned | Step 4 left it for the folder views. They are here, and they do not change the cost: an append and a delete for every save, and a rule for a draft changed in two places. A draft made in another client is often HTML, which the plain editor cannot open as it was written. |

### The contract

Changes to `src/shared/ipc.ts`:

```ts
/** The three places a letter can be. Main turns each into a folder path. */
export type Box = 'inbox' | 'kept' | 'burned';
export interface LetterRef { box: Box; uidValidity: string; uid: number }
export interface LetterSummary extends LetterRef { /* as before, and: */
	/** The first recipient, for a row whose sender is the account itself. */
	to: Correspondent | null;
}
/** Thirty letters of a box, newest first. `older`: the box holds letters before these. */
export interface Page { box: Box; letters: LetterSummary[]; total: number; older: boolean }

/** Whether a box has its folder. `ask`: the user must agree to `path` first, a folder that exists or one to make. */
export type FolderState = { state: 'ready' } | { state: 'ask'; path: string; exists: boolean };
export interface AccountSummary { /* as before, and: */
	folders: { kept: FolderState; burned: FolderState; canMove: boolean };
}

export type MailErrorKind = /* ... */ | 'cannot-move' | 'no-folder' | 'too-many-moves';

export type MailEvent = /* the step 5 kinds */
	| { kind: 'read'; account: AccountId; letters: { ref: LetterRef; seen: boolean }[] } // read or unread elsewhere
	| { kind: 'changed'; account: AccountId };                                          // removed elsewhere: fetch the inbox quietly

export interface MailApi {
	/* ... */
	/** The newest 30 of a box, or the 30 before `before`. */
	letters(id: AccountId, box: Box, before: LetterRef | null, request: RequestId): Promise<Result<Page>>;
	/** Moves one letter. `moved` is its reference in `to`, when the server told. */
	move(id: AccountId, ref: LetterRef, to: Box, request: RequestId): Promise<Result<{ moved: LetterRef | null }>>;
	/** The user agreed to the folder that `folders` asked about: use it, or make it. */
	confirmFolder(id: AccountId, box: 'kept' | 'burned', request: RequestId): Promise<Result<AccountSummary>>;
}
```

- `box` is new in every reference, so `body`, `markSeen`, `picture` and `announce` take it with no change to their own shape. The page's `key` becomes `box:uidValidity:uid`. Every reference the inbox, the watch and the notification make has `box: 'inbox'`.
- `inbox` stays as it is. It is the pile's fetch and it gives the watch its mark. `letters(id, 'inbox', before, ...)` is for the older pages only.
- Main checks `box` and `to` against the three names, as it checks every argument. No folder path ever crosses the bridge toward main. The one path that crosses toward the page is the `path` in `ask`, to be shown as text.
- `move` refuses `to` equal to `ref.box`.
- No event carries a body, as before.

### Moving in the main process

`src/main/imap.ts` gets three functions. `withInbox` becomes `withBox(client, path, work)`, and `readBody`, `readPicture` and `markSeen` take the path of the reference's box.

```ts
/** What the server offers for moving one letter alone. */
export function canMove(client: ImapFlow): boolean; // MOVE or UIDPLUS
export async function moveLetter(client: ImapFlow, from: string, ref: LetterRef, to: string, toBox: Box): Promise<LetterRef | null>;
export async function readPage(client: ImapFlow, path: string, box: Box, before: LetterRef | null): Promise<Page>;
```

**`moveLetter`**, under the lock of `from`:

1. Compare `client.mailbox.uidValidity` with the reference. A difference is `letter-gone`.
2. `client.fetchOne(String(uid), { uid: true }, { uid: true })`. `false` is `letter-gone`. This is the one way to know the letter is there: a move of a missing UID resolves like a move that worked (measured).
3. `client.messageMove(String(uid), to, { uid: true })`. `false` is `no-folder`: the destination went. An object is success.
4. With a `uidMap`, return `{ box: toBox, uidValidity, uid }` from it. Without one, return `null`.

- Never call `messageDelete`, and never set `\Deleted`. The one expunge in the app is the `UID EXPUNGE` inside imapflow's own fallback, on a server with UIDPLUS and no MOVE.
- `canMove` is read once, when the folders are read, and kept with them. With it false, `move` returns `cannot-move` and sends nothing.
- A move is not retried. Whatever fails goes back through step 3a's error table.
- **Rate limit**, in memory in main: 60 moves in any minute for one account. The 61st returns `too-many-moves`. A person never meets it. A hostile page that got through all of step 3a could put 60 letters a minute in Trash, where they stay for the server's 30 days. It could not expunge one.

**`readPage`**, under the lock of the folder:

- `before` null: the newest 30 by sequence, as `readInbox` does.
- `before` set: find its sequence number with `fetchOne`, then fetch the range of the 30 before it. If that UID is gone, `client.search({ uid: '1:' + (before.uid - 1) }, { uid: true })` and take the last 30.
- `older` is whether the lowest sequence number fetched is above 1. `total` is `client.mailbox.exists`.
- The summaries are made by `summarise`, with the box. `to` is the first address of the envelope's `to`.
- An empty folder gives an empty page.

**The folders.** `specialUse` keeps `specialUseSource` with each path. A box is `ready` when its folder was flagged by the server (`'extension'`), or the user has agreed to it before.

- Kept: `\Archive`, else `\All`. Burned: `\Trash`.
- Found by name only: `{ state: 'ask', path, exists: true }`.
- Not found: `{ state: 'ask', path: 'Archive', exists: false }`, or `'Trash'`. The name is the plain English one. The user is shown it before anything is made.
- `confirmFolder` calls `client.mailboxCreate(path)` when the folder does not exist, which is safe to repeat (measured: `created: false` the second time), then stores the path. `accounts.json` gets one more optional field per account, `folders: { kept?: string; burned?: string }`, and its version stays 1. `save` must keep it when an account signs in again.
- A stored path that the server no longer has is `ask` again.
- The page asks in the object's own words: see "The coffer and the brazier on the desk".

**The watch.** `src/main/watch.ts` gets two events and one method.

```ts
export type WatchEvent = /* ... */
	| { kind: 'read'; letters: { uid: number; seen: boolean }[] }
	| { kind: 'changed' };
export interface Watch { /* ... */
	/** A letter is about to be moved into the inbox by this app: announce nothing until `release`. */
	hush(): { release(mark: Mark | null): void };
}
```

- `'flags'` with a `uid`: collect `{ uid, seen }` for 300 ms and emit one `read`. Without a `uid`: treat it as an expunge.
- `'expunge'`, with a UID or without: emit `changed` 1 s after the last one, and at most once in 5 s. The page then fetches the inbox, which is the one way that works on every server.
- The app's own `markSeen` comes back as a `read` for a letter the page already shows as read. The app's own move out of the inbox comes back as a `changed`, and the fetch it causes shows what the page already shows. Both are harmless and are not filtered.
- **`hush`.** The `move` handler calls it before a move whose `to` is `inbox`. While hushed, `'exists'` only sets the flag that a catch-up is wanted. After the move the handler calls `release` with a mark one above the new UID, or with `null` when the server gave no `uidMap`. With `null` the watch reads `client.mailbox.uidNext` on its own connection and takes that as the mark. Then the catch-up runs if it was wanted. A hush ends by itself after 10 s.
- A real letter that arrives inside a hush with a UID below the new mark is not announced. It is in the inbox at the fetch that follows the move. This is the one case where a letter gets no knock, and it needs a letter to arrive in the same second as a put-back.

**Handlers.** `letters`, `move` and `confirmFolder` run on the operation session, one at a time with everything else. `move` answers `no-folder` when the destination's box is `ask`. After a move into the inbox, the page fetches the inbox, which passes the mark to the watch as every inbox fetch does.

### Errors as plain sentences

| Kind | Sentence |
|---|---|
| `cannot-move` | "{host} cannot move one letter without disturbing others. Scriptorium does not keep or burn letters on this server." |
| `no-folder` | "The folder for {kept / burned} letters is gone from {host}. Press the {coffer / brazier} again to choose one." |
| `too-many-moves` | "Scriptorium moves 60 letters a minute at most. Wait a moment." |
| `letter-gone`, for a move | "This letter is no longer where it was. Another device moved or deleted it." The page fetches the list again. |
| `offline`, for a move | "No connection. The letter from {name} was not {kept / burned}." |
| any other | Step 3a's sentence, then "The letter from {name} was not {kept / burned}." |

### The coffer and the brazier on the desk

`src/moving.ts` holds the wait as one discriminated union, as `src/papers.ts` holds the seal's.

```ts
type Moving =
	| { kind: 'idle' }
	| { kind: 'held'; letter: LetterSummary; to: 'kept' | 'burned'; until: number } // the server has not been asked
	| { kind: 'going'; letter: LetterSummary; to: 'kept' | 'burned' };              // main is moving it
```

**What each object does.** The label says what a press would do now.

| The page shows | Coffer: label, and on activation | Brazier: label, and on activation |
|---|---|---|
| The draft, the sheet, or a list | "Coffer: kept letters". Shows the kept letters. | "Brazier: burned letters". Shows the burned letters. |
| A letter from the pile | "Coffer: keep this letter". Keeps it. | "Brazier: burn this letter". Burns it. |
| A kept letter | "Coffer: kept letters". Shows the list. | "Brazier: burn this letter". Burns it. |
| A burned letter | "Coffer: keep this letter". Keeps it. | "Brazier: burned letters". Shows the list. |
| Its own letter is held | "Coffer: keep it now". Moves it at once. | "Brazier: burn it now". Moves it at once. |
| No bridge, or no account | Step 2's stub and sentence. | Step 2's stub and sentence. |
| The box is `ask` | See below. | See below. |
| `canMove` is false | `thud`, the `cannot-move` sentence. The lists still open. | The same. |

- Keys, while `#letter` or the reading bar has focus, by `event.code`: E keeps, Delete burns, Z takes back. Ctrl+Z takes back too. They do what the objects do.
- **Asking for a folder.** The first activation says, and holds for 5 s: "{host} marks no folder for kept letters. Press the coffer again to use the folder {path}." With `exists` false: "to make one named {path}." For the brazier: "for burned letters", "Press the brazier again". A second activation within 5 s calls `confirmFolder`, and then does what was asked. It is the two-step of "Remove this account". `seal-rock` plays on the first.

**Keeping or burning.** Everything in this list happens inside the click or key handler.

1. A letter already held is moved at once: one letter waits at a time.
2. The letter leaves the list of its box on the page. If it was unread in the inbox, the count and the pile change. The page shows the list it came from.
3. The status line says, and holds it for the wait: "The letter from {name} is in the coffer. Z takes it out again." Or: "The letter from {name} is at the coals. It burns in 5 seconds. Z takes it back."
4. The wait's slip (`data-wait="held"`) shows the sentence and one button: "Take it out" or "Take it back".
5. The state is `held`, with `until` 5 s away by the clock (`Date.now()`), and a `setTimeout` for the end.

**The end of the wait**, or the same object pressed again 600 ms or more after the first press: the state is `going`, `move` is called, and the commit animation plays. The status line says "The letter from {name} is kept." or "The letter from {name} is burned."

- When `move` answers with an error: the letter is back in its list, the sentence shows with `thud`, held 10 s. The travelling letter is taken off the desk with no animation.
- When it answers well and the box was the inbox, nothing more happens. The watch will send `changed`, and the fetch agrees with the page.
- Opening a letter or writing does not stop the wait. The strip stays.
- If Scriptorium closes in the wait, nothing was moved, and nothing says so at the next launch: the letter is in its list.
- With the window hidden the wait ends on time and the letter is moved. The user asked for it.

**Taking it back:** the letter is in its list again, where it was, read or unread as it was. `letter-pick` plays. The status line says "The letter from {name} is back." The state is `idle`.

**The travelling letter.** One more clone of `letter.glb`, in the scene only while a letter is held or going. It casts and receives like the rest.

- It starts at its box's object and ends at the other's. The inbox is the top of the pile, one rise above the top slot. Kept is inside the coffer: coffer-local (0, 0.034, 0.004), turned -9 degrees about X and 6 about Y. Burned is the brazier's rim: brazier-local (0.005, 0.038, 0.062), rotation order YXZ, 74 degrees about X and -12 about Y. There it leans on the near rim with its near edge on the desk. It stands that steeply so that its seal shows above the "Back to writing" tab, which crosses only its blank foot. Measured: the letter's own reach is 0.784, and it stands 54 mm from the lamp.
- `tools/placeholder-art/preview-keep.png` shows both rest places in one frame. On the coals themselves the letter hid them and left the frame (reach 1.02). On the rim the brazier's reach stays 0.961 and the coffer's is 0.930 with the lid open.
- The flight takes 550 ms with the ease of step 5's flight. Between the pile and the brazier it bends to the right of the lamp, through (-0.175, 0.12, 0.02), and clears it by 4 mm: the straight line cuts the lamp's font. Between the pile or the brazier and the coffer it crosses the page at 0.1 m up.
- **Over the page it is drawn above the text.** The text layer is above the WebGL canvas, so a letter in the main pass alone would pass under the ink. While its x is between -0.19 and 0.19, enable layer 1 on it, the quill's layer. The quill pass then draws it on the top canvas, as it draws the quill.
- The letters object, the coffer and the brazier keep their boxes: compute each button's box without the travelling letter, as step 5 does for a letter in the air.

**The coffer's timeline**, from the press at 0 ms:

| At | What happens |
|---|---|
| 0 ms | `coffer-open`. The lid goes to -35 degrees in 300 ms. The letter starts its flight. |
| 550 ms | The letter is in the coffer. `letter-lay`. |
| the wait | The lid stands open. |
| the commit | `coffer-close`. The lid closes in 300 ms. The letter is taken away when it is shut. |
| taken back | `letter-pick`. The letter flies back in 450 ms. Then the lid closes, with `coffer-close`. |

**The brazier's timeline:**

| At | What happens |
|---|---|
| 0 ms | The letter starts its flight. |
| 550 ms | The letter leans on the rim. `brazier-flare`. The coals rise: `emissiveIntensity` to 1.6, the glow sprite to 0.28 m and opacity 0.54, over 400 ms, and stay there. |
| the commit | `brazier-burn`. The letter tips onto the `embers` anchor in 300 ms and catches. A ragged front then crosses the sheet in 1.45 s from two points. Ahead of it the paper browns and its rim curls up, on it the edge glows, behind it the char greys to ash, falls onto the coals and crumbles. The last crumb is gone 2.6 s after it caught, 2.9 s after the commit. Small flames stand on the front, sparks rise, and ash flakes drift up and sink, all gone by 3.5 s. The coals' flare rises in 120 ms, holds at 0.55 until 1.5 s and falls over 0.9 s. |
| taken back | `letter-pick`. The letter flies back in 450 ms. The coals fall to rest over 800 ms. |

- A burning letter is on the coals for 2.9 s, and its far edge may leave the frame for a moment. That is accepted: it is not a control.
- The burn is in the carried letter's own material (`src/burn.ts`): a noise-threshold dissolve and a vertex bend, driven by one uniform, the seconds since it caught. The carried letter is one object made at boot. Its mesh is cut until no edge is longer than 7 mm (4,512 triangles from the placeholder's 156), and its material is compiled then, so nothing compiles when a letter is carried or burns.
- The sheet stops casting a shadow when it catches: the holes are not in the shadow map.
- A skip ends the burn with the letter and its specks gone, and the flare falls from there. With `prefers-reduced-motion` the letter is gone at the commit and the coals flare.
- Every number of the burn is at the head of `src/burn.ts` or in its shader: the sweep, the raggedness, the ash's life, the curl's height, the colours.
- Any key in the editor, Escape, or the same object activated again ends the running animation at its end state, by the rule of "Desk objects". It does not end the wait. A sound that has started plays out.
- With `prefers-reduced-motion`: no flight, no lid swing and no shrinking. The letter is at its rest place at once, the lid is open at once, and at the commit the letter is gone at once. The coals still rise and fall. The sounds play at the same moments, by the rule of "Sound".

**Sound.** No new file. These rows join the table in "Sound in the app":

| Moment | Sound |
|---|---|
| A letter is kept | `coffer-open` at once, `letter-lay` when it lands, `coffer-close` at the commit |
| A letter is put at the coals | `brazier-flare` when it reaches the rim |
| A letter burns | `brazier-burn`, at the commit |
| A letter is taken back, or put back on the pile | `letter-pick`. From the coffer, `coffer-close` after it. |
| A press that is refused, or asks for a folder | `seal-rock` for the question, `thud` for an error sentence |
| The coffer or the brazier opens its list | `coffer-open`, or `brazier-flare`, with step 2's animation |

### The lists

`#letter` shows one of three lists. The inbox list is step 3a's.

- Headings: "30 of 412 letters", "Kept letters: 30 of 2,140", "Burned letters: 12". Under the burned heading, at 40 px: "The mail server throws these away for good after a while. Gmail does it after 30 days."
- The inbox list keeps "Look for new letters". The other two have "Look again".
- At the foot of each, while `older` is true: a button "Older letters". It appends the next 30 and keeps the scroll place. The counter of the reading bar counts what is loaded: "31 of 60".
- F5 and "Look for new letters" bring the inbox list back to the newest 30.
- A row whose sender is the account's own address reads "You, to {name}" in place of the sender. On Gmail the kept letters are All Mail, which holds every letter of the account, sent ones and the inbox's too.
- An unread row is marked in all three.
- The lists of kept and burned letters are fetched when shown and kept in memory for the session. A move changes them on the page at once.
- The pile is the inbox only.

**A kept or burned letter on the page** is read like any letter: body, pictures, reply, forward. Opening it marks it read. The reading bar gets one more button, after "Forward" and only for these two boxes: "Put back", named "Put back on the pile" (P, by `event.code`). It moves the letter to the inbox at once, with no wait, since nothing is lost by it: `letter-pick`, a travelling letter from the object to the pile, "The letter from {name} is back on the pile.", and the inbox is fetched.

"Newer" and "Older" leaf through the loaded letters of the box the letter is in.

### What another device did

- `read`: the page sets `seen` on the letters it holds, in any list. The count and the pile follow. No sound and no sentence.
- `changed`: the page fetches the inbox as F5 does, with no sound and no sentence whatever it finds. A letter that is open stays open. Its body is in memory. A press on the coffer or the brazier for a letter that went answers `letter-gone`.
- Both are ignored for an account that is not the one shown.
- Until step 6b, a `changed` fetch also brings in what the courier holds, by step 5's rule that a fetch is the truth. The hold is 30 s at most there, so nothing is seen of it. Step 6b changes the rule.

### Security

- Main moves letters between three folders it found itself. The renderer names a box, never a path.
- The one new destructive power is the move to Trash, at 60 a minute. Nothing in the app can empty Trash or expunge a letter.
- A folder is made only after the user saw its name and pressed again.
- `detail` strings and the `path` in `ask` come from a server. Show them as text.
- Logs get the kind of move, the box names and the error's `code`. Never a subject, an address or a folder's name.

### Testing

**The test server.** `tools/mail-test/server.mjs` gets:

- `MOVE` in hoodiecrow's plugins. It has been absent, so every move so far would have gone by imapflow's fallback.
- `startTestServer({ move: false })` and `({ uidplus: false })` leave each out. `({ folders: 'named' })` makes Archive and Trash with no special-use flag, and `({ folders: 'none' })` makes neither.
- Run by hand: `--no-move`, `--no-uidplus`, `--folders=named`, `--folders=none`.
- `server.readElsewhere(uid)` and `server.removeElsewhere(uid)` do to the inbox what another client would: set `\Seen`, and expunge. They use a client of their own.
- `tools/mail-test/knock.mjs`: `--read-newest` marks the newest unread letter read, and `--remove-newest` expunges the newest letter, both over IMAP as another device.

**`npm test` gains:**

- `imap.test.ts`:
  - `moveLetter` from the inbox to Archive: the inbox no longer has the letter, Archive has it with its text, and the reference returned opens it there.
  - The same with `move: false`: it works, and a second letter flagged `\Deleted` by another client is still in the inbox.
  - With `move: false` and `uidplus: false`: `canMove` is false.
  - A UID that is not there, and a wrong `uidValidity`: `letter-gone`, and the folders are as they were.
  - A destination deleted behind the app's back: `no-folder`, and the letter is still in the inbox.
  - `readPage`: the newest 30 of the inbox equal `readInbox`'s letters. The page before the oldest of them holds the next 30 and `older` true. The last page has `older` false. A page before a UID that was expunged still comes. An empty folder gives no letters.
  - `specialUse` with `folders: 'named'` gives `ask` with `exists` true for both boxes. With `'none'`, `ask` with `exists` false. `confirmFolder` twice makes one folder.
  - `readBody`, `markSeen` and `readPicture` on a kept letter.
- `watch.test.ts`:
  - `readElsewhere` gives one `read` event with that UID and `seen` true, and no `arrived`.
  - `removeElsewhere` on three letters in a row gives one `changed`.
  - A letter moved from Archive to the inbox inside a `hush` is not announced, with a `uidMap` and with `uidplus: false`. A letter delivered after the release is announced.
  - A hush that is never released ends after its limit (cut to 300 ms).
- `accounts.test.ts`: `folders` reads back, and survives a second sign-in.
- `errors.test.ts`: the new sentences.
- `src/main/moving.test.ts` runs the pure part of `src/moving.ts`: a second keep moves the first at once; taking back returns to `idle` with nothing sent; the second press sooner than 600 ms does nothing.

Tests assert what a caller sees and what the server holds afterwards. None reaches into imapflow.

**The realism check with Dovecot**, once by hand with the container of step 3a: keep a letter, burn a letter, put one back, and run `--read-newest` and `--remove-newest` against port 19993. Dovecot has QRESYNC, so it is the server where removals come with a UID.

**Dev hook.** `window.scriptorium.moving`: `state`, `wait(ms)` (the length of the wait for this session), and `folders` (the account's). `window.scriptorium.mail` gains `move(uid, to)` and `page(box)`.

### Work order

Suggested files. Main: changes to `imap.ts`, `watch.ts`, `accounts.ts`, `errors.ts` and `handlers.ts`. Shared: `ipc.ts`. Preload: the three channels. Renderer: `moving.ts`, and changes to `objects.ts`, `reading.ts`, `mail.ts`, `scene.ts`, `main.ts`, `index.html` and `style.css`. Tools: `tools/mail-test/server.mjs` and `knock.mjs`.

Each unit ends in something that can be run.

1. `box` in the reference, through the contract, main and the page. Nothing new shows. Every test of steps 3a to 5 passes.
2. The test server's additions, then `moveLetter`, `canMove`, `readPage` and the folders, with their tests.
3. The watch's `read`, `changed` and `hush`, with their tests. The page takes `read` and `changed`.
4. The handlers and the preload. A letter can be moved from the dev hook.
5. The three lists, "Older letters" and "Put back on the pile".
6. The wait: `moving.ts`, the two objects, the strip, the keys, the sentences.
7. The travelling letter and the two timelines, in motion and with reduced motion.
8. Asking for a folder.

### Step 6a acceptance checks

Run 2 to 17 in Electron with `SCRIPTORIUM_USER_DATA` set to an empty temporary folder, `npm run mail:server` running, and `npm run dev`. Sign in as `alice@scriptorium.test`.

1. `npm run build` and `npm test` pass. Every test of steps 3a to 5 still passes.
2. With the draft on the page, the coffer's label is "Coffer: kept letters" and a press shows an empty list of kept letters. The brazier shows the burned ones.
3. Open a letter and press the coffer: the lid opens, a letter flies from the pile across the page, above the text, and lies in the coffer. The list shows without that letter, the count is one lower, the status line names the sender, and "Take it out" shows. After 5 s the lid closes. The server's Archive holds the letter and its inbox does not.
4. Open a letter and press the brazier: the letter flies round the lamp and leans on the rim, as in `preview-keep.png`, and the coals rise. After 5 s it tips in, burns and is gone, with `brazier-burn`. The server's Trash holds it.
5. In each wait, Z brings the letter back to its place in the list, unread if it was unread, and the server's log shows no move. So does the button. A second press on the object after one second moves it at once. A double click does not.
6. A key typed at any moment of checks 3 and 4 appears with no delay. With `prefers-reduced-motion` nothing travels or swings, and the sounds, the sentences and the server's state are the same.
7. Quit during a wait. At the next launch the letter is in the inbox.
8. Keep one letter, and burn another within the first one's wait: the first is moved at once, and both are where they belong.
9. The coffer with no letter open lists the kept letter. Opened, it reads as it did, with its pictures. "Put back on the pile" returns it: the inbox holds it, no knock sounds, and the status line says it is back. The same from the burned list.
10. E, Delete, Z and P do what the objects and buttons do, with the keyboard layout set to Russian and to Hebrew. They do nothing while the draft has focus.
11. "All letters" ends in "Older letters". Two presses give 90 rows, the newest first, with no row twice. The counter of an open letter counts them. F5 brings the list back to 30.
12. `npm run mail:knock -- --read-newest`: the newest unread row loses its dot and the count falls, with no sound, within 3 s. `-- --remove-newest`: the row goes, within 3 s, with no sound and no sentence.
13. Stop the mail server, then keep a letter: after the wait the letter is back in the list with "No connection. The letter from ... was not kept." and `thud`.
14. With the server started with `--folders=named`: the coffer asks to use the folder Archive, and a second press keeps the letter. After a restart of the app it does not ask again. With `--folders=none`: it asks to make one, and the server then has it.
15. With `--no-move`: checks 3 and 4 pass. With `--no-move --no-uidplus`: the coffer and the brazier say that the server cannot move one letter, and nothing is moved. The lists still open.
16. `renderer.info` with a letter held and five on the pile, the candle lit and the seal pressed: under 40 draw calls. Frame time inside the budget during both timelines. Say which GPU.
17. Steps 1 to 5 still hold: step 2's checks 3 to 10, step 3a's 7 to 14, step 4's 16 and 17, step 5's 2 to 8.
18. The Dovecot check, as "Testing" says.
19. **The owner's check, with a real Gmail account.** Nobody else can run it. Use a normal profile. Have Gmail open on the web beside it.
    1. Open a letter you can lose and press the coffer. Wait for the lid. In Gmail the letter is out of the inbox and in All Mail, with its labels as they were. Write down anything else that changed.
    2. Press the coffer with no letter open. The list is All Mail: say whether seeing your sent letters there, as "You, to ...", is right or a nuisance.
    3. Open the kept letter and choose "Put back on the pile". In Gmail it is in the inbox again. No knock sounded.
    4. Open another letter and press the brazier. In Gmail it is in Trash, and not in All Mail.
    5. Press the brazier with no letter open, open that letter, and put it back. In Gmail it is in the inbox.
    6. Burn a letter and press Z while it leans on the rim. Nothing changed in Gmail.
    7. On the phone, read a letter and archive another. Within a few seconds the desk shows the first as read and loses the second, in silence.
    8. In "All letters", press "Older letters" three times. Say how long each took.
    9. If you have an iCloud, Fastmail or Yahoo account: press the coffer and the brazier once each, and write down whether either asked for a folder and which name it showed.

Not checked in the prototypes, so check first:

- Everything under "Not confirmed" in "Facts".
- The two timelines in motion. `preview-keep.png` shows the two rest places and nothing moving. Whether the bend round the lamp clears its chimney, whether 0.1 m is high enough over the page, and how the shrinking letter looks on the coals are for the builder's eye. Each is one number.
- Whether a letter on the quill's layer is drawn over the text cleanly at the page's edge, where it changes layers. If it pops, keep it on both layers for the whole flight to or from the coffer and accept that it is drawn over the coffer's front wall for its last 100 ms.
- A material of its own for the burning letter: that cloning the material once costs no hitch. If it does, make the clone when the letter starts its flight.
- Draw calls with everything on the desk at once. Counted from the preview's numbers it is 39. See "Performance budget".
- Whether a `changed` fetch every time the app itself moves a letter is seen as a flicker in the list. If it is, skip the next `changed` that follows a move of the app's own within 3 s.
- How long `readPage` takes on a Gmail All Mail folder with a hundred thousand letters. It asks for 30 by sequence number, which should not depend on the size.
- What a real server says when a folder is full or over quota. It goes through `unknown` with the server's words.

## Step 6b spec (the courier's rounds)

Goal: letters come to the desk a few times a day, in one delivery, not one by one. A letter from a sender the user called important comes at once, by a messenger with a knock of his own. A newsletter comes as a leaflet under the door, with no knock at all. While the candle burns nothing comes. The candle has a length the user chooses, and a bell at its end. Read "The courier" and "The delivery on the desk" in "Step 5 spec" first: this step rewrites `src/courier.ts` and adds to the ceremony. Then "Sound" and "Desk objects".

Facts marked "measured" were settled on the owner's machine on 2026-12-15, with the tools of this repository. The header facts were read in the RFCs and on Google's page on the same day, through a tool that summarises pages.

Starting state: step 5 is built, with or without step 6a. Every letter is delivered when it comes. A burning candle lets letters join the pile in silence. The candle burns 25 minutes and goes out with `candle-out`. One carrier, one letter model. Nothing about deliveries is stored.

Step 6b adds no dependency. It adds two models and three sounds, which are in `public/` already.

### What step 6b leaves out

- **Round times of the user's own.** Three choices, no clock to set.
- **Rules.** No "important when the subject says" and no list of muted senders. One list of important addresses.
- **Gmail's own sorting.** Its Important mark and its categories are not read. One rule for every provider.
- **A leaflet rack.** Leaflets lie in the pile with the letters.
- **Unsubscribing.** The `List-Unsubscribe` address is read as a sign and never followed.
- **A sound at the start of a round with nothing in it.** A courier with no letters does not knock.

### How a newsletter is told

| Header | What its standard says | Use |
|---|---|---|
| `List-Unsubscribe` | Google asks bulk senders for it: "Marketing messages and subscribed messages" from anyone who sends more than 5,000 messages a day to Gmail must carry `List-Unsubscribe` and `List-Unsubscribe-Post`. | A leaflet |
| `List-Id` | RFC 2919: "This field MUST only be generated by mailing list software, not end users." | A leaflet |
| `Precedence` | RFC 3834: "Precedence is not a standard header field, and its use and interpretation vary widely in the wild". Its example treats the value `list` as a sign of a mailing list. | A leaflet when it is `bulk`, `list` or `junk` |
| `Auto-Submitted` | RFC 3834: `auto-generated` "SHOULD be used on messages generated by automatic (often periodic) processes". | Not used. A receipt, an alarm and a sign-in code are generated too, and they are letters the user waits for. |

- Measured on hoodiecrow and Dovecot: adding `headers: ['list-unsubscribe', 'list-id', 'precedence']` to the fetch of the summaries gives each letter a `headers` buffer with only those lines, and an empty line for a letter with none. For 30 letters on the local server the fetch took 62 ms with the headers and 53 ms without.
- **A leaflet is a letter with a non-empty `List-Unsubscribe`, a non-empty `List-Id`, or a `Precedence` of `bulk`, `list` or `junk`.** Nothing else is looked at: not the sender's name, not the words, not the HTML.
- A post to a discussion list is a leaflet too. It was not written to the user alone.
- The rule is one pure function, `sortOf(headers: Buffer | undefined): Sort`, in `src/main/sort.ts`. It unfolds continuation lines, matches names without regard to case, and never throws.

**An important sender** is an address on a list the user keeps. Nothing is guessed.

- Not "everyone I have written to": it needs the Sent folder read and kept, and it would make a shop that got one complaint important.
- Not Gmail's Important mark: it is one provider's guess.
- The match is on the address of the From line, in lower case. A From line can be forged. What a forger gains is an early knock.
- An important sender's letter is the messenger's also when it has list headers.
- 200 addresses at most.

### Decisions in one place

| Question | Decision | Why |
|---|---|---|
| When letters come | At rounds: 8, 12, 16 and 20 o'clock by default. Two other choices: 9 and 17 o'clock, or as letters come. | The owner's concept: "a courier arrives a few times a day rather than on every email". Step 5's behaviour stays as the third choice. |
| Where the hold is kept | In the page: a mark per account, kept in `localStorage`. Every UID below it has been delivered. | One number survives a restart. A list of waiting letters would have to be kept in step with the server. |
| Does the wait list survive a restart | Yes, as the mark. The letters are found again by the launch fetch. | Step 5 asked. A restart must not be a way to see held mail, and must not lose it. |
| F5 during a hold | F5, Ctrl+R and "Look for new letters" call the courier in: everything that waits is delivered now, with a pat and no knock, also while the candle burns | Step 5 asked. The user asked for the mail in so many words. A sign-in code must not wait for 16 o'clock. This breaks "a letter is not in the inbox until it is delivered" on purpose, for the one case where the user says so. |
| Every other fetch | Shows only what has been delivered | A fetch caused by the launch or by another device is not the user asking. |
| At launch | A round that passed while Scriptorium was closed is delivered in place, in silence. What came after it waits. | Step 5's "no knock at launch" stands. |
| Important senders | Bypass the rounds, with a knock of their own and a ribboned letter. They do not bypass the candle. | That is what important means. The candle is the user's own word that nothing is to interrupt. |
| Newsletters | Come with the round, or as they come in that mode, with a slide and no knock, door or light | A leaflet under the door does not need the door opened. |
| While the candle burns | Nothing is delivered, and nothing is counted on the pile. It comes when the candle is out. | "Holding back deliveries" from the build order. Step 5 let letters in silently, which still changed the count in view. |
| How many wait | Shown in the settings panel only, one click away | A number in view is the itch the rounds exist to remove. No number at all feels like lost mail. |
| The candle's length | 15, 25, 45, 60 or 90 minutes, chosen in the settings panel. 25 is the default. | Five choices cover a short task and a long evening. A free number needs a field and its validation. |
| The candle's end | `candle-out`, then a bell of two strokes, `candle-end`. Snuffing by hand gives no bell. | The bell says the time is over. A user who snuffs the candle knows. |
| The end with the window hidden | No notification. The status line says when it burned down, when the window shows. | A hidden page has no sound. A second kind of notification would fight the letters' one. |
| The settings | One plain panel, "Settings", in the corner: deliveries, the desktop notification, the candle, the important senders | Step 5 promised one place for "how Scriptorium tells me". |
| Where the settings are kept | `localStorage`, as the sound settings are | The candle must work with no bridge. Losing the mark only delivers held letters early. |

### The contract

Changes to `src/shared/ipc.ts`. There is no new method.

```ts
/** What kind of mail a letter is, by its list headers. */
export type Sort = 'letter' | 'leaflet';
export interface LetterSummary extends LetterRef { /* as before, and: */ sort: Sort }
```

- `SUMMARY_FIELDS` in `src/main/imap.ts` gets `headers: ['list-unsubscribe', 'list-id', 'precedence']`, and `summarise` calls `sortOf`. The inbox and the watch both use it, so every summary has its sort.
- Main knows nothing of rounds, of the candle or of important senders. The notification is still asked for by the page, with references.
- `notificationBody` in `src/main/notify.ts` is not changed. The page does not pass leaflets to `announce`.

### The settings

`src/customs.ts`, in the renderer, holds what the user chose and what the courier must remember. Two keys, each JSON with a `v: 1` field, parsed at the boundary: a missing or malformed value gives the defaults.

```ts
export type RoundsChoice = 'half-minute' | 'four' | 'two' | 'as-they-come';
export const ROUNDS: Record<RoundsChoice, Schedule | null> = { 'half-minute': { every: 30_000 }, four: [8, 12, 16, 20], two: [9, 17], 'as-they-come': null };
export const CANDLE_MINUTES = [15, 25, 45, 60, 90] as const;
/** `scriptorium.customs` */
export interface Customs { rounds: RoundsChoice; notify: boolean; candleMinutes: (typeof CANDLE_MINUTES)[number]; important: string[] }
/** `scriptorium.courier`, one per account id. Every UID below `next` is delivered, and so are those in `early`. */
export interface Delivered { uidValidity: string; next: number; early: number[]; roundDone: number }
```

- Defaults: `half-minute`, `notify` true, 25 minutes, no important senders. The owner chose on 2026-12-15 that the courier comes every 30 seconds by default. A schedule `{ every: ms }` has its rounds on the multiples of `ms` since the epoch. The label of the letters object then names no time, and the panel's line says "The courier comes every half minute."
- The hours are local wall-clock hours. `lastRound(hours, now)` and `nextRound(hours, now)` are pure functions that build their times with `new Date(year, month, day, hour)`, so a change of the clocks in spring and autumn needs no rule.
- `early` holds the UIDs a messenger brought ahead of their round. It is emptied when `next` passes them, and holds 200 at most.
- Removing an account removes its `Delivered`.

**The panel.** `<div id="settings" role="group" aria-label="Settings">` in `#corner`, after `#account` and before `#sound`, a corner tag "Settings" with `aria-expanded`, and its card. Escape closes it and returns focus to the editor. A click outside closes it. With no bridge it shows the candle's part alone.

| Part | Controls |
|---|---|
| Deliveries | Four radio buttons: "Every half minute", "At 8, 12, 16 and 20 o'clock", "At 9 and 17 o'clock", "As letters come". Under them one line: "The courier comes next at 16:00. 2 letters wait at the door." or "Nothing waits at the door." Then a button "Call the courier now". |
| When the window is hidden | A checkbox: "Tell me on the desktop when letters come". |
| Candle | Five radio buttons drawn as one bar: 15, 25, 45, 60 and 90 minutes. |
| Important senders | A list of the addresses, each with a button "Remove". With none: "None yet. Open a letter and choose Important sender." |

- Times are formatted with `Intl.DateTimeFormat(undefined, { timeStyle: 'short' })`.
- A change is saved at once and takes effect at once. A change of rounds makes the courier think again. A change of the candle's length is for the next candle.
- "Call the courier now" does what F5 does.
- **Marking a sender.** The reading bar gets a button "Important sender" with `aria-pressed`, after "Forward" (I, by `event.code`). It adds or removes the open letter's From address. The status line says "A messenger will bring letters from {address}." or "Letters from {address} come with the courier again." It does not show for a letter from the account's own address.

### The courier

`src/courier.ts` is rewritten. It stays pure.

```ts
export type Carrier = 'messenger' | 'courier' | 'leaflets';
export type Manner = 'knock' | 'slip' | 'slide' | 'place' | 'silent' | 'away';
export interface Arrival { letter: LetterSummary; important: boolean; fresh: boolean; at: number }
export interface Desk {
	hidden: boolean;
	candle: boolean;
	lastKey: number;
	lastKnock: number;
	/** The hours of the rounds, or null for "as letters come". */
	rounds: readonly number[] | null;
	/** The time of the last round that was made. */
	roundDone: number;
	/** The user asked for the mail: F5, or "Call the courier now". */
	asked: boolean;
	/** The first fetch of this launch. */
	launch: boolean;
	/** When what is due now first became due, or null. The caller keeps it. */
	dueSince: number | null;
}
export interface Delivery { letters: LetterSummary[]; carrier: Carrier; manner: Manner; fresh: boolean; round: number | null }
/** Which of the waiting may come in now. */
export function due(waiting: readonly Arrival[], desk: Desk, now: number): Arrival[];
export function plan(waiting: readonly Arrival[], desk: Desk, now: number): { deliver: Delivery | null; again: number | null };
/** Which fetched letters are delivered already, and which wait. */
export function sortFetched(letters: readonly LetterSummary[], delivered: Delivered | null): { shown: LetterSummary[]; held: LetterSummary[] };
```

**What is due**, first match wins:

| The desk | Due |
|---|---|
| `asked` | Everything. |
| `candle` | Nothing. |
| `rounds` is null | Everything. |
| `lastRound(rounds, now)` is later than `roundDone` | Everything. A round is open. |
| Otherwise | The important senders' letters only. |

**The carrier** is the messenger when any due letter is an important sender's, else the courier when any is a `letter`, else the leaflets. One delivery takes everything that is due. What is not due stays.

**The manner**, first match wins:

| The desk and the delivery | Manner | What the user gets |
|---|---|---|
| `launch` | `silent` | The letters are in the inbox and on the pile. Nothing else. |
| `hidden` | `away` | As step 5. A notification for the letters that are not leaflets, when `notify` is on. |
| Every due letter is already read | `silent` | |
| `asked` | `place` | The pile is rebuilt in place. `letter-lay`. A sentence. |
| A key was pressed less than 2 s ago, and less than 30 s have passed since `dueSince` | none yet | `again` as in step 5. |
| A key was pressed less than 2 s ago, and the 30 s are over | `place` | |
| The carrier is the leaflets | `slide` | The leaflets slide in. `leaflet`. No knock, no door, no light. |
| The carrier is the messenger, and a letter of his is fresh | `knock` | The whole ceremony, with `knock-ring`. The 2 minutes do not apply. |
| The carrier is the messenger, and none is fresh | `place` | He came while Scriptorium was not connected. |
| A round is open | `knock` | The courier's round, with `knock`. Freshness and the 2 minutes do not apply: the knock says the courier is here, not that a letter was just written. |
| `rounds` is null | Step 5's rows | Not fresh: `place`. A knock in the last 2 minutes: `slip`. Else `knock`. |

- `again`, when something waits that is not due: the next round, `nextRound(rounds, now)`. While the candle burns, `again` is null: the candle's end makes the courier think again.
- `Delivery.round` is the time of the open round, or null. The caller stores it as `roundDone`. A round with nothing due is marked done too, the first time the courier thinks after it opens. So a letter that comes at one minute past 16 waits for 20 o'clock.
- After a delivery the caller moves the mark: `next` goes to one above the highest delivered UID when nothing below it still waits, and otherwise the delivered UIDs go to `early`.
- A delivery that the candle held starts 2 s after the candle goes out, so the bell and the knock do not fall together.

**Fetches and the mark.** `src/arrivals.ts` changes with the courier.

- Every inbox fetch goes through `sortFetched`. `shown` is the inbox the user sees. `held` joins the wait list, with `fresh` false and `at` the time of the fetch, unless it waits there already.
- With no stored mark, or a `uidValidity` that is not the stored one: everything is shown and the mark is set from the fetch. So the first launch, a new account and a rebuilt mailbox deliver all there is, in silence.
- The first fetch of a launch sets `launch`. F5, Ctrl+R, "Look for new letters" and "Call the courier now" set `asked` for the one time the courier thinks after their fetch.
- Step 5's `dropHeld` goes: a fetch no longer takes letters out of the wait.
- **The counts.** The label of the letters object counts the unread letters that are shown: the server's `unseen` less the unread ones that wait. The pile follows the same number.
- In a mode with rounds the label ends with the next round: "Letters: 3 unread. The courier comes at 16:00."
- A `read` event of step 6a for a letter that waits sets it read there. A letter read on the phone before its round comes in silence.
- A letter that waits and is gone from the server at its round is dropped: the round fetches the inbox first when step 6a's `changed` came since the last fetch.
- The wait list is in memory, 500 letters at most. Beyond that the oldest are forgotten, and the next fetch finds the newest 30 of them again.

**Sentences**, in the status line at the moment of delivery:

| Delivery | Sentence |
|---|---|
| The courier's round, one letter | "The courier has come with a letter from {name}." |
| The courier's round, more | "The courier has come with 3 letters. The newest is from {name}." With leaflets: "with 2 letters and 3 leaflets. The newest letter is from {name}." |
| The messenger | "A messenger has come with a letter from {name}." More: "with 2 letters. The newest is from {name}." |
| The messenger, not fresh | "A messenger came with a letter from {name} while Scriptorium was not connected." |
| Leaflets alone | "A leaflet from {name} came under the door." More: "3 leaflets came under the door." |
| `asked`, something waited | "2 letters were waiting at the door." With one: "A letter from {name} was waiting at the door." Leaflets are counted as letters here. |
| `asked`, nothing waited | "No new letters." |
| As letters come | Step 5's sentences. |

- Step 5's "came during the quiet time" goes: what the candle held is delivered with its own sentence when the candle is out.
- "came while the window was hidden" stays.

### The candle

- Lighting it reads `candleMinutes`. The status line says "The candle is lit. 45 minutes." The wax burns by that length: `scale.y = 0.15 + 0.85 x (time left / length)`.
- The unlit label is "Candle: quiet time, 45 minutes".
- **While it burns, the courier delivers nothing** unless the user asks. No knock, no slide, no notification, and no change to the pile or the count.
- **When it burns down:** flame, light and glow off, `candle-out` at once, `candle-end` 500 ms later, and the status line says "The candle has burned down." Then the courier thinks again, and what is due comes 2 s later.
- **When it is snuffed:** `candle-out` alone, "The candle is out.", and the courier thinks again in the same way.
- **With the window hidden** at the end: no sound, as for everything on a hidden page. When the window shows, the status line says "The candle burned down at 14:32." What was due was delivered `away` at the end, with its notification.
- `candle-end` is two strokes of a small bell, A and then D a fifth below, the music's home note. It is not `bell`, which is the one stroke of an account that connects.

### The delivery on the desk

**The pile shows what the letters are.** Each of its five places takes the model of its letter: `letter-ribboned.glb` for an important sender's, `leaflet.glb` for a leaflet, `letter.glb` for the rest. The pile is the newest unread letters that are shown, the newest on top, five at most. With every letter read it is one plain letter, as now.

- `tools/placeholder-art/preview-sorts.png` shows a pile of two letters, two leaflets and a ribboned letter on top. The ribbon reads at the pile's size, and the leaflets read as print.
- The slots of "Scene layout" are used as they are. A leaflet is narrower and longer than a letter and 2 mm thick, so a letter's wax under it does not show through.
- Measured with that pile: reach 0.957 for the letters object, 35 draw calls, 35.6k triangles, 51.8 MB of textures.

**The ceremony** of step 5 gets one more manner and one more sound.

- `Ceremonial` becomes `'knock' | 'slip' | 'slide'`, and `start` takes the carrier and the kinds of the flying letters, top first.
- **The messenger's knock** is step 5's timeline with `knock-ring` in place of `knock`: the ring at 0 ms, `door` and the light at 900 ms, the first flight at 1150 ms, `letter-lay` at 1650 ms. Measured on the decoded file: its two strokes start at 0 and 360 ms, and it is 30 dB down by 900 ms, so the door opens in its tail as it does in the knock's.
- **A leaflet does not fly.** It slides in along the desk: with `t` from 0 to 1 over 800 ms and `e = 1 - (1 - t)^3`, its place is its slot plus `(-0.5 x (1 - e), 0.003 x (1 - t^4), 0.05 x (1 - e))`, turned `rotY - 25 x (1 - e)` degrees, with no roll. `leaflet` plays when the first one starts, panned -0.6. Measured on the decoded file: its last sound, the leaf stopping, starts 800 ms in, when the leaflet is home.
  - It starts 0.5 m out, further than a letter, so that it stays behind the letter it follows until that one is down. The 3 mm carry it over the seals below. A leaflet that goes in under a letter has room for 1 mm.
- In a delivery with letters and leaflets the letters fly first and the leaflets slide after them, 180 ms apart, and of each kind the lowest in the pile goes first. Three move at most, letters before leaflets. The rest are in the pile from the start.
- **Nothing passes through anything** (2026-12-22). Measured on the app's own ceremony code and models, every 8 ms, in 855 deliveries: all orders of three kinds, and piles of two to five with every number of new letters, at most one of them ribboned. How far a lower letter stands above the one over it: 19.9 mm at worst before, and now 0.23 mm for 56 ms (three letters going in between a ribboned one and a leaflet), under half a pixel at 1080p. A ribboned letter under a leaflet has 0.16 mm at rest too, in the slots themselves.
- A `slide` has no door light and no draught.
- Skipping, reduced motion and mute are step 5's rules. With reduced motion a `slide` is `leaflet` and the leaflets in their slots at once.

**Sound.** Three new names in `SoundName`: `knock-ring`, `leaflet`, `candle-end`. These rows join the table in "Sound in the app":

| Moment | Sound |
|---|---|
| The courier's round, or a letter as it comes | Step 5's rows |
| A messenger's delivery | `knock-ring` at once, `door` 900 ms later, `letter-lay` when the first letter lands. Panned -0.6 for the first two. |
| Leaflets alone | `leaflet`, panned -0.6 |
| The user called the courier in | `letter-lay` |
| The candle burns down | `candle-out` at once, `candle-end` 500 ms later |
| The candle is snuffed | `candle-out` |

The knock, the ring, the door and the slide never sound while the candle burns: nothing is delivered then. `bell` keeps its rule from step 5.

**Dev hook.** `window.scriptorium.courier` gains `customs` (the settings), `delivered` (the mark), `held` (the references that wait), `roundAt(ms)` (for this session the one round is at that time, so a check need not wait for 16 o'clock), and `knock(n, fresh, kinds)`, where `kinds` is a string of `l`, `r` and `f` for the invented letters, as in the preview's `pile` query. `window.scriptorium.desk` already starts the candle with a length in seconds.

### Testing

**Fixtures.** Three more letters in `tools/mail-test/fixtures/`, seeded with the rest:

- `leaflet.eml`: a newsletter with `List-Unsubscribe`, `List-Unsubscribe-Post` and `List-Id`, an HTML part and a plain part.
- `bulk.eml`: `Precedence: bulk` and no other sign, with the header folded over two lines and written `PRECEDENCE`.
- `receipt.eml`: `Auto-Submitted: auto-generated` and no list header. It is a letter.

Three more seeded letters change the counts in the inbox tests.

`tools/mail-test/knock.mjs` gets `--leaflet` (adds `List-Unsubscribe` and `List-Id`) and `--from-address=miriam@example.org` (every letter from that address), so a check can send a leaflet and an important sender's letter.

**`npm test` gains:**

- `src/main/sort.test.ts`: each row of the table in "How a newsletter is told"; a folded header; upper-case names; `Precedence: first-class` is a letter; an empty `List-Id` is a letter; an empty buffer and `undefined` are letters.
- `imap.test.ts`: the summaries of the three fixtures have their sorts, from `readInbox` and from the watch's `arrived`.
- `src/main/courier.test.ts`, rewritten for the new `plan`:
  - `lastRound` and `nextRound` for a time before the first round of a day, between two, after the last, and at a round's own minute.
  - Each row of "What is due" and of "The manner".
  - A round at 16:00 with three waiting delivers all three with a knock and `round` 16:00. A letter that comes at 16:01 gets `again` at 20:00.
  - An important sender's letter between rounds is delivered alone, and the others still wait. While the candle burns it waits too.
  - Leaflets alone at a round give `slide`. Leaflets with a letter give the courier's knock.
  - `asked` delivers everything with `place`, also while the candle burns.
  - `launch` with a round passed gives `silent` for everything. With no round passed, nothing is delivered.
  - Typing holds a round for 30 s from `dueSince`, then `place`.
  - `sortFetched`: letters below the mark and in `early` are shown, the rest held. A null mark and another `uidValidity` show everything.
  - The mark after a messenger's delivery ahead of a waiting letter: `next` stays and `early` has the UID. After the round, `next` is above both and `early` is empty.
- `src/main/customs.test.ts`: malformed JSON, a wrong version, an unknown rounds choice, a candle length that is not one of the five and 201 important addresses each give the defaults or are cut. `src/customs.ts` takes its storage as a value, so Node runs it.

Tests assert what a caller sees. None reaches into the DOM.

### Work order

Suggested files. Main: `sort.ts`, and a change to `imap.ts`. Shared: `ipc.ts`. Renderer: `customs.ts`, `settings.ts` (the panel), and changes to `courier.ts`, `arrivals.ts`, `delivery.ts`, `objects.ts` (the pile, the candle), `reading.ts`, `sound.ts`, `mail.ts`, `main.ts`, `index.html` and `style.css`. Tools: the three fixtures and `knock.mjs`.

Each unit ends in something that can be run.

1. `sortOf`, the fixtures and `sort` in the summary, with their tests.
2. `customs.ts`, the rounds' two functions, `due`, `plan` and `sortFetched`, with their tests. No DOM.
3. The candle: its length, its bell, and the settings panel with the candle's part. This runs in `npm run dev:web`.
4. The pile by kinds, the slide and the messenger's knock, in `npm run dev:web`, driven by `scriptorium.courier.knock(3, true, 'lrf')`.
5. `arrivals.ts` on the new courier: the mark, the hold, `asked` and `launch`. The rest of the panel. The label with the next round.
6. Important senders: the button in the reading bar and the list in the panel.

### Step 6b acceptance checks

Run 2 to 17 in Electron with `SCRIPTORIUM_USER_DATA` set to an empty temporary folder, `npm run mail:server` running, and `npm run dev`. Sign in as `alice@scriptorium.test`. Checks 3 to 9 use `scriptorium.courier.roundAt(Date.now() + 60_000)` in place of waiting for a round.

1. `npm run build` and `npm test` pass. Every test of the earlier steps still passes. `npm run audio:check` prints 27 files.
2. On first launch the inbox shows as before, in silence. The letters object's label ends with the next round's time. The seeded leaflet lies in the pile as a leaflet when it is among the five newest unread.
3. `npm run mail:knock -- 2` between rounds: nothing happens on the desk. The settings panel says "2 letters wait at the door." The count on the pile is as it was.
4. At the round: one knock, two letters in flight, "The courier has come with 2 letters...". The panel says nothing waits.
5. Quit with two letters waiting and start again before the round: they are not on the pile, and the panel counts two. At the round they come.
6. Quit with two waiting, let the round's time pass, and start: they are on the pile at once, in silence.
7. With two waiting, press F5: both are on the pile with a pat and "2 letters were waiting at the door." Press it again: "No new letters."
8. Open a letter from Miriam Cohen and choose "Important sender". `npm run mail:knock -- --from-address=miriam@example.org` between rounds: the ring knocker within seconds, the door, the light, a ribboned letter in flight, and "A messenger has come with a letter from Miriam Cohen." A plain `mail:knock` beside it still waits.
9. `npm run mail:knock -- 2 --leaflet` in "As letters come": two leaflets slide in along the desk with `leaflet`, with no knock, no door and no light, and "2 leaflets came under the door." In a mode with rounds they come with the round, after the letters.
10. Light the candle and run `mail:knock`, then `mail:knock -- --from-address=miriam@example.org`: nothing happens, also at a round. Snuff the candle: 2 s later the messenger's delivery comes, and the other letter comes if a round opened meanwhile.
11. Start the candle through the dev hook with 10 s, with a letter waiting and "As letters come": at 10 s the flame goes out with `candle-out`, the two strokes of `candle-end` follow, and 2 s later the knock.
12. Choose 45 minutes in the panel and light the candle: "The candle is lit. 45 minutes.", and the label counts down from 45. Reload: 45 is still chosen. In `npm run dev:web` the panel shows the candle's part alone and works.
13. Hide the window with `scriptorium.courier.hide(120)` and let a round pass with two letters and a leaflet waiting: one notification that counts two letters. With the checkbox off: none. With the candle lit: none.
14. Type without stopping through a round: nothing until a 2 s pause, then the knock. Type for 40 s through another: the pat after 30 s.
15. `scriptorium.courier.knock(3, true, 'lrf')` in `npm run dev:web`: the ribboned letter and the letter fly, the leaflet slides after them, and the pile shows the three kinds. With `prefers-reduced-motion` they are in their slots at once with the sounds.
16. Remove an important sender in the panel: the next letter from that address waits for the round. Remove the account: `localStorage` holds no mark for it.
17. `renderer.info` with a pile of five mixed kinds, the candle lit and the seal pressed: under 40 draw calls and 60k triangles. Frame time inside the budget during a mixed delivery. Say which GPU.
18. Steps 1 to 5 still hold: step 2's checks 3 to 10 with the candle's new label, step 5's 2 to 8 and 11 to 19 in "As letters come". Step 5's check 9 no longer holds as written: the candle now holds the letters back, and check 10 above replaces it.
19. **The owner's check.** Nobody else can run it. Use a normal profile and a real account, for one whole day.
    1. Leave the rounds at four a day and use the desk as usual. In the evening say whether four is right, too many or too few, and whether 8, 12, 16 and 20 are the right hours.
    2. Send yourself a letter between rounds. It must not show. Press F5: it is there, with a pat.
    3. Look at the pile after a round. Say whether what lies there as leaflets was all newsletters, and whether any newsletter came as a letter. Write down any letter you waited for that came as a leaflet.
    4. Mark one person as important and have them write. Expect the ring knocker within seconds. Say whether it is different enough from the courier's knock, and whether it startles.
    5. Light the candle for 15 minutes and write. At its end, say whether the bell is right: too loud, too long, too churchly.
    6. Listen to `knock-ring`, `leaflet` and `candle-end` once each on speakers and on headphones. See "What was not judged by ear".
    7. Look at a ribboned letter and a leaflet on the pile. Say whether each reads as what it is at a glance.
    8. Ask for a sign-in code from some website while a round is far off. Say whether F5 was enough, or whether such mail should come by itself.

Not checked in the prototypes, so check first:

- The slide in motion. The preview shows the kinds at rest in the pile and no leaflet on its way. Whether 3 mm of lift and 800 ms read as paper pushed along a desk is for the builder's eye.
- Whether `localStorage` survives between `npm run dev` and `npm start`. They have different origins, so each keeps its own settings and its own mark. That is acceptable for a mark. If the owner minds for the important senders, move `Customs` to a file in `userData` behind two methods on the bridge.
- A page timer across a suspend. A round's `setTimeout` set before the lid closes fires late or at once on waking. Either is right, since the round is found by the clock and not by the timer. Check that it is found.
- What real newsletters carry. The rule was written from the RFCs and Google's sender page, and tested on fixtures made by hand. The owner's check 19.3 is the first look at real mail.
- Whether the headers slow the summary fetch on Gmail. On the local server they cost 9 ms in 30 letters.
- The three new sounds by ear.
- Whether the label with the round's time is too long under the letters object at 4:3. If it is, drop the time from the label and keep it in the panel.

## Step 7 in two builds

Step 7 is split, as steps 3 and 6 were.

- **7a, files with letters.** A letter's attachments can be saved and opened. A letter the user writes can carry files. A forward carries the files of the letter it forwards. It changes the contract, what main writes to disk, and what leaves in a letter.
- **7b, the package.** `electron-builder` makes a pacman package, an AppImage and a deb from the built app. It changes no behaviour. It changes where the profile and the Google client ID are read from, and it adds the app icon.

Why two: 7a is the first time bytes from a stranger are written where another program can run them, and the first time a file from the disk leaves in a letter. It needs its own checks. 7b is checked on an installed package and nowhere else. Build 7a first: the package ships whatever the app is on the day it is made.

## Step 7a spec (files with letters)

Goal: one click saves a file that came with a letter, and a second opens it when its type is safe to open. The user encloses files in a letter by the system's file chooser, by dropping them on the window or by pasting them. A forward carries the files. Nothing a stranger sent is ever run, and no file leaves that the user did not pick. Read "Step 3a spec" (the contract, letters), "Step 3c spec" (picture parts, the original colours), "Step 4 spec" (papers, the heading, the seal, security) and "Desk objects" first.

Facts marked "measured" were settled by throwaway prototypes on the owner's machine on 2026-12-15 with imapflow 2.12.4, nodemailer 10.6.7, hoodiecrow-imap 3.3.1, Electron 45.7.0, Node 26 and Hyprland 0.57.2. The prototypes are not in the repository. Facts marked "read" come from this machine's own settings (`xdg-mime`) or from a provider's page. "From memory" marks what was not read again. "Not confirmed" marks what nothing gave.

Starting state: steps 1 to 6b are built. A letter lists its attachments by name and size and says "Scriptorium cannot open attachments yet." An `Attachment` has no part number. A forward says "Forwarding the words only." A paper is words. `papers.json` holds the built message of a waiting letter in base64. `compose.ts` sets `disableFileAccess` and `disableUrlAccess`.

Step 7a adds no dependency, no model and no sound file.

Words: an **attachment** is a file that came with a letter. An **enclosure** is a file the user puts with a letter. The page says "file" for both.

### What step 7a leaves out

- **A desk object for files.** See "Decisions in one place".
- **Choosing where to save.** A file goes to the Downloads folder. The file manager moves it from there.
- **Looking inside a file.** No PDF on the parchment, no text preview, no list of what an archive holds. A picture shows as a plate, as step 3c built it.
- **Opening an attached letter.** A letter attached to a letter (`message/rfc822`) is one file, saved as `.eml`.
- **Invitations.** A calendar part is a file named `invite.ics`.
- **Saving a remote picture.** It is not part of the letter.
- **Pictures in the body of a letter the user writes.** Every enclosure is a file beside the words. The plain-text rule of the editor stands.
- **Enclosing a folder, or a file over the limit.** No archive is made and no link to a file store is offered.
- **Bcc.** See "Decisions in one place".
- **A warning for a letter that says "attached" and carries nothing.** See "Open decisions".

### Facts

| Fact | Value | Source |
|---|---|---|
| File names in `bodyStructure` | imapflow decodes them: RFC 2231 (`filename*0*=utf-8''...`), encoded words, and Windows-1255. A Hebrew and a Russian name came back as written. | Measured |
| What a name can hold | It came back with CR and LF, `../../.bashrc`, `C:\Users\x\evil.exe`, a quote, 244 characters, and U+202E (right-to-left override) in `invoice‮fdp.exe`, each exactly as the sender wrote it. | Measured |
| Where a name is | `dispositionParameters.filename`, or `parameters.name` when the part has no disposition. A part can have neither. | Measured |
| The size in `bodyStructure` | The encoded size. A 20,000,000 byte file is 27,368,422 there, 1.3684 times. | Measured |
| `client.download` of a 20 MB part | 443 ms on loopback, decoded, as a stream. Piped into a file opened with `wx` and mode `0600`, the file was equal to the source. `maxBytes: 1_000_001` gave exactly 1,000,001 bytes and no error. | Measured |
| A part number that is not there | `download` resolves with an empty stream and no error. | Measured |
| A letter attached to a letter | `bodyStructure` gives a `message/rfc822` node with the inner message's parts as its children. Its disposition was `inline`. `download` of the node's part gave the inner message byte for byte. | Measured |
| Step 3a's walker and that node | It descends. The inner letter's PDF is listed as the outer letter's attachment, and an inner text part can become the body. | Read: `src/main/imap.ts` |
| Parts step 3a does not list | A PDF with `Content-Disposition: inline` (Apple Mail sends these), a PDF with a name and no disposition, and a `text/calendar` part. Only `disposition === 'attachment'` counts today. | Measured, and read |
| nodemailer with `disableFileAccess` and `disableUrlAccess` | `{ filename, content: Buffer }` builds. `{ path }`, `{ content: { path } }` and `{ raw: { path } }` give `EFILEACCESS`. `{ href }` gives `EURLACCESS`. A string as `content` is taken as the text itself, never as a path. | Measured |
| The message tree | `multipart/mixed` holding the `multipart/alternative` of step 4, then one part for each file, base64, no line over 76 bytes. | Measured |
| The size of a letter with files | A 20,000,000 byte file gives a message of 27,369,271 bytes, built in 105 ms. A 25,000,000 byte file gives 34,211,377. | Measured |
| A file name in nodemailer | Written as given. CR and LF are percent-encoded and add no header. `../../.bashrc` and U+202E go out as they are. So the name must be cleaned before it gets there. | Measured |
| The type nodemailer picks | By the name's ending: `application/pdf`, `text/plain`, `text/html` for `.html`, `application/x-shar` for `.sh`, `application/octet-stream` for an unknown one. | Measured |
| An `.eml` enclosure | nodemailer makes it `message/rfc822`, `8bit`, `Content-Disposition: inline`, and leaves a 2,000 character line unbroken. With `contentType: 'application/octet-stream'` and `contentDisposition: 'attachment'` it is base64 in 76 byte lines. | Measured |
| `papers.json` with one 20 MB letter waiting | 36,492,472 bytes. `JSON.stringify` took 46 ms and the write 30 ms on a tmpfs, and step 4 writes the whole file on every save of any paper. | Measured |
| A dropped file in the sandboxed page | `File.path` is undefined. The page read 20 MB with `file.arrayBuffer()` in 23 ms, and `ipcRenderer.invoke` carried it to main in 59 ms, as a `Uint8Array` with the same SHA-256. | Measured |
| `webUtils.getPathForFile` | In the preload it gives the path of a dropped file, and an empty string for a `File` made by script. | Measured |
| During `dragover` | `dataTransfer.types` is `['Files']`, `files` is empty, and `items` gives one `file` entry for each. The count is known, the names are not. | Measured |
| A dropped folder | A `File` with `type` `''`. `arrayBuffer()` rejects with `NotFoundError`. | Measured |
| A file dropped on a page with no handler | No `will-navigate`, and the editor's text did not change. | Measured, with a drop made through the debugger |
| `dialog.showOpenDialog` on Hyprland | The chooser is the desktop portal's own window (class `folio-chooser` here), floating, in another process. Main's timers ran while it was open. Closing it resolved `{ canceled: true, filePaths: [] }`. A second call opened a second chooser. | Measured |
| `shell.openPath` | Returns `''` for a PDF, which opened in the PDF viewer. It also returns `''` for a file that does not exist, and for a file of an unknown type, which opened the web browser with a question. So its answer says nothing. | Measured |
| `shell.showItemInFolder` | Opened the file manager on the folder. | Measured |
| What this machine opens by itself | `.jar` goes to Java. `.html` goes to the browser. `.desktop` and `.sh` go to the editor. An ELF binary, a zip and an AppImage have no handler. | Read: `xdg-mime query default` |
| `app.getPath('downloads')` | `~/Downloads`, from `XDG_DOWNLOAD_DIR`. | Measured |
| `open(path, 'wx')` | `EEXIST` for a file that is there and for a dangling symbolic link with that name. A new file had mode `0600`. | Measured |
| Sizes the big providers take | Gmail announces `SIZE 35882577`, iCloud `28319744`, Yahoo `41697280`, Fastmail `71000000`. | Measured in step 4 |
| What Gmail does with a program in a letter | It refuses the message with a `552 5.7.0` answer, also when the program is inside an archive. | From memory |

Not confirmed, so the owner's check records them:

- Gmail's exact answer for a blocked file, and whether it comes at `DATA` or later as a bounce.
- How Gmail, Apple Mail and Outlook show a Hebrew file name written by nodemailer.
- Whether the portal's chooser on Hyprland returns a path main can read for a file on a removable drive.
- Whether a real drag from the file manager gives the page the same `File` the debugger's drop gave.

### Decisions in one place

| Question | Decision | Why |
|---|---|---|
| A desk object for files | None. Attachments are a list in the letter. Enclosures are a line in the heading. | A file belongs to one letter, as its subject does. The five objects are what is done to the desk's mail as a whole. "Sound" already found no room for a sixth: reach is 0.95 to 0.96 on both sides, and the fullest desk draws 37 of its 40 calls (measured in the step 6 build). |
| A new sound | None. `letter-lay` when files are enclosed, `letter-pick` when one is taken off or saved, `thud` for a refusal. | Paper on paper is what it is. |
| Where an attachment is saved | The system's Downloads folder, with one click and no question, never over a file that is there | Reading is fast. A browser does the same, so the user knows where to look. |
| Opening | Only a saved file, only by main, only when its name and its first bytes both say a type on a short list | Measured: `shell.openPath` hands anything to whatever the desktop picks, and says nothing about it. On this machine a `.jar` runs and an unknown type goes to the browser. |
| A file that is a program, a script or a web page | Saved, never opened, with a sentence that says so | It is the user's mail. A saved file with no exec bit does nothing by itself. |
| The file's name | Cleaned by one function in main, for saving and for sending alike | Measured: the name arrives and leaves exactly as a stranger wrote it. |
| The saved file | Made with `wx`, mode `0600`, under a temporary name, then linked to its final name | No overwrite, no symbolic link followed, no exec bit, and no half-written file under a real name. |
| A quarantine mark | None | Linux has none that any program acts on. The missing exec bit is the quarantine. See "Security". |
| How a file gets into a letter | The system's chooser, opened by main. Or a drop or a paste, read by the page as bytes. | No path ever crosses from the page to main. A page that was taken over cannot name `~/.ssh/id_rsa`. |
| Where an enclosure's bytes are | Copied into `userData` when it is enclosed | The letter carries what the user picked, also when the file changes or goes before a waiting letter leaves. |
| The limit | 20,000,000 bytes of files in one letter, 20 files | Measured: that gives a 27.4 MB message, under iCloud's 28.3 MB, the smallest of the four. The recipient's server has a limit of its own that nobody can ask. One number is plainer than one for each provider. |
| The built message | A file for each paper in `userData/outbox`, no longer base64 inside `papers.json` | Measured: one waiting 20 MB letter makes `papers.json` 36 MB, written again on every save of a draft. |
| nodemailer and the disk | `disableFileAccess` and `disableUrlAccess` stay. An enclosure is given as `{ filename, content: Buffer }`, read by Scriptorium's own code. | Measured. Step 4's rule holds: nodemailer can read no file and fetch no address. |
| A forward | Carries the letter's files. Main fetches them from the server into the paper. | It is what "forward" means to everyone. The bytes never pass through the page. |
| A reply | Carries no file | The sender has them. |
| A letter attached to a letter | One file, `.eml`. The walker does not look inside it. | Measured: step 3a lists the inner letter's parts as the outer one's. |
| Parts with a name and no `attachment` disposition | Listed as attachments | Measured: Apple Mail's inline PDF is invisible today. |
| Pictures | A picture part keeps its plate. The original-colours view gets "Save". | One more way to the same call. |
| What the user may send | Anything. The server's refusal comes back in its own words. | Scriptorium does not judge the user's files. A provider does, and says why. |
| Bcc | Not in step 7. Not planned. | It has nothing to do with files or packaging. The heading is already To, Cc, Subject and now the files, and leaves the body ten lines. Measured for the day it is wanted: nodemailer puts a `bcc` address in the envelope and leaves the header out, so the sent bytes are right as they are, and `keepBcc` on a second build makes the copy for Sent. |

### What is an attachment

`src/main/imap.ts` gets one walker for the body, the summary and the save. It replaces `textParts` and `countAttachments`.

- Walk `bodyStructure` depth first. **Stop at a `message/rfc822` node:** it is one attachment, and its children are never read.
- A picture part is what step 3c says, whatever its disposition.
- The body is the first `text/plain` and the first `text/html` that have no file name and no `attachment` disposition.
- Inside a `multipart/alternative`, a part with no file name is another form of the body. It is not listed. Gmail's AMP part is one.
- **Every other leaf is an attachment:** a part with the `attachment` disposition, a part with a file name, and a part whose type is not `text/plain` or `text/html`.
- The name is `fileName(dispositionParameters.filename ?? parameters.name)`. With none: `letter.eml` for `message/rfc822`, `invite.ics` for `text/calendar`, else `attachment`.
- `bytes` is step 3a's estimate: three quarters of the encoded size for base64, the size itself otherwise.
- `LetterSummary.attachments` becomes the number of attachments plus the picture parts that have no `cid`. A list row with any says so after the date: "2 files". Its `aria-label` ends "With 2 files."

### File names

`src/main/files.ts` holds `fileName`, the one function a stranger's name and the user's own file name both pass. It has no `electron` import. In this order:

1. Normalise to NFC.
2. Each control character, CR and LF included, becomes a space.
3. Remove the bidi controls and the zero-width characters: U+061C, U+200B to U+200F, U+202A to U+202E, U+2066 to U+2069, U+FEFF. `invoice‮fdp.exe` shows as `invoicefdp.exe`, which is what it is.
4. Keep what follows the last `/` or `\`.
5. `<`, `>`, `:`, `"`, `|`, `?` and `*` become `_`, so the file can go to a Windows disk.
6. Make each run of spaces one space. Trim. Remove dots and spaces from the start and from the end. So no saved file is hidden, and `.desktop` is `desktop`.
7. A Windows device name (`CON`, `NUL`, `COM1` and the like) gets `_` in front.
8. At most 120 characters. The cut is taken from the middle part: an ending of up to 16 characters after the last dot is kept, so the user always sees the type.
9. An empty result is `attachment`.

Measured with a reference of these rules: `"../../.bashrc"` gives `bashrc`, `"C:\Users\x\evil.exe"` gives `evil.exe`, `"a\r\nBcc: evil@x.test\r\n.txt"` gives `a Bcc_ evil@x.test .txt`, `".."` gives `attachment`, a 244 character name gives 120 characters that end in `.pdf`, and the Hebrew name comes through unchanged.

`pictureName` of step 3c goes. A picture's name is `fileName(raw)` with the fallback `picture`.

### The contract

Changes to `src/shared/ipc.ts`:

```ts
/** A file that came with a letter. `part` is its IMAP part number. */
export interface Attachment { part: string; name: string; type: string; bytes: number }

export type SavedId = string & { readonly __brand: 'SavedId' };
/** A file main saved in this session. `folder` is the folder's own name, never its path. */
export interface Saved { id: SavedId; name: string; folder: string; opens: boolean; program: boolean }

export type EnclosureId = string & { readonly __brand: 'EnclosureId' };
/** A file the user put with a letter. Main holds the bytes. */
export interface Enclosure { id: EnclosureId; name: string; bytes: number }
export interface Paper { /* as before, and: */ enclosures: Enclosure[] }
/** A file that was not enclosed, and why. */
export interface LeftOut { name: string; why: 'too-large' | 'too-many' | 'not-a-file' | 'unreadable' }
export interface Enclosed { paper: Paper; left: LeftOut[] }

export type MailErrorKind = /* ... */ | 'cannot-save' | 'file-too-large' | 'cannot-open' | 'too-many-saves';

export interface MailApi {
	/* ... */
	/** Saves one attachment or picture part to the Downloads folder. Main reads the name from the server. */
	saveAttachment(id: AccountId, ref: LetterRef, part: string, request: RequestId): Promise<Result<Saved>>;
	/** Opens a file saved in this session with the system's handler, when its type allows. */
	openSaved(id: SavedId): Promise<Result<null>>;
	/** Shows a saved file in the file manager. */
	showSaved(id: SavedId): Promise<Result<null>>;
	/** Shows the system's file chooser and encloses what the user picks. Main reads the files. */
	chooseEnclosures(paper: PaperId): Promise<Result<Enclosed>>;
	/** Encloses bytes that a drop or a paste gave the page. */
	encloseBytes(paper: PaperId, name: string, data: Uint8Array): Promise<Result<Enclosed>>;
	/** Encloses parts of a letter on the server, for a forward. Main fetches them. */
	encloseParts(paper: PaperId, id: AccountId, ref: LetterRef, parts: string[], request: RequestId): Promise<Result<Enclosed>>;
	unenclose(paper: PaperId, enclosure: EnclosureId): Promise<Result<Paper>>;
}
```

- **No path crosses the bridge, in either direction.** The page sends a part number, an id, or bytes. It gets back a file's name and the folder's name, "Downloads". The preload does not expose `webUtils`.
- The four enclosing calls follow `savePaper`'s rule: a sealed or returned paper becomes a draft again, and they are refused while it is waiting or sending.
- `ENCLOSURES_MAX = { bytes: 20_000_000, files: 20 }` stands beside `PAPER_MAX` in `src/shared/address.ts`, so the page can refuse a file before it reads it and main refuses it again.
- Main checks every argument, as always: `part` by step 3c's expression, `parts` at most 40, `name` a string up to 255 characters, `data` a `Uint8Array` up to the limit, every id a string it issued itself.
- `saveAttachment` takes the name from its own reading of `bodyStructure`. The page never names a file that main writes.
- A second `chooseEnclosures` while a chooser is open resolves `cancelled` at once. Measured: without this a second chooser opens.

### Saving and opening in the main process

`src/main/files.ts`, with no `electron` import. The Downloads folder, the function that opens a file and the one that shows it are passed in.

```ts
export function fileName(raw: string | null | undefined, fallback?: string): string;
/** What Scriptorium does with a saved file. Pure: from the cleaned name and the first 16 bytes. */
export function judge(name: string, head: Uint8Array): { opens: boolean; program: boolean };
/** Writes the stream to `dir` under a free name. Removes what it wrote when it fails or is stopped. */
export function saveStream(dir: string, name: string, content: Readable, limit: number, signal: AbortSignal): Promise<{ path: string; name: string; bytes: number; head: Uint8Array }>;
```

**Saving**, under the box's lock, as a picture is read:

1. Check `uidValidity`. Fetch `bodyStructure` and find the part among the attachments and the picture parts of the walker. Not there: `letter-gone`.
2. `client.download(String(uid), part, { uid: true, maxBytes: 100_000_000 + 1 })`.
3. Resolve the Downloads folder with `realpath`, and make it with mode `0700` if it is not there.
4. Open `.scriptorium-<random>.part` in that folder with the flags `wx` and mode `0600`, and pipe the stream into it, counting. More than 100,000,000 bytes is `file-too-large`. Nothing arriving for a part whose size was not 0 is `letter-gone`.
5. `link` the part file to the name. `EEXIST` means the name is taken: try `report (2).pdf`, up to `(99)`, with the number before the ending. Then `unlink` the part file. If the folder's file system has no links (`EPERM`, `ENOTSUP`), use `copyFile` with `COPYFILE_EXCL` instead.
6. `judge` the cleaned name and the first 16 bytes. Keep `{ path, opens, program }` in a `Map` under a new `SavedId`, for this session only.

- The part file is removed in a `finally` when anything fails or the request is cancelled. At launch, main removes every `.scriptorium-*.part` in the Downloads folder: they are its own, left by a crash.
- No file is ever written with an exec bit, and nothing ever changes a mode afterwards.
- One save at a time for an account, and at most 60 in any 10 minutes. The 61st is `too-many-saves`.
- If the environment variable `SCRIPTORIUM_DOWNLOADS` is set, call `app.setPath('downloads', ...)` with it before `ready`. The checks use it, so they never write to the owner's own folder.

**Judging.** `opens` is true only when the name's ending is in this table and the first bytes are what the table says. An ending is what follows the last dot, in lower case.

| Endings | The first bytes must be |
|---|---|
| `pdf` | `%PDF-` |
| `png`, `jpg`, `jpeg`, `gif`, `webp` | what `sniff` of step 3c accepts, and the same type as the ending |
| `txt`, `csv` | no byte under 0x09, and not `#!` |
| `docx`, `xlsx`, `pptx`, `odt`, `ods`, `odp`, `epub` | `PK` 03 04 |
| `mp3` | `ID3`, or FF with the top three bits of the next byte set |
| `ogg`, `opus` | `OggS` |
| `flac` | `fLaC` |
| `wav` | `RIFF`, four bytes, `WAVE` |
| `m4a`, `mp4`, `mov` | `ftyp` at byte 4 |
| `webm`, `mkv` | 1A 45 DF A3 |

`program` is true when the ending is one of `exe`, `msi`, `bat`, `cmd`, `com`, `scr`, `pif`, `cpl`, `dll`, `ps1`, `vbs`, `vbe`, `js`, `jse`, `wsf`, `wsh`, `hta`, `lnk`, `reg`, `jar`, `sh`, `bash`, `zsh`, `fish`, `py`, `pl`, `rb`, `php`, `desktop`, `appimage`, `run`, `bin`, `elf`, `so`, `deb`, `rpm`, `pkg`, `dmg`, `app`, `apk`, `html`, `htm`, `xhtml`, `svg`, `docm`, `xlsm`, `pptm`, or when the first bytes are 7F `ELF`, `MZ`, `#!` or `[Desktop Entry]`. A file is never both: `program` wins, so a file named `invoice.pdf` that begins `MZ` does not open.

- Everything else is neither: an archive, an old `.doc`, an `.eml`, an `.ics`, a file with no ending. It is saved and shown in its folder, and the user opens it there with a program of their choice.
- The list is short on purpose. Each ending on it is a kind of document or recording that holds no program by design. A type is added when the owner misses it, never because a letter asked.

**Opening.** `openSaved` looks the id up, refuses with `cannot-open` when `opens` is false or `stat` no longer finds a regular file there, and then calls `shell.openPath`. A string it returns is `cannot-open` with that string as the detail. `showSaved` does the same `stat` and calls `shell.showItemInFolder`. Neither takes anything from the page but the id.

### Enclosures in the main process

`src/main/enclosures.ts`, with no `electron` import.

- **The store.** `userData/enclosures/<paper id>/<enclosure id>`: folders with mode `0700`, files with `0600`. A file's name on disk is its id. Its real name is in `papers.json`, in the paper's `enclosures`, and nowhere else.
- **Adding** is one function for the three ways in: a source of bytes, a name and the paper. It cleans the name, refuses when the paper already has 20 or the bytes would pass 20,000,000 in all, writes the file, and then writes the paper. A refusal goes into `left` and the next file is tried. A file that fits after one that did not is enclosed.
- **From the chooser** (`src/main/handlers.ts`, the one place that imports `dialog`): `dialog.showOpenDialog(win, { title: 'Enclose a file', buttonLabel: 'Enclose', properties: ['openFile', 'multiSelections'] })`. For each path: `realpath`, then `stat`. Anything but a regular file is `not-a-file`: a folder, a pipe, a device. Read at most what room is left plus one byte, whatever `stat` said: a file under `/proc` says 0 and never ends. A read that fails is `unreadable`.
- **From bytes:** the `Uint8Array` as it came.
- **From a letter:** for each part, the walker's name and `client.download` piped into the store with `maxBytes` at the room left plus one. Cancelling removes what this call wrote and encloses nothing.
- **Removing** deletes the file and writes the paper.
- **When a paper goes** (sent, discarded, its account removed), its folder goes.
- **At launch,** remove every folder under `enclosures` and every file under `outbox` that no paper and no filing job names. A crash between two writes then costs disk space until the next start and nothing else.

**The built message.** `papers.json` gets version 2.

- `Built` loses `raw`. The bytes are `userData/outbox/<paper id>.eml`, mode `0600`. A filing job (`toFile`) names the same file, and the file stays until the paper is gone and the job is done or dropped.
- Reading a version 1 file: write each `raw` to its file, drop the field, give every paper `enclosures: []`, and write version 2. A version 2 file is never read by an older build. That is accepted: the old build sets it aside and starts empty, as it does for any file it cannot read.
- The outbox reads the file when it sends and when it files the copy. It holds one message in memory at a time.

**Composing.** `build(letter, messageId, date, files)` in `src/main/compose.ts` takes `files: { name: string; content: Buffer }[]`, read from the store by the outbox.

```ts
attachments: files.map((f) => ({
	filename: f.name,
	content: f.content,
	contentDisposition: 'attachment' as const,
	...(/\.eml$/i.test(f.name) ? { contentType: 'application/octet-stream' } : {}),
})),
```

- Each entry has those fields and no other. `path`, `href`, `raw`, `cid` and `encoding` are never set. No object from the page is spread into it.
- nodemailer picks the type by the name's ending, except for `.eml` (measured: it would go out inline, in lines of any length).
- `seal` adds one check: the files in the store are there and are within the limit. If not, `bad-letter`: "A file of this letter is missing. Take it off and enclose it again."
- `mapSmtpError` gets one more row, before the row for 552: a response that holds ` 5.7.` is `send-refused`, with the server's words. Gmail's answer for a file it will not carry must not read "this letter is too large".

### Files in a letter that is read

Under the letter's header and above the body, `<section class="files" aria-label="Files with this letter">`: one tag for each file, two side by side where they fit, and "Save all 3" under them.

Each tag is one discriminated union:

| State | The tag shows |
|---|---|
| `idle` | The name and the size, as one button. Activating it saves. |
| `saving` | "Saving report.pdf." and a "Stop" button. |
| `saved` | The name, then "Saved in Downloads." or "Saved in Downloads as report (2).pdf.", then "Open" when `opens`, and "Show in folder". |
| `saved`, a program | The name, then "This is a program or a script. Scriptorium saved it and will not open it.", and "Show in folder". |
| `failed` | The error's sentence and "Try again". |

- In the app's type. An `idle` tag is one button. Names go through `nameElement`: see "The interface".
- "Save all" shows with three files or more, and saves the `idle` rows one after another.
- The rows of a letter keep their state for the session, with its body. A file that was saved shows as saved when the user comes back.
- The state changes at once in the handler. Nothing is animated, and a save never holds a key: the user leafs on and the save goes on. Leaving the letter does not stop it.
- The status line says the same sentence as the row when a save ends, so a screen reader hears it.
- **The original colours.** `#picture` gets a "Save" button before "Back to the letter", for a picture that is a part of the letter. Under the caption it then says "Saved in Downloads." A remote picture has no such button.
- The reading bar does not change. Tab reaches every row.

### Files in a letter that is written

**The heading** gets one line under Subject, above the rule: "Files", a chip for each file with its size and a cross ("Take report.pdf off the letter"), and "Enclose" at the end. The line is always there.

- More chips than fit scroll sideways. With two files or more their total stands under the word "Files".
- Tab goes To, Cc, Subject, each file's cross, "Enclose", the body. Enter in Subject still goes to the body.
- "Enclose" calls `chooseEnclosures`. The page saves the paper first, so there is an id. The chooser is the system's own window. Scriptorium's window stays live under it: the quill, the lamp and a delivery go on.
- **A paper with a file is not empty.** It is saved with four empty fields, and the seal does not call the page empty.

**Dropping a file on the window.**

- `dragover` on `window`, when `dataTransfer.types` has `Files`: `preventDefault()`, `dropEffect = 'copy'`, and the status line holds "Let go to enclose the file." or "Let go to enclose 3 files." (the count is `items.length`). It goes back on `dragleave` and on `drop`.
- `drop`: `preventDefault()`. For each `File`: over the room left by `file.size`, it is left out without being read. Else `await file.arrayBuffer()`, and a rejection means a folder: "A folder cannot be enclosed." Then `encloseBytes`, one file at a time.
- With a letter, a list or the sheet on the page: `dropEffect = 'none'`, and a drop says "Go back to your letter first." With no account: "Sign in before you enclose a file."
- A drag with no `Files` in it is not touched. Text dropped into the editor is the browser's own business, as now.
- Nothing in the scene moves for a drag.

**Pasting a file.** A `paste` in `#draft` whose `clipboardData.files` is not empty and whose `types` has no `text/plain`: `preventDefault()` and enclose the files, as a drop does. A pasted screenshot arrives as `image.png`. A paste that has text is the editor's, untouched.

**Sentences**, in the status line:

| What happened | Sentence |
|---|---|
| Files enclosed | "Enclosed report.pdf." or "Enclosed 3 files." |
| A file taken off | "Took report.pdf off the letter." |
| `too-large` | "{name} does not fit. A letter carries 20 MB of files at most, and this one would carry {n}." |
| `too-many` | "A letter carries 20 files at most." |
| `not-a-file` | "{name} is not a file. A folder cannot be enclosed." |
| `unreadable` | "Scriptorium could not read {name}." |
| Some fitted and some did not | The sentence for what was enclosed, then the sentence for the first one left out, then "and 2 more" when there are more. |

**The seal.**

- A press while files are being fetched for a forward: `seal-rock`, "The files are still on their way. Wait a moment."
- The sealed sentence gets one more: "It carries 2 files, 3.4 MB."
- Enclosing a file or taking one off while the wax is warm breaks the seal, as an edit does.
- The Unsent list's first line ends with the count: "To David Levy. Re: Friday. 2 files."

**Forwarding.** "Forward" lays the forward on the page as step 4 says. Then, when the letter has files, the page calls `encloseParts` with every attachment part, and every picture part that has no `cid` or is 20,000 bytes or more. A small picture with a `cid` is a logo in a signature.

- While they come, the files line shows one row: "Fetching 3 files." and a "Stop" button. "Stop" cancels the request and encloses nothing.
- Then the rows are there, with `letter-lay`, and the status line says "The forward carries 3 files." What did not fit is named by the sentences above.
- Step 4's sentence "Forwarding the words only." goes.
- The user writes above the quote while the files come. Only the seal waits.
- Build this last. If it does not come out clean, leave it out, keep step 4's sentence, and say so. Everything else in 7a stands without it.

**Sounds.** No new file. These rows join the table in "Sound in the app":

| Moment | Sound |
|---|---|
| Files are enclosed, by the chooser, a drop, a paste or a forward | `letter-lay`, once however many |
| A file is taken off the letter | `letter-pick` |
| A save is started | `letter-pick` |
| A file is refused, or a save or an opening fails | `thud`, by step 3a's rule for error sentences |

### Errors as plain sentences

| Kind | Sentence |
|---|---|
| `cannot-save` | "Scriptorium could not save {name} in {folder}." For `ENOSPC`: "There is no room on the disk for {name}." For `EACCES`: "Scriptorium may not write in {folder}." With 99 copies there: "{folder} already holds 99 files named {name}." |
| `file-too-large` | "{name} is too large to save here." |
| `cannot-open` | "Scriptorium does not open this kind of file. It is in {folder}." For a file that has gone: "{name} is no longer in {folder}." |
| `too-many-saves` | "Scriptorium saves 60 files in 10 minutes at most. Try again in {n} minutes." |
| `send-refused`, for a file | Step 4's sentence. The server's words under it say which file and why. |

### Security

What step 7a changes at the app's edge, and what holds each change.

- **A stranger's bytes reach the disk.** Only by the user's click on a row, only into the Downloads folder, under a name main cleaned, in a file that had no exec bit from its first byte. An existing file is never replaced and a symbolic link with the name is never followed: `wx` and `link` both fail on a name that is there (measured for `wx`).
- **A stranger's name reaches the screen and the disk.** `fileName` removes path separators, leading dots, control characters and the bidi controls. `../../.bashrc` is saved as `bashrc` in Downloads. A name is shown in a `<bdi>`, with its real ending always in view.
- **A stranger's bytes reach another program.** Only after a save, only by a second click, only for the table in "Judging", where the name and the bytes must agree. Main decides, from what it wrote itself. Scriptorium never opens a program, a script, a `.desktop` file, a `.jar`, a web page, an SVG, an archive or a document with macros. The table is an allow-list: a type nobody thought of is not opened.
- **What "open" cannot promise.** The viewer that opens a PDF reads a stranger's bytes, and a fault in it is its own. That is true of every mail client. Scriptorium's part is that the click is the user's and the type is a document.
- **No quarantine mark.** Linux has no flag that makes a program refuse a downloaded file. The freedesktop `user.xdg.origin.*` attributes exist and nothing acts on them (from memory). Writing them would also put the sender's address into the file's metadata. Not written.
- **A file from the disk leaves in a letter.** Only a file the user picked in the system's chooser, which main opened and which shows in the desktop's own window, or bytes the user dropped or pasted. The page cannot give main a path. So a page that was taken over cannot enclose a file it was not given, and step 4's limits on sending still hold: only a sealed paper goes, and 20 letters in 10 minutes.
- **A hostile page can still** make a chooser appear, save an attachment of the user's own mail to Downloads, and open it if it is a document. It cannot write anywhere else, cannot overwrite, cannot choose a name, and cannot save more than 60 files in 10 minutes.
- **nodemailer reads no file and fetches no address,** as in step 4. An enclosure reaches it as a `Buffer` that Scriptorium's own code read from its own store. Measured: with the two switches on, a path and an address are refused, and a buffer is taken.
- **The store** is in `userData` with modes `0700` and `0600`, like `papers.json`. It holds copies of the user's own files until the letter leaves.
- **Nothing new on the network.** Attachments come over IMAP and enclosures leave over SMTP. The request filter, the content security policy and the page's sandbox do not change. No `file:` address is ever loaded.
- **Logs** never hold a file's name. A name is as private as a subject. A failure logs the kind, the size and the error's `code`.

### Testing

**Fixtures.** Small hand-made files are in `tools/mail-test/fixtures/files/`: `report.pdf` (a valid one-page PDF of 200 bytes), `notes.txt`, `table.csv`, `sheet.docx` (a zip with one entry), `program.bin` (`MZ` and 60 bytes), `run.desktop`, `page.html`, `script.sh`. The letters are built by `tools/mail-test/server.mjs` at seed time, as the picture letters are.

| Letter | What it is | What must show |
|---|---|---|
| `files-plain` | A plain body with `report.pdf`, `notes.txt`, `table.csv`, `sheet.docx`, an `archive.zip` and `landscape.jpg` | Five rows and one plate. The first four open after saving. The zip does not. |
| `files-names` | Attachments named `חשבונית דצמבר.pdf`, `отчёт.docx`, `../../.bashrc`, `C:\Users\x\evil.exe`, a name with CR LF and `Bcc:` in it, a 244 character name ending `.pdf`, `invoice‮fdp.exe`, and one with no name | Each row shows its cleaned name. Saved, each is in the Downloads folder and nowhere else. |
| `files-odd` | A PDF with `Content-Disposition: inline`, a PDF with a name in `Content-Type` only, a nameless `application/octet-stream`, a `text/calendar` part, a Windows-1255 name in an encoded word, and an attached letter that has a PDF of its own | Rows `inline.pdf`, `typeonly.pdf`, `attachment`, `invite.ics`, the Hebrew name, and `letter.eml`. No row for the inner PDF. The body is the outer letter's. |
| `files-hostile` | `program.bin` named `invoice.pdf`, `run.desktop`, `page.html`, `script.sh`, `macro.docm`, and `photo.jpg` that is HTML | Every row saves. None offers "Open". The first five say they are programs or scripts. |
| `files-big` | One attachment of 24,000,000 seeded random bytes | It saves, and its SHA-256 is the source's. A forward leaves it out and says why. |

- The inbox tests count the seeded letters. Five more change those counts.
- `tools/mail-test/smtp.mjs` gets one more recipient: `blocked@...` refuses the message with `552 5.7.0 This message was blocked because its content presents a potential security issue`.
- `server.smtpMessages` already holds the bytes of each message. The tests parse the files out of them.

`npm test` gains:

- `files.test.ts`: `fileName` for every example in "File names" and for the names of `files-names`. `judge` for each row of both tables, for a right ending with wrong bytes, and for `MZ` under the name `invoice.pdf`. `saveStream`: the file's mode is `0600`; a taken name gives `(2)`; a dangling symbolic link with the name is left as it was; over the limit and on abort the folder holds no new file, part files included; with 99 copies it fails.
- `imap.test.ts`: the walker gives the rows of the table above for each fixture. `LetterSummary.attachments` for each. Saving a part through the session gives bytes equal to the fixture. A part number that the letter does not have gives `letter-gone`.
- `enclosures.test.ts`: a file added reads back equal, with mode `0600`. The 21st file and the byte that passes 20,000,000 are left out, and a smaller file after them is taken. A folder, a named pipe and a file that grows past its `stat` size are refused. The launch sweep removes a folder no paper names and keeps the others.
- `compose.test.ts`: with two files the tree is `multipart/mixed` over step 4's `multipart/alternative`. Each file part is base64 with no line over 76 bytes and the disposition `attachment`. An `.eml` file is `application/octet-stream`. A 20,000,000 byte file gives a message under 28,319,744 bytes. A name with CR LF adds no header.
- `outbox.test.ts`: a letter with a PDF and a Hebrew-named file arrives at the SMTP server with both files byte for byte, and read back through `readBody` it lists both names. While a 20 MB letter waits, `papers.json` is under 100 kB and `outbox` holds its file. A version 1 `papers.json` with a waiting letter reads back, goes with the same `Message-ID`, and the file is version 2 afterwards. To `blocked@` the letter comes back as `send-refused` with the server's words. A sent letter leaves no folder under `enclosures`.
- `papers.test.ts`: a paper with enclosures reads back. Removing an account removes its folders.

Tests assert what a caller of these modules sees, what is on the disk and what the server received. None reaches into imapflow or nodemailer.

**Dev hooks**, in dev only:

- `window.scriptoriumDev.pick(paths)`, over a dev-only channel like `DEV_HIDE`: the next `chooseEnclosures` takes these paths and shows no chooser. The checks cannot press a button in the desktop's window.
- `window.scriptoriumDev.drop(paths)`: main attaches `webContents.debugger` and sends `Input.dispatchDragEvent` (`dragEnter`, `dragOver`, `drop`) with `data: { items: [], files: paths, dragOperationsMask: 1 }` at the centre of the window. Measured: the page gets real `File` objects this way. It fails while DevTools is open, since one debugger attaches at a time.
- `window.scriptorium.files`: `saved` (each file saved in this session: its name, `opens`, `program`), `enclosures` (the page's paper's), and `limit`.

### Work order

Suggested files. Main: `files.ts`, `enclosures.ts`, and changes to `imap.ts`, `pictures.ts`, `compose.ts`, `papers.ts`, `outbox.ts`, `errors.ts`, `handlers.ts` and `index.ts`. Shared: `ipc.ts`, `address.ts`. Preload: the seven channels and the two dev ones. Renderer: `files.ts` (the rows of a read letter), `enclosing.ts` (the heading's line, the drop, the paste), and changes to `reading.ts`, `pictures.ts`, `heading.ts`, `papers.ts`, `mail.ts`, `unsent.ts`, `objects.ts` (the seal), `main.ts`, `index.html` and `style.css`. Tools: `tools/mail-test/server.mjs`, `smtp.mjs` and the fixtures.

Each unit ends in something that can be run.

1. `fileName`, `judge` and `saveStream`, with `files.test.ts`. No network and no Electron.
2. The fixtures, then the walker and the save through a session, with the `imap.test.ts` cases.
3. The contract, the handlers and the rows in a read letter. Attachments can now be saved, opened and shown.
4. `papers.json` version 2 and the outbox files, with no enclosure yet. Every step 4 test still passes.
5. The enclosure store, `build` with files, and the outbox, with their tests. A letter with a file can be sent from the dev hook.
6. The heading's line, the chooser, the seal's sentences and the Unsent count.
7. The drop and the paste.
8. The forward.

### Step 7a acceptance checks

Run 2 to 20 in Electron with `SCRIPTORIUM_USER_DATA` and `SCRIPTORIUM_DOWNLOADS` each set to an empty temporary folder, `npm run mail:server` running, and `npm run dev`. Sign in as `alice@scriptorium.test` and save the outgoing server as in step 4's check 6.

1. `npm run build` and `npm test` pass. Every test of steps 3a to 6b still passes.
2. `files-plain` shows five rows and one plate. A click on `report.pdf` gives "Saved in Downloads." within a second, the file is in the temporary Downloads folder with mode `0600`, and its bytes are the fixture's. A key typed at the same moment appears with no delay.
3. "Open" on `report.pdf` opens the system's PDF viewer. "Show in folder" opens the file manager there. `notes.txt`, `table.csv` and `sheet.docx` offer "Open". `archive.zip` offers only "Show in folder".
4. Saving `report.pdf` again from the list (leaf away, reload the page, save) gives `report (2).pdf`. The first file is unchanged.
5. `files-names`: every row shows a cleaned name with no path in it. After "Save all", the Downloads folder holds every file, the home folder has no new `bashrc` or `.bashrc`, and `find` for files newer than the check, outside the two temporary folders, finds nothing of Scriptorium's. The Hebrew name is right on disk. The override name is `invoicefdp.exe` and offers no "Open".
6. `files-odd` shows its six rows. `letter.eml` saves, and the inner PDF has no row.
7. `files-hostile`: every file saves with mode `0600`. No row offers "Open". `scriptorium.files.saved` has `opens: false` for all six. Calling `window.mail.openSaved` with each id from the console gives `cannot-open` and starts no program.
8. `files-big` saves in a few seconds with the right SHA-256. "Stop" in the middle of a second save leaves no new file, and no `.part` file.
9. The picture of `files-plain`, opened in its own colours, has "Save", and the saved file is the original picture.
10. From the console: `window.mail.saveAttachment` with the part `'../1'` and with a part the letter does not have is refused. The preload exposes no method that takes a path, and `Object.keys(window.mail)` has no `webUtils`.
11. "Enclose" opens the desktop's own chooser. The lamp flickers and a key types while it is open. Cancel leaves the letter as it was. A second "Enclose" while it is open opens no second chooser.
12. `scriptoriumDev.pick` with `report.pdf` and a file with a Hebrew name: the Files line shows both with sizes, `letter-lay` plays once, and the paper is saved with them. Quit and start again: both are still there.
13. Seal a letter with those two files to `alice@scriptorium.test`. The sealed sentence counts the files. After it leaves, F5: the letter is in the pile with both rows, and each saves byte for byte. The SMTP record shows `multipart/mixed`, both names, no line over 78 bytes, and no header that names Scriptorium or this machine. `enclosures` in the profile is empty and `papers.json` has no paper.
14. `scriptoriumDev.pick` with a 21 MB file: the sentence with the numbers, `thud`, nothing enclosed. With a 12 MB file and then a 9 MB file: the second is left out. With a folder and with `/dev/zero`: "is not a file", and the app stays responsive.
15. `scriptoriumDev.drop` with two files: both are enclosed. With a letter open for reading: "Go back to your letter first." A drop of a folder gives its sentence. Then by hand: drag a file from the file manager onto the window, and paste a screenshot into the draft.
16. Taking a file off with its "off" button removes it from the line and from the profile. Enclosing a file during the seal's wait breaks the seal.
17. Stop the SMTP server, seal a letter with a 15 MB file, and wait for "waits". `papers.json` is under 100 kB and `outbox` holds one `.eml`. Type in a new draft: no stall. Start the server: the letter goes, and both folders are empty afterwards.
18. A letter with `program.bin` to `blocked@scriptorium.test` comes back with "refused to take the letter" and the server's words about its content, not with "too large". The files are still on the returned letter.
19. Forward `files-plain`: "Fetching 5 files.", then the rows, and the sealed forward arrives with the five files and the picture. Forward `files-big`: the sentence that it does not fit, and a forward that can still be sent. "Stop" during a fetch leaves no file on the letter. Reply to `files-plain`: no Files line.
20. Start once with a version 1 `papers.json` that holds a draft and a waiting letter (make them with the step 6 build): both are there, the waiting one goes, and the file says version 2.
21. Steps 1 to 6 still hold: step 3a's checks 7 to 14, step 3c's 2 to 8, step 4's 7 to 17 and step 6a's 2 to 8. Frame time inside the budget with the Files line on the page. Say which GPU.
22. **The owner's check, with a real Gmail account.** Nobody else can run it. Use a normal profile.
    1. From a phone, send yourself a letter with a PDF, a photograph, and a file with a Hebrew name. Open it in Scriptorium. Expect three rows or plates.
    2. Save the PDF. Expect it in your own Downloads folder. Open it from the row.
    3. Write to yourself and press "Enclose". Say what the chooser looks like and whether it feels like part of the desktop. Pick a PDF and seal.
    4. In Gmail on the web: the letter has the file, with its name, and it opens there.
    5. Drag a file from the file manager onto the desk. Take a screenshot to the clipboard and paste it into a draft. Say whether each worked.
    6. Enclose a file with a Hebrew name and send it to an address at another provider. Say how the name reads there.
    7. Rename a small program to `tool.exe`, enclose it and send it to yourself. Write down Google's exact words, and whether the letter came back at once or as a bounce in the inbox.
    8. Enclose one 19 MB file and send it to yourself. Say how long it took and whether the status line told you enough while it went.
    9. Forward the letter of 1 to yourself. Expect the three files on it.
    10. Say whether saving without a question is right, or whether you looked for a way to choose the folder.

Not checked in the prototypes, so check first:

- A real drag from the file manager on Hyprland. The debugger's drop was measured, not a hand's. If the page gets no `Files`, the chooser and the paste still work.
- Pasting a file or a screenshot into a `plaintext-only` editor: which `types` the clipboard gives, and whether `preventDefault()` on `paste` leaves the editor's undo history alone.
- `link` and the `copyFile` fallback on a Downloads folder that is on a FAT or exFAT drive.
- Whether `showOpenDialog` falls back to a GTK chooser inside Scriptorium's own process on a desktop with no portal, and whether that one blocks the window.
- Sending 27 MB over a slow line: whether `socketTimeout: 60_000` holds, and whether holding the quit for 10 s is right for a letter that needs minutes.
- Appending a 27 MB copy to a real server's Sent folder.
- Whether three more buttons and a line in the heading cost anything in the 3D layer.
- The types the owner misses in the table of "Judging". An old `.doc` and a `.zip` are the likely ones.
- Everything under "Not confirmed" in "Facts".

## Step 7b spec (the package)

Goal: `npm run dist` makes a pacman package, an AppImage and a deb of Scriptorium. Installed, it starts from the desktop's launcher with its own icon, with the sandbox on, signed in as the owner already is. Read "The Electron shell" in "Step 3a spec" first.

Facts marked "measured" were settled on the owner's machine on 2026-12-15 with electron-builder 26.18.0, Electron 45.7.0 and Node 26, on a copy of the repository in a temporary folder. The copy is gone. "Not confirmed" marks what this machine could not show.

Starting state: `npm start` runs the built app with `electron .`. There is no icon, no installer and no `electron-builder`. `package.json` has no description, author or homepage, and its version is 0.0.0. Main reads `.env.local` from `app.getAppPath()`. Dev and built runs share one profile, `~/.config/Scriptorium`.

New dev dependency: `electron-builder` 26.18.0. No new dependency.

### What step 7b leaves out

- **Windows and macOS.** The shell is built and checked on Linux only.
- **Updates.** No `electron-updater`, no update server, no check for a new version. A new version is a new package, installed by hand.
- **Publishing.** Always `--publish never`. No release on any server, no AUR package, no Flatpak, no Snap.
- **Signing.** Linux packages are not signed.
- **arm64.** x64 only.
- **A `mailto:` handler.** The desktop entry claims no scheme. Scriptorium is not the system's mail program.
- **A tray, and starting at login.** As "Open decisions" says.
- **A log file.** The app logs to its terminal, as now. Started from the launcher, it logs nowhere. See "Open decisions".

### Facts

| Fact | Value | Source |
|---|---|---|
| The three targets on this machine | All build, with no system package added. electron-builder downloads its own tools on the first run (the AppImage runtime, 7-Zip, and `fpm` with its own Ruby) into `~/.cache/electron-builder`, 80 MB. | Measured |
| Time | 1 min 47 s for the three, after `npm run build`. | Measured |
| Sizes | `Scriptorium-0.7.0.AppImage` 137.4 MB, `scriptorium-0.7.0.pacman` 103.6 MB, `scriptorium_0.7.0_amd64.deb` 112.0 MB. Unpacked 291 MB, of which the Electron binary is 235 MB and `app.asar` 17.1 MB. | Measured |
| With no configuration | The output goes to `dist/`, which is Vite's folder, and electron-builder downloads Electron again. | Measured |
| `electronDist: node_modules/electron/dist` | Uses the Electron that is installed. No download. | Measured |
| Metadata the targets need | The pacman and deb targets stop without a `homepage`. electron-builder warns without `description` and `author`. | Measured |
| What is packed by default | Every package under `dependencies`, and what they need: `three` alone was 828 files. With `three`, `dompurify` and the two fonts moved to `devDependencies` (Vite has already put them in `dist/`), the AppImage went from 140.4 to 137.4 MB and the unpacked app from 305 to 291 MB. | Measured |
| The packed app | Starts from `app.asar`: the ES module main, the CommonJS preload, the sandbox, `app://bundle/index.html`, both canvases, four fonts loaded, `window.mail` with its methods, `require` undefined in the page. imapflow and nodemailer load from `node_modules` inside the archive. | Measured |
| `safeStorage` in the packed app | Available, backend `gnome_libsecret`, with step 3a's switch. A string encrypted by `electron .` was decrypted by the packed app. Both use one key in the keyring. | Measured |
| `userData` | `~/.config/Scriptorium` for the packed app and for `electron .` alike, from `productName`. `app.isPackaged` is true in the first and false in the second. | Measured |
| `.env.local` in the packed app | `app.getAppPath()` is `.../resources/app.asar`. `process.loadEnvFile` on a path inside it throws `ENOENT`, which main already catches. So a packed app never has a Google client ID today. | Measured |
| The window's class on Hyprland | `scriptorium`, on Wayland, when `desktopName` is `scriptorium.desktop`. The desktop entry's `StartupWMClass` is the same. | Measured |
| **The AppImage on this machine** | It does not start: "dlopen(): error loading libfuse.so.2". Omarchy has `fuse3` and no `fuse2`. With `--appimage-extract-and-run` it starts and works, sandbox on. | Measured |
| **The pacman target's default `depends`** | It names `http-parser` and `libappindicator-gtk3`. Neither is installed here and neither is in this machine's repositories (`pacman -Sp`: "target not found"). With an explicit list, `pacman -Up` resolves the package. | Measured. The failing install itself was not run: it needs root. |
| **The icon** | Given one 1024 px PNG, electron-builder installs that one file as `hicolor/1024x1024` and makes no other size. Given a folder of `16x16.png` to `1024x1024.png`, it installs each. | Measured |
| The fuses | `electronFuses` in the configuration flips them at pack time, and the app runs. With `runAsNode: false`, `ELECTRON_RUN_AS_NODE=1` no longer turns the binary into Node: it starts the app. | Measured |
| The post-install script of pacman and deb | Links `/usr/bin/scriptorium`, sets `chrome-sandbox` to `4755` only where user namespaces do not work, and on a system with AppArmor installs a profile for the app. | Read: the `.INSTALL` file in the package |
| The deb's `Depends` | `libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0, libuuid1, libsecret-1-0`. | Read: its control file |
| Licences of what ships | imapflow MIT, nodemailer MIT-0, three MIT, fast-xml-parser MIT, DOMPurify MPL-2.0 or Apache-2.0, Caveat and Gveret Levin OFL-1.1. Electron's and Chromium's licence files are in the package already. | Read: each `package.json` |
| `safeStorage`'s synchronous calls | Electron 45.7.0 logs that `isEncryptionAvailable`, `encryptString` and `decryptString` are deprecated for their `Async` forms. They work. | Measured |

Not confirmed:

- The deb on Debian or Ubuntu. It was built and its control file read. It was never installed.
- The AppImage on a machine that has `libfuse2`, and on Ubuntu 24.04 or later, where AppArmor stops user namespaces for programs without a profile. An AppImage cannot bring a profile, so it is expected not to start there with the sandbox on. Scriptorium does not pass `--no-sandbox`.
- Whether the Hunspell dictionaries download on a new machine in the packed app. The owner's profile already has them.

### Decisions in one place

| Question | Decision | Why |
|---|---|---|
| The tool | `electron-builder`, configured in `electron-builder.yml` | Step 3a chose it. Measured: it makes the three targets here. |
| The targets | `pacman`, `AppImage`, `deb`, x64 | The owner's machine, any other Linux, and Debian's family. |
| What the owner installs | The pacman package | Measured: the AppImage does not start on Omarchy. |
| Where the output goes | `release/`, git-ignored | Measured: the default is Vite's `dist/`. |
| What goes in | `dist/`, `dist-electron/`, `package.json`, and the main process's own packages | The renderer's libraries are already in `dist/`. |
| Bundling main into one file | No. imapflow, nodemailer and fast-xml-parser stay packages inside the archive. | It works as it is (measured), and their licence files travel with them. |
| The archive | `asar: true` | One file, and the `onlyLoadAppFromAsar` fuse needs it. |
| The sandbox | On in every package. Never `--no-sandbox`. | The page shows mail from strangers. A package that needs the sandbox off is a package Scriptorium does not make. |
| Fuses | `runAsNode`, the `NODE_OPTIONS` variable and the inspect arguments off. `onlyLoadAppFromAsar` on. | The installed binary then runs Scriptorium and nothing else. |
| pacman's `depends` | An explicit list | Measured: the default list cannot be installed here. |
| The icon | Drawn by script: a sheet, a quill and the red seal on the desk. `tools/icon/`. | Original, like every asset. See "The icon". |
| The profile | The installed app keeps `~/.config/Scriptorium`. A run that is not packed uses `~/.config/Scriptorium-dev`. | The owner's account is in the first, and the installed app finds it with nothing to do. Two runs on one profile share a lock, a `papers.json` and a keyring entry: a dev build with a new file format must not open the real one. |
| The Google client ID in a package | Not baked in. The installed app reads `google-client.env` in `userData`. | A package may be handed to someone. In Google's testing mode only the listed accounts can sign in anyway, and a secret in every copy helps nobody. |
| Settings in `localStorage` | Stay there | The installed app has one origin, `app://bundle`, and one profile. The question of "Open decisions" is closed. |
| The version | 0.7.0 for this build. The minor number is the build step until there is a release. | It must not be 0.0.0 in a package manager. |
| Third-party licences | One text file made at pack time, shipped in `resources/` | MIT and OFL ask that their text goes with a copy. |

### The configuration

`package.json` gets `"version": "0.7.0"`, `"description": "An email client staged as a medieval writing desk."`, `"desktopName": "scriptorium.desktop"`, an `author`, a `homepage` and a `license`: see "The owner's metadata". `three`, `dompurify`, `@fontsource/caveat` and `@fontsource/gveret-levin` move to `devDependencies`. New scripts:

| Script | Command | What it does |
|---|---|---|
| `icon` | `node tools/icon/generate.mjs` | Draws the icon again. Already there. |
| `dist` | `npm run build && node tools/licenses.mjs && electron-builder --linux --publish never` | The three packages, in `release/`. |
| `dist:dir` | `npm run build && node tools/licenses.mjs && electron-builder --linux dir --publish never` | The unpacked app alone, in `release/linux-unpacked/`, with no package made. For the checks. |

`electron-builder.yml`, as measured:

```yaml
appId: app.scriptorium.Scriptorium
productName: Scriptorium
directories:
  output: release
  buildResources: build
files:
  - dist/**
  - dist-electron/**
  - package.json
extraResources:
  - from: build/THIRD-PARTY-LICENSES.txt
    to: THIRD-PARTY-LICENSES.txt
electronDist: node_modules/electron/dist
asar: true
npmRebuild: false
publish: null
linux:
  target: [pacman, AppImage, deb]
  icon: build/icons
  executableName: scriptorium
  syncDesktopName: true
  category: Network;Email
  synopsis: A slow, focused email ritual at a medieval writing desk
  description: An email client staged as a medieval writing desk.
  maintainer: Scriptorium <noreply@scriptorium.invalid>
pacman:
  depends: [gtk3, nss, alsa-lib, libxss, libxtst, libnotify, at-spi2-core, libsecret, util-linux-libs]
electronFuses:
  runAsNode: false
  enableNodeOptionsEnvironmentVariable: false
  enableNodeCliInspectArguments: false
  onlyLoadAppFromAsar: true
```

- `files` is a list of what goes in, not of what stays out. `.env.local`, `src/`, `tools/`, `public/` and the tests are never packed. Check it: the archive holds no `.env` file and no `.ts` file of Scriptorium's.
- `.gitignore` already has `release/` and `build/THIRD-PARTY-LICENSES.txt`. `build/icons/` is committed: it is art.
- `tools/licenses.mjs` writes that file: for imapflow, nodemailer, fast-xml-parser and each package they need, and for three, DOMPurify, Caveat and Gveret Levin, the name, the version and the text of its licence file from `node_modules`. It fails when a package has no licence file, so a new dependency cannot ship without one.
- `default_app.asar` stays in `resources/` because the whole of `node_modules/electron/dist` is copied. With `onlyLoadAppFromAsar` nothing loads it.

**The owner's metadata.** The packages carry a maintainer, an author and a homepage, and electron-builder refuses to build without them (measured). The values above name no person: `Scriptorium` as the author, an address and a homepage under `.invalid`, which is reserved and reaches nobody, and the MIT licence. They are right for a package that stays on the owner's machines. Before a package goes to anyone else, the owner puts in a real name, a real address and a real homepage. See "Open decisions".

### Changes in the main process

Three, all in `src/main/index.ts`, before `ready`.

- **The profile.** After the `SCRIPTORIUM_USER_DATA` check: when it is not set and `app.isPackaged` is false, `app.setPath('userData', path.join(app.getPath('appData'), 'Scriptorium-dev'))`. So `npm run dev` and `npm start` use `~/.config/Scriptorium-dev`, and only an installed Scriptorium opens `~/.config/Scriptorium`. The single-instance lock is in the profile, so a dev run and the installed app can be open together.
  - The owner's account, its letters' state and the settings made under `npm start` are in `~/.config/Scriptorium`, and the installed app has them from its first start. The dev profile starts empty: sign in there with the test server, or run with `SCRIPTORIUM_USER_DATA=~/.config/Scriptorium` on purpose.
  - Measured: both runs use the same keyring key, so each can read the secrets in its own `accounts.json`, and a profile copied from one to the other still opens.
- **The Google client ID.** When `app.isPackaged`, load `path.join(app.getPath('userData'), 'google-client.env')` in place of `.env.local`. The same two variables, the same `try`. A missing file means Gmail offers the app password alone, as step 3b says. The owner copies `.env.local` there once, with mode `0600`.
- **Nothing else changes for a packed app.** `ROOT` is `path.resolve(HERE, '../dist')`, which is inside the archive, and `readFile` reads it (measured). F12 and the dev hooks are tied to `VITE_DEV_SERVER_URL`, which a packed app never has.

A warning from this work: a packed binary started with no `SCRIPTORIUM_USER_DATA` opens the owner's real profile and signs in to the real account. That happened once in the prototypes, for ten seconds, by a test of the `runAsNode` fuse. It read the inbox and changed nothing. **Every check of a packed app sets `SCRIPTORIUM_USER_DATA`,** except the owner's own.

### The icon

`tools/icon/icon.html` paints the icon on a canvas, seeded, and `tools/icon/generate.mjs` screenshots it in headless Chromium with a transparent ground, once for each size. `npm run icon` rebuilds every file, and two runs give the same bytes (measured). It needs `chromium` on PATH (or `CHROMIUM=/path`).

- **What it shows.** A rounded tile of the desk's dark boards under the lamp, from above. On it a sheet of parchment with three lines of ink, a quill with its nib on the last line, and the red wax seal with a quill pressed into it. The parchment is the brightest thing in it, as on the desk. At 32 px it is still a bright sheet with a red seal on a dark tile. At 16 px the seal and the sheet are two patches of colour.
- **Files:** `build/icons/16x16.png`, `32x32`, `48x48`, `64x64`, `128x128`, `256x256`, `512x512` and `1024x1024`, 1.1 MB in all. Each is drawn at its own size from the same paths, not scaled down from the large one.
- `tools/icon/preview.png` shows the sizes up to 256 px on a dark and on a light ground.
- It is a placeholder in the sense of "Asset pipeline": computed shapes and computed paint. A final artist replaces the eight files under the same names. When they land, delete `tools/icon/`.
- Nobody but the agent that drew it has looked at it. See the owner's check.

### Installing, on the owner's machine

```
npm run dist
sudo pacman -U release/scriptorium-0.7.0.pacman
```

- It installs to `/opt/Scriptorium`, with `/usr/bin/scriptorium`, `/usr/share/applications/scriptorium.desktop` and the icons under `/usr/share/icons/hicolor`.
- `sudo pacman -R scriptorium` removes it. The profile in `~/.config/Scriptorium` stays, and so does the keyring entry.
- A newer package installs over the older one with the same command.
- The AppImage, for a machine with `libfuse2`: make it executable and run it. On this machine: `./Scriptorium-0.7.0.AppImage --appimage-extract-and-run`.

### Testing

Packaging has no `node:test` test. Its tests are the checks below, run on `release/linux-unpacked/` and on the packages' own file lists. One script makes them repeatable: `tools/check-package.mjs`, run by `npm run dist` after electron-builder, fails when

- `app.asar` holds a file whose name starts with `.env`, a `.ts` file outside `node_modules`, or anything under `src/`, `tools/` or `reference/`;
- `app.asar` lacks `dist/index.html`, `dist-electron/main.js`, `dist-electron/preload.cjs`, `node_modules/imapflow` or `node_modules/nodemailer`, or holds `node_modules/three`;
- the pacman package's `.PKGINFO` has a `depend` that `pacman -Si` does not know, when `pacman` is on PATH;
- the pacman package lacks any of the eight icon sizes or the desktop entry;
- `resources/THIRD-PARTY-LICENSES.txt` is missing.

### Work order

1. The profile and the client ID file in `src/main/index.ts`. `npm run dev` now uses `Scriptorium-dev`. Every test still passes.
2. `package.json`'s metadata and the move of the four renderer packages. `npm run build` still passes and `dist/` is byte for byte what it was.
3. `electron-builder.yml`, `tools/licenses.mjs` and `npm run dist:dir`. The unpacked app starts on a temporary profile.
4. `npm run dist`, `tools/check-package.mjs`, and the checks on the three files.
5. The owner installs it.

### Step 7b acceptance checks

Run every packed app with `SCRIPTORIUM_USER_DATA` and `SCRIPTORIUM_DOWNLOADS` set to empty temporary folders, and `npm run mail:server` running.

1. `npm run build` and `npm test` pass. `npm run dist` ends with three files in `release/` and `check-package` passing. `git status` shows nothing new: `release/` and the licence file are ignored.
2. `release/linux-unpacked/scriptorium` starts on the letter of introduction, with the desk, the fonts, the lamp's flicker and the sound. Frame time is inside the budget. Say which GPU.
3. Sign in as `alice@scriptorium.test`. Step 3a's checks 7 to 11, step 4's check 7 and step 5's check 2 pass in the packed app. With 7a built: its checks 2, 3 and 13.
4. In the packed app the page has no `window.scriptorium` and no `window.scriptoriumDev`, and F12 does nothing.
5. `accounts.json` in the temporary profile holds no readable password. Quit and start again: signed in, with no sheet.
6. With `google-client.env` in the temporary profile holding the mock's client ID, and `SCRIPTORIUM_OAUTH_MOCK` set: the mock row does not appear, because the variable does nothing in a packed app, and a Gmail address offers "Sign in with Google". Without the file it offers the app password alone.
7. `ELECTRON_RUN_AS_NODE=1 release/linux-unpacked/scriptorium -e "console.log(1)"`, with the two folders set, prints no `1` and opens the app. `--inspect` opens no debugging port (`ss -ltn`).
8. `hyprctl clients` shows the window with the class `scriptorium`. No process of it has `--no-sandbox` on its command line.
9. `bsdtar -tf` on the pacman package: `/opt/Scriptorium`, the desktop entry, eight icon sizes. `pacman -Up release/scriptorium-0.7.0.pacman` names the package and no missing dependency.
10. The AppImage with `--appimage-extract-and-run` starts and passes check 2.
11. `npm run dev` with no variable set creates `~/.config/Scriptorium-dev` and does not touch `~/.config/Scriptorium` (compare the folder's newest file time before and after).
12. `npm run icon` twice gives the same eight files, byte for byte.
13. **The owner's check.** Nobody else can install it.
    1. `sudo pacman -U release/scriptorium-0.7.0.pacman`. Say whether pacman asked for anything that was not installed.
    2. Open the launcher and type "Scriptorium". Say whether the icon is right at that size, and in the window list or the bar if yours shows icons.
    3. Start it. Expect your account, signed in, with your letters, and no sheet. The sound and the rounds are as you left them under `npm start`, or at their defaults if you only ever used `npm run dev`.
    4. Send yourself a letter and get it back at the next round or with F5.
    5. If you sign in with Google: copy `.env.local` to `~/.config/Scriptorium/google-client.env`, `chmod 600` it, start again, and sign in through the browser.
    6. Start `npm run dev` beside the installed app. Expect both open, the dev one on its own empty profile.
    7. Leave the installed app open for an evening. Say whether anything differs from the app you ran from the terminal.
    8. Look at the icon at full size (`build/icons/512x512.png`). Say whether it is Scriptorium, or what is wrong: too busy, too brown, the seal too large. Each is a few numbers in `tools/icon/icon.html`.
    9. If you have a Debian or Ubuntu machine: install the deb there and start it. This is the only check of the deb.

Not checked, so check first:

- Whether moving the four renderer packages to `devDependencies` changes anything Vite builds. It should not: Vite reads `node_modules`, not the list.
- The `pacman -U` itself. The dependency list was resolved with `-Up`, which installs nothing.
- Whether the launcher on Omarchy picks up a new desktop entry and icon without a restart.
- The first start on a machine that never ran Scriptorium: the dictionaries, and the keyring entry made by a packed app.
- `tools/licenses.mjs` against the real tree: whether every package the three need has a licence file where the script looks.
- Whether electron-builder 26 takes `electronFuses` and `syncDesktopName` under exactly these names in a later version. They were measured in 26.18.0.
- Everything under "Not confirmed" in "Facts".

## Step 8 spec (HTML letters)

Goal: a letter that a company laid out in HTML shows on the parchment with its layout: its columns, its tables, its buttons and its pictures. It is printed in sepia ink, like the plates of step 3c. Every colour the sender chose becomes an amount of ink, and the page is laid on the parchment as ink is, so the lamp lights it. A letter a person wrote stays handwriting. Nothing in a letter loads anything, remote pictures still come only when the user asks in that letter, and no style a sender wrote reaches the page as text. Read "Text on the parchment", "HTML mail" in "Step 3a spec", and "Step 3c spec" first: this step changes the first rule of each.

The owner's words on 2026-12-15: "the app is still not showing images and also seems like some companies use html emails, make it work too. use sepia shader for it too". The first half has two causes. One is this step's: a newsletter with a plain part shows as words, and its pictures are never offered. The other, if there is one, is a fault in the installed app, and it is looked into apart from this spec.

Facts marked "measured" were settled on the owner's machine on 2026-12-15 with DOMPurify 3.5.1, three 0.187.0 and headless Chromium, by the tool in `tools/html-samples/`. Every picture was rendered headless. Frame pace was measured on the Intel Arc 140V. "Not measured" marks what the tool could not show.

Starting state: steps 1 to 7b are built. Main sends the plain part when a letter has one and the HTML part only when it has none. `sanitiseHtml` keeps words, links and picture slots, and drops every table and every style. Nothing in the text layer is blended.

New dev dependencies, installed and in `package.json`: `@fontsource/eb-garamond` 5.3.1 and `@fontsource/frank-ruhl-libre` 5.3.1, both OFL-1.1. They are fonts the renderer bundles, so they go where step 7b put `three` and the other two fonts. Add both to `BUNDLED` in `tools/licenses.mjs`.

Words: a **printed** letter is one shown from its HTML with its layout. A **written** letter is one shown as words in the handwriting face, as until now. The **look** of an element is what its sender said about how it appears: its `style` attribute and its old presentational attributes. A **ground** is an element's background colour. **Type** is text in a printed letter.

### What step 8 leaves out

- **The sender's `<style>` blocks and classes.** Only inline looks are read. A letter styled by a stylesheet alone shows with its tables and none of its colours. Media queries and dark-mode sheets go with it. See "Open decisions".
- **The sender's fonts.** A printed letter has one face. No web font is ever fetched.
- **Positioning, background pictures, gradients, shadows, transforms, animation.** Dropped, each with everything it could load or cover.
- **Forms and controls.** As before.
- **A flat view of the letter above the scene.** The letter is read on the page. See "Open decisions".
- **Remembering how a letter was shown.** The switch between the printed letter and its plain words is for the open letter, for this session.
- **Remote pictures without asking, and trust for a sender.** The owner's rule of step 3c stands.
- **A printed look for mail the user writes.** Step 4's HTML part does not change.
- **AMP, SVG, video, audio.** As before.

### Facts

| Fact | Value | Source |
|---|---|---|
| A `style` attribute under the app's policy (`style-src 'self'`) | Set with `setAttribute` or through `innerHTML`, it does nothing, and the policy reports a violation. Set through the CSSOM (`el.style.color = ...`, `el.style.cssText = ...`) it applies. | Measured: `generate.mjs --probe` |
| What a DOMPurify hook can read of a `style` attribute | The hook gets the attribute's text. The element's own `style` object is empty (`length` 0), on DOMPurify's inert document and on a `DOMParser` document alike: the policy stops the attribute there too. | Measured |
| Parsing a look without putting it in a document | `probe.style.cssText = text` on a detached `<span>` parses it with the browser's own CSS parser, under the policy. `background: #fafafa url(x.png)` reads back as `backgroundColor` `rgb(250, 250, 250)`. `position: fixed` and `expression(...)` read back as whatever they are, and nothing reads them. | Measured |
| The body of the letter | DOMPurify's hooks see the `BODY` element and its attributes, and never the `HTML` element. With `RETURN_DOM_FRAGMENT` neither comes back. So the body's ground, colour and `dir` must be taken in the hook. | Measured |
| A remote address in a style, under the policy | `el.style.backgroundImage = 'url(http://other-origin/x.png)'` and the same in a constructed stylesheet: 0 requests reached the other origin. The policy's `img-src` stops them. Step 8 never writes one. | Measured |
| A constructed stylesheet (`new CSSStyleSheet()`, `replaceSync`, `adoptedStyleSheets`) | It applies under the policy. So a sender's `<style>` block could be supported one day without `'unsafe-inline'`. Not used. | Measured |
| A letter in `<iframe srcdoc sandbox>` | It loads, and its inline styles do not apply: the frame inherits the policy. An iframe would need `'unsafe-inline'` for styles, for the whole app. | Measured |
| `dir="auto"` on a wrapper | An element with `dir="auto"` takes its direction from its text, and skips every child that has a `dir` of its own. A table cell that holds only cells with `dir="auto"` finds no text and becomes left-to-right. Step 3a gives every block `dir="auto"`. In a right-to-left table that swapped the columns. | Measured: the first render of `emails/rtl.html` |
| `mix-blend-mode: multiply` on the letter's own element | The letter is not drawn at all: the element is inside `CSS3DRenderer`'s `preserve-3d` tree. `out/real-blend-on-element.png`, git-ignored, is an empty parchment. | Measured, on the real scene with software GL |
| `mix-blend-mode: multiply` on the whole text layer (`CSS3DRenderer`'s own element) | It works: the layer is multiplied onto the WebGL canvas under it. White is bare parchment, and the lamp's falloff shows through every ground. `out/real-newsletter.png`. | Measured, the same way |
| Frame pace with the blend | No cost was resolved. 300 displayed frames, the letter scrolling 12 px a frame, the frame-rate cap off, three runs each, median ms a frame. Whole app frame (quill pass, copy, shadow pass, main pass, parallax): 6.3, 6.8, 6.3 without the blend and 6.1, 4.6, 6.5 with it. Text layer alone, no WebGL frame drawn: 1.2, 2.2, 1.0 without and 1.3, 1.4, 1.2 with. With a letter of 670 elements and 82 plates: 3.4, 8.1, 6.0 without and 7.7, 8.7, 7.7 with, and for the text layer alone 4.3, 2.3, 2.3 without and 2.1, 0.7, 2.6 with. The runs differ from each other by more than the two sides do. Other work was running on the machine. | Measured: `generate.mjs --pace`, Arc 140V |
| Frame pace with a CSS `filter` over the letter as well | 7.9, 6.8, 6.1 for the whole frame and 1.3, 1.3, 1.6 for the text layer alone. No cost was resolved here either. So the filter is rejected for what it draws, not for what it costs: see "The sepia print". | Measured, the same way |
| What the capped pace says | Nothing. Headless Chromium paced every page at 33.3 ms with the cap on, an empty one too. Only the uncapped numbers above are used. | Measured |
| Sanitising and printing a letter | Median of 7 calls, on the main thread, in headless Chromium with other work running. The five sample letters, 2.5 to 4.5 kB and 32 to 65 elements: 4 to 6 ms in a quiet run and up to 13 ms in a busy one. The long one, 67 kB and 670 elements: 42 ms in the quiet run, of which DOMPurify's pass 12.4 ms, reading the looks 10.9 ms, the survey 1.4 ms and writing 7.4 ms, and 88 ms in the busy one (18.2, 17.2, 2.6 and 13.9 ms). The first call of a session took 17 to 37 ms for the small letters and 71 to 231 ms for the long one. The runs differ by a factor of two, so these are sizes, not limits. | Measured: the table `generate.mjs` prints |
| The size of type on the screen | "Text on the parchment" gives 80 px on the page as about 37 px on a 1080p screen: a factor of 0.46. A mail's usual 14 px, scaled like its layout by 1.8, would be 25 px on the page and under 12 px on the screen, at a slant. | From that section |
| The hostile sample | `emails/hostile.html` asks a counting server for a picture in 19 ways: a `background` attribute, `background`, `background-image`, `list-style`, `border-image`, `cursor`, `-webkit-mask`, `content` and a custom property in styles, a `<style>` block with `@import`, a `<link>`, a `<base>`, an `<img>`, an SVG `<image>`, a form, an iframe, an object, a video and a script. Printed with no policy at all: 0 requests. What is left of it: the tags `a div p table tbody td tr`, and no `url(`, `expression`, `var(` or `javascript:` anywhere. | Measured |
| Properties ever written | Over all eight samples: `background-color`, `color`, `font-size`, `font-weight`, `line-height`, `text-align`, `text-decoration-line`, `text-transform`, `vertical-align`, `width`, `display`, `border-collapse`, and the `padding`, `margin`, `border` and `border-radius` longhands. | Measured |

Not confirmed:

- How real company mail looks through this. The six samples are hand-made, in the way such mail is made: nested tables 600 px wide, inline styles, `bgcolor` and `align` attributes. No real newsletter was read.
- How much real mail depends on its `<style>` block. Mail made for Gmail's older clients carries its looks inline. Newer mail may not.
- The blend's cost on an Iris Xe or a UHD chip.
- What one more download a letter costs on a real server: see "The contract".

### Decisions in one place

| Question | Decision | Why |
|---|---|---|
| Which letters are printed | A letter whose HTML is laid out: it has a table, a ground, a border, or a remote picture. Every other letter is written, as now. | A person's letter from Gmail is HTML too, and it is a letter in a hand. A receipt is not. The line is whether the sender laid a page out. |
| Which form shows first | The printed one, also when the letter has a plain part | The owner asked for it. A company's plain part is an afterthought, and it carries no pictures. |
| How the user switches | One button in the reading bar, "Plain words" and "As printed" (V), for the open letter | The plain part is still the safest and the quickest to read. |
| How a look reaches the page | Parsed on a detached element, read property by property, written back through the CSSOM from numbers and fixed words | Measured: under the policy nothing else applies a style at all. No text a sender wrote is ever a style's value. |
| A shadow root | No | It scopes a stylesheet, and there is none. It isolates nothing that loads. |
| An iframe | No | Measured: it needs `'unsafe-inline'` for styles. It also takes the keyboard, hides its height, and cannot hold a plate button that opens the app's own dialog. |
| The sender's `<style>` blocks | Dropped | They need a CSS sanitiser: selectors, `@import`, `url()`. Inline looks carry most company mail. |
| How much layout survives | Tables, widths, alignment, padding, margins, borders, rounded corners, grounds, type sizes, weights, floats. See "The look". | Enough for columns, a receipt's table and a button. |
| What is dropped | Fonts, positions, background pictures and gradients, shadows, transforms, filters, animation, overflow, everything unknown | Each either loads something, covers something, or moves. |
| Sepia | Every colour becomes an amount of ink at sanitise time, by the plate's own curve. Then the whole text layer is multiplied onto the parchment. | The first half makes the tones, once, and can guard contrast. The second half is the shader: it makes white into bare parchment and lets the lamp light every ground. |
| A CSS `filter` for the sepia | No | It costs nothing that could be measured, but it cannot lift faint type, cannot turn a dark letter round, and gives the filter's tones, not the plate's. |
| Ink with alpha and no blend | No | It cannot draw anything lighter than what is under it: light type on a dark band, a white logo. `out/real-no-blend.png`, git-ignored, loses the logo. |
| A dark letter (dark ground, light type) | Printed the other way round: dark type on bare parchment | The parchment is the brightest area. A page soaked in ink is hard to read under a lamp. |
| The face | A printed letter is set in type: EB Garamond for Latin and Cyrillic, Frank Ruhl Libre for Hebrew. The letter's header and everything the app says stay in the hand. | A table of prices in a 34 px handwriting face is hard to read (`out/desk-receipt-hand.png`, git-ignored). And the app's voice is then told from the sender's at a glance. |
| Size | The layout is scaled by 1.8 and the type by 2.4, never under 34 px | 1.8 puts a 600 px mail on the 1080 px page. At 1.8 the type would be under 12 px on the screen. |
| Pictures | Plates, as in step 3c, each at its place and size in the layout, with no caption. A cut-out logo that the sender set on a dark ground gets a plate of its own kind. | A white logo laid on white, as step 3c does, prints as nothing. |
| Remote pictures | Fetched as the letter opens, unless `suspicion` finds a reason: then on request, as step 3c decided. The empty places show the sender's words for each picture. | The owner's decision of 2026-12-15. |
| A link's address | In the status line on hover and focus. In brackets after the link only when the link's text is itself an address that names another place. | Step 3a's bracket after every link breaks a button and a row of links. The disguise it was made for is still caught. |
| Hidden text | Removed. Type too faint to read is lifted to readable ink. | A preheader is not part of the letter. What the user cannot see, the user cannot judge. |
| Both parts from main | Main sends the plain part and the HTML part, each when the letter has it | The renderer must sanitise the HTML to know whether it is laid out. |

### Which form shows

`src/reading.ts` decides, from what `sanitiseHtml` returns. One discriminated union for the open letter's body:

```ts
type Shown =
	| { kind: 'printed'; hasPlain: boolean }   // the HTML part, laid out
	| { kind: 'written-html' }                 // the HTML part as words: the letter has no plain part
	| { kind: 'plain'; hasPrinted: boolean }   // the plain part
	| { kind: 'empty' };
```

| The letter has | Shown first | The switch |
|---|---|---|
| HTML that is laid out, and a plain part | printed | "Plain words" |
| HTML that is laid out, no plain part | printed | none |
| HTML that is not laid out, and a plain part | plain | none |
| HTML that is not laid out, no plain part | written from the HTML, as step 3a | none |
| A plain part only | plain | none |

- **Laid out** means that the sanitised letter has a `table`, or an element that gets a ground or a border, or a remote picture. A `blockquote`'s border does not count: Gmail quotes with one. `sanitiseHtml` says so in `form`.
- A person's letter with a signature in a table is printed. "Plain words" is there for it.
- The reading bar gets one button after "Forward", shown only when the table gives a switch: "Plain words" while the printed letter shows, "As printed" while its plain words show. V, by `event.code` (`KeyV`). The status line says "Shown as plain words." or "Shown as printed." No sound.
- The choice lasts while the letter's body is in memory. It is not stored.
- A printed letter is still marked read, kept, burned, answered and forwarded as any letter. A reply quotes the plain part when the letter has one, else the printed body's `innerText`.
- `truncated` for the form that shows adds step 3a's sentence.
- Pictures follow the form. In plain words: the picture parts under the text, as step 3c, and no remote offer. Printed: every picture at its place, and the offer.

### The contract

Changes to `src/shared/ipc.ts`:

```ts
export interface LetterBody {
	ref: LetterRef;
	/** Each part as the server sent it, or null when the letter has none. `html` must be sanitised before it touches the DOM. */
	content: { text: string | null; html: string | null };
	truncated: { text: boolean; html: boolean };
	/* attachments, pictures, heading: as before */
}
```

- `readBody` in `src/main/imap.ts` downloads the plain part and the HTML part, each with step 3a's `maxBytes` of 512 kB. A plain part that is only white space is `null`. Nothing else in main changes: main still knows nothing of looks.
- This is one more download for a letter that has both parts. Bodies are kept for the session, as now. Not measured on a real server.
- No style, no colour and no decision about the form crosses the bridge.

### The sanitiser

`src/sanitise.ts` keeps its one entry and returns more.

```ts
export interface FoundPicture { slot: number; source: PictureSource; alt: string; width: number | null; height: number | null;
	/** The ground the sender set it on. A cut-out picture on a dark ground gets a plate of its own kind. */
	on: 'paper' | 'dark';
	/** The address of a link that held this picture and nothing else. */
	link: string | null }
export interface Sanitised {
	form: 'printed' | 'written';
	fragment: DocumentFragment;
	pictures: FoundPicture[];
	/** The sender's letter was light type on dark grounds, and is printed the other way round. */
	reversed: boolean;
	/** What the sender's body said, for the box the fragment goes in. */
	dir: 'ltr' | 'rtl' | null;
	lang: string | null;
}
export function sanitiseHtml(html: string, signal: AbortSignal): Promise<Sanitised>;
```

`tools/html-samples/print.js` is the reference, as `plate.js` is for step 3c. Its first half is pure and `src/print.ts` must give the same numbers. Its second half, `printLetter`, is the walk below, written for the sample sheet. The builder writes the app's own and does not import from `tools/`.

**Pass 0, parsing in slices.** The letter is parsed on an inert document (`document.implementation.createHTMLDocument`, then `open()` and `write()`), 2,048 characters at a time, yielding to the page after about 4 ms of parsing. The parser is Chromium's, as DOMPurify's own would be: a document with no browsing context parses with scripting off, as `DOMParser` does. Measured: for the eight samples, the step 3a and 3c hostile letters and the verifier's hostile letters, `sanitiseHtml` gives byte-identical results either way. The body goes to DOMPurify as a node, so DOMPurify does not parse again. The `html` element's `dir` and `lang` are copied onto the body first, since the hooks read them there. See "Performance in the 3D layer" for the limits.

**Pass 1, DOMPurify.** One call on the parsed body, with these changes.

- `ALLOWED_TAGS` gains `table`, `thead`, `tbody`, `tfoot`, `tr`, `td`, `th`, `caption`, `center`, `font`, `small`, `sub`, `sup`.
- `ALLOWED_ATTR` gains `colspan` and `rowspan`. Add both to `ADD_URI_SAFE_ATTR`.
- **The look is taken, never kept.** `uponSanitizeAttribute` sees `style`, `bgcolor`, `color`, `size`, `align`, `valign`, `width`, `height`, `cellpadding`, `cellspacing` and `border` on every element. It stores each value in a `WeakMap` and sets `keepAttr = false`. On `BODY` it stores them, with `text`, `dir` and `lang`, as the page's own. `background` is not on the list, and goes.
- The fragment's nodes are copies of the inert ones. Carry each look across with a serial number in a `data-n` attribute that `afterSanitizeAttributes` sets, and take that attribute off again in pass 2. Measured: this is how the reference does it.
- `src` on `img` is taken as step 3c takes it.

**Pass 2, reading.** For each element, set the look's text on one detached `<span>` (`probe.style.cssText = text`), and read from `probe.style`. The browser's CSS parser does the parsing, shorthands included, and what it does not know it drops.

- **Hidden things are removed here, with everything in them:** `display: none`, `visibility: hidden`, `opacity` under 0.1, `max-height: 0` or `height: 0` with `overflow: hidden`, and `mso-hide: all`.
- **Type of 1 px or less hides the element's own text and nothing else.** A relative size is worked out against the size around it. The element stays, at `font-size: 0`, with everything in it that sets a size of its own. Mail made with MJML (Klaviyo, Mailjet and most shop newsletters) puts `font-size: 0px` on every column wrapper to close the gaps between columns. The first build removed those wrappers whole, and such a letter showed its header and nothing else. `emails/mjml.html` is that shape.
- A colour is turned into numbers by a 1 x 1 `OffscreenCanvas`: set `fillStyle`, read it back. That takes any CSS colour and gives `#rrggbb` or `rgba(...)`. A colour whose alpha is under 0.5 is no colour. `bgcolor="FFFFFF"` gets its `#`.
- From here on a look is numbers and words from fixed lists. The sender's text is dropped.

**Pass 3, the survey.** Which type stands on which ground: see "The sepia print". It decides `reversed`, and what each ground carries.

**Pass 4, writing.** Only when the letter is laid out. Each property is written with `el.style.setProperty`, or its CSSOM name, from a number the app computed or a word from the lists below. Never `setAttribute('style', ...)`, never `cssText` on an element of the letter.

**A written letter** skips pass 4, and its table tags are unwrapped to their words. It is step 3c's letter: words, links, picture slots, `dir`.

### The look

What is read, and what is written for it. `k` is 1.8. Lengths are read in `px` and `pt` (`pt` times 4/3). A length in any other unit is not a length, except where `%` is named.

| Read | Written |
|---|---|
| `color`, `<font color>`, `<body text>` | `color`: an ink tone. See "The sepia print". |
| `background-color`, `bgcolor`, the colour inside a `background` shorthand | `background-color`: an ink tone |
| `font-size` in px or pt, a size word, `<font size>`, `em` or `%` against the size around it | `font-size` in px: 2.4 times, within 34 to 110 |
| `line-height`, as a ratio or against the element's own size | `line-height`, a bare number within 1.15 to 3.2 |
| `font-weight` | 700 for `bold`, `bolder` and 500 up. 500 for the rest. |
| `font-style` | `italic` or `normal` |
| `text-decoration` | `underline`, `line-through`. `none` only on a link that has a ground or stands in a cell that has one: a button. |
| `text-transform` | `uppercase`, `lowercase`, `capitalize` |
| `white-space` | `normal`, `nowrap`, `pre`, `pre-wrap`, `pre-line` |
| `direction` | `ltr`, `rtl` |
| `text-align` | `left`, `right`, `center`, `start`, `end`. `justify` becomes `start`. |
| `align` on a cell or a block | `text-align: -webkit-left`, `-webkit-right` or `-webkit-center`, which moves blocks too, as the attribute does |
| `align` on a table | `center`: both side margins `auto`. `left`, `right`: `float`. |
| `vertical-align`, `valign` | `top`, `middle`, `bottom`, `baseline` |
| `width`, as a property or an attribute | A percentage as it is. A length times `k`. A table 540 px wide or more: `100%`. |
| `max-width` | A percentage as it is. A length under 540 px times `k`. |
| `height` | Only up to 60 px, and only on `td`, `th`, `tr`, `div`, `table` and `hr`: a spacer or a rule. Times `k`. |
| `padding`, each side; `cellpadding` on the table for cells that give none | Times `k`, 72 px at most |
| `margin`, each side | Times `k`, 72 px at most. `auto` as it is. A negative one is 0. |
| `border`, each side | Width times `k`, within 2 to 8 px. `solid`, `dashed`, `dotted` (`double` is `solid`). The colour: plate ink with alpha `0.25 + 0.6 x (1 - luma)`. |
| `border-radius` | Times `k`, 60 px at most |
| `border-collapse: collapse`; `cellspacing` | `border-collapse`; `border-spacing`, times `k`, 20 px at most. The default is 0. |
| `display` | `block`, `inline`, `inline-block`. Every other value is not written. |
| `float` | `left`, `right` |
| `colspan`, `rowspan` | Kept as attributes |

- **Everything else a sender can say is dropped by not being in this table:** `font-family`, `position` and its offsets, `z-index`, `overflow`, `transform`, `filter`, `opacity`, `background-image` and every gradient, `box-shadow`, `text-shadow`, `animation`, `transition`, `content`, `cursor`, `letter-spacing`, `min-height`, flex and grid, custom properties, and `!important`.
- **Direction.** `dir` stays an attribute. A block gets `dir="auto"` only when it has text of its own, a direct text node that is not white space, and never when it only wraps other elements. The box gets the body's `dir`. Fix the same rule in the written form: it is a step 3a defect.
- An `a` that lost its `href` is unwrapped to its text.

**On the page.** The fragment goes into `<div class="body printed" dir="...">` in `#letter`. `tools/html-samples/print.css` is the reference for these rules, which go in `src/style.css` under `#letter .body.printed`:

- `font-family: 'EB Garamond', 'Frank Ruhl Libre', serif; font-weight: 500; font-size: 40px; line-height: 1.3; color: #3a2210`.
- `contain: content; overflow-x: hidden; overflow-wrap: break-word`. Not `anywhere`: it lets a table cell shrink to one letter, and a row of buttons then shows each word as a column of letters. Every element: `box-sizing: border-box; max-width: 100%`. Nothing in a printed letter can draw or lay out outside its box.
- Tables: `border-spacing: 0`, cells with no padding of their own. `h1` 72 px, `h2` 58 px, `h3` 48 px, when the sender gave no size.
- Links: the type's own colour, underlined 2 px.
- Import `@fontsource/eb-garamond/500.css`, `700.css` and `500-italic.css`, and `@fontsource/frank-ruhl-libre/500.css` and `700.css`. Give Frank Ruhl Libre `size-adjust: 92%` in an `@font-face` override, as "Fonts" does for the Hebrew handwriting face. Judged in `out/desk-rtl.png`.

### The sepia print

**The owner said "sepia shader". It is two things.** Each colour in the letter is turned into an amount of plate ink when the letter is sanitised, once, on the CPU. Then the text layer is multiplied onto the parchment by the compositor, every frame, on the GPU. The second is the shader, and it is one line of CSS.

All of it is in `PRINT` at the head of `tools/html-samples/print.js`. `luma` is step 3c's, 0 for black and 1 for white. `density(luma) = 0.86 x (1 - luma) ^ 1.1` is the plate's curve.

**The survey.** Walk the letter once, carrying the ground and the colour each text node has.

- The **page chain** is the body's own wrappers: from the top, each element that is the only thing in its parent, down to the first that holds more than one thing. Their grounds are the sender's idea of a page. The page here is the parchment, so a ground on the page chain is never printed. In `emails/newsletter.html` that is the grey round the card and the card's own white.
- For each ground, count the letters of type that stand on it, light type (lighter than the ground) apart from dark.
- **A reversed letter.** When more than half of all the letters are light type on a ground whose luma is under 0.4, the letter is a dark one. Every luma is then turned round, `1 - luma`, before anything below, and `reversed` is true. `emails/dark.html` is one: `out/sheet-dark.png`.

**Grounds.** By what stands on the ground:

| On the ground | Ink |
|---|---|
| Mostly dark type | `min(0.34, density(luma))`: a tint. Dark type stays readable on it. |
| Mostly light type | `0.62 + 0.24 x (1 - luma)`: a dark ground, whatever the sender's colour was. Light type stays readable on it. |
| No type | `density(luma)`: a band, a rule, a spacer. |

- A ground with less than 0.012 of ink is not written.
- The colour written is the tone, opaque: each channel `255 - ink x (255 - c)`, with `c` from the plate ink `#42260f`. With no ink it is white.

**Type.**

| The type stands on | Ink, from the writing ink `#3a2210` |
|---|---|
| Parchment, or a tint | `0.68 + 0.32 x (1 - luma) ^ 0.8`. Black is full ink, and nothing is fainter than 0.68. |
| A dark ground | `0.08 x (1 - luma)`: paper, with a trace of ink in the greys. |

- `color` is written on every element that gives a colour or a ground, so type never inherits a colour made for another ground.
- White type on a white ground, a spammer's trick and a careless designer's, comes out at 0.68 of ink: `out/sheet-hostile.png`.
- A brand's red and a brand's blue become the same brown. That is what one ink means. What survives is light against dark, and big against small.

**The blend.** While a printed letter is on the page, the text layer has the class `printing`:

```css
.text-layer.printing { mix-blend-mode: multiply; }
```

- White in the layer is then bare parchment, a tint is ink on it, and the lamp's flicker and falloff reach all of it, as they reach the page. Light type on a dark ground is parchment showing through ink.
- The class is on the layer, not on `#letter`. Measured: on an element inside the 3D tree the letter is not drawn at all.
- The class is set when the printed body is put on the page and taken off when it leaves: for plain words, another letter, a list, the draft. The draft, the sheet and a written letter are drawn as they always were.
- The letter's header, the offer, the file rows and step 3c's plates are multiplied with the rest. They are ink on nothing, and ink multiplied is still ink, a little deeper.
- Measured: no frame cost was resolved, for the whole frame or for the text layer alone. See "Facts".
- The quill's canvas is above the layer and is not touched.

Tried and rejected, each in `tools/html-samples/out/`:

- **Ink with alpha, no blend** (the third column of every sheet, and `real-no-blend.png`, git-ignored). Step 3c's way. It is right until something must be lighter than what is under it. Then it needs a paper colour, which matches the parchment at one lamp level only, and a white logo on a dark band cannot be drawn at all.
- **A CSS filter over the sender's own colours** (`grayscale(1) sepia(0.85)`). It is cheap, and it cannot guard contrast, cannot reverse a dark letter, and makes an opaque cream page.
- **The handwriting face** (the fourth column, and `desk-receipt-hand.png`, git-ignored). At the sizes a table needs it is slower to read, and a company's page in a hand looks like a forgery of a letter.

### Type and scale

- Lengths times 1.8, type times 2.4 and never under 34 px. On a 1080p screen that is: a mail's 14 px as 15.6 px, 16 px as 17.7 px, a 12 px footer as 15.6 px, a 28 px heading as 31 px.
- Type is a third larger against its layout than the sender meant. Measured on the samples: a two-column row and a three-column row still hold, with a line more in each column (`out/sheet-newsletter.png`, `sheet-dark.png`). A four-column row of text will crowd. See "Open decisions".
- A receipt's table fits the page with its three columns: `out/desk-receipt.png`.
- The header of the letter (sender, address, date, subject) stays as step 3a made it, in the hand. So do the offer, the "Fetching" line, the file rows and every sentence of the app's.

### Pictures in a printed letter

Step 3c's rules stand: which pictures show, the limits, main's fetch, the worker, the original colours. These change, for a printed letter only.

- **Place.** A plate stands where its `img` stood, at `min(room, (declared width, or else the natural width) x 1.8)`, with `room` the inner width of the element it is in and 1060 at most. It keeps the picture's own proportions. `plateSize` gets the declared width and the room as values.
- **No figure and no caption.** The plate is the `<button class="plate-view">` of step 3c alone, `display: inline-block` or `block` as the `img` was. Its `aria-label` is "Picture: {alt}. Show it in its own colours.", or "Picture." with no `alt`.
- **Before it is fetched,** the place is `<span class="picture-slot">` with the `alt` text in it, in italics at 30 px, inside a 2 px dashed line, at the declared size. `out/desk-newsletter-before.png`. Nothing the user reads moves when the plate comes.
- **Small pictures stay.** Step 3c drops a picture under 48 px. In a printed letter only one under 8 px on a side is dropped: an icon is part of a layout, a spacer is not.
- **A picture in a link.** A link that held a picture and nothing else is removed, and the plate remembers its address. The original-colours dialog then shows one more button before "Back to the letter": "Follow the link [host]". A link with words and a picture keeps the words as the link, and the plate stands after it, as step 3c.
- **Remote pictures:** 40 different addresses in one letter, where step 3c allows 20. A shop's letter has that many. The two at once and the 60 a minute stand.
- **Cut-out plates.** `FoundPicture.on` is `dark` when the sender's own ground under the picture has a luma under 0.4, or carries mostly light type. The worker tells a cut-out picture: more than a twentieth of its pixels have an alpha under 128. For a cut-out picture on a dark ground the picture is laid on black, not on white, and `tone` is its luma there:
  - the letter is not reversed, so the ground is still dark: white, with alpha `min(1, 1.05 x tone)`. Under the blend that is parchment where the logo is light. `out/real-newsletter.png`.
  - the letter is reversed, so the ground is bare: plate ink, with alpha `0.86 x tone ^ (1 / 1.1)` times the pixel's own alpha. The white logo is printed in ink. `out/sheet-dark.png`.
  - No grain and no edge on either: a logo is line work.
- Every other picture gets step 3c's plate, whatever it stands on.
- `printCutOut` and `cutOut` in `tools/html-samples/print.js` are the reference. They go in `src/plate.ts`.

### Performance in the 3D layer

- **Printing never holds a key.** `sanitiseHtml` is asynchronous. Parsing runs in slices (pass 0). DOMPurify's walk of the parsed body is one piece of work and cannot be cut. Passes 2 to 4, and the unwrapping of a written letter's tables, run in slices of 100 elements, and between slices the function yields (`scheduler.yield()`, or a zero timeout). The fragment goes on the page in one `append` when it is whole. The letter's header is on the page at once, as now, and the body's place says "Fetching the letter." until then.
- **A letter that costs too much to parse is shown as its words.** Parsing stops at 100 ms of parser work or at 10,000 elements (`PARSE_MS_MAX` and `PARSE_ELEMENTS_MAX` in `src/sanitise.ts`). The letter then shows its plain part when it has one, and otherwise its words with the line of the 5,000 element limit. The words are taken from the HTML string in one pass with `indexOf`: tags become nothing or a line break, the content of `script`, `style`, `title` and their kind is dropped, and the entities are read by the parser on a string with every `<` escaped. Nothing of it is parsed as markup.
- Why a parse limit and not a byte cap: the parser's cost grows with the square of some shapes and not with their size. Measured in headless Chromium on the Arc 140V, one `DOMParser` call: 60,000 unclosed `<b>` (176 kB) took 4.7 to 5.8 s, 20,000 took 0.5 to 0.6 s, and `<b><div></b>` 20,000 times 6.6 s. Each nests to the parser's depth limit of 512 and every element after that costs more. A real newsletter of 473 kB (the newsletter sample with 300 rows, 4,837 elements) took 7.2 to 7.5 ms, and a Mailchimp-style one of 381 kB with blocks five tables deep (3,694 elements) 6.1 to 6.9 ms. So a byte cap that stops the first lets the second through only at 176 kB or less, and the time limit has a margin of 13 times over the largest real letter. 10,000 elements is twice the largest real letter that fits in 512 kB.
- Measured with the limits, by a bench outside the repository in headless Chromium: every pathological shape (unclosed `<b>`, `<font>`, `<span>`, `<i><b>` and `<table><tr><td>`, closed `<div>` 4,000 deep, 20,000 flat `<p>` or `<a>`) ends within 120 ms in all. No parsing slice is over 15 ms, and DOMPurify's walk of what passes the limits is at most 28 ms. The real letters print as before, and their longest slice is DOMPurify's walk: 13 ms for the 66 kB `html-long`, 33 ms for 316 kB, 53 ms for 473 kB. That walk is step 3a's cost, and a 512 kB letter was the limit there.
- If the user leafs away, the signal aborts and the work stops at the next slice.
- A letter with more than 5,000 elements after pass 1 is not printed. It shows written, with one line first: "This letter is too large to show as it was laid out. Here are its words."
- Measured: a 67 kB letter of 670 elements took 42 to 88 ms in one piece, which is three to five frames. Passes 2 to 4 cost 3 to 5 ms for each 100 elements at that rate. The slices themselves were not built in the prototype, so check 12 is their first measurement. DOMPurify's own 12 to 18 ms for 67 kB is step 3a's cost. A 512 kB letter was not measured, here or there.
- The printed body is ordinary DOM in the letter's scrolling box, with `contain: content`. Measured with 670 elements and 82 plates on the page: the text layer alone scrolled at 2 to 4 ms a frame.
- The blend is one more pass in the compositor over the window, only while a printed letter shows. Not measured on an Iris Xe or a UHD chip. If it costs frames there: keep the tones, drop the class, write light type as `#efdcb0`, and accept that a cut-out logo on a dark band is lost. That is the rejected "ink with alpha" way, and it is one flag in the reference (`blend: 'alpha'`).
- Not measured: the hitch, if any, when the class goes on and the layer gets its own surface.

### Security

What step 8 changes at the app's edge, and what holds each change.

- **A sender's style never reaches the page as text.** A look is parsed off the page, read as numbers and as words from fixed lists, and written back by the app. A `url(...)`, an `expression(...)`, a `var(...)`, an escape trick in a string: none has a road, because no string is copied.
- **The policy does not change, and it still stops what the sanitiser would miss.** Measured: a `style` attribute that reached the page would do nothing under `style-src 'self'`, and a remote address in a style set by script is stopped by `img-src`. The request filter is the third layer, as before.
- **Nothing a letter carries can leave its box or cover the app.** No `position`, no `z-index`, no `transform`, no negative margin, and `contain: content` on the box. Lengths are clamped. Measured: the hostile sample's fixed, 100,000 px overlay becomes a paragraph.
- **The app's voice cannot be imitated.** Everything Scriptorium says on the page is in the hand. A printed letter cannot use the hand: `font-family` is never read. So "Fetch the pictures" in type is the sender's, and in the hand it is the app's. Measured: the hostile sample asks for `Caveat` and gets type.
- **What the user sees is what the letter says.** Hidden text is removed, and type too faint to see is lifted. A reply quotes what was shown.
- **Links.** `href` passes step 3a's expression: `https:`, `http:`, `mailto:`. A click goes to main's `openLink`, as before. The address shows in the status line on hover and focus. **The bracket after a link is narrower than step 3a's:** in a printed letter it is added only when the link's text is itself an address (it starts with `http://`, `https://` or `www.`, or is a host name) and that address does not begin with the real host. Measured: `https://bank.example/pay` over a link to `evil.example` reads "https://bank.example/pay [evil.example]". A button that says "Pay now" shows where it goes only on hover. A written letter keeps step 3a's rule. See "Open decisions".
- **Pictures.** No `img` leaves the sanitiser with an address, as in step 3c. A 1 x 1 picture is never counted or fetched. Remote pictures are fetched by main, on request, for that letter.
- **Cost.** 512 kB of HTML, 100 ms of parsing, 10,000 elements parsed, 5,000 elements printed, and every length clamped. A table nested eight deep in the hostile sample prints as its words.
- **Logs** hold the form, the element count and the time. Never a colour, an address or a word of a letter.

### Fixtures and tests

**The sample letters** are `tools/html-samples/emails/*.html`. `node tools/html-samples/generate.mjs` prints each one and writes `out/`: a sheet for each (the sender's page, the printed letter, and the two rejected ways), the letters on the desk render, and pictures from the real scene. It needs `chromium` on PATH (or `CHROMIUM=/path`). `--probe` prints the sanitiser facts, `--pace` the frame pace (real GPU), `--only=receipt,rtl` a subset. Seven pictures of `out/` are committed: `sheet-newsletter.png`, `sheet-dark.png`, `sheet-hostile.png`, `desk-receipt.png`, `desk-rtl.png`, `desk-newsletter-before.png` and `real-newsletter.png`. The rest are git-ignored, and one run makes them again.

**The mail fixtures are built by `tools/mail-test/server.mjs` at seed time** from those files, as the picture letters are. In each, `https://img.northwind.example/` and its folders, and `https://cdn.volna.example/`, become `http://{{PICTURES}}/`. The picture server also serves `tools/html-samples/source/` (`logo-white.png`, `shield.png`, `volna-logo.png`, drawn by the generator and committed).

| Letter | What it is | What must show |
|---|---|---|
| `html-newsletter` | `multipart/alternative`: a plain part, and `newsletter.html`. Four remote pictures, a hidden preheader, a 1 x 1 pixel on the canary. | Printed. The offer counts 4 pictures on 1 server. Four empty places with the sender's words. After the fetch: the logo as paper on the dark band, the lake, two pictures in two columns, a dark button with light type. No preheader. "Plain words" shows the plain part and no offer. |
| `html-receipt` | `receipt.html` alone | Printed. A table of three columns with a tinted heading row, rules under the rows, the totals right-aligned and bold. Two columns of addresses. |
| `html-notification` | `multipart/alternative` whose HTML is `multipart/related` with `shield.png` by `cid:` | Printed, the shield at once with no question, the code in large type inside a dashed box, a dark button. No hidden first line. |
| `html-dark` | `dark.html` alone, in Russian | Printed and reversed: dark type on bare parchment, the logo in ink, the photograph a plain plate, three columns of numbers. |
| `html-rtl` | `multipart/alternative`, in Hebrew, with `dir="rtl"` on the body and the tables | Printed. The title at the right and the date at the left. The table's first column at the right. Latin words and numbers in place inside Hebrew lines. |
| `html-personal` | `multipart/alternative`: a plain part, and `personal.html`, a reply as Gmail writes one | Plain, in the hand, with no switch. |
| `html-hostile-look` | `hostile.html` alone, with the canary in place of `{{CANARY}}` | Printed. What "Facts" says of it. The canary's count is 0 and `blocked` is 0. |
| `html-long` | `newsletter.html` with its row of two columns 40 times over: 67 kB | Printed. The offer counts 4 pictures: 82 places and 4 addresses, each fetched once. Typing is never held while it prints. |

- The inbox tests count the seeded letters. Eight more change those counts.

`npm test` gains:

- `src/main/print.test.ts` runs `src/print.ts`, which has no DOM. Against `tools/html-samples/print.js`: `density`, `groundDensity` for the three rows of its table, `textDensity` on both kinds of ground, `lineAlpha`, `ramp`, `fontPx` (14 gives 34, 16 gives 38, 28 gives 67, 300 gives 110), `lengthPx` with a limit, and `px` (`'12pt'` gives 16, `'2em'` gives null). A test may import the reference. App code may not.
- `plate.test.ts`: `cutOut` for a picture that is one tenth clear and one that is opaque. `printCutOut` gives the reference's bytes for a white mark on nothing, both ways.
- `imap.test.ts`: `readBody` gives both parts for `html-newsletter`, `html` alone for `html-receipt`, `text` alone for `plain-english`, and a `text` of `null` for a plain part of white space.

The sanitiser runs in the renderer, so its cases are acceptance checks.

**Dev hook.** `window.scriptorium.mail` gains `shown` (for the open letter: the form, `reversed`, the element count, the milliseconds of each pass, and the longest slice), `showAs('printed' | 'plain')`, and `looks()` (every property name written in the open letter, and how many elements still have a `style` attribute that holds `url(`).

### Work order

Suggested files. Renderer: `print.ts` (the pure half), and changes to `sanitise.ts`, `reading.ts`, `pictures.ts`, `plate.ts`, `plate.worker.ts`, `scene.ts` (the class on the layer), `mail.ts`, `main.ts`, `index.html` and `style.css`. Main: `imap.ts`. Shared: `ipc.ts`. Tools: `tools/mail-test/server.mjs`, `tools/licenses.mjs`.

Each unit ends in something that can be run.

1. Both parts from main, through the contract. The renderer shows what it showed before. Every test still passes.
2. `print.ts` with its test.
3. The sanitiser's four passes, in slices, and the `dir` fix. A printed letter shows with no blend, in the type face, with no pictures.
4. The blend class, and the fonts.
5. The fixtures. Pictures at their places, the empty places, the cut-out plates, the link button in the dialog.
6. The switch in the reading bar.

### Step 8 acceptance checks

Run 2 to 19 in Electron with `SCRIPTORIUM_USER_DATA` and `SCRIPTORIUM_DOWNLOADS` each set to an empty temporary folder, `npm run mail:server` running, and `SCRIPTORIUM_PICTURE_TEST_ORIGIN=http://127.0.0.1:1981 npm run dev`. Sign in as `alice@scriptorium.test`.

1. `npm run build` and `npm test` pass. Every test of steps 3a to 7a still passes. `node tools/html-samples/generate.mjs` runs and rewrites `out/`, and `--probe` prints 0 canary hits.
2. `html-receipt` looks like `tools/html-samples/out/desk-receipt.png`: type, not handwriting, under a header in the hand. Three columns, the heading row tinted, the total bold. The parchment shows through every ground.
3. `html-newsletter` before any click looks like `out/desk-newsletter-before.png`: the offer in the hand, a dark band, four dashed places with words in them. `remoteFetches` is 0, the picture server's count is 0, the canary's count is 0, `blocked` is 0.
4. After "Fetch the pictures" it looks like `out/real-newsletter.png`: the logo reads on the dark band, the lake is a plate with no white rectangle, the button is dark with light type. The picture server counts 4 requests.
5. A click on the lake opens it in its own colours, with "Follow the link [northwind.example]". Escape closes. Tab reaches every plate and every link in the letter.
6. V on `html-newsletter` shows its plain words in the hand, with no offer and no plate, and "Shown as plain words." V again shows the printed letter with its plates and no new fetch. The blend class is on the text layer only while the printed letter shows.
7. `html-notification` shows its shield with no question, and no hidden first line. `html-personal` is in the hand, with no "As printed" button.
8. `html-dark` is dark type on bare parchment, like `out/sheet-dark.png`. Its logo reads. `scriptorium.mail.shown.reversed` is true.
9. `html-rtl` looks like `out/desk-rtl.png`: the title right, the date left, the first column right. The Russian letter of step 3a and the mixed-direction letter still read as before.
10. `html-hostile-look`: nothing covers the window, and the app's controls work. The first line is in type, not in the hand. "White on white" can be read. The disguised link reads "https://bank.example/pay [evil.example]". `scriptorium.mail.looks()` names only properties from "The look" and counts 0 `url(`. The `#letter` subtree has no `img` without a `blob:` address, no `style`, `script`, `form`, `iframe`, `svg` or `link` element and no `on...` attribute. The canary's count is 0 and `blocked` is 0.
11. In DevTools, `document.querySelector('#letter .printed td').setAttribute('style', 'color: red')` changes nothing and logs a policy violation: the policy still holds.
12. `html-long` prints. `scriptorium.mail.shown` gives no slice over 8 ms but DOMPurify's. A key typed in the draft while it prints (open it, then Escape and type) appears with no delay. Leafing away while it prints stops the work.
13. Scrolling `html-long` from top to bottom after its pictures came holds 60 fps at 1920 x 1080 on the machine at hand. Say which GPU. Parallax over a printed letter shows no shimmer in its grounds.
14. The lamp's flicker shows in the printed letter's grounds and in the bare parts of its plates as it does on the page beside them. No ground looks like a sticker laid on the page.
15. Reply to `html-receipt` quotes its words in reading order. Reply to `html-newsletter` quotes its plain part. Forward carries what step 7a says.
16. The draft, the letter of introduction, a written letter and step 3c's `pictures-attached` look as they did before this step: compare screenshots. The class `printing` is never on the layer for them.
17. Step 3a's check 11 and step 3c's checks 4, 6, 7 and 8 still hold, read with this step's rules: `html-only-hostile` now has a `table` and is printed, and its disguised link still shows its host.
18. The packed app (`npm run dist:dir`, with the two folders set) shows `html-receipt` in the type face: the two fonts are in `dist/`, and `tools/check-package.mjs` still passes.
19. Frame time with a printed letter on the page, at rest and while the candle burns, is inside the budget. Say which GPU.
20. **The owner's look, with real mail.** Nobody else can run it.
    1. Open five letters from companies: a shop's newsletter, a receipt, a sign-in notice, one in Hebrew or Russian, and one that is dark in your usual mail program. For each, say whether it can be read and whether it still looks like the letter it is.
    2. Say whether the type is right for print on this desk, or whether company mail should be in the hand after all.
    3. Say whether the type is large enough, on your screen, for a receipt's small print.
    4. Press "Fetch the pictures" in the newsletter. Say whether the logo and the buttons read, and whether anything looks like a sticker.
    5. Find a letter that comes out wrong: columns that crowd, a missing colour, an empty page. It is probably one that keeps its looks in a `<style>` block. Send it to yourself at the test account, or say what it was.
    6. Press V on a newsletter. Say whether you would rather have the plain words first.
    7. Hover over a button in a letter and read the status line. Say whether that is enough to know where it goes, or whether you want the address on the page.

Not checked in the prototypes, so check first:

- Everything under "Not confirmed" in "Facts".
- Whether the blend works with Electron's GPU path as it does in headless Chromium. The real-scene pictures were rendered with software GL, and the pace on the Arc 140V through ANGLE on Vulkan, both headless.
- Whether turning the blend on and off hitches. If it does, leave the class on while any letter is open.
- Whether the blend changes the look of a selection, the focus ring or the highlight that fades new ink, in the header of a printed letter. The editor is never on the page with it.
- Whether `scheduler.yield()` is in Electron 45's Chromium. A zero timeout is the fallback.
- Whether `-webkit-center` centres a table inside a cell in every case the `align` attribute did. It did in the six samples.
- `float` from `align="left"` on tables: the old way to make columns that stack. No sample uses it.
- Whether a plate button inside a table cell keeps step 3c's focus ring and its place in the Tab order.
- EB Garamond at weight 500 and 34 px on a 1080p screen, at a slant, by a person's eye. The renders are stills.
- The 5,000 element limit and the 34 px floor against real mail. Both are one number each in `src/print.ts`.

## Step 9 spec (the cup)

Built. This section is the record of what it is and of what was measured.

Goal: a cup of herb tea stands on the desk, and the user can knock it over. The tea runs across the parchment, the letter being written is thrown away, and a fresh sheet lies ready. For a few seconds the letter can be taken back exactly as it was. Then the cup is set right and filled again. Read "Desk objects", "The seal" in "Step 4 spec" and "Drafts and the Unsent list" first.

The owner's words on 2026-12-16: "add cup of tea or coffee what fits more to the environment, and you can spill it, that will reset the mail, also add sfx for it".

Facts marked "measured" were settled on the owner's machine on 2026-12-16: the art numbers by `npm run art`, the behaviour by driving the app through the DevTools protocol in headless Chromium on the Arc 140V (`npm run dev:web`) and in headless Electron 45.7.0 against `npm run mail:server`, on a throwaway profile.

Step 9 adds no dependency. It adds one model and three sounds.

### Decisions in one place

| Question | Decision | Why |
|---|---|---|
| Tea or coffee | Herb tea, an infusion of garden herbs. The app says "tea". | Coffee reached Europe in the 17th century and the tea plant's leaf no sooner. A hot drink of sage, mint or camomile is what a monk at a writing desk could have had. The owner's word "tea" stays, because "tisane" needs explaining. |
| The vessel | A handleless stoneware beaker with a painted band of leaves over a bare clay foot | A cup with a handle and a saucer is an 18th century thing. The beaker is a lathe form, like the inkwell, and its glaze is the one warm, shiny thing on the right of the desk besides brass. |
| What "reset the mail" means | The letter on the page: To, Cc, Subject, the body and its enclosed files. Nothing else. | It is the only mail the tea can reach. The inbox, the kept and burned letters, the Unsent list and everything on the server are never touched. |
| Undo | The letter is off the page at once. Main is asked to throw the paper away only 8 seconds later. Escape, Z or "Take it back" returns it before that. | The seal's and the coffer's pattern. It fails safe: if Scriptorium closes in those seconds, the letter is still in `papers.json` and on the page at the next start (measured). |
| Skipping the wait | The cup pressed again, 600 ms or more after the first press, throws the sheet away at once | As the coffer and the brazier. Sooner than that it is a double click. |
| An empty page | The cup still spills. Nothing is lost, there is nothing to take back, and the cup is set right after 2.5 s. | The owner asked for a cup that can be spilt. It is also the safe way to see what it does. |
| A letter, a list or the sheet on the page | The cup rocks and stays full | The tea would run over a letter from someone else, and that letter is not thrown away by it. The brazier is for that. |
| How the stain is drawn | In the parchment's own material, by a few lines added to its shader | No draw call, no texture, and the lamp lights a wet page as it lights a dry one. The text layer is above the canvas, so ink is never covered: a stain cannot make a word unreadable. |
| Does the stain stay | No. It fades over 1.4 s when the cup is set right, because the sheet is a new one. | The parchment is the brightest area, and a brown page would dim every later letter. |
| Where it is in the Tab order | After the coffer, before the brazier | See "Interaction model". |
| A confirmation | None | The 8 seconds and the strip are the confirmation, as for the brazier. A dialog before a spill is not a spill. |

### The cup on the desk

`cup.glb`, its anchors and its place are in "Assets" and "Scene layout". The cup's own +Z points along world -X, so `cup_vessel.rotation.x` tips it along the top margin of the page, and the `spill` anchor is at world (0.120, 0, -0.215), on the page's top right margin. The tea runs from there toward the centre of the text area.

**The state** is `src/spill.ts`, pure, with `src/main/spill.test.ts`:

```ts
export type PageState = 'away' | 'blank' | 'written'; // something else on the page, an empty draft, a letter
export type Cup =
	| { kind: 'full' }
	| { kind: 'spilt'; lost: boolean; until: number; pressedAt: number }; // lost: a letter is under the tea
export function press(cup: Cup, page: PageState, now: number, waitMs?: number): { next: Cup; effect: 'rock' | 'spill' | 'settle' | 'ignore' };
export function expire(cup: Cup, now: number): { next: Cup; effect: 'settle' | 'ignore' };
export function takeBack(cup: Cup): { next: Cup; restored: boolean };
```

`WAIT_MS` 8,000, `EMPTY_MS` 2,500, `DOUBLE_CLICK_MS` 600. The wait runs on the clock (`Date.now()`) with a `setTimeout` for its end, so it ends on time in a hidden window.

**What a press does.** Everything in a row happens inside the click or key handler.

| The page and the cup | Label | On activation | Status text |
|---|---|---|---|
| The draft has words or files, the cup is full | "Cup: spill the tea" | A warm seal is broken first, and nothing is sent. The letter is saved and taken off the page, and the four fields are empty. The cup's slip shows "Take it back". `cup-spill`. | "Tea all over your letter. The wet sheet is thrown away in 8 seconds. Escape takes it back.", held for the wait |
| The draft is empty, the cup is full | "Cup: spill the tea" | The cup spills. No strip. | "Tea runs over the empty page. Nothing was lost." |
| A letter, a list or the sheet is on the page | "Cup: spill the tea" | The cup rocks 9 degrees twice (450 ms) and stays full. `cup-rock`. | "The cup rocks and settles. Tea spills only over what you write." |
| A letter is under the tea | "Cup: throw the wet sheet away" | 600 ms or more after the first press: the paper is thrown away now and the cup is set right. `cup-set`. | "The wet sheet is thrown away. A fresh one lies ready." |
| The cup is spilt over an empty page | "Cup: set it right" | The cup is set right. `cup-set`. | "The cup is set right." |

- **The end of the wait** does what the fourth row does, by itself, with the same sentence. Over an empty page it says nothing.
- **Taking it back:** Escape while the focus is in the draft, on `body`, on the cup's button or on the seal's; Z while the focus is in no field; Ctrl+Z in the draft while the fresh sheet is still empty, where the editor's own undo has nothing to undo; or the slip's button. The letter is on the page again with every field and file as it was, under its own paper id, and the caret is in the body. The cup is set right with `cup-set`. "The tea is blotted up. Your letter is as it was."
- **A warm seal comes first.** Escape with a letter sealed and a cup spilt breaks the seal. A second Escape takes the letter back from the tea.
- **Writing during the wait** is writing a new letter on the fresh sheet. It is saved as its own paper. Taking the old letter back then sets the new one aside under Unsent, as opening any paper from Unsent does (measured).
- The wait has its own slip (`data-wait="cup"`), which never covers the coffer's or the brazier's.
- The wet paper is not listed under Unsent during the wait.
- With no bridge (`npm run dev:web`) the letter under the tea is kept in memory, and the rest is the same.

**In `src/papers.ts`** the page's sheet is an object, `{ id: PaperId | null }`, in place of an id and a counter. A save that ends late writes its id into the sheet it began on, also when that sheet has left the page. That is what lets `spill()` take a letter off the page in the same instant as a key that changed it: the save of those last words still lands on the wet sheet, and `restore()` puts that sheet back (measured: a word typed just before the spill came back).

```ts
/** src/spilling.ts */
export interface Taken { restore(): void; discard(): void }
/** On `Papers`: saves the page, takes the letter off it, and leaves main's copy alone until `discard`. */
spill(): Taken;
```

Removing the account during the wait forgets the wet sheet with every other paper.

**Motion**, in `createCup` in `src/objects.ts`, one discriminated union: `upright`, `rocking`, `tipping`, `lying`, `rising`.

| At | What happens |
|---|---|
| 0 ms | `cup-spill`. The cup starts to fall, faster and faster: `rotation.x = 90 degrees x (t / 380 ms)^2`. |
| about 200 ms | The cup is 25 degrees over: the tea's surface is no longer drawn. The tea starts to run: the stain's `run` goes from 0 to 1 over 1.7 s, fast first (`1 - (1 - t)^3`). A breath of steam rises off the page. |
| 380 ms | The cup lands on its side and rocks once on its belly, 7 degrees, over 260 ms. The sound's knock is 0.37 s in. |
| 1.9 s | The tea has stopped. The cup lies until the wait ends. |
| set right | `cup-set`. The cup stands up in 320 ms. The stain fades over 1.4 s. From 550 ms the tea's surface rises 3 cm to its level over 700 ms, as the sound's pour does. Then steam again. |

- Any key in the editor, Escape, or another press ends the running animation at its end state, by the rule of "Desk objects". It does not end the wait.
- With `prefers-reduced-motion`: the cup lies at once with the whole stain, and stands full at once when it is set right. The stain still fades: a tone changing is not motion. No steam, as no speck is emitted anywhere. The sounds and the sentences are the same (measured).
- Steam is `glow` specks from the particle pool: a pale blue-white, 8% opaque, growing from about 1 cm to 3 cm as they rise 5 to 10 cm over 1.6 to 2.6 s. None while the cup is empty.

**The stain.** `src/stain.glsl` is one function, `teaStain()`, shared by the app (`src/stain.ts`) and the preview. It gives how wet the page is at a point, and how close that point is to the stain's rim.

- Two uniforms: `uStain` (where the tea starts, and its unit direction, in world x and z) and `uStainNow` (`run`, `wet`). The page's colour is multiplied toward `(0.66, 0.46, 0.24)` by up to 72% in the pool and 100% at the rim, where tea dries darker, and its roughness falls to 0.22, so the lamp glints in the wet.
- The shape is a pool that grows to 0.34 m along the run, a narrow neck back to the mouth of the cup, and noise on the edge. It is cut by the sheet's own outline, since only the sheet's material draws it. The desk beside the page stays dry.
- `tools/placeholder-art/preview-spill.png` shows the end state. Seen in the app at 1600 x 900 with the cup lying: the stain covers the right two thirds of the upper half of the page, and the heading's tags read through it.

### Sound

Three files, in "Sound effects". These rows belong to the table in "Sound in the app":

| Moment | Sound |
|---|---|
| The cup is spilt | `cup-spill`, at once |
| The cup is set right: the wait ended, the sheet was thrown away by a second press, or the letter was taken back | `cup-set` |
| The cup refuses | `cup-rock`, at once |

All are panned by the cup's place, as every object's sound is. The candle's quiet time does not silence them: they are the sounds of the user's own action.

### Security and what cannot be lost

- A spill calls `discardPaper` for one draft, the one on the page, 8 seconds later. It calls no IMAP and no SMTP method. A letter that is waiting or sending is never on the page, so it cannot be spilt on.
- A warm seal is taken back before the spill, so a letter cannot be sent and thrown away by one gesture.
- Enclosed files go with the paper when main discards it, as for any discarded paper, and come back with it when the letter is taken back.

### Testing

- `npm test` gains `src/main/spill.test.ts`: the whole wait can be taken back; its end leaves nothing to take back; an empty page loses nothing and ends sooner; a page that is away only rocks; a second press inside 600 ms does nothing and a later one ends the wait; the wait's length can be set.
- **Dev hook.** `window.scriptorium.cup`: `state()` and `wait(ms)`, the length of the wait for this session.

### Step 9 acceptance checks

Checks 2 to 9 were run on 2026-12-16 as "Facts" says, and passed, except where a check says "by eye" or "by ear".

1. `npm run build` and `npm test` pass. `npm run audio:check` prints 30 files. `npm run art` prints every reach under 0.97 but the flying letter's in `preview-knock.png`, as before.
2. The desk has six buttons, the cup's between the coffer's and the brazier's, and Tab visits them in that order. The cup rises, lights and steams more when hot.
3. With a subject and a body written, a press on the cup empties the page at once, shows the strip and the sentence, and main still holds the paper. Escape returns every field. So does Z with the focus outside the fields, Ctrl+Z in the empty draft, and the strip's button, which leaves the focus in the body.
4. A word typed in the same second as the spill is in the letter that comes back.
5. With the wait at 1.2 s through the dev hook: after it the paper is gone from `scriptorium.papers.list()`, the page is empty and the cup stands full again.
6. Words written on the fresh sheet during the wait are a paper of their own. Taking the old letter back puts it on the page and the new words under Unsent.
7. A sealed letter, still warm: the spill breaks the seal, the paper is a draft again, and the SMTP server's record does not grow.
8. Quit during the wait: at the next start the letter is in `papers.json` and on the page.
9. With a letter open for reading the cup rocks and nothing changes. With an empty draft it spills, says that nothing was lost, and stands again after 2.5 s. With `prefers-reduced-motion` the cup lies and stands at once, and the sounds and sentences are the same.
10. By eye, in motion: the fall, the run of the tea, the refill. Only stills were looked at.
11. **The owner's check.** Spill the cup over a letter you can lose, and take it back. Spill it again and let the sheet go. Say whether 8 seconds is right, whether the stain looks like tea, whether the cup reads as a cup of tea at a glance, and whether the three sounds are liquid and clay. See "What was not judged by ear".

Not checked, so check first:

- The motion by a person's eye, and whether a cup that rights and fills itself is charming or odd. The other choice is a cup that stays down until it is pressed.
- The sounds by ear.
- Frame time with the stain on an Iris Xe or UHD chip. The stain's noise is three octaves for each pixel of the parchment, drawn only while `wet` is above 0. In headless Chromium on the Arc 140V the frame stayed at 16.7 ms, the display's pace, with the stain shown.
- Ctrl+Z in the draft while the wet sheet waits and the fresh one is empty: Chromium's own undo may also act on the emptied fields. `preventDefault()` is called, and the letter came back whole in the check.
- A click on the cup by hand. The checks pressed it through the dev hook and the keyboard.

## Mail and accounts

Must work with Gmail; should work with Yahoo, iCloud, Proton, Fastmail and any IMAP server. Outlook (Outlook.com and Microsoft 365) is deferred by the owner's decision of 2026-12-14: it cannot sign in until its OAuth is built, and the sheet says so. Provider facts below were checked on 2026-12-13 and they change: recheck before building step 3. The Google facts were rechecked on 2026-12-14: see "Facts about Google" in "Step 3b spec".

### Protocol

- **IMAP + SMTP for every provider. No Gmail API, no Microsoft Graph.**
  - One code path covers all seven targets. The two APIs would be two more mail back ends for two providers.
  - Live arrival: IMAP IDLE works from a desktop with no server of ours. Gmail API push goes through Cloud Pub/Sub and Graph change notifications go to a public webhook, so a desktop app would need a relay server or fall back to polling.
  - The APIs do not make auth easier. Every Gmail scope that can read mail is restricted, and Google's list says `https://mail.google.com/` "includes any usage of IMAP, SMTP, and POP3", so verification is the same either way.
  - Cost accepted: a Microsoft 365 tenant can switch IMAP or SMTP AUTH off, and then that account cannot connect. Say so plainly in the error. Graph as a fallback for those tenants is a later decision, not built now.
- **Folders, not labels.** Find Inbox, Sent, Archive and Trash by their special-use flags (RFC 6154), never by name. The chest (archive) moves a letter to Archive; on Gmail that is All Mail. The fireplace (delete) moves it to Trash; never expunge directly. Gmail labels show up as folders and are otherwise ignored.
- **Threading:** group by `References` / `In-Reply-To`. On Gmail use the thread id the server gives (`X-GM-THRID`, exposed by `imapflow`).
- **Send:** SMTP submission, port 465 with TLS or port 587 with STARTTLS, by provider. Gmail files the sent copy itself, and Scriptorium leaves its Sent folder alone. For every other server, look in Sent for the letter first and append it only when it is not there. See "Step 4 spec".
- **TLS only.** Refuse a server that offers no TLS. One exception: Proton Bridge on 127.0.0.1, whose certificate is self-signed.

### Auth per provider

| Provider | Auth | Notes |
|---|---|---|
| Outlook.com, Microsoft 365 | OAuth2 only. **Deferred, not built.** | Basic auth is gone for IMAP (Outlook.com since 2024-09-16, Exchange Online earlier). Exchange Online turns basic SMTP AUTH off by default at the end of December 2026. Scopes `https://outlook.office.com/IMAP.AccessAsUser.All`, `https://outlook.office.com/SMTP.Send`, `offline_access`; authority `common`. IMAP `outlook.office365.com:993`, SMTP `smtp.office365.com:587`. Work accounts may need their admin to approve the app or enable SMTP AUTH. |
| Gmail, Google Workspace | OAuth2 (step 3b), or app password (step 3a) | App passwords still work for accounts with 2-Step Verification (not with Advanced Protection, and a Workspace admin can disable them). OAuth scopes `https://mail.google.com/`, a restricted scope, plus `openid email`. IMAP `imap.gmail.com:993`, SMTP `smtp.gmail.com:465`. |
| iCloud | App-specific password | Needs two-factor on the Apple Account. `imap.mail.me.com:993`, `smtp.mail.me.com:587`. Username is the full address. |
| Fastmail | App password | The normal password is rejected for IMAP. Fastmail has OAuth, but clients are registered by hand with Fastmail; not worth it yet. `imap.fastmail.com:993`, `smtp.fastmail.com:465`. |
| Yahoo, AOL | App password | Yahoo OAuth for IMAP needs an application and a signed commercial agreement. Not pursued. |
| Proton | Proton Mail Bridge | The user runs Bridge (paid Proton plans only); we connect to it on 127.0.0.1 with the host, ports and password Bridge shows. No Proton-specific code. |
| Any other server | Password | Settings from autodiscovery, or typed by hand. |

### OAuth in Electron

These are the decisions. "Step 3b spec" is how Google is built on them. Microsoft is deferred, and nothing below is built for it.

- All of it runs in the main process. The renderer never sees a token or a password; it asks for mail operations over IPC.
- Flow: authorization code with PKCE (S256) and a `state` value, in the **system browser** (`shell.openExternal`), redirecting to a one-shot listener on `http://127.0.0.1:<random port>`. No embedded webview: Google refuses them, and a login page inside our window teaches users to type passwords into apps.
- Written by hand on `fetch` (two endpoints per provider, and a third to revoke), not with MSAL or Google's SDK: both providers follow the same standard flow, and two SDKs are more code than the flow itself.
- Client IDs live in one provider table in the source (`src/main/providers.ts`): authority URLs, scopes, hosts, client ID. They are public identifiers, not secrets. Google also issues a "client secret" for desktop clients and says itself that it is not confidential; it ships in the same table. Until Google has verified the app, read the Google client ID and secret from `.env.local` (`SCRIPTORIUM_GOOGLE_CLIENT_ID`, `SCRIPTORIUM_GOOGLE_CLIENT_SECRET`). With neither set, Gmail offers the app password alone.
- XOAUTH2: pass the access token to `imapflow` (`auth: { user, accessToken }`) and `nodemailer` (`auth: { type: 'OAuth2', user, accessToken }`). imapflow uses `OAUTHBEARER`, the standard form of the same exchange, when the server offers it, and Gmail does (measured). Refresh the token in our own code before it expires, and reconnect IDLE with the new token.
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
- OAuth providers: the sheet offers "Sign in with Google", and the browser opens when the user chooses it. The desk waits with a visible way to stop. On return, the first letters arrive. Gmail also offers the app password, second. Microsoft is deferred.
- App-password providers: the sheet says in plain words that this provider needs an app password, with a link to the provider's page for making one, and shows one field for it. The field is a real `<input type="password">`, not the handwriting editor.
- Unknown servers: the sheet shows what autodiscovery found and lets the user correct it; with nothing found, it asks for host and port.
- Errors are plain sentences naming the cause and the next step ("Your organisation has not allowed this app. Ask your administrator to approve it."). No in-character riddles: readability beats mood.
- Nothing here is a forced animation. Every wait can be cancelled.

## Build order

1. Prototype: 3D desk, parchment, editor, quill following the caret, lamp flicker. No email code. Goal is to test the feel.
2. Desk scene with clickable objects: seal, letters, candle, coffer, brazier, with hover, keyboard access and stub behaviours. The candle's timer works. See "Step 2 spec".
3. Read the inbox over IMAP, shown as letters. Electron shell added here. In two parts:
   - 3a. Accounts that sign in with a password or app password: Gmail (app password), iCloud, Fastmail, Yahoo, Proton Bridge, any IMAP server. Includes the setup sheet, autodiscovery and `safeStorage`. Needs nothing registered, so the owner can use it at once. See "Step 3a spec". Sound is built in the same step: see "Sound".
   - 3b. Sign in with Google: OAuth2 in the system browser, then IMAP with the access token. Google only. See "Step 3b spec".
   - 3c. Pictures in letters, printed in sepia, with the original colours one click away. Independent of 3b. See "Step 3c spec".
   - Deferred: Microsoft OAuth. The owner's decision of 2026-12-14 is to leave Outlook for now. Outlook.com and Microsoft 365 cannot connect any other way, so until this is built they cannot be used. When it is taken up, it reuses `src/main/oauth.ts`: one more row in the provider table, and the Microsoft-specific errors.
4. Write and send over SMTP with the wax seal, for every account type from step 3: the heading on the parchment (To, Cc, Subject), reply and forward, the 10 second wait under the warm seal, letters that wait for a connection, the copy in Sent, and drafts kept on this computer. No attachments and no Bcc yet. Needs 3b for Google accounts that sign in through the browser, and 3c only for its fixtures. See "Step 4 spec".
5. Knock and delivery on new mail: a second IMAP connection per account that idles on the inbox, reconnects by itself after a drop, a suspend or the end of Gmail's one-hour OAuth session, and never announces a letter twice. On the desk: the knock, the door, a cold light from the left, the letter coming in onto the pile. A delivery waits for a pause in typing, is silent while the candle burns, and becomes a desktop notification while the window is hidden. One new sound, `door.ogg`, and one new light. See "Step 5 spec".
6. The desk's last duties, in two parts that do not depend on each other:
   - 6a. The coffer and the brazier act on real letters: a move to the archive or the trash folder after a 5 second wait in which the letter can be taken back, the kept and the burned letters as lists behind the two objects, a way to put a letter back on the pile, "Older letters" beyond the newest 30, and what another device read or removed. No new art and no new sound. See "Step 6a spec". Build it first.
   - 6b. The courier's rounds: letters come four times a day by default, an important sender's letter comes at once by a messenger, newsletters come as leaflets under the door, and nothing comes while the candle burns. The candle gets a length setting and a bell at its end. One settings panel. Two models and three sounds, already in `public/`. See "Step 6b spec".
7. Files and the package, in two parts. Build 7a first:
   - 7a. Files with letters: a letter's attachments are saved to the Downloads folder with one click and opened with a second when their type is safe to open; the user encloses files by the system's chooser, a drop or a paste, 20 MB a letter at most; a forward carries the files. No desk object, no new sound. The built message of a waiting letter moves out of `papers.json` into a file. No Bcc. See "Step 7a spec".
   - 7b. The package: `electron-builder` makes a pacman package, an AppImage and a deb. The installed app keeps the profile `~/.config/Scriptorium`, and runs from the source get `~/.config/Scriptorium-dev`. The app icon is drawn by `tools/icon/` and is in `build/icons/`. See "Step 7b spec".
   - Microsoft OAuth stays deferred.
8. HTML letters: a letter a company laid out shows with its tables, columns, buttons and pictures, set in a printing face and printed in sepia ink. Each colour becomes an amount of ink when the letter is sanitised, and the text layer is multiplied onto the parchment while a printed letter shows. A person's letter stays handwriting. "Plain words" (V) shows the plain part. Remote pictures still come only on request. Two fonts, no new model and no sound. Needs 3c. See "Step 8 spec".
9. The cup: a beaker of herb tea on the desk, a sixth desk object. Spilling it throws away the letter being written, with 8 seconds to take it back, and never touches the server. The three glows become one mesh to pay for it. One model and three sounds. See "Step 9 spec".

## Open decisions

- How long the candle burns. Settled in step 6b: 15, 25, 45, 60 or 90 minutes, chosen in the settings panel, 25 by default. Open only if the owner wants a length that is not one of the five.
- Whether the lamp's chimney goes back into `lamp.glb`. It is a separate file only so the step 1 code keeps running. Recommendation: fold it in when the final art is commissioned, since the shadow rule in "Lighting" then covers it.
- Source of the final art. Recommendation only, because it is a budget call for the owner: commission one 3D artist for the whole desk once step 2 has fixed the layout, so every model and texture comes from one hand, briefed with the "Asset pipeline" rules and the asset and anchor tables above. The placeholders are still computed shapes with computed paint: see the gaps listed under "Known gaps in the placeholder art". Until then the procedural placeholders stand in.
- Microsoft app registration. **Deferred with Microsoft OAuth: nothing to do now.** Needed when Microsoft is built. Registering an app in Microsoft Entra is free and takes a Microsoft account; register it for "any organisation and personal accounts", as a public client with the redirect `http://localhost`. Recommendation: the owner registers it under an account they will keep, since the client ID ships in the app.
- Microsoft publisher verification. **Deferred with Microsoft OAuth.** Without it the consent screen says "unverified", and many work tenants block their users from consenting to such apps. It needs a Microsoft partner account for a verified business. Recommendation: skip it until Microsoft 365 work accounts matter; tell those users to ask their admin for approval.
- Google OAuth verification. `https://mail.google.com/` is a restricted scope. Step 3b runs the client in testing mode, and Google's help page gives its limits (read 2026-12-14): at most 100 test users, listed by hand, and "authorizations by a test user will expire seven days from the time of consent". So the owner signs in again every week. Public use needs Google's restricted-scope verification: a privacy policy, a home page on a verified domain, a demo video, and a yearly re-verification. Google's text ties the paid CASA security assessment to apps that send mail data to or through a server; Scriptorium keeps everything on the user's machine, so it may be exempt, but Google does not say so outright and no fee is published. Recommendation: for personal use and a small beta, stay in testing mode and keep the app password as the way that does not expire; start verification only when going public, and get Google's written answer on CASA before paying an assessor.
- The weekly sign-in in Google's testing mode. A test user's refresh token dies 7 days after consent, and the app then shows "Sign in again". Publishing the app "In production" without verification may lift the 7 day limit, at the price of the unverified-app warning for everyone and a cap of 100 users. Google's pages read on 2026-12-14 do not say this plainly. Recommendation: stay in testing mode, and use the app password on the machine where a weekly sign-in is a nuisance.
- Google's button rules. Verification asks that a "Sign in with Google" control follows Google's branding guidelines: its logo, colours and wording. Step 3b uses the sheet's own underlined text. Recommendation: leave it until verification is started, then make the one button Google's and keep the rest of the sheet as it is.
- Trusting a sender's pictures ("always show pictures from this sender"). Not built. A From line can be forged, so the trust would go to whoever writes that name, and it needs a list on disk and a place to edit the list. Recommendation: do not build it until the per-letter button has been used for a while and the owner finds it tiresome. If it is built, tie the trust to a DKIM-verified domain, not to the From line.
- Remote pictures in letters shown as plain text. Step 3a shows the plain part when a letter has one, so most newsletters show as words and their remote pictures are never offered. Offering them would mean one more download for every such letter, to read its HTML and count the pictures, and the pictures would be banners and product shots under a text that does not refer to them. Recommendation: leave it. The pictures a letter carries always show, whichever part is shown.
- The sepia by eye. The plate was tuned on four drawn test pictures, on a still render of the placeholder desk. Recommendation: the owner looks at real photographs in the built app (step 3c check 17) and says what is wrong. Each answer is one number: `maxDensity` for too dark, `gamma` for too flat, the ink colour for too brown, `grain` and `edge` for too rough.
- Drafts in the server's Drafts folder. Step 4 keeps drafts on this computer only, so a letter begun here cannot be finished on a phone. Syncing costs an append and a delete for every save, and a rule for a draft changed in two places. Decided in step 6a: not built. The folder views are there, and they do not lower the cost. A draft made in another client is often HTML, which the plain editor cannot open as it was written. Open again only if the owner writes on two devices and misses it.
- The length of the seal's wait. Step 4 fixes it at 10 seconds, and a second press sends at once. Recommendation: keep one length until the owner has sent letters for a week, then change the one number if it feels long.
- Letters that wait across a restart. A letter sealed with no connection goes when the connection is back, also at the next launch, after the status line has said that one is waiting. The other choice is to ask first. Recommendation: keep it. It is what the user asked for when sealing, and "Take back" under Unsent is there until it goes.
- Unsent letters on disk. `papers.json` holds drafts and waiting letters as readable text with mode `0600`, like the mail store of any desktop client. Encrypting them with the keyring would lose them when the keyring is reset. Recommendation: leave them readable, and revisit only if the owner shares this computer's account.
- Bcc and attachments. Attachments are step 7a. Bcc is not built and not planned: the heading is full, and nothing else needs it. If the owner misses it, it is a small step of its own, and "Decisions in one place" in "Step 7a spec" says what nodemailer does with it.
- A sound for a letter that has gone. Settled: the owner asked for a carrier pigeon, and `pigeon` plays when a sealed letter leaves the page. The `sent` event stays silent.
- A pigeon for every letter. It plays each time a letter leaves the page, at -26 LUFS, the level of `letter-close`. Recommendation: keep it on every letter until the owner has sent a few. It has no setting of its own. "Effects" and Mute cover it.
- The HTML part. Step 4 sends each letter as plain text and as an HTML part that only says which way each line runs. Recommendation: keep it, and let the owner's check with Hebrew at another provider say whether it earns its place.
- A knock for every letter. Settled by step 6b's rounds. Until 6b is built, a busy inbox knocks all day, softened as step 5 says. If the owner uses step 5 for long, the cheap stopgap is the one number in `plan`: 2 minutes becomes 15.
- The desktop notification. With the window hidden, Scriptorium shows one notification that names the sender and nothing else. It has no setting, and Mute does not silence it, because Mute is for sound. Step 6b gives it a checkbox in the settings panel, on by default. Mute still does not silence it.
- A tray icon, and watching with the window closed. Not built: closing the window quits the app. A tray keeps a mail watcher running with no desk on screen, which is the always-on client Scriptorium is not, and Hyprland shows a tray only when the bar is set up for one. Recommendation: do not build it.
- The knock while typing. A delivery waits for a 2 s pause and gives up after 30 s with a pat and no knock. Recommendation: keep both numbers until the owner has written through a few deliveries. If the pat is missed, lengthen the 30 s. If the knock startles, there is nothing to change: it already waits.
- The cold door light. It is paler than the moonlight, comes from the other side, and shows for 3 s at a time. A cold light was chosen because a warm one is lost in the lamp's flicker (measured in the preview: a warm light of intensity 1.0 raised the mat by 7.7%, inside the lamp's own 20% swing). Recommendation: keep it cold. If the owner finds it too strong, lower `DOOR_PEAK` in `src/delivery.ts`.
- The door's sound. `door.ogg` is new and unheard. Recommendation: the owner listens to `knock`, `door` and `letter-lay` in a row in step 5's check 21. If the door is wrong, drop it from the timeline rather than tune it twice.
- Letters read or removed on another device. Settled in step 6a: a read flag changes the one letter, and a removal makes the page fetch the inbox, both in silence.
- No knock at launch. Letters that came while Scriptorium was closed are on the pile at the start, unread and unannounced. The other choice is one knock at launch when anything is new. Recommendation: keep the silence. A knock for a letter that came hours ago says something false, and the pile is in view.
- Two IMAP connections per account. The watch has its own. Recommendation: keep it. If a provider turns out to allow only one connection, give that provider's row a flag that runs the watch's catch-up on a 2 minute timer over the operation connection.
- Yahoo OAuth. It needs a signed commercial agreement with Yahoo. Recommendation: do not pursue; app passwords work.
- Sound by ear. Every effect and the music were made and measured by an agent that cannot listen. Recommendation: the owner listens once before or right after the step 3a build and names what is wrong; each fix is a number or a function in `tools/audio/` and a rebuild. See "What was not judged by ear".
- Whether the quill scratch is on by default. It is on, at -38 LUFS and at most nine a second. Recommendation: keep it on unless the owner finds it tiring in the first evening of use.
- A second piece of music. One 3.5 minute loop repeats 17 times an hour. Recommendation: wait for the owner's ear on the first piece, then add a second in `music.js` and play the two in turn with a pause between them.
- How to reach letters beyond the newest 30. Settled in step 6a: "Older letters" at the foot of each list.
- **The owner's call: the default rounds.** Step 6b delivers at 8, 12, 16 and 20 o'clock unless the user chooses otherwise. It follows the concept ("a courier arrives a few times a day"), and it changes what the app is on its first day: a letter sent to oneself as a test does not show until the round or until F5. Recommendation: keep four rounds as the default, because the rounds are the point of the app, and let the owner's day with it (step 6b check 19) say whether the hours are right. The other choice is "As letters come" by default, with the rounds as something the user turns on.
- **The owner's call: how many letters wait.** Step 6b shows the number in the settings panel only. Showing it on the letters object makes the rounds pointless. Showing it nowhere feels like lost mail. Recommendation: keep it one click away.
- Mail the user waits for, such as a sign-in code. With rounds it waits at the door until F5, Ctrl+R or "Call the courier now". Recommendation: keep it so, and see the owner's check 19.8. If it is a nuisance, the fix is a rule that letters with `Auto-Submitted: auto-generated` and no list header come at once, in silence.
- The wait before a letter is kept or burned. Step 6a fixes it at 5 seconds for both, half the seal's. Recommendation: keep one number for the two until the owner has cleared a pile with it. Too long for the coffer is the likelier complaint, and the object pressed again already skips it.
- No undo after the wait. A kept letter is put back from the coffer's list, and a burned one from the brazier's, each in three presses. Recommendation: leave it. An undo of the last move needs the letter's new UID, which a server without UIDPLUS does not give.
- Gmail's kept letters are All Mail. The coffer's list on Gmail shows every letter of the account, sent ones as "You, to ...". Recommendation: see what the owner says in step 6a's check 19.2. If it is a nuisance, list with Gmail's own search (`X-GM-RAW`, "-in:inbox -in:sent -in:drafts"), which is a second way of listing for one provider.
- Emptying the burned letters. Scriptorium never deletes for good, and the server does after its own time. Recommendation: do not build it. A mail client with no way to destroy a letter cannot destroy one by mistake.
- How an important sender is told. Step 6b uses a list the user keeps, by address. Recommendation: keep it by hand. If the owner finds the list tiresome, offer at sending time to add the person just written to.
- How a newsletter is told. Step 6b uses three list headers and nothing else. A shop's receipt with an unsubscribe header comes as a leaflet, and a newsletter sent by hand comes as a letter. Recommendation: look at a week of real mail (step 6b check 19.3) before adding any rule.
- Whether a messenger passes the candle. In step 6b he waits like everyone. Recommendation: keep it. The candle is the user's own word, and it is 25 minutes.
- Where the settings are kept. Settled in step 7b: they stay in `localStorage`. The installed app has one origin and one profile, and runs from the source have a profile of their own.
- **The owner's call: saving with no question.** Step 7a saves an attachment to the Downloads folder at one click and never asks where. Recommendation: keep it, and let step 7a's check 22.10 say whether a "Save as" is missed. If it is, it is one more button on the row and one `dialog.showSaveDialog`.
- **The owner's call: what Scriptorium opens.** Step 7a opens PDFs, pictures, plain text, modern office documents, and sound and video files, and nothing else. An old `.doc`, an archive and a web page are saved and shown in their folder. Recommendation: keep the list short, and add a type only when the owner has missed it twice. Each is one row in "Judging".
- The 20 MB limit on a letter's files. It is the most iCloud takes, and one number for every provider. Gmail would take 25 MB and Fastmail 50. Recommendation: keep one number. A limit for each provider helps only a user who knows which provider the other side uses.
- A letter that says "attached" and carries nothing. Not built. It needs the word in English, Hebrew and Russian and is wrong for a quoted letter that says it. Recommendation: do not build it. The sealed sentence already says how many files the letter carries, during the 10 seconds in which the seal can be broken.
- **The owner's call: the name in the packages.** A pacman package and a deb carry a maintainer, an author and a homepage. Step 7b fills them with values that name no person and an address under `.invalid`. Recommendation: leave them for a package that stays on the owner's machines, and put in a real name, address, homepage, licence and `appId` before a package goes to anyone else.
- **The owner's call: the Google client ID in a package.** Step 7b bakes none in. The installed app reads it from `~/.config/Scriptorium/google-client.env`, which the owner copies there once. Recommendation: keep it so until Google has verified the app. Then the two values go into the provider table, as "Step 3b spec" says, and every package has them.
- The AppImage on Omarchy. It needs `libfuse2`, which Omarchy does not have (measured), and starts only with `--appimage-extract-and-run`. Recommendation: the owner installs the pacman package. The AppImage is for other people's machines.
- A log file for the installed app. Started from the launcher, Scriptorium logs nowhere, and several owner's checks read the log. Recommendation: start it from a terminal (`scriptorium`) for those checks. If that is a nuisance, append the same lines to `~/.config/Scriptorium/log.txt`, cut at 1 MB.
- The icon by eye. It was drawn by script and seen only by the agent that drew it. Recommendation: the owner looks at it in the launcher (step 7b check 13.2 and 13.8). A final artist replaces the eight files with the rest of the art.
- `safeStorage`'s synchronous calls are deprecated in Electron 45 for their `Async` forms (measured: a warning in the log). Recommendation: change the calls in `src/main/handlers.ts` when Electron is next updated, not in step 7.
- **The owner's call: printed first.** Step 8 shows a company's letter as it was laid out, also when it has a plain part, because the owner asked for HTML mail. The plain words are one key away (V). The other choice is plain first, with "As printed" as the key. Recommendation: keep printed first, and see step 8's check 20.6.
- **The owner's call: type, not the hand, for printed letters.** A printed letter is set in EB Garamond and Frank Ruhl Libre. The hand was tried on the same letters and reads slower in a table (`tools/html-samples/out/sheet-newsletter.png`, the fourth column). It also lets the app's own words be told from a sender's. Recommendation: keep the type. If the owner wants the hand, it is one line of CSS, and the forgery guard in "Security" of step 8 goes with it.
- **The owner's call: where a button leads.** In a printed letter the address of a link shows in the status line on hover and focus, and on the page only when the link's text is itself an address that names another place. Step 3a's bracket after every link is the safer rule and breaks every button and footer. Recommendation: keep the narrow rule, and see step 8's check 20.7. The stricter middle way is a bracket after every link whose text is not plain words.
- The sender's `<style>` blocks. Step 8 reads inline looks only. A letter that keeps its looks in a stylesheet shows with its tables and no colours. Measured: a constructed stylesheet applies under the policy, so it can be built without `'unsafe-inline'`. It needs a CSS sanitiser of its own: selectors that cannot reach outside the letter, no `@import`, no `url()`, and every declaration through the table of "The look". Recommendation: wait for the owner's check 20.5 to say how much real mail needs it.
- Colour in printed letters. One ink means a brand's red and blue are the same brown, and a "sale" banner is only darker. Recommendation: keep one ink. It is what the owner asked for, and the original colours of a picture are one click away.
- A dark letter printed the other way round. Step 8 turns a dark-mode letter into dark type on bare parchment. The other choice is to print it as it is, a page soaked in ink with paper-coloured type. Recommendation: keep the reversal, because the parchment is the brightest area. It is one number, `negativeShare`: set it above 1 and no letter is reversed.
- The size of type against the layout. Type is scaled 2.4 times and the layout 1.8, with a floor of 34 px, so small print can be read at the desk's slant. A row of four narrow columns will crowd. Recommendation: keep it until a real letter crowds, then lower the floor before the scale.
- A flat view of a printed letter. The page shows a letter at about half size and at a slant. A long receipt may want to be read flat, above the scene, as a picture's original colours are. Recommendation: do not build it until the owner has read real mail on the page. If it is built, it is the same sanitised fragment in a dialog, with the sender's own tones.
- The blend, on only for printed letters. The text layer is multiplied onto the parchment while a printed letter shows, and not for the draft or a written letter. Always on would be one rule less, and it changes how every ink on the page meets the lamp. Recommendation: keep it for printed letters until the owner has seen it, then decide whether the handwriting should have it too.
- 40 remote pictures in a printed letter, where step 3c allows 20. Recommendation: keep 40. Each is still fetched only after the user asks.
- **The owner's call: the length of the cup's wait.** A spilt letter can be taken back for 8 seconds, between the seal's 10 and the coffer's 5. Recommendation: keep it until the owner has spilt a few. It is `WAIT_MS` in `src/spill.ts`.
- **The owner's call: a cup that refills itself.** After the wait the cup stands up and fills by itself, so it is always ready, like the coals. Recommendation: keep it. The other choice, a cup that lies until it is pressed, leaves a control on the desk that does nothing until it is reset.
- Tea or coffee. Step 9 chose herb tea and says why. If the owner wants coffee after all, it is a darker `TEA` colour in `tools/placeholder-art/props.js` and in `src/stain.ts`, and the word in five sentences.
- A stain that stays. The tea fades with the wet sheet. A faint ring left on the desk where the cup stood, or a page that keeps a pale mark, would be more of a memory and would dim the parchment. Recommendation: leave it clean.
