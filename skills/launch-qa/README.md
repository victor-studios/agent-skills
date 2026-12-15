# launch-qa

An Agent Skill for pre-launch browser QA on a live or local website. It checks responsive layout, unfinished content, links, images, dark-mode contrast, scroll reveals, basic SEO, and browser errors.

Requires Node.js 20 or newer.

```sh
npm install
npx playwright install chromium
npm run qa -- https://example.com
npm test
```

The default crawl visits up to five same-origin pages. Use `--max-pages` to change that limit and `--output` to change the report directory. The default `./launch-qa-report/` holds `report.json`, `summary.md`, and screenshots. Errors exit with status 1.

The smoke test uses `https://example.com` and a local fixture. See [SKILL.md](SKILL.md) for report interpretation and fixes.
