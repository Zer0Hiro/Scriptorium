# Scriptorium: a medieval email app

## Concept

An email client presented as a game-like scene. The user sits at a medieval writing desk lit by an oil lamp and writes emails with a quill on old parchment. When mail arrives, someone knocks on the door and the letter is delivered.

Positioning: a slow, focused email ritual, not a full Gmail replacement. Every animation must be skippable and must never block input.

## Design decisions

- **Name:** Scriptorium (owner's decision). Use it in every user-facing string.
- **Real 3D** (owner's requirement). The desk and everything on it are 3D models under one real light, so the depth of the table is felt: perspective, cast shadows, light falloff, parallax.
- **Platform:** desktop first. The ritual needs a physical keyboard, a soft keyboard would cover half the desk, and the shell is desktop-only. No mobile work until the desktop app is done.
- **View:** close-up of the desk (lamp, inkwell, quill, parchment). Not a full room. The door stays off-screen.
- **Art style:** warm and painterly, one light source (the lamp), deep shadows, orange/red palette. Not pixel art, not photoreal: hand-painted textures on simple forms. The owner has a mood reference image; do not copy it, original assets only.
- **No hands or character.** The quill moves on its own.
- **Parchment is the brightest area.** Dark brown ink, handwriting font, large size. Readability beats mood.
- **Incoming mail:** knock sound plus a light or shadow change, then the letter slides onto the desk.
- **Batched delivery:** a courier arrives a few times a day rather than on every email.
- **Sender types:** important contacts get a distinct messenger; newsletters arrive as leaflets under the door.
- **Objects replace menus:** wax seal = send, chest = archive, fireplace = delete, candle = focus timer.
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
- **Depth comes from:** perspective, real cast shadows that sway with the flame, light falloff across the desk, gaps between the desk boards, the lifted parchment edge, and parallax.

## Lighting

- One `PointLight` at the lamp's `light` anchor, with shadows: colour `#ffc387`, intensity 1.7, `decay` 1, no distance limit. Decay 1 rather than the physical 2 because the far side of the parchment must stay readable.
- Shadows: `PCFSoftShadowMap`, map size 1024, near 0.01, far 3, `bias` -0.0015, `normalBias` 0.0015, `radius` 3. Every mesh casts and receives, except the flame.
- Fill: `HemisphereLight(#ffc890, #2a1408, 0.22)`, so shadows keep detail. Environment: `RoomEnvironment` through `PMREMGenerator`, `environmentIntensity` 0.1; without it the bronze renders black.
- Tone mapping `ACESFilmicToneMapping`, exposure 1. Page background and clear colour `#050302`.
- Flame: its material is unlit; set `toneMapped = false`. Around it, an additive `Sprite` with `public/textures/lamp-glow.png`, 0.34 m across, opacity 0.6, `depthWrite: false`, `toneMapped: false`.
- Flicker: every 60 to 140 ms pick a new level in 0.8..1 and ease toward it. Drive light intensity, glow opacity and flame scale (about 6% in Y) from it, and move the light up to 1.5 mm from its anchor so the shadows sway.
- These numbers were tuned by eye in the preview render and are the starting point, not a contract.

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
- **Naming:** root node = object name. Meshes `<object>_<part>`, materials `<object>_<material>`, anchors as plain lowercase names. All snake_case.
- **Budget per asset:** see "Performance budget".
- **Placeholders (now):** built procedurally by `tools/placeholder-art/models.js` (three.js geometry, canvas-painted textures, seeded, original). `npm run art` rebuilds them and re-renders `tools/placeholder-art/preview.png`. It needs `chromium` on PATH (or `CHROMIUM=/path`).
- **Final art (later):** modelled in Blender, exported under the same file names with the same origin, axes, anchor names and rough size. Then replacing the file is the whole swap. Blender sources go in `art-src/`, outside `public/`. When the final files land, delete `tools/placeholder-art/`.

### Assets

| File | Size (m) | Origin (pivot) | Contents |
|---|---|---|---|
| `public/models/desk.glb` | top spans x -0.85..0.85, z -0.38..0.47; 0.05 thick | on the top surface, under the parchment centre | Five boards (`desk_board_1`..`5`) with 3 mm gaps and slightly uneven heights. Base colour and normal maps, 2048x1024. |
| `public/models/parchment.glb` | 0.34 x 0.44 sheet, top edge toward -Z | centre of the sheet, on the desk | `parchment_sheet`: flat in the middle, worn edges that lift 2 to 5 mm, one far corner curled. Base colour map. Double-sided. Anchor `text_area`. |
| `public/models/lamp.glb` | foot radius 0.058, 0.168 to the wick tip | centre of the foot, on the desk | Bronze stand lamp: `lamp_body`, `lamp_handle`, `lamp_wick_holder`, `lamp_oil`, `lamp_wick`. Child mesh `flame`. Anchor `light`. |
| `public/models/inkwell.glb` | radius 0.042, 0.0635 tall | centre of the base, on the desk | Hollow glazed pot `inkwell_pot` (mouth 0.032 across inside), `inkwell_ink` surface. Anchor `dip`. |
| `public/models/quill.glb` | 0.30 long | **the nib tip** | Shaft runs up +Y. The vane lies in the XY plane, broad side toward +X, faces along +Z and -Z. `quill_shaft`, `quill_nib`, `quill_vane` (double-sided). |
| `public/textures/lamp-glow.png` | 256x256 px | n/a | Radial falloff with alpha, for the additive sprite around the flame. |

Anchors (positions in the object's own space):

| Anchor | In | Position | Meaning |
|---|---|---|---|
| `text_area` | parchment | (0, 0.0008, 0) | Centre of the text plane. Local +X = reading right, +Y = top of the page, +Z = up off the page. `userData` (glTF `extras`): `width` 0.27, `height` 0.36. |
| `flame` | lamp | (0, 0.168, 0) | The flame mesh; its pivot is its base, on the wick tip. Scale it from there. |
| `light` | lamp | (0, 0.19, 0) | Where the point light and the glow sprite go. |
| `dip` | inkwell | (0, 0.04, 0) | Centre of the ink surface: where the nib goes to take ink and where the quill rests. |

### Scene layout

World position of each object's origin. No rotation, no scale.

| Object | Position |
|---|---|
| desk | (0, 0, 0) |
| parchment | (0, 0, 0) |
| lamp | (-0.33, 0, -0.06) |
| inkwell | (0.26, 0, -0.04) |
| quill | moves: nib on the caret, or at the inkwell's `dip` |

The lamp's oil cup is small and sits low under the flame on purpose: a wider or higher cup throws its shadow across the parchment.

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

- Whole scene under 60k triangles and 40 draw calls in the main pass. The placeholders use 17k triangles and 18 draw calls.
- One shadow-casting light. Its cube shadow map costs six more passes over the scene, which is why the scene stays small. Map size 1024; drop to 512 if frame time slips.
- No post-processing passes: no depth of field, bloom or SSAO. Glow is a sprite.
- Textures at most 2048 px on a side, under 64 MB on the GPU in total. Per asset: desk and parchment up to 2048, props up to 1024.
- Pixel ratio capped: `renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))`.
- Render loop on `requestAnimationFrame`; stop it while the window is hidden.
- Check frame time with `renderer.info` and the DevTools performance panel on the real GPU before adding anything.

## Step 1 spec (feel prototype)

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
2. Desk scene with clickable objects.
3. Read the inbox over IMAP, shown as letters. Electron shell added here. In two parts:
   - 3a. Accounts that sign in with a password or app password: Gmail (app password), iCloud, Fastmail, Yahoo, Proton Bridge, any IMAP server. Includes the setup sheet, autodiscovery and `safeStorage`. Needs nothing registered, so the owner can use it at once.
   - 3b. OAuth: Microsoft first (Outlook cannot connect any other way), then Google with the same code.
4. Write and send over SMTP with the wax seal, for every account type from step 3.
5. Knock and delivery on new mail (IMAP IDLE), including token refresh on long-lived connections.
6. Batching, sender types, chest, fireplace, candle timer.

## Open decisions

- Source of the final art. Recommendation only, because it is a budget call for the owner: commission one 3D artist for the whole desk once step 2 has fixed the layout, so every model and texture comes from one hand, briefed with the "Asset pipeline" rules and the asset and anchor tables above. Until then the procedural placeholders stand in.
- Microsoft app registration. Needed for step 3b. Registering an app in Microsoft Entra is free and takes a Microsoft account; register it for "any organisation and personal accounts", as a public client with the redirect `http://localhost`. Recommendation: the owner registers it under an account they will keep, since the client ID ships in the app.
- Microsoft publisher verification. Without it the consent screen says "unverified", and many work tenants block their users from consenting to such apps. It needs a Microsoft partner account for a verified business. Recommendation: skip it until Microsoft 365 work accounts matter; tell those users to ask their admin for approval.
- Google OAuth verification. `https://mail.google.com/` is a restricted scope. An unverified app is limited to test users the owner lists by hand, with sign-ins that expire after a week (from memory, not rechecked). Public use needs Google's restricted-scope verification: a privacy policy, a home page on a verified domain, a demo video, and a yearly re-verification. Google's text ties the paid CASA security assessment to apps that send mail data to or through a server; Scriptorium keeps everything on the user's machine, so it may be exempt, but Google does not say so outright and no fee is published. Recommendation: for personal use and a small beta, use app passwords and the test-user mode; start verification only when going public, and get Google's written answer on CASA before paying an assessor.
- Yahoo OAuth. It needs a signed commercial agreement with Yahoo. Recommendation: do not pursue; app passwords work.
