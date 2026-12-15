#!/usr/bin/env node
// site-film: record a smooth scroll-through tour video of a live website from a JSON shot list.
//
//   node site-film.mjs <shotlist.json> [options]
//
// Options (each overrides the same key in the shot list):
//   --out <file.mp4>        output path (default: ./site-film.mp4)
//   --viewport <v>          desktop | mobile | WIDTHxHEIGHT (default: desktop)
//   --fps <n>               output frame rate (default: 30)
//   --seconds <n>           speed the recording up or down to last about n seconds
//   --music <file>          your own audio file, laid under the video with fades
//   --no-trim               keep blank (white or single-colour) stretches
//   --no-upload             skip the short upload copy
//   --upload-seconds <n>    length cap for the upload copy (default: 30)
//   --sheet                 also write a contact sheet of frames (<out>.sheet.jpg)
//   --headed                show the browser while recording
//
// Requires Node 18+, the `playwright` package (npx playwright install chromium) and ffmpeg/ffprobe on PATH.
// See ../SKILL.md and ../references/shot-list.md for the shot list format.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const die = (msg) => { console.error(`site-film: ${msg}`); process.exit(1); };

// ---------- arguments ----------
const argv = process.argv.slice(2);
if (!argv.length || argv.includes('-h') || argv.includes('--help')) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 19).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(argv.length ? 0 : 1);
}
const flags = {}; const positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith('--')) { positional.push(a); continue; }
  const key = a.slice(2);
  if (['no-trim', 'no-upload', 'sheet', 'headed'].includes(key)) flags[key] = true;
  else { const v = argv[++i]; if (v === undefined) die(`missing value for ${a}`); flags[key] = v; }
}
const cfgPath = positional[0];
if (!cfgPath || !fs.existsSync(cfgPath)) die(`shot list not found: ${cfgPath}`);
let cfg;
try { cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch (e) { die(`shot list is not valid JSON: ${e.message}`); }

if (flags.out) cfg.out = flags.out;
if (flags.viewport) cfg.viewport = flags.viewport;
if (flags.fps) cfg.fps = Number(flags.fps);
if (flags.seconds) cfg.targetSeconds = Number(flags.seconds);
if (flags.music) cfg.music = flags.music;
if (flags['no-trim']) cfg.trimBlank = false;
if (flags['no-upload']) cfg.upload = false;
if (flags['upload-seconds']) cfg.upload = { ...(typeof cfg.upload === 'object' ? cfg.upload : {}), maxSeconds: Number(flags['upload-seconds']) };
if (flags.sheet) cfg.sheet = true;

const startUrl = cfg.url || (cfg.base ? new URL(cfg.start || '/', cfg.base).href : null);
if (!startUrl) die('shot list needs "url" (the page to start on)');
if (!Array.isArray(cfg.steps)) die('shot list needs a "steps" array');
const cfgDir = path.dirname(path.resolve(cfgPath));
const out = path.resolve(cfg.out || 'site-film.mp4');
const musicFile = cfg.music ? path.resolve(cfgDir, cfg.music) : null;
if (musicFile && !fs.existsSync(musicFile)) die(`music file not found: ${musicFile}`);

// ---------- viewport ----------
const VIEWPORTS = {
  desktop: { width: 1440, height: 900, scale: 1, mobile: false },
  mobile: { width: 390, height: 844, scale: 2, mobile: true },
};
let vp = cfg.viewport || 'desktop';
if (typeof vp === 'string') {
  const m = vp.match(/^(\d+)x(\d+)$/);
  vp = m ? { width: +m[1], height: +m[2] } : VIEWPORTS[vp];
  if (!vp) die(`unknown viewport "${cfg.viewport}" (use desktop, mobile or WIDTHxHEIGHT)`);
}
const W = vp.width, H = vp.height, MOBILE = !!vp.mobile;
const SCALE = vp.scale ?? (MOBILE ? 2 : 1);
const even = (n) => Math.round(n / 2) * 2;
const OW = even(W * SCALE), OH = even(H * SCALE);
const FPS = cfg.fps || 30;
const showCursor = cfg.cursor ?? !MOBILE;

// ---------- preflight ----------
for (const bin of ['ffmpeg', 'ffprobe']) {
  const r = spawnSync(bin, ['-version'], { stdio: 'ignore' });
  if (r.error || r.status !== 0) die(`${bin} is required but was not found on PATH. Install it (macOS: brew install ffmpeg, Debian/Ubuntu: sudo apt install ffmpeg, Windows: winget install ffmpeg) and try again.`);
}
let chromium;
for (const base of [path.join(HERE, 'x.js'), path.join(process.cwd(), 'x.js')]) {
  try { ({ chromium } = createRequire(base)('playwright')); break; } catch {}
}
if (!chromium) { try { ({ chromium } = await import('playwright')); } catch {} }
if (!chromium) die(`the "playwright" package was not found. Run: npm install --prefix "${HERE}" && npx --prefix "${HERE}" playwright install chromium`);

// ---------- record ----------
fs.mkdirSync(path.dirname(out), { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'site-film-'));
const cleanup = () => fs.rmSync(tmp, { recursive: true, force: true });

let browser;
try {
  browser = await chromium.launch({ headless: !flags.headed, args: ['--hide-scrollbars'] });
} catch (e) {
  cleanup();
  die(`could not start Chromium (${e.message.split('\n')[0]}). Run: npx playwright install chromium`);
}
const ctx = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: SCALE,
  isMobile: MOBILE,
  hasTouch: MOBILE,
  colorScheme: cfg.colorScheme || 'light',
  reducedMotion: 'no-preference',
  ...(cfg.userAgent ? { userAgent: cfg.userAgent } : MOBILE ? { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36' } : {}),
  ...(cfg.locale ? { locale: cfg.locale } : {}),
});

await ctx.addInitScript(([hide, cursor]) => {
  const boot = () => {
    if (document.getElementById('__site_film_style')) return;
    const st = document.createElement('style'); st.id = '__site_film_style';
    st.textContent = (hide ? `${hide}{display:none!important}` : '') + (cursor ? `
      #__site_film_cursor{position:fixed;left:0;top:0;width:22px;height:22px;margin:-3px 0 0 -3px;z-index:2147483647;pointer-events:none;
      background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M4 2l15 9.5-6.6 1.4L16 21l-3 1.3-3.6-8L4 19z' fill='black' stroke='white' stroke-width='1.6' stroke-linejoin='round'/></svg>") no-repeat;transform:translate(-100px,-100px)}` : '');
    document.documentElement.appendChild(st);
    if (!cursor) return;
    const c = document.createElement('div'); c.id = '__site_film_cursor'; document.documentElement.appendChild(c);
    const set = (x, y) => { c.style.transform = `translate(${x}px,${y}px)`; try { sessionStorage.setItem('__site_film_xy', x + ',' + y); } catch {} };
    try { const s = sessionStorage.getItem('__site_film_xy'); if (s) { const [x, y] = s.split(',').map(Number); set(x, y); } } catch {}
    addEventListener('mousemove', (e) => set(e.clientX, e.clientY), true);
  };
  if (document.documentElement) boot();
  addEventListener('DOMContentLoaded', boot);
}, [cfg.hide || '', showCursor]);

const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
const frames = []; let n = 0, recording = false, last = null;
const now = () => Date.now() / 1000;
const pushFrame = (data, t) => {
  const file = path.join(tmp, `f${String(n++).padStart(6, '0')}.jpg`);
  fs.writeFileSync(file, data); frames.push({ file, t });
};
cdp.on('Page.screencastFrame', (f) => {
  cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  last = Buffer.from(f.data, 'base64'); // keep the newest frame even while paused
  if (recording) pushFrame(last, f.metadata.timestamp ?? now());
});
// Chrome only sends a frame when the screen changes, so on (re)start we add the current screen ourselves,
// and on pause we note when the last frame stops showing. A pause becomes a straight cut in the film.
const setRecording = (on) => {
  if (on && !recording && last) pushFrame(last, now());
  if (!on && recording && frames.length) frames[frames.length - 1].end = now();
  recording = on;
};

const sleep = (ms) => page.waitForTimeout(ms);
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
let mx = W * 0.5, my = H * 0.6;
const moveTo = async (x, y, ms = 600) => {
  if (MOBILE) { mx = x; my = y; return; }
  const steps = Math.max(8, Math.round(ms / 16)); const x0 = mx, y0 = my;
  for (let i = 1; i <= steps; i++) { const e = ease(i / steps); await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e); await sleep(ms / steps); }
  mx = x; my = y;
};
const scrollBy = (dy, ms) => page.evaluate(([dy, ms]) => new Promise((res) => {
  const el = document.scrollingElement || document.documentElement;
  const y0 = el.scrollTop, max = el.scrollHeight - innerHeight, y1 = Math.max(0, Math.min(max, y0 + dy)), t0 = performance.now();
  const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  const step = (t) => { const k = Math.min(1, (t - t0) / ms); el.scrollTop = y0 + (y1 - y0) * ease(k); k < 1 ? requestAnimationFrame(step) : res(); };
  requestAnimationFrame(step);
}), [dy, ms]);
const box = async (sel, nth = 0) => {
  const l = page.locator(sel).nth(nth);
  try { await l.waitFor({ state: 'visible', timeout: 4000 }); } catch { console.log(`  skip (not visible): ${sel}`); return null; }
  let b = await l.boundingBox(); if (!b) return null;
  if (b.y < 80 || b.y + b.height > H - 40) {
    const dy = b.y + b.height / 2 - H / 2; await scrollBy(dy, Math.min(1600, 500 + Math.abs(dy) * 0.6)); b = await l.boundingBox();
  }
  return b;
};
const settle = () => page.waitForFunction(() => document.fonts.status === 'loaded' && [...document.images]
  .filter((i) => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 40; })
  .every((i) => i.complete), null, { timeout: 8000 }).catch(() => {});

