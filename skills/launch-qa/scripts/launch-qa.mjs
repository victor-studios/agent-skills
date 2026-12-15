import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { checkScrollReveal, inspectPage } from './page-checks.mjs';

const widths = [375, 768, 1280, 1920];
const viewports = [
  ...widths.map(width => ({ width, height: 900, scheme: 'light' })),
  { width: 1280, height: 900, scheme: 'dark' }
];
const timeout = 15000;
const imageByteLimit = 500 * 1024;
const usage = 'Usage: npm run qa -- <http(s)://url> [--max-pages 5] [--output ./launch-qa-report]';
const errorMessage = error => error instanceof Error ? error.message : String(error);
const isHtml = type => /^(text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(type ?? '');

function webUrl(value, base) {
  try {
    const url = new URL(value, base);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
    url.hash = '';
    return url;
  } catch {
    return undefined;
  }
}

async function linkStatus(request, initialUrl) {
  let url = initialUrl;
  for (let count = 0; count <= 10; count++) {
    const response = await request.get(url.href, { maxRedirects: 0, timeout });
    const status = response.status();
    const headers = response.headers();
    await response.dispose();
    if ([301, 302, 303, 307, 308].includes(status)) {
      const next = headers.location && webUrl(headers.location, url);
      if (!next) return { error: 'Redirect has no valid HTTP(S) destination.', status };
      if (next.origin !== initialUrl.origin) return { external: true };
      url = next;
      continue;
    }
    return { status, url: url.href, html: isHtml(headers['content-type']) };
  }
  return { error: 'Exceeded 10 redirects.' };
}

async function checkLinks(page, links, origin, cache) {
  const findings = [];
  const destinations = [];
  const unique = new Map();
  for (const link of links) {
    const url = webUrl(link.href, link.base);
    if (url?.origin === origin && !unique.has(url.href)) unique.set(url.href, { url, link });
  }
  const entries = [...unique.values()];
  async function check({ url, link }) {
    if (!cache.has(url.href)) {
      cache.set(url.href, linkStatus(page.request, url).catch(error => ({ error: errorMessage(error) })));
    }
    return { url, link, result: await cache.get(url.href) };
  }
  for (let offset = 0; offset < entries.length; offset += 6) {
    const results = await Promise.all(entries.slice(offset, offset + 6).map(check));
    for (const { url, link, result } of results) {
      if (result.external) continue;
      if (result.error || result.status >= 400) {
        findings.push({
          check: 'broken-link', severity: 'error', target: url.href, status: result.status,
          element: link.element, y: link.y, message: result.error || 'Internal link returned HTTP ' + result.status + '.'
        });
      } else if (result.html && result.status >= 200 && result.status < 300 && result.status !== 204) {
        destinations.push(result.url);
      }
    }
  }
  return { findings, destinations };
}

function monitor(page) {
  const findings = [];
  const imageRequests = new Map();
  const seen = new Set();
  function record(check, message, details, severity = 'error') {
    const key = JSON.stringify([check, message, details]);
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({ check, severity, message, ...details });
  }
  page.on('console', message => {
    if (message.type() === 'error') record('console-error', message.text(), { location: message.location() });
  });
  page.on('pageerror', error => record('page-error', errorMessage(error), {}));
  page.on('requestfailed', request => {
    const reason = request.failure()?.errorText || 'Unknown failure';
    const severity = reason === 'net::ERR_ABORTED' ? 'warning' : 'error';
    record('network-failure', reason, { target: request.url(), method: request.method() }, severity);
  });
  page.on('response', response => {
    const request = response.request();
    if (response.ok() && request.resourceType() === 'image') {
      for (let previous = request; previous; previous = previous.redirectedFrom()) {
        imageRequests.set(previous.url(), request);
      }
    }
    if (response.status() >= 400 && !request.isNavigationRequest()) {
      record('network-http-error', 'Request returned HTTP ' + response.status() + '.', {
        target: response.url(), status: response.status(), method: request.method()
      });
    }
  });
  return { findings, imageRequests };
}

async function checkImages(page, images, requests) {
  const sizes = new Map();
  const findings = [];
  const transfer = await page.evaluate(() => Object.fromEntries(
    performance.getEntriesByType('resource').filter(entry => entry.encodedBodySize > 0)
      .map(entry => [entry.name, entry.encodedBodySize])
  ));
  for (const image of images) {
    const { src, element, y, complete, naturalWidth, naturalHeight, width, height } = image;
    if (!src || (complete && !naturalWidth)) {
      findings.push({ check: 'broken-image', severity: 'error', message: 'Image could not be loaded.', src, element, y });
      continue;
    }
    if (!complete) {
      findings.push({ check: 'image-pending', severity: 'warning', message: 'Image did not finish loading during the scan.', src, element, y });
      continue;
    }
    if (!sizes.has(src)) {
      const request = requests.get(src);
      // Decoded images have already completed, so size inspection does not issue another request.
      const size = transfer[src] || (request && (await request.sizes().catch(() => null))?.responseBodySize);
      sizes.set(src, size);
    }
    const bytes = sizes.get(src);
    const tooManyBytes = bytes > imageByteLimit;
    const tooManyPixels = naturalWidth > width * 2.5 && naturalHeight > height * 2.5;
    if (tooManyBytes || tooManyPixels) {
      findings.push({
        check: 'oversized-image', severity: 'warning', src, element, y, bytes, naturalWidth, naturalHeight,
        displayedWidth: Math.round(width), displayedHeight: Math.round(height),
        message: tooManyBytes && tooManyPixels ? 'Image exceeds both byte and dimension limits.' :
          tooManyBytes ? 'Image exceeds 500 KiB.' : 'Image is over 2.5× larger than displayed in both dimensions.'
      });
    }
  }
  return findings;
}

async function capture(page, output, screenshotDir, name, findings) {
  const subject = findings.find(item => item.check === 'stuck-reveal') ||
    findings.find(item => item.severity === 'error' && item.y !== undefined);
  if (subject?.y !== undefined) {
    await page.evaluate(y => window.scrollTo({ top: y, left: 0, behavior: 'instant' }), subject.y).catch(() => {});
  }
  const file = join(screenshotDir, name + '.png');
  try {
    await page.screenshot({ path: file, timeout: 7000 });
    return relative(output, file).split('\\').join('/');
  } catch (error) {
    findings.push({ check: 'screenshot-unavailable', severity: 'warning', message: errorMessage(error) });
    return undefined;
  }
}

async function checkViewport(browser, url, viewport, options, cache, pageNumber) {
  const { width, height, scheme } = viewport;
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: scheme, deviceScaleFactor: 1 });
  const { findings: browserFindings, imageRequests } = monitor(page);
  const findings = [];
  let destinations = [];
  let finalUrl = url;
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
    finalUrl = page.url();
    const status = response?.status();
    if (webUrl(finalUrl)?.origin !== options.origin) {
      findings.push({ check: 'external-navigation', severity: 'error', message: 'Page navigated outside the crawl origin.', target: finalUrl });
    } else if (status >= 400) {
      findings.push({ check: 'page-http-error', severity: 'error', message: 'Page returned HTTP ' + status + '.', status });
    } else if (!isHtml(response?.headers()['content-type'])) {
      findings.push({ check: 'non-html-page', severity: 'error', message: 'The URL did not return an HTML page.' });
    } else {
      await page.waitForLoadState('load', { timeout: 3000 }).catch(() => {});
      const reveal = scheme === 'light' ? await page.evaluate(checkScrollReveal) : [];
      const snapshot = await page.evaluate(inspectPage, { dark: scheme === 'dark' });
      if (webUrl(page.url())?.origin !== options.origin) {
        findings.push({ check: 'external-navigation', severity: 'error', message: 'Page navigated outside the crawl origin.', target: page.url() });
      } else if (scheme === 'dark') {
        findings.push(...snapshot.findings.filter(item => item.check === 'dark-contrast'));
      } else {
        findings.push(...snapshot.findings, ...reveal);
        findings.push(...await checkImages(page, snapshot.images, imageRequests));
        const links = await checkLinks(page, snapshot.links, options.origin, cache);
        findings.push(...links.findings);
        destinations = links.destinations;
      }
    }
  } catch (error) {
    findings.push({ check: 'page-scan-failed', severity: 'error', message: errorMessage(error) });
  }

  try {
    findings.push(...browserFindings);
    const screenshot = findings.length
      ? await capture(page, options.output, options.screenshotDir, 'page-' + pageNumber + '-' + width + '-' + scheme, findings)
      : undefined;
    return { width, height, scheme, finalUrl, findings, screenshot, destinations };
  } finally {
    await page.close();
  }
}

