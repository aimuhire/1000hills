# Hill Counter

**How many hills does a country really have?** Rwanda is famously *“the Land of a Thousand Hills”* (*Pays des Mille Collines*). This app takes the nickname literally: it finds every summit in satellite elevation data, ranks them by how much they stand out, and shows exactly where you’d have to draw the line to get 1,000. Then it does the same for any other country.

**Live:** [hills.aimuhire.com](https://hills.aimuhire.com) · made by [@aimateur](https://www.instagram.com/aimateur/)

## Features

- **3D terrain map** of any country, with its border and every counted hill.
- **Your own definition of a hill:** the top N summits, or every summit above a minimum prominence; rank by prominence or height; optional mountain cutoff, minimum elevation, and shared border summits.
- **Reality check** against published facts (highest and lowest point, hill-themed nicknames) from Wikidata.
- **Cinematic mode:** a scripted, generated-from-the-data flyover with titles, music and a counter; skippable intro, pause/restart, and shareable links (`?c=RWA&n=1000&play=1`).
- **Hill names** from OpenStreetMap and Wikidata, matched to summits by position and elevation.
- **Live location**, with a prompt to switch when you’re in a different country.
- **Dark mode** (automatic in the evening, or toggle it), and a mobile bottom-sheet layout.

## How hills are counted

1. Download elevation tiles covering the country (plus a margin for shared border summits).
2. Repair single-cell spikes in the data, then rasterize the country border as a mask.
3. Compute every summit’s **prominence**: how far you’d have to descend from the top before you could climb anything higher. This is done with a union-find sweep from the highest cells down.
4. Rank summits and apply the chosen definition. In “top N” mode the bar is simply the prominence of the Nth summit.

The result depends on the grid resolution (the **Fast / Detailed / Max detail** setting): finer grids reveal more small summits, so the same count needs a different bar. Everything runs in your browser, in a web worker.

## Data sources

| What | Source |
| --- | --- |
| Elevation | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (SRTM, GMTED, ETOPO1), Terrarium encoding |
| Borders | [geoBoundaries](https://www.geoboundaries.org/) (gbOpen ADM0) |
| Base map, summit names | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (tiles, Overpass API, Nominatim) |
| Names and facts | [Wikidata](https://www.wikidata.org/) |

Rwanda’s names and facts are bundled in [src/data/snapshots/RWA.json](src/data/snapshots/RWA.json) so its cinematic works even when the live lookups are slow.

## Development

Requires Node.js 24+ (scripts run TypeScript directly).

```sh
npm install
npm run dev        # local dev server
npm test           # unit tests (Vitest)
npm run build      # type-check and production build into dist/
```

Other scripts:

- `npm run snapshot -- RWA` refreshes a bundled name/fact snapshot for a country.
- `npm run promo` renders a vertical promo video to `promo/out/hills-promo.mp4` (needs Google Chrome and ffmpeg; add `-- --fps 12` for a quick draft or `-- --countries KEN,BDI` to change the montage).

## Project layout

| Path | Purpose |
| --- | --- |
| [src/main.ts](src/main.ts) | App wiring: map, controls, analysis, popups, sharing |
| [src/hills.worker.ts](src/hills.worker.ts) | Tile download, masking and summit extraction (web worker) |
| [src/prominence.ts](src/prominence.ts) | Prominence via union-find |
| [src/dem.ts](src/dem.ts) | Elevation clean-up (spike repair) |
| [src/storyboard.ts](src/storyboard.ts) | Builds the cinematic’s scenes from the results |
| [src/cinematic.ts](src/cinematic.ts) | Plays the cinematic: camera, titles, counter, controls |
| [src/soundtrack.ts](src/soundtrack.ts) | Procedural Web Audio score |
| [src/names.ts](src/names.ts), [src/facts.ts](src/facts.ts) | OpenStreetMap / Wikidata lookups |
| [src/locate.ts](src/locate.ts), [src/theme.ts](src/theme.ts) | Live location and dark mode map controls |
| [scripts/](scripts) | Snapshot and promo video tooling |

## Deployment

Pushes to `main` run [.github/workflows/deploy.yml](.github/workflows/deploy.yml): install, test, build, then deploy `dist/` to Cloudflare Workers (static assets) with Wrangler, configured in [wrangler.jsonc](wrangler.jsonc). It needs the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets.
