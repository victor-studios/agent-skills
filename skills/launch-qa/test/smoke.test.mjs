import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, mkdtemp, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../scripts/launch-qa.mjs', import.meta.url));
const fixture = new URL('fixtures/problems.html', import.meta.url);

async function runQa(t, url, maxPages) {
  const output = await mkdtemp(join(tmpdir(), 'launch-qa-test-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  let exitCode = 0;
  try {
    await exec(process.execPath, [cli, url, '--max-pages', String(maxPages), '--output', output], { timeout: 110000 });
  } catch (error) {
    assert.equal(error.code, 1, error.stderr || error.message);
    exitCode = error.code;
  }
  const report = JSON.parse(await readFile(join(output, 'report.json'), 'utf8'));
  const markdown = await readFile(join(output, 'summary.md'), 'utf8');
  return { exitCode, report, markdown, output };
}

test('example.com passes the launch gate', { timeout: 120000 }, async t => {
  const { exitCode, report } = await runQa(t, 'https://example.com', 1);
  assert.equal(exitCode, 0, JSON.stringify(report, null, 2));
  assert.equal(report.summary.errors, 0);
  assert.equal(report.pages.length, 1);
  const views = report.pages[0].viewports;
  assert.deepEqual(views.filter(view => view.scheme === 'light').map(view => view.width), [375, 768, 1280, 1920]);
  assert.ok(views.some(view => view.scheme === 'dark'));
});

test('local fixture produces findings, screenshots, and a failing exit code', { timeout: 120000 }, async t => {
  const html = await readFile(fixture);
  const server = createServer((request, response) => {
    if (request.url === '/') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
    } else if (request.url === '/large.svg') {
      response.writeHead(200, { 'content-type': 'image/svg+xml' }).end(
        '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512"/></svg>'
      );
    } else if (['/next', '/last'].includes(request.url)) {
      response.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Next page</h1>');
    } else {
      response.writeHead(404).end('Not found');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  const { exitCode, report, markdown, output } = await runQa(t, url, 2);
  const views = report.pages[0].viewports;
  const findings = views.flatMap(view => view.findings);
  assert.equal(exitCode, 1);
  assert.ok(report.summary.errors > 0);
  assert.deepEqual(report.pages.map(page => page.url), [url + '/', url + '/next']);
  assert.equal(report.crawl.unvisitedPages, 1);
  assert.ok(findings.some(item => item.check === 'placeholder-text' && /lorem ipsum/i.test(item.message)));
  assert.ok(findings.some(item => item.check === 'missing-alt' && item.element === '#no-alt'));
  assert.ok(findings.some(item => item.check === 'broken-link' && item.status === 404 && item.target === url + '/missing'));
  for (const view of views.filter(view => view.scheme === 'light')) {
    assert.ok(view.findings.some(item => item.check === 'horizontal-overflow'));
  }
  for (const check of ['oversized-element', 'fixed-header-overlap', 'empty-heading', 'placeholder-link',
    'oversized-image', 'broken-image', 'dark-contrast', 'stuck-reveal', 'seo-missing', 'console-error', 'network-http-error']) {
    assert.ok(findings.some(item => item.check === check), 'Expected ' + check);
  }
  assert.ok(findings.some(item => item.check === 'stuck-reveal' && item.element === '#stuck'));
  assert.ok(!findings.some(item => item.check === 'stuck-reveal' && item.element === '#reveals'));
  const screenshot = views.find(view => view.screenshot)?.screenshot;
  assert.ok(screenshot, 'Expected a failure screenshot');
  assert.ok((await stat(join(output, screenshot))).size > 0);
  assert.ok(markdown.includes('broken-link'));
  assert.ok(markdown.includes(screenshot));
});
