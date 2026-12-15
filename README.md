<p align="center">
  <img src="docs/inspiration.png" alt="A scribe in a dark headscarf, with rings and a pearl bracelet, writes with a quill beside an inkwell, lit by an oil lamp" width="380">
</p>

# Scriptorium

A for-fun email client that looks like a medieval writing desk. You write your mail with a quill on parchment, by the light of an oil lamp.

It is a fan project inspired by the painting above. Its artist is not credited because they are unknown.

The desk in the app is original art made to match the painting's mood: one lamp, deep shadows, warm orange and red.

![The desk: lamp, parchment, quill, letter pile, coffer, brazier, candle and seal](tools/placeholder-art/preview-active.png)

The art scripts in `tools/` render this picture. The models are procedural placeholders.

## The desk

The objects on the desk stand in for the menus.

- **Wax seal.** Sends the letter on the parchment.
- **Pile of letters.** The inbox. Click it to read.
- **Coffer.** Archives the open letter.
- **Brazier.** Burns the open letter, which moves it to the trash folder.
- **Candle.** A focus timer. The courier delivers no mail while it burns.

Mail comes with a knock at the door, in a few rounds a day. Newsletters slide under the door as leaflets.

Scriptorium talks to any IMAP and SMTP server. Gmail signs in through the browser or with an app password. Microsoft accounts do not work yet. You can type in English, Russian and Hebrew.

## Install

GitHub Actions builds the packages when a version tag is pushed and puts them on the Releases page. All packages are x64.

| System | File | Install |
| --- | --- | --- |
| Arch, Omarchy | `scriptorium-*-x86_64.pkg.tar.zst` | `sudo pacman -U ./scriptorium-*.pkg.tar.zst` |
| Debian, Ubuntu | `scriptorium_*_amd64.deb` | `sudo apt install ./scriptorium_*_amd64.deb` |
| Fedora, openSUSE | `scriptorium-*.x86_64.rpm` | `sudo dnf install ./scriptorium-*.x86_64.rpm` |
| Other Linux | `Scriptorium-*.AppImage` or `scriptorium-*.tar.gz` | `chmod +x` and run, or unpack and run `./scriptorium` |
| Windows | `Scriptorium-*-windows-x64-setup.exe` or the `.zip` | Run it. |

The AppImage needs `libfuse2`. Without it, run the AppImage with `--appimage-extract-and-run` or use a native package. The Windows files are not signed. Most testing has been on Linux.

## Develop

You need Node 26.

```
npm install
npm run dev          # the app in Electron, with hot reload
npm run dev:web      # the scene and sound in a browser, no mail
npm run build        # type-check and build
npm test             # main-process tests
npm run mail:server  # a local test inbox; it prints how to sign in
npm run dist         # pacman package, AppImage and deb, in release/
```

- A run from the source keeps its profile in `~/.config/Scriptorium-dev`. The installed app uses `~/.config/Scriptorium`. Set `SCRIPTORIUM_USER_DATA` to use another folder.
- Google sign-in needs your own OAuth client. Put `SCRIPTORIUM_GOOGLE_CLIENT_ID` and `SCRIPTORIUM_GOOGLE_CLIENT_SECRET` in `.env.local`. The installed app reads them from `google-client.env` in its profile folder.

## Layout

- `src/` holds the renderer: the three.js scene, the editor and the desk objects.
- `src/main/` holds Electron's main process: mail, accounts and files.
- `src/preload/` is the bridge to the page, and `src/shared/` holds the types both sides use.
- `public/` holds the models, textures and audio.
- `tools/` holds the dev runner, the art, audio and icon generators, and the test mail server.

`CLAUDE.md` is the full design spec.

## Licence

Scriptorium is under the MIT licence: see `LICENSE`. The painting in `docs/` is not covered by it. `tools/licenses.mjs` collects third-party licences into `build/THIRD-PARTY-LICENSES.txt` when a package is built. The scripts in `tools/` generate all of the app's art and audio. The painting belongs to its unknown artist.
