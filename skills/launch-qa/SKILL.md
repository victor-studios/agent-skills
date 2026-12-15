---
name: launch-qa
description: Use before launching or shipping changes to a live or local website to run responsive browser QA, review launch-blocking defects, or gate CI on a website URL.
---

# Launch QA

Run the CLI from this skill directory with Node.js 20 or newer. Start the site first if the target is local.

```sh
npm install
npx playwright install chromium
npm run qa -- https://example.com --max-pages 5
```

The crawler starts at the supplied HTTP(S) URL and visits up to five same-origin HTML pages by default. Pass `--max-pages 1` to scan only the starting page. Each scanned page still gets HTTP status checks for its discovered same-origin links. Use the site's final origin for the starting URL if it redirects to another domain, scheme, or port.

## Read the report

Open `launch-qa-report/summary.md` first. Findings are grouped by page, viewport, and color scheme. Follow the screenshot link to see a representative finding from that browser view. `report.json` includes the same findings with details such as selectors, target URLs, response statuses, pixel measurements, and contrast ratios. Review the count of discovered pages left in the queue to see whether the crawl reached its page limit. Pass `--output <directory>` to set the artifact location.

The command exits with `0` when there are no errors, `1` when checks report errors, or `2` if the CLI cannot complete. In CI, preserve the report directory on both passing and failing runs.

## Fix findings

| Finding | Where to look |
| --- | --- |
| Horizontal overflow, oversized elements, or overlapping headers | Reproduce at the reported width. Inspect fixed widths, flex and grid minimum sizes, and the spacing beneath fixed or sticky headers. |
| Placeholder copy, empty headings, or placeholder links | Replace unfinished copy, give headings meaningful labels, and use a real destination or a button for an action. |
| Broken links or images | Check the reported URL, route, deployment path, and filename. |
| Missing alt text or oversized images | Describe informative images and use `alt=""` on decorative ones. Resize or compress large assets and check responsive source selection. |
| Dark-mode contrast | Inspect the reported text and background colors under `prefers-color-scheme: dark`. The sample uses 4.5:1 for normal text and 3:1 for large text over solid backgrounds. |
| Stuck scroll reveal | Check the animation trigger and whether the element can reach a visible state after entering the viewport. |
| SEO warnings | Add missing metadata or document language, and check that the rendered page has one visible `h1`. |
| Console errors and failed requests | Inspect the reported exception, resource URL, or HTTP status. Resource requests aborted by the browser are warnings. |

Light-mode checks run at 375, 768, 1280, and 1920 CSS pixels. Dark-mode contrast is sampled at 1280. The image warnings use 500 KiB when response size is available and flag intrinsic dimensions over 2.5 times the displayed size in both axes. The scroll pass advances through the main document and warns if it reaches its scan limit.

Rerun against the same starting URL and page limit after fixing findings. Use the screenshots and the JSON details to verify changes at each affected width.
