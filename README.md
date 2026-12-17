# Downtown St. Louis — 3D browser prototype

A free, single-player 3D prototype of downtown St. Louis that mixes GTA-style driving with COD-style first-person shooting. Runs as static files on GitHub Pages.

- Map data: © OpenStreetMap contributors (ODbL), downloaded once from the Overpass API and baked into `data/stl-downtown.json`. The live site makes no live map requests.
- 3D: Three.js r170 (MIT), vendored in `vendor/three.module.js`.
- Sounds are synthesized with the Web Audio API.

## Run locally

```
python3 -m http.server 8000
```
Then open http://localhost:8000/.

## Rebuild the map data

Save an Overpass JSON export as `data/osm-raw.json`, then run `python3 tools/build_data.py`.