const t0 = Date.now();
try {
  await page.goto(startUrl, { waitUntil: 'load', timeout: 60000 });
} catch (e) { await browser.close(); cleanup(); die(`could not open ${startUrl}: ${e.message.split('\n')[0]}`); }
await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
await settle();
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: OW, maxHeight: OH, everyNthFrame: 1 });
for (let k = 0; k < 40 && !last; k++) await sleep(50); // wait for the first screen
// Record from the first step unless the shot list starts with {"record": false}.
setRecording(cfg.steps[0]?.record === false ? false : true);

for (const [i, s] of cfg.steps.entries()) {
  try {
    if (s.record !== undefined) { setRecording(!!s.record); continue; }
    if (s.goto !== undefined) {
      // Pause while the next page loads so no blank frames get into the film.
      const was = recording; setRecording(false);
      await page.goto(new URL(s.goto, page.url()).href, { waitUntil: 'load', timeout: 60000 }).catch((e) => console.log(`  goto failed: ${s.goto} (${e.message.split('\n')[0]})`));
      await settle(); await sleep(600); setRecording(was);
      await sleep(Math.max(0, s.ms ?? 300));
    } else if (s.wait !== undefined) await sleep(s.wait);
    else if (s.scroll !== undefined) {
      const big = 1e7;
      const dy = s.scroll === 'bottom' ? big : s.scroll === 'top' ? -big : Number(s.scroll);
      let ms = s.ms;
      if (ms === undefined) {
        const remaining = await page.evaluate(([down]) => { const el = document.scrollingElement || document.documentElement; return down ? el.scrollHeight - innerHeight - el.scrollTop : el.scrollTop; }, [dy > 0]);
        const dist = typeof s.scroll === 'number' ? Math.min(Math.abs(s.scroll), remaining) : remaining;
        ms = Math.max(700, dist * 1.3);
      }
      await scrollBy(dy, ms);
    } else if (s.scrollTo !== undefined) {
      const top = await page.locator(s.scrollTo).nth(s.nth || 0).evaluate((e) => e.getBoundingClientRect().top, null, { timeout: 4000 }).catch(() => null);
      if (top === null) console.log(`  skip (not found): ${s.scrollTo}`);
      else await scrollBy(top - (s.offset ?? 90), s.ms ?? Math.min(2600, 700 + Math.abs(top) * 0.9));
    } else if (s.hover !== undefined) {
      const b = await box(s.hover, s.nth);
      if (b) { await moveTo(b.x + b.width * (s.at?.[0] ?? 0.5), b.y + b.height * (s.at?.[1] ?? 0.5), s.ms ?? 700); await sleep(s.hold ?? 500); }
    } else if (s.move !== undefined) await moveTo(s.move[0], s.move[1], s.ms ?? 600);
    else if (s.click !== undefined) {
      const b = await box(s.click, s.nth);
      if (b) {
        const x = b.x + b.width / 2, y = b.y + b.height / 2;
        if (MOBILE) await page.touchscreen.tap(x, y);
        else { await moveTo(x, y, s.ms ?? 650); await sleep(180); await page.mouse.down(); await sleep(70); await page.mouse.up(); }
        await sleep(s.after ?? 900);
      }
    } else if (s.drag !== undefined) {
      const b = await box(s.drag, s.nth);
      if (b) {
        await moveTo(b.x + b.width * (s.at?.[0] ?? 0.5), b.y + b.height * (s.at?.[1] ?? 0.5), 600);
        await page.mouse.down(); await moveTo(mx + s.by[0], my + s.by[1], s.ms ?? 900); await sleep(s.hold ?? 250); await page.mouse.up(); await sleep(600);
      }
    } else if (s.key !== undefined) { await page.keyboard.press(s.key); await sleep(s.after ?? 500); }
    else if (s.theme !== undefined) {
      const was = recording; setRecording(false);
      await page.emulateMedia({ colorScheme: s.theme });
      if (s.storageKey) await page.evaluate(([k, v]) => { try { localStorage.setItem(k, v); } catch {} }, [s.storageKey, s.storageValue ?? s.theme]);
      await page.reload({ waitUntil: 'load' }).catch(() => {}); await settle(); await sleep(600); setRecording(was);
      await sleep(s.ms ?? 600);
    } else console.log(`  step ${i + 1}: unknown step ${JSON.stringify(s)}`);
  } catch (e) { console.log(`  step ${i + 1} failed: ${e.message.split('\n')[0]}`); }
}
await sleep(400); setRecording(false);
await cdp.send('Page.stopScreencast').catch(() => {});
await browser.close();

