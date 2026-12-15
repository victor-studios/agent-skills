---
name: site-film
description: Records a smooth scroll-through tour video (MP4) of any live website from a short JSON shot list, with real scrolling, cursor moves, hovers, clicks and page changes in a headless browser. Use when the user wants a site tour, product demo, screen recording, launch video, portfolio or template preview, or a scroll video of a web page, on desktop or mobile. Optional user-supplied music, blank-frame trimming and a small upload copy.
license: MIT
compatibility: Needs Node.js 18+, the playwright npm package with Chromium (npx playwright install chromium), ffmpeg and ffprobe on PATH, and network access to the site.
metadata:
  author: Victor Studios
  version: "1.0.0"
---

# site-film

Turn a live URL into a polished scroll-through video. You write a small JSON shot list (where to start, what to scroll, hover, click or open), and `scripts/site-film.mjs` drives a real Chromium, captures every painted frame, and encodes a constant-frame-rate H.264 MP4 with ffmpeg.

Outputs, next to `--out`:

- `<name>.mp4`: the full film, at the viewport size times the device scale (desktop 1440x900, mobile 780x1688).
- `<name>-upload.mp4`: a short, light copy for upload (first 30 s by default, max 1280 px wide, about 1.2 Mbit/s, fades out when cut).
- `<name>.sheet.jpg` (with `--sheet`): a 4x3 contact sheet of frames for checking the result.

## When to use it

- The user wants a video of a website: a tour, demo, launch clip, portfolio reel, template preview or before/after recording.
- The site is reachable by URL (production, staging or `http://localhost:3000`).

Don't use it for native apps or for sites that need a login the user hasn't set up. The browser starts with no cookies. Don't use it to get around paywalls or bot checks.

## Setup (once)

Run these from the skill folder (the folder holding this file):

```bash
npm install --prefix scripts            # installs playwright next to the script
npx --prefix scripts playwright install chromium
ffmpeg -version && ffprobe -version     # both required; the script checks and stops with an install hint
```

If `playwright` is already installed in the user's project, the script finds it from the current directory too.

## Workflow

1. **Look at the site first.** Open the URL (fetch it or take a screenshot) and note the page height, the main sections, 2 or 3 internal links worth showing, and any cookie banner or chat widget to hide.
2. **Write the shot list** to a JSON file (see below). Start with `assets/example-shotlist.json`.
3. **Record:**
   ```bash
   node scripts/site-film.mjs shotlist.json --out out/site-tour.mp4 --sheet
   ```
   The script prints a JSON summary: duration, size, resolution, frames, trimmed blank spans and output paths. Lines starting `skip` mean a selector wasn't found; fix them or remove the step.
4. **Check the result** (always, see "Checking the result").
5. Adjust timings or selectors and run again. A run takes about as long as the shot list plus 10 to 30 s of encoding.

## Shot list format

```json
{
  "url": "https://example.com/",
  "viewport": "desktop",
  "fps": 30,
  "targetSeconds": 45,
  "hide": "#cookie-banner, .intercom-launcher",
  "music": "my-track.mp3",
  "steps": [
    { "wait": 1200 },
    { "move": [720, 450], "ms": 800 },
    { "scroll": 700, "ms": 2400 },
    { "hover": "nav a", "nth": 1, "hold": 700 },
    { "scroll": "bottom", "ms": 6000 },
    { "goto": "/pricing" },
    { "scroll": 800, "ms": 2600 },
    { "click": "button:has-text('Yearly')", "after": 1200 },
    { "scroll": "top", "ms": 2000 },
    { "wait": 800 }
  ]
}
```

Top-level keys (only `url` and `steps` are required):

| Key | Default | Meaning |
| --- | --- | --- |
| `url` | none | Page to open first. Relative `goto` paths resolve against the current page. |
| `viewport` | `desktop` | `desktop` (1440x900), `mobile` (390x844 at 2x, touch, mobile UA) or `"WIDTHxHEIGHT"`. |
| `fps` | `30` | Output frame rate. 60 gives smoother scrolling and bigger files. |
| `targetSeconds` | none | Speed the whole recording up or down to about this length. |
| `speed` | `1` | Fixed playback speed, used when `targetSeconds` is not set. |
| `hide` | none | CSS selectors to hide (cookie banners, chat bubbles, dev badges). |
| `cursor` | on for desktop | Draw an arrow cursor that follows the mouse. |
| `colorScheme` | `light` | `light` or `dark`, for `prefers-color-scheme`. |
| `music` | none | Path to an audio file **the user supplies** (relative to the shot list). It loops if short, fades in and out, and is cut to the video length. `musicVolume` (default 1) scales it. |
| `trimBlank` | `true` | Cut stretches where the frame is blank or one flat colour (loading screens, white flashes). Tune with `blankThreshold` (default 4) and `minBlankSeconds` (default 0.5). |
| `upload` | on | `false` to skip it, or `{ "maxSeconds": 30, "width": 1280, "bitrate": "1200k" }`. |
| `crf` | `19` | x264 quality for the main file (lower is better and bigger). |
| `out`, `locale`, `userAgent` | | Output path, browser locale, custom user agent. |

Steps run in order. Each is one object:

