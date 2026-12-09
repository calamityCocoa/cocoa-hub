# Cocoa's Switch 2 Hub

A site for Mario Kart World on homebrew Switch 2 consoles:

- **Online now:** a live 24-place starting grid filled from the Raiders community server (Reservoir / Droplet), with join steps for the console.
- **Droplet console flow:** project status and latest changes from GitLab.
- **Cocoa Checked mods:** CalamityCocoa's seal of approval. A mod gets it only when all ten points pass on a real Switch 2: it uses an extra slot, looks part of the game, has an official-style title, voice lines, a correct minimap icon, a results icon and name, the right sort order, works on hardware, and has minimal clipping. Downloads come straight from each author's GameBanana page, under their license.
- **Patcher (`/patcher`):** pick a catalogue mod, add the file downloaded from GameBanana, and choose your own game package (`.nup`). The patcher applies Cocoa's recipe for that mod: names set one entry at a time on the game's own text, size-table entries raised against the original files, folders laid out for nx2-flow. Game files are read from the player's copy, a few at a time, so the site hosts none. Any other mod works too: zip, 7z, rar or a folder, several merged into one set. It runs entirely in the browser.

## Layout

| Path | What it is |
|---|---|
| `public/` | The site: static pages, styles, scripts, fonts, vendored libraries |
| `public/data/catalog.json` | The mods, their Cocoa Check results, licenses and download links |
| `public/js/patcher-core.js` | Patcher logic with no DOM, so it also runs in Node |
| `public/js/game-core.js` | Reads the player's `.nup` game package by byte ranges; edits names in `MsgMain.msarc` |
| `api/servers.js`, `api/droplet.js` | Vercel functions: server stats and GitLab info, cached at the edge |
| `data/servers.json`, `data/projects.json` | Which servers and projects the functions read |
| `local/hub.py` | The same site on your own computer, plus the mod manager (FTP to your console) |

## Run it on your computer

```sh
python3 local/hub.py            # http://127.0.0.1:8080/
```

With a mod library (`MKW_MODS`, default `~/MKW-Mods`, the folder with `mkwmods.py`), the page also shows the mod manager, and you can tick Cocoa Check points; they're saved to `public/data/catalog.json`. The manager only answers on `127.0.0.1`.

## Deploy

It's a static site with two Node functions; `vercel.json` sets the output folder and a strict Content-Security-Policy. Push to GitHub and import the repo in Vercel, or run `vercel --prod`.

## Credits and licenses

- Code: MIT, see `LICENSE`.
- [libarchive.js](https://github.com/nika-begiashvili/libarchivejs) (MIT), [fflate](https://github.com/101arrowz/fflate) (MIT), [fzstd](https://github.com/101arrowz/fzstd) (MIT): license files next to them in `public/vendor/`.
- [Archivo](https://github.com/Omnibus-Type/Archivo) font: SIL Open Font License, `public/fonts/OFL.txt`.
- Mods belong to their authors and aren't hosted here. Mario Kart World is Nintendo's.