if (frames.length < 2) { cleanup(); die(`only ${frames.length} frame(s) recorded; the page may not have rendered. Try --headed to watch.`); }

// ---------- encode ----------
const ff = (args) => execFileSync('ffmpeg', ['-nostdin', '-y', '-loglevel', 'error', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
const probe = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());

const durs = frames.map((f, i) => Math.max(0.001, (f.end ?? frames[i + 1]?.t ?? f.t + 0.4) - f.t));
const recorded = durs.reduce((a, b) => a + b, 0);
const speed = cfg.targetSeconds ? recorded / cfg.targetSeconds : (cfg.speed || 1);
let list = '';
frames.forEach((f, i) => { list += `file '${f.file}'\nduration ${(durs[i] / speed).toFixed(4)}\n`; });
list += `file '${frames[frames.length - 1].file}'\n`;
fs.writeFileSync(path.join(tmp, 'list.txt'), list);

const raw = path.join(tmp, 'raw.mp4');
ff(['-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'list.txt'),
  '-vf', `fps=${FPS},scale=${OW}:${OH}:flags=lanczos,format=yuv420p`, '-t', (recorded / speed).toFixed(3),
  '-c:v', 'libx264', '-preset', 'medium', '-crf', String(cfg.crf ?? 19), '-movflags', '+faststart', raw]);

// ---------- trim blank stretches ----------
function blankSeconds(file) {
  // Sample 4 frames a second at 32x18 grey; a frame whose pixels barely vary is "blank" (white page, solid splash).
  const w = 32, h = 18, rate = 4;
  const buf = execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-i', file, '-vf', `fps=${rate},scale=${w}:${h},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 30 });
  const size = w * h, out = [];
  for (let k = 0; k * size < buf.length; k++) {
    let sum = 0, sq = 0;
    for (let p = k * size; p < (k + 1) * size; p++) { sum += buf[p]; sq += buf[p] * buf[p]; }
    const mean = sum / size, sd = Math.sqrt(Math.max(0, sq / size - mean * mean));
    if (sd < (cfg.blankThreshold ?? 4)) out.push(k / rate);
  }
  return out;
}
let video = raw, trimmed = [];
if (cfg.trimBlank !== false) {
  const blank = blankSeconds(raw); const total = probe(raw);
  const spans = [];
  for (const t of blank) { const last = spans[spans.length - 1]; if (last && t - last[1] <= 0.5) last[1] = t; else spans.push([t, t]); }
  const minLen = cfg.minBlankSeconds ?? 0.5;
  trimmed = spans.filter(([a, c]) => c - a + 0.25 >= minLen).map(([a, c]) => [Math.max(0, a - 0.15), Math.min(total, c + 0.4)]);
  const kept = total - trimmed.reduce((s, [a, c]) => s + (c - a), 0);
  if (trimmed.length && kept < 1) { console.log('  the whole video looks blank; not trimming. Check a frame.'); trimmed = []; }
  if (trimmed.length) {
    const expr = trimmed.map(([a, c]) => `between(t,${a.toFixed(2)},${c.toFixed(2)})`).join('+');
    video = path.join(tmp, 'trimmed.mp4');
    ff(['-i', raw, '-vf', `select='not(${expr})',setpts=N/FRAME_RATE/TB`, '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', String(cfg.crf ?? 19), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video]);
  }
}

// ---------- music (optional, user-supplied) ----------
const withMusic = (src, dst, dur, extra = []) => {
  const vol = cfg.musicVolume ?? 1;
  ff(['-i', src, '-stream_loop', '-1', '-i', musicFile,
    '-filter_complex', `[1:a]volume=${vol},afade=t=in:d=0.6,afade=t=out:st=${Math.max(0, dur - 1.5).toFixed(2)}:d=1.5[a]`,
    '-map', '0:v', '-map', '[a]', ...extra, '-c:a', 'aac', '-b:a', '192k', '-t', dur.toFixed(3), '-movflags', '+faststart', dst]);
};
const finalDur = probe(video);
if (musicFile) withMusic(video, out, finalDur, ['-c:v', 'copy']);
else fs.copyFileSync(video, out);

// ---------- upload copy ----------
let uploadOut = null;
if (cfg.upload !== false) {
  const up = typeof cfg.upload === 'object' ? cfg.upload : {};
  const maxSec = up.maxSeconds ?? 30;
  const maxW = up.width ?? (OW >= OH ? 1280 : 720);
  const uw = even(Math.min(OW, maxW)), uh = even(OH * uw / OW);
  const dur = Math.min(finalDur, maxSec);
  uploadOut = out.replace(/\.mp4$/i, '') + '-upload.mp4';
  const vf = `scale=${uw}:${uh}:flags=lanczos` + (dur < finalDur ? `,fade=t=out:st=${Math.max(0, dur - 0.8).toFixed(2)}:d=0.8` : '');
  const venc = ['-vf', vf, '-c:v', 'libx264', '-preset', 'medium', '-b:v', up.bitrate || '1200k', '-maxrate', up.maxrate || '1600k', '-bufsize', '3200k', '-pix_fmt', 'yuv420p'];
  if (musicFile) withMusic(video, uploadOut, dur, venc);
  else ff(['-i', video, '-t', dur.toFixed(3), ...venc, '-an', '-movflags', '+faststart', uploadOut]);
}

// ---------- contact sheet ----------
let sheetOut = null;
if (cfg.sheet) {
  sheetOut = out.replace(/\.mp4$/i, '') + '.sheet.jpg';
  const every = Math.max(0.05, finalDur / 12);
  ff(['-i', out, '-vf', `fps=1/${every.toFixed(3)},scale=480:-2,tile=4x3:padding=6:color=white`, '-frames:v', '1', '-q:v', '4', sheetOut]);
}

cleanup();
const mb = (f) => (fs.statSync(f).size / 1e6).toFixed(1) + ' MB';
console.log(JSON.stringify({
  ok: true,
  out, seconds: +finalDur.toFixed(2), size: mb(out), resolution: `${OW}x${OH}`, fps: FPS,
  frames: frames.length, recordedSeconds: +recorded.toFixed(1), speed: +speed.toFixed(2),
  trimmedBlank: trimmed.map(([a, c]) => `${a.toFixed(1)}-${c.toFixed(1)}s`),
  music: musicFile ? path.basename(musicFile) : null,
  upload: uploadOut ? { file: uploadOut, size: mb(uploadOut) } : null,
  sheet: sheetOut,
  wallSeconds: Math.round((Date.now() - t0) / 1000),
}, null, 2));
