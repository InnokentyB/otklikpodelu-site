import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createSiteServer } from '../server.mjs';

const GUIDE_SLUGS = [
  'ne-otvechayut-na-otklik',
  'rezyume-na-angliyskom',
  'rezyume-na-rabotu',
  'sobesedovanie-na-angliyskom',
  'soprovoditelnoe-pismo-k-rezyume',
  'soprovoditelnoe-pismo-na-angliyskom',
  'voprosy-na-sobesedovanii',
];

async function withServer(fn) {
  const server = createSiteServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('zero npm dependencies and valid VibeHosting container contract', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(pkg.dependencies ?? {}, {});
  assert.deepEqual(pkg.devDependencies ?? {}, {});

  const dockerfile = await readFile(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.match(dockerfile, /^EXPOSE 8080$/m);
  assert.match(dockerfile, /^USER 1000:1000$/m);
  assert.match(dockerfile, /^FROM node:24-alpine@sha256:[a-f0-9]{64}$/m);

  const workflow = await readFile(new URL('../.github/workflows/publish-image.yml', import.meta.url), 'utf8');
  assert.match(workflow, /packages: write/);
  assert.doesNotMatch(workflow, /:latest/);
});

test('serves landing, docs, health, and all 7 approved career guides without loopback links', async () => {
  await withServer(async (baseUrl) => {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'ok' });

    const home = await fetch(`${baseUrl}/`);
    assert.equal(home.status, 200);
    const homeHtml = await home.text();
    assert.match(homeHtml, /Отклик по делу/);
    assert.match(homeHtml, /href="\/blog\/"/);
    assert.doesNotMatch(homeHtml, /127\.0\.0\.1|localhost/);

    for (const path of ['/site.css', '/guides.css', '/robots.txt', '/sitemap.xml', '/privacy', '/terms', '/ai-consent', '/cookies', '/blog/']) {
      const resp = await fetch(`${baseUrl}${path}`);
      assert.equal(resp.status, 200, `Expected 200 for ${path}`);
    }

    for (const slug of GUIDE_SLUGS) {
      const resp = await fetch(`${baseUrl}/blog/${slug}/`);
      assert.equal(resp.status, 200, `Expected 200 for /blog/${slug}/`);
      const html = await resp.text();
      assert.doesNotMatch(html, /127\.0\.0\.1|localhost/);
    }

    const missing = await fetch(`${baseUrl}/does-not-exist`);
    assert.equal(missing.status, 404);

    const traversal = await fetch(`${baseUrl}/blog/../package.json`);
    assert.equal(traversal.status, 404);
  });
});
