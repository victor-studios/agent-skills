# site-film shot list reference

A shot list is one JSON object. `url` and `steps` are required; everything else has a default.
Paths in the shot list (`music`) are resolved relative to the shot list file. `out` is resolved
relative to the current directory.

## Top-level keys

| Key | Type | Default | Notes |
| --- | --- | --- | --- |
| `url` | string | required | First page. `base` + `start` also work, for older shot lists. |
| `steps` | array | required | Run in order; see below. |
| `out` | string | `site-film.mp4` | Output MP4. The upload copy and sheet are written beside it. |
| `viewport` | string or object | `desktop` | `desktop` = 1440x900 at 1x. `mobile` = 390x844 at 2x with touch and a mobile user agent. `"1280x720"` = custom at 1x. Object form: `{ "width": 1080, "height": 1350, "scale": 1, "mobile": false }`. |
| `fps` | number | 30 | Output frame rate. Frames are captured as the page paints, then resampled. |
| `targetSeconds` | number | none | Speed the whole film so it lasts about this long. |
| `speed` | number | 1 | Fixed speed factor (2 = twice as fast). Ignored when `targetSeconds` is set. |
| `crf` | number | 19 | x264 quality for the main file. 17 to 23 is sensible. |
| `hide` | string | none | CSS selector list hidden with `display:none!important` on every page. |
| `cursor` | boolean | true on desktop | Draws an arrow cursor that follows the mouse. Headless browsers have no visible cursor otherwise. |
| `colorScheme` | `light` or `dark` | `light` | Emulated `prefers-color-scheme`. |
| `locale` | string | browser default | For example `en-GB`. |
| `userAgent` | string | Chromium default | Override the user agent. |
| `music` | string | none | Audio file the user supplies. Looped if shorter than the film, 0.6 s fade in, 1.5 s fade out, AAC 192 kbit/s. |
| `musicVolume` | number | 1 | Volume multiplier, for example 0.6. |
| `trimBlank` | boolean | true | Removes blank stretches (see below). |
| `blankThreshold` | number | 4 | Grey-level standard deviation under which a frame counts as blank. |
| `minBlankSeconds` | number | 0.5 | Shorter blank blips are kept. |
| `upload` | false or object | `{}` | `maxSeconds` (30), `width` (1280 landscape, 720 portrait), `bitrate` (`1200k`), `maxrate` (`1600k`). |
| `sheet` | boolean | false | Also write `<name>.sheet.jpg`, a 4x3 grid of frames. |

## Steps

Durations are in milliseconds. `nth` picks the nth match (0-based) when a selector matches several elements.

### wait
`{ "wait": 1000 }`: hold still. Animations on the page keep playing and are recorded.

### scroll
`{ "scroll": 800, "ms": 2400 }`: eased scroll by a number of pixels (negative goes up).
`{ "scroll": "bottom" }` / `{ "scroll": "top" }`: to the end. Without `ms`, about 1.3 ms per pixel of
remaining distance, minimum 700 ms. Scrolling sets `scrollTop` on the document scroller each animation
frame, so sites with smooth-scroll libraries that hijack the wheel may ignore it. If the film shows
no movement, try `{ "key": "PageDown" }` steps instead.

### scrollTo
`{ "scrollTo": "#pricing", "offset": 90, "ms": 2000 }`: scroll so the element's top is `offset` px
below the viewport top (room for a sticky header).

### move
`{ "move": [720, 450], "ms": 800 }`: glide the cursor to viewport coordinates (no-op on mobile).

### hover
`{ "hover": ".card", "nth": 2, "ms": 700, "hold": 600, "at": [0.5, 0.5] }`: brings the element into
view if it is near an edge, glides to the point `at` (fractions of its box) and rests for `hold`.

### click
`{ "click": "text=Pricing", "ms": 650, "after": 1200 }`: glides, presses and releases, then waits
`after`. On mobile it taps. If the click opens a new page, the load is recorded as is; use `goto` instead
when you want a clean cut.

### drag
`{ "drag": ".slider-handle", "by": [300, 0], "ms": 900, "hold": 250 }`: press on the element,
move by `[dx, dy]`, release.

### key
`{ "key": "ArrowRight", "after": 500 }`: any Playwright key name (`Escape`, `PageDown`, `Tab`).

### goto
`{ "goto": "/about", "ms": 300 }`: navigate. Relative paths resolve against the current page;
full URLs also work. Recording pauses during the load and resumes once fonts and visible images
are ready, so the film shows a straight cut. `ms` is an extra hold after the cut.

### theme
`{ "theme": "dark", "storageKey": "theme", "storageValue": "dark", "ms": 600 }`: sets
`prefers-color-scheme`, optionally writes a localStorage key, then reloads off camera. If the site
has a visible toggle, a `click` on it looks better.

### record
`{ "record": false }` pauses capture; `{ "record": true }` resumes it. If the very first step is
`{ "record": false }`, nothing is captured until a later `{ "record": true }`.

## Recipes

**Cookie banner.** Prefer `hide` with the banner's selector. If the banner blocks scrolling until
accepted, click it off camera:
```json
{ "record": false }, { "click": "button:has-text('Accept')", "after": 500 }, { "record": true }
```
Only accept a banner when the user is fine with that for a throwaway browser session; it is never
stored anywhere.

**Local development server.** `"url": "http://localhost:3000"` works; start the server first.

**Carousel.** `{ "click": ".carousel .next", "after": 1200 }` two or three times, or `drag` the track.

**Desktop and mobile from one file.** Keep selectors that exist on both, then run once with
`--viewport desktop` and once with `--viewport mobile`.

**Square or vertical social video.** `"viewport": "1080x1080"` or `{ "width": 540, "height": 960, "scale": 2 }`.

**A 60 s tour of a long page.**
```json
[
  { "wait": 1500 }, { "move": [400, 500], "ms": 900 }, { "move": [900, 480], "ms": 1100 },
  { "scroll": 650, "ms": 2400 }, { "wait": 700 }, { "hover": "a[href^='/']", "nth": 3, "hold": 700 },
  { "scroll": 800, "ms": 2600 }, { "wait": 700 },
  { "scroll": 900, "ms": 2600 }, { "wait": 800 },
  { "goto": "/features" }, { "wait": 900 }, { "scroll": 700, "ms": 2400 }, { "wait": 700 },
  { "goto": "/" }, { "wait": 1200 }
]
```
with `"targetSeconds": 60` at the top level.

## How it works

1. Chromium (via Playwright) opens the page at the chosen viewport; an init script adds the cursor
   and hides `hide` selectors on every page.
2. The Chrome DevTools screencast sends a JPEG each time the page paints, with a timestamp.
   Timestamps give each frame its real on-screen duration, so smooth scrolling stays smooth.
3. ffmpeg's concat demuxer turns the timed frames into a constant-frame-rate H.264 MP4.
4. Blank detection samples 4 frames a second at 32x18 grey; runs of near-uniform frames are cut out.
5. Music, if given, is laid under the video; then the upload copy and contact sheet are made.
