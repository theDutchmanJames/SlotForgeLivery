'use strict';
const test: typeof import('node:test') = require('node:test'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict'),
  fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path');
const { SaveFolder }: typeof import('../src/save-folder.cjs') = require('../src/save-folder.cjs');
function setUp(t: import('node:test').TestContext) {
  fs.mkdirSync('test-output', { recursive: true });
  const root = fs.mkdtempSync(path.resolve('test-output/save-folder-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = (name: string) => {
    const d = path.join(root, name);
    fs.mkdirSync(d);
    return d;
  };
  const downloads = dir('downloads'),
    prints = dir('prints'),
    file = path.join(root, 'save-folder.json');
  return { file, downloads, prints, start: () => new SaveFolder(file, downloads) };
}
test('a save window starts in Downloads, then in the folder used last, also after a restart', async t => {
  const s = setUp(t),
    a = s.start();
  assert.equal(await a.folder(), s.downloads);
  assert(!fs.existsSync(s.file), 'asking alone keeps nothing');
  await a.remember(path.join(s.prints, 'car.png'));
  assert.equal(await a.folder(), s.prints);
  assert.equal(await s.start().folder(), s.prints);
});
test('a folder that is gone starts in Downloads, and is used again when it is back', async t => {
  const s = setUp(t),
    a = s.start();
  await a.remember(path.join(s.prints, 'car.png'));
  fs.rmdirSync(s.prints);
  assert.equal(await a.folder(), s.downloads);
  assert.equal(await s.start().folder(), s.downloads);
  fs.mkdirSync(s.prints);
  assert.equal(await a.folder(), s.prints);
});
test('a damaged file is ignored, and a folder that cannot be kept still counts until Livery closes', async t => {
  const s = setUp(t);
  for (const text of ['{', 'null', '{"folder":5}', '{"folder":"prints"}', '']) {
    fs.writeFileSync(s.file, text);
    assert.equal(await s.start().folder(), s.downloads);
  }
  const a = new SaveFolder(path.join(s.prints, 'missing', 'save-folder.json'), s.downloads);
  await a.remember(path.join(s.prints, 'car.png'));
  assert.equal(await a.folder(), s.prints);
});
