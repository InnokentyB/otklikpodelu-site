import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createSiteServer } from '../server.mjs';

test('checklist is local, linked from the guides and separate from intake', async t => {
  const site = createSiteServer().listen(0, '127.0.0.1');
  t.after(() => site.close());
  await once(site, 'listening');
  const get = path => fetch('http://127.0.0.1:' + site.address().port + path);
  const response = await get('/');
  const home = await response.text();
  assert.ok(home.includes('id="checklist"'));
  assert.ok(home.includes('href="#checklist"'));
  assert.doesNotMatch(home, /<form|type="email"|href="\/early-access"/);
  assert.match(response.headers.get('content-security-policy'), /connect-src 'none'/);
  const script = await get('/checklist.js');
  assert.match(script.headers.get('content-type'), /javascript/);
  assert.doesNotMatch(await script.text(), /innerHTML|fetch\(|sendBeacon|localStorage|sessionStorage/);
  const standby = await get('/early-access');
  assert.equal(standby.status, 200);
  assert.equal(await standby.text(), home);
  for (const slug of ['', 'rezyume-na-rabotu', 'rezyume-na-angliyskom',
    'soprovoditelnoe-pismo-k-rezyume', 'soprovoditelnoe-pismo-na-angliyskom',
    'parallelnye-proekty-daty-rezyume', 'otklik-pri-nepolnom-sovpadenii-trebovaniy']) {
    const html = await (await get('/blog/' + (slug ? slug + '/' : ''))).text();
    assert.ok(html.includes('href="/#checklist"'), slug);
  }
  const sitemap = await readFile(new URL('../public/sitemap.xml', import.meta.url), 'utf8');
  assert.doesNotMatch(sitemap, /#|early-access|\/admin|\/account/);
});
