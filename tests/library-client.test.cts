'use strict';
const test: typeof import('node:test') = require('node:test'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict'),
  fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path');
const { SQLiteLibrary }: typeof import('../src/sqlite-library.cjs') = require('../src/sqlite-library.cjs');
globalThis.StorageCodec = require('../renderer/storage-codec.js') as typeof StorageCodecExports;
require('../renderer/library-client.js');
const { LibraryClient } = globalThis;
const empty = () => ({ schema: 1, templates: [], liveries: [], assets: [], fonts: [], projects: [], current: null });
const view = (regions: ReturnType<typeof region>[]) => ({
  bounds: { x: 0, y: 0, w: 1000, h: 600 },
  source: 'svg',
  regions
});
const region = (id: string, role = 'body') => ({ id, name: id, role, markup: '<path d="M0 0H100V100Z"/>' });
async function setup(t: import('node:test').TestContext, data: object) {
  fs.mkdirSync('test-output', { recursive: true });
  const dir = fs.mkdtempSync(path.resolve('test-output/library-client-test-')),
    legacy = path.join(dir, 'library.json');
  fs.writeFileSync(legacy, JSON.stringify(data));
  const lib = new SQLiteLibrary(legacy);
  t.after(() => {
    lib.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const desktop = {
    save: (p: Livery.LibraryPatch) => lib.commit(p),
    libraryItem: (k: string) => lib.get(k),
    libraryMissingMedia: (h: string[]) => lib.missingMedia(h)
  };
  // A synchronous stand-in for the three desktop calls the client makes; it awaits each one.
  const client = new LibraryClient(desktop as unknown as Livery.Desktop),
    store = client.accept(await lib.load());
  return { lib, client, store };
}
// Regression: after a save the client replaces non-current items with summary
// placeholders. Writing a full item back over a placeholder (Finish preparation
// does this for the car template) must remove the stored records it no longer uses.
test('replacing a placeholder item with a full value drops its stale records', async t => {
  const template = {
    id: 'car',
    name: 'Car',
    scale: '1:32',
    views: { left: view([region('panel'), region('window', 'protected')]) }
  };
  const data = {
    ...empty(),
    templates: [template],
    projects: [{ id: 'project', name: 'Design', template: structuredClone(template), views: { left: [] } }],
    current: 'project'
  };
  const { lib, client, store } = await setup(t, data);
  assert(client.isLazy(store.templates[0]), 'saved templates load as placeholders');
  const replaced = { ...template, views: { left: view([region('generated-1'), region('generated-2', 'detail')]) } };
  // The test's template carries only the fields the save needs.
  store.templates[0] = structuredClone(replaced) as Livery.Template;
  await client.save(store);
  assert.deepEqual(lib.snapshot().templates, [replaced]);
  // A second round through a placeholder baseline must also stay consistent.
  assert(client.isLazy(store.templates[0]));
  const again = { ...replaced, views: { left: view([region('final')]) } };
  store.templates[0] = structuredClone(again) as Livery.Template;
  await client.save(store);
  assert.deepEqual(lib.snapshot().templates, [again]);
});
test('ordinary edits to a loaded item still save only changed records', async t => {
  const template = { id: 'car', name: 'Car', views: { left: view([region('panel')]) } };
  const { lib, client, store } = await setup(t, {
    ...empty(),
    projects: [{ id: 'project', name: 'Design', template, views: { left: [] } }],
    current: 'project'
  });
  const project = await client.hydrate(store, 'projects', 'project');
  project.notes = 'Edited';
  await client.save(store);
  assert(lib.db, 'the library is open');
  const total = (
    lib.db
      .prepare('SELECT count(*) n FROM nodes WHERE owner=?')
      .get(globalThis.StorageCodec.keyOf('projects', 'project')) as {
      n: number;
    }
  ).n;
  assert(client.lastSave.transferredNodes < total, `sent ${client.lastSave.transferredNodes} of ${total} records`);
  assert.equal(lib.snapshot().projects[0].notes, 'Edited');
});
test('opening an item and saving without a change does not rewrite its row', async t => {
  const template = { id: 'car', name: 'Car', views: { left: view([region('panel')]) } };
  const { client, store } = await setup(t, {
    ...empty(),
    projects: [
      { id: 'other', name: 'Other', template, views: { left: [] } },
      { id: 'project', name: 'Design', template, views: { left: [] } }
    ],
    current: 'other'
  });
  await client.hydrate(store, 'projects', 'project');
  const sent: Livery.LibraryPatch[] = [],
    save = client.desktop.save;
  client.desktop.save = (p: Livery.LibraryPatch) => (sent.push(p), save(p));
  await client.save(store);
  const key = globalThis.StorageCodec.keyOf('projects', 'project');
  assert.deepEqual(
    sent[0].items.map(i => i.key).filter(k => k === key),
    [],
    'the loaded item keeps its place, so its row is not sent again'
  );
});
test('a save with two items under one id is refused instead of merging them', async t => {
  const { lib, client, store } = await setup(t, empty());
  store.assets.push({ id: 'same', name: 'One', type: 'shape' }, { id: 'same', name: 'Two', type: 'shape' });
  await assert.rejects(client.save(store), /share an id/);
  assert.deepEqual(lib.snapshot().assets, []);
});
