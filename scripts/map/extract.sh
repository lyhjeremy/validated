#!/bin/sh
# Rebuilds the county map file and fetches its fonts and icons. Needs the pmtiles tool (github.com/protomaps/go-pmtiles).
# Usage: scripts/map/extract.sh YYYYMMDD path/to/pmtiles
set -eu
cd "$(dirname "$0")/../.."
out=app/public/map
mkdir -p "$out/sprites"
"$2" extract "https://build.protomaps.com/$1.pmtiles" "$out/la.pmtiles" --region=scripts/map/la-county.geojson --maxzoom=14
assets=https://protomaps.github.io/basemaps-assets
for font in "Noto Sans Regular" "Noto Sans Medium" "Noto Sans Italic"; do
  mkdir -p "$out/fonts/$font"
  for range in 0-255 256-511 8192-8447; do
    curl -fsS "$assets/fonts/$(printf %s "$font" | sed 's/ /%20/g')/$range.pbf" -o "$out/fonts/$font/$range.pbf"
  done
done
for f in light.json light.png light@2x.json light@2x.png dark.json dark.png dark@2x.json dark@2x.png; do
  curl -fsS "$assets/sprites/v4/$f" -o "$out/sprites/$f"
done
