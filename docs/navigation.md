# Offline navigation 🚧

Search, routes and turn-by-turn without internet, by car and on foot, in every driving mode. In progress on branch `claude/project-thread-6dnku8`; nothing here is on `main` or tried on a phone.

## Left to do

See the bottom of this file; update it at every commit, so that work can resume from here.

## Parts

| Path | What |
|---|---|
| `tools/nav/`, `.github/workflows/nav-data.yml` | builds `romania-nav.tar` (routing graph + places + marked trails, OpenStreetMap) and publishes it monthly in release `nav-ro-v1` |
| `modules/offline-nav/` | native engine: Valhalla through [valhalla-mobile](https://github.com/Rallista/valhalla-mobile) 0.6.6 (MIT), JSON in, JSON out. On iPhone the library is downloaded at `pod install`, with a fixed checksum |
| `src/lib/nav/core.ts` | calculations, checked in Node: reading answers, recommendation, prompts, search, places over the camera |
| `src/lib/nav/` | the rest: data file, engine, state, voice |
| `src/components/nav/` | search, route choice, places over the camera |

The graph is built with pyvalhalla 3.9.3 and read by Valhalla 3.9.2. Keep both on the same minor version.

## The file

A tar that Valhalla maps directly: `index.bin`, the tiles, then `places.tsv` and `trails.tsv`. `romania-nav.json` gives the version, the size and `[offset, length]` of the two texts.
