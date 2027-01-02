import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const guide = slug => readFile(new URL('../public/blog/' + slug + '/index.html', import.meta.url), 'utf8');

test('CV guide connects the sample, template and matching application without a sign-up', async () => {
  const cv = await guide('rezyume-na-angliyskom');
  const letter = await guide('soprovoditelnoe-pismo-na-angliyskom');
  assert.match(cv, /<link rel="canonical" href="https:\/\/otklikpodelu\.ru\/blog\/rezyume-na-angliyskom\/">/);
  const intro = cv.split('<h2')[0];
  for (const id of ['cv-example', 'cv-template']) {
    assert.ok(intro.includes('href="#' + id + '"'));
    assert.equal(cv.split('id="' + id + '"').length, 2);
  }
  assert.ok(intro.includes('href="/blog/soprovoditelnoe-pismo-na-angliyskom/#letter-example"'));
  assert.ok(letter.includes('id="letter-example"'));
  assert.ok(cv.includes('href="/#example"'));
  for (const page of [cv, letter]) {
    assert.match(page, /Training Coordinator/);
    assert.match(page, /four groups/);
    assert.doesNotMatch(page, /<(form|input|textarea)\b/i);
  }
});
