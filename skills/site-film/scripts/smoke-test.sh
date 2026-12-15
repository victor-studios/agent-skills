#!/bin/sh
# Smoke test: record https://example.com for about 3 seconds, then check the video and pull one frame to look at.
# usage: sh smoke-test.sh [output-dir]     (default: a temporary folder)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$(mktemp -d "${TMPDIR:-/tmp}/site-film-smoke.XXXXXX")}
mkdir -p "$OUT"

cat > "$OUT/shotlist.json" <<'JSON'
{
  "url": "https://example.com",
  "viewport": "desktop",
  "fps": 30,
  "targetSeconds": 3,
  "steps": [
    { "wait": 800 },
    { "move": [500, 300], "ms": 600 },
    { "hover": "a", "ms": 500, "hold": 400 },
    { "scroll": 300, "ms": 700 },
    { "wait": 500 }
  ]
}
JSON

node "$HERE/site-film.mjs" "$OUT/shotlist.json" --out "$OUT/example.mp4" --sheet

DUR=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/example.mp4")
SIZE=$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$OUT/example.mp4")
ffmpeg -nostdin -y -loglevel error -ss 1.5 -i "$OUT/example.mp4" -frames:v 1 "$OUT/frame-1.5s.jpg"

# Pass if the video is 2-4.5 s long, 1440x900, and the frame is not blank.
node -e '
const d = Number(process.argv[1]), s = process.argv[2];
if (!(d >= 2 && d <= 4.5)) { console.error("FAIL duration " + d); process.exit(1); }
if (s !== "1440x900") { console.error("FAIL size " + s); process.exit(1); }
console.log("PASS duration " + d.toFixed(2) + "s, size " + s);
' "$DUR" "$SIZE"
test -s "$OUT/frame-1.5s.jpg"
test -s "$OUT/example-upload.mp4"
echo "frame: $OUT/frame-1.5s.jpg"
echo "sheet: $OUT/example.sheet.jpg"