| Step | Does |
| --- | --- |
| `{ "wait": ms }` | Hold still. |
| `{ "scroll": px \| "bottom" \| "top", "ms": n }` | Eased scroll by pixels (negative scrolls up) or to the end. Without `ms`, the speed is about 1.3 ms per pixel. |
| `{ "scrollTo": "css", "offset": 90, "ms": n }` | Scroll until the element's top sits `offset` px below the top of the viewport. |
| `{ "move": [x, y], "ms": n }` | Glide the cursor to viewport coordinates. |
| `{ "hover": "css", "nth": 0, "hold": 500, "at": [0.5, 0.5] }` | Glide to an element (scrolls it into view if needed) and rest on it. |
| `{ "click": "css", "nth": 0, "after": 900 }` | Glide, click (tap on mobile), then wait `after` ms. |
| `{ "drag": "css", "by": [dx, dy], "ms": 900 }` | Press on an element and drag it (sliders, carousels). |
| `{ "key": "ArrowRight", "after": 500 }` | Press a key. |
| `{ "goto": "/path" }` | Open another page. Recording pauses while it loads, so the film cuts straight to the loaded page. |
| `{ "theme": "dark", "storageKey": "theme" }` | Switch colour scheme (and optionally a localStorage key), then reload. |
| `{ "record": false }` / `{ "record": true }` | Pause or resume recording, for example to set something up off camera. |

Selectors are Playwright selectors, so `text=Pricing`, `a:has-text('Docs')` and `[aria-label='Menu']` work. A step whose element isn't visible within 4 s is skipped with a `skip` line, and the film carries on.

The full reference, with pacing advice and recipes (cookie banners, carousels, dark mode, localhost), is in [references/shot-list.md](references/shot-list.md).

### Pacing that looks good

- Open on the hero: `wait` 1000 to 1500 ms, then a slow cursor `move`.
- Scroll in chunks of 600 to 900 px over 2000 to 2600 ms, with a 500 to 800 ms `wait` between chunks so viewers can read. One huge `scroll: "bottom"` feels rushed on long pages.
- Hover 1 or 2 interactive things per section (buttons, cards, menu items).
- Show at most 3 or 4 pages. Finish back on the hero or on a strong section, with a final `wait`.
- For social clips set `targetSeconds` (15 to 60). For a full tour leave speed at 1.

## Command-line options

```
node scripts/site-film.mjs <shotlist.json> [--out file.mp4] [--viewport desktop|mobile|WxH]
  [--fps n] [--seconds n] [--music file] [--no-trim] [--no-upload] [--upload-seconds n] [--sheet] [--headed]
```

Flags override the same keys in the shot list, so one shot list can make both a desktop and a mobile film:

```bash
node scripts/site-film.mjs tour.json --out out/tour-desktop.mp4
node scripts/site-film.mjs tour.json --out out/tour-mobile.mp4 --viewport mobile
```

On mobile, `move` and `hover` don't draw a cursor and `click` becomes a tap. Pick selectors that are visible on small screens; desktop nav links are often hidden behind a menu button there.

## Checking the result

Never hand over a film without looking at it. Do all of these:

1. **Read the summary JSON.** `seconds` should be close to what you planned (or to `targetSeconds`). Look for `skip` or `failed` lines. Many `trimmedBlank` spans mean the site shows loading screens; consider longer waits after `goto`.
2. **Probe the file:**
   ```bash
   ffprobe -v error -show_entries stream=codec_type,width,height:format=duration -of compact out/site-tour.mp4
   ```
3. **Look at frames.** Use `--sheet` and open `<name>.sheet.jpg` with your image viewer or file-reading tool, or extract single frames at moments that matter:
   ```bash
   ffmpeg -v error -ss 2 -i out/site-tour.mp4 -frames:v 1 out/check-2s.jpg
   ffmpeg -v error -i out/site-tour.mp4 -vf "fps=1/5,scale=640:-2" out/check-%02d.jpg   # one every 5 s
   ```
   Check each image for: blank or half-loaded pages, cookie banners or popups covering content, the cursor sitting on nothing, a missing page you meant to show, and text cut off at the edges on mobile.
4. Fix the shot list (add `hide` selectors, lengthen waits, change selectors) and record again.

Report to the user: output paths, duration, resolution, file sizes, and what you checked.

## Troubleshooting

- `ffmpeg is required`: install ffmpeg (macOS `brew install ffmpeg`, Debian/Ubuntu `sudo apt install ffmpeg`, Windows `winget install ffmpeg`).
- `the "playwright" package was not found` or `could not start Chromium`: run the two setup commands above.
- Lazy images appear late: add a `wait` after scrolling, or scroll more slowly. The script already waits for fonts and visible images after each page load.
- Animations replay on every load: that's the site. Put `{ "record": false }` before a step and `{ "record": true }` after it to keep setup off camera.
- Site blocks headless browsers or needs a login: tell the user. Don't try to bypass bot protection.
- Film is choppy: heavy pages paint fewer frames. Try `--fps 30`, a smaller viewport, or slower scrolls.

## Smoke test

`sh scripts/smoke-test.sh [out-dir]` records https://example.com for about 3 s, checks length and size, and writes a frame (`frame-1.5s.jpg`) and a contact sheet to look at.
