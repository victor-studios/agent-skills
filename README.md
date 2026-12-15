# Agent Skills by Victor Studios

Free, practical skills for coding agents, from Victor Studios, a design and dev studio.
Each skill is a folder with a `SKILL.md` and the scripts it needs, in the open
[Agent Skills](https://agentskills.io) format, so the same skill works in Claude Code, Codex, Antigravity
and other agents that read `SKILL.md`.

## Skills

| Skill | What it does | Status |
| --- | --- | --- |
| [`site-film`](skills/site-film/SKILL.md) | Records a smooth scroll-through tour video (MP4) of any live website from a short JSON shot list: real scrolling, cursor, hovers, clicks and page changes, desktop or mobile, with blank-frame trimming, optional music you supply, and a small upload copy. | Available |
| [`launch-qa`](skills/launch-qa/SKILL.md) | Pre-launch quality check of any website: layout at 375/768/1280/1920 px, leftover placeholder text, broken links and images, missing alt text, dark-mode contrast, scroll animations that never appear, basic SEO tags and console errors. Writes a Markdown and JSON report with screenshots, and exits non-zero on errors so it can gate CI. | Available |

## Install

**Any agent, with the [skills CLI](https://github.com/vercel-labs/skills):**

```bash
npx skills add victor-studios/agent-skills
npx skills add victor-studios/agent-skills --skill site-film -a codex   # one skill, one agent
```

**Claude Code** (as a plugin marketplace):

```
/plugin marketplace add victor-studios/agent-skills
/plugin install agent-skills@victor-studios
```

The skill is then available as `/agent-skills:site-film`, and Claude also picks it up when you ask for a site video.

**Codex:** copy the skill into your project's `.agents/skills/` folder:

```bash
git clone --depth 1 https://github.com/victor-studios/agent-skills /tmp/agent-skills
mkdir -p .agents/skills && cp -R /tmp/agent-skills/skills/site-film .agents/skills/
```

**Antigravity:** copy the skill into `.agents/skills/` in your workspace (as for Codex above), or into
`~/.gemini/config/skills/` for every workspace. Or install the whole repo as a plugin with the CLI:

```bash
git clone --depth 1 https://github.com/victor-studios/agent-skills
agy plugin install ./agent-skills
```

### launch-qa setup

```sh
cd skills/launch-qa
npm install
npx playwright install chromium
npm run qa -- https://your-site.example --max-pages 5
```

The report is written to `launch-qa-report/` (`summary.md`, `report.json` and screenshots).

### site-film setup

`site-film` needs Node.js 18+, ffmpeg and Playwright's Chromium. From the installed skill folder:

```bash
npm install --prefix scripts
npx --prefix scripts playwright install chromium
ffmpeg -version   # macOS: brew install ffmpeg · Debian/Ubuntu: sudo apt install ffmpeg · Windows: winget install ffmpeg
```

Your agent can run these for you the first time it uses the skill.

## Examples

Ask your agent:

> Make a 45 second desktop tour video of https://my-site.com, showing the home page, pricing and about pages. Hide the cookie banner.

> Record mobile and desktop scroll-through videos of localhost:3000 and add my track `assets/launch.mp3`.

Or run it yourself:

```bash
cat > tour.json <<'JSON'
{
  "url": "https://example.com/",
  "targetSeconds": 30,
  "steps": [
    { "wait": 1200 },
    { "move": [700, 450], "ms": 900 },
    { "scroll": 700, "ms": 2400 },
    { "wait": 700 },
    { "hover": "a", "hold": 700 },
    { "scroll": "bottom", "ms": 4000 },
    { "wait": 1000 }
  ]
}
JSON
node skills/site-film/scripts/site-film.mjs tour.json --out out/tour.mp4 --sheet
node skills/site-film/scripts/site-film.mjs tour.json --out out/tour-mobile.mp4 --viewport mobile
```

You get `out/tour.mp4`, a short `out/tour-upload.mp4`, and `out/tour.sheet.jpg` with frames to check.
See the [shot list reference](skills/site-film/references/shot-list.md) for every step type.

No music is bundled. Pass your own licensed track with `--music`.

## Repository layout

```
skills/<name>/SKILL.md          the skills (Agent Skills format)
.claude-plugin/                 Claude Code plugin + marketplace manifests
.antigravity-plugin/plugin.json Antigravity plugin manifest
scripts/validate-skills.mjs     the check CI runs on every SKILL.md
```

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Victor Studios