function markdownText(value) {
  return String(value).replace(/[\r\n]+/g, ' ').replace(/[\\`*_{}\[\]()#+.!|<>]/g, '\\$&');
}

function markdown(report) {
  const { startUrl, pages, summary, crawl } = report;
  const lines = [
    '# Launch QA', '', markdownText(startUrl), '',
    '**' + summary.errors + ' errors, ' + summary.warnings + ' warnings** across ' + pages.length + ' page(s).',
    '', 'Page limit set to ' + crawl.maxPages + '. ' + crawl.unvisitedPages + ' discovered page(s) left in the queue.', ''
  ];
  for (const page of pages) {
    lines.push('## ' + markdownText(page.url), '');
    for (const view of page.viewports) {
      if (!view.findings.length) continue;
      lines.push('### ' + view.width + ' × ' + view.height + ' · ' + view.scheme, '');
      if (view.screenshot) lines.push('[View screenshot](' + view.screenshot + ')', '');
      for (const item of view.findings) {
        const details = [item.field, item.element, item.overlaps, item.target || item.src, item.text,
          item.ratio === undefined ? undefined : item.ratio + ':1',
          item.location?.url ? item.location.url + ':' + (item.location.lineNumber + 1) : undefined]
          .filter(Boolean).map(markdownText).join(' · ');
        lines.push('- **' + item.severity.toUpperCase() + '** `' + item.check + '` · ' +
          markdownText(item.message) + (details ? ' (' + details + ')' : ''));
      }
      lines.push('');
    }
    if (page.viewports.every(view => !view.findings.length)) lines.push('All checks passed.', '');
  }
  return lines.join('\n');
}

async function run(startUrl, maxPages, output) {
  const browser = await chromium.launch();
  const pages = [];
  const queue = [startUrl.href];
  const scheduled = new Set(queue);
  const processed = new Set();
  const cache = new Map();
  const origin = startUrl.origin;
  try {
    const screenshotRoot = join(output, 'screenshots');
    await mkdir(screenshotRoot, { recursive: true });
    const screenshotDir = await mkdtemp(join(screenshotRoot, 'run-'));
    while (queue.length && pages.length < maxPages) {
      const url = queue.shift();
      if (processed.has(url)) continue;
      processed.add(url);
      const views = [];
      for (const viewport of viewports) {
        const { destinations, ...result } = await checkViewport(
          browser, url, viewport, { origin, output, screenshotDir }, cache, pages.length + 1
        );
        views.push(result);
        const finalUrl = webUrl(result.finalUrl);
        if (finalUrl?.origin === origin) {
          processed.add(finalUrl.href);
          scheduled.add(finalUrl.href);
        }
        for (const link of destinations) {
          if (scheduled.has(link)) continue;
          scheduled.add(link);
          queue.push(link);
        }
      }
      pages.push({ url, viewports: views });
    }
  } finally {
    await browser.close();
  }

  const findings = pages.flatMap(page => page.viewports.flatMap(view => view.findings));
  const report = {
    startUrl: startUrl.href,
    crawl: { maxPages, unvisitedPages: queue.filter(url => !processed.has(url)).length },
    summary: {
      errors: findings.filter(item => item.severity === 'error').length,
      warnings: findings.filter(item => item.severity === 'warning').length
    },
    pages
  };
  await Promise.all([
    writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'),
    writeFile(join(output, 'summary.md'), markdown(report))
  ]);
  return report.summary;
}

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      'max-pages': { type: 'string', default: '5' },
      output: { type: 'string', default: './launch-qa-report' },
      help: { type: 'boolean', short: 'h' }
    }
  });
  if (values.help) {
    console.log(usage);
  } else {
    const url = positionals.length === 1 ? webUrl(positionals[0]) : undefined;
    const maxPages = Number(values['max-pages']);
    if (!url || !/^\d+$/.test(values['max-pages']) || !Number.isSafeInteger(maxPages) || maxPages < 1 || !values.output.trim()) {
      throw new Error(usage);
    }
    const output = resolve(values.output);
    const summary = await run(url, maxPages, output);
    console.log(summary.errors + ' errors, ' + summary.warnings + ' warnings. Reports in ' + output);
    process.exitCode = summary.errors ? 1 : 0;
  }
} catch (error) {
  console.error(errorMessage(error));
  process.exitCode = 2;
}
